use super::{audio_state, AudioSpectrum, AUDIO_SPECTRUM_BANDS};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const SAMPLES: usize = 2048;
const SAMPLE_RATE: f64 = 48000.0;

// Hann-windowed FFT, grouped into logarithmic bands from 40 Hz to 20 kHz.
fn spectrum(samples: &[f64; SAMPLES]) -> Vec<f64> {
    let mut real = [0.0; SAMPLES];
    let mut imag = [0.0; SAMPLES];
    for (i, sample) in samples.iter().enumerate() {
        let reversed = i.reverse_bits() >> (usize::BITS - SAMPLES.ilog2());
        let window = 0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / (SAMPLES - 1) as f64).cos();
        real[reversed] = if sample.is_finite() {
            sample * window
        } else {
            0.0
        };
    }
    let mut size = 2;
    while size <= SAMPLES {
        let angle = -std::f64::consts::TAU / size as f64;
        let (sin, cos) = angle.sin_cos();
        for start in (0..SAMPLES).step_by(size) {
            let (mut wr, mut wi) = (1.0, 0.0);
            for offset in 0..size / 2 {
                let a = start + offset;
                let b = a + size / 2;
                let tr = wr * real[b] - wi * imag[b];
                let ti = wr * imag[b] + wi * real[b];
                real[b] = real[a] - tr;
                imag[b] = imag[a] - ti;
                real[a] += tr;
                imag[a] += ti;
                (wr, wi) = (wr * cos - wi * sin, wr * sin + wi * cos);
            }
        }
        size *= 2;
    }
    let bin_mag = |i: usize| real[i].hypot(imag[i]) * 4.0 / SAMPLES as f64;
    let max_bin = SAMPLES / 2 - 1;
    (0..AUDIO_SPECTRUM_BANDS)
        .map(|band| {
            let low = 40.0 * 500.0_f64.powf(band as f64 / AUDIO_SPECTRUM_BANDS as f64);
            let high = 40.0 * 500.0_f64.powf((band + 1) as f64 / AUDIO_SPECTRUM_BANDS as f64);
            let low_bin = (low * SAMPLES as f64 / SAMPLE_RATE).clamp(1.0, max_bin as f64);
            let high_bin = (high * SAMPLES as f64 / SAMPLE_RATE).clamp(low_bin, max_bin as f64);
            let magnitude = if high_bin - low_bin < 1.0 {
                let center = 0.5 * (low_bin + high_bin);
                let idx = (center.floor() as usize).clamp(1, max_bin);
                let next = (idx + 1).min(max_bin);
                let frac = center - idx as f64;
                bin_mag(idx) * (1.0 - frac) + bin_mag(next) * frac
            } else {
                let from = (low_bin.floor() as usize).clamp(1, max_bin);
                let to = (high_bin.ceil() as usize).clamp(from, max_bin);
                (from..=to).map(bin_mag).fold(0.0, f64::max)
            };
            ((20.0 * magnitude.max(1e-6).log10() + 60.0) / 60.0).clamp(0.0, 1.0)
        })
        .collect()
}

fn publish(bands: Vec<f64>, status: &str) {
    *audio_state()
        .spectrum
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = AudioSpectrum {
        bands,
        status: status.into(),
    };
}

#[cfg(windows)]
fn active() -> bool {
    *audio_state()
        .active
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        && audio_state()
            .last_read
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .elapsed()
            < Duration::from_secs(3)
}

pub(super) fn start() {
    #[cfg(not(windows))]
    {
        publish(vec![0.0; AUDIO_SPECTRUM_BANDS], "unavailable");
    }
    #[cfg(windows)]
    {
        if audio_state().capture_started.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| {
            unsafe {
                use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
                if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() {
                    publish(vec![0.0; AUDIO_SPECTRUM_BANDS], "unavailable");
                    audio_state().capture_started.store(false, Ordering::SeqCst);
                    return;
                }
            }
            let mut idle_published = false;
            loop {
                if active() {
                    idle_published = false;
                    if unsafe { capture() }.is_err() {
                        publish(vec![0.0; AUDIO_SPECTRUM_BANDS], "unavailable");
                        std::thread::sleep(Duration::from_secs(1));
                    }
                } else if !idle_published {
                    publish(vec![0.0; AUDIO_SPECTRUM_BANDS], "stopped");
                    idle_published = true;
                }
                std::thread::sleep(Duration::from_millis(if idle_published { 250 } else { 100 }));
            }
        });
    }
}

#[cfg(windows)]
unsafe fn capture() -> windows::core::Result<()> {
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};

    let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
    let device_id = device.GetId()?;
    let original_id = device_id.as_wide().to_vec();
    CoTaskMemFree(Some(device_id.0.cast()));
    let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
    // Ask the shared audio engine for a fixed float format, including resampling.
    let format = WAVEFORMATEX {
        wFormatTag: 3,
        nChannels: 2,
        nSamplesPerSec: SAMPLE_RATE as u32,
        nAvgBytesPerSec: SAMPLE_RATE as u32 * 8,
        nBlockAlign: 8,
        wBitsPerSample: 32,
        cbSize: 0,
    };
    client.Initialize(
        AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK
            | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
            | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
        1_000_000,
        0,
        &format,
        None,
    )?;
    let input: IAudioCaptureClient = client.GetService()?;
    client.Start()?;
    publish(vec![0.0; AUDIO_SPECTRUM_BANDS], "silent");
    let mut samples = [[0.0; SAMPLES]; 2];
    let mut cursor = 0;
    let mut last_packet = Instant::now();
    let mut device_checked = Instant::now();
    while active() {
        let mut received = false;
        while input.GetNextPacketSize()? > 0 {
            let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
            input.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null();
            if flags & AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY.0 as u32 != 0 {
                samples.fill([0.0; SAMPLES]);
            }
            for frame in 0..frames as usize {
                for channel in 0..2 {
                    let value = if silent {
                        0.0
                    } else {
                        data.cast::<f32>().add(frame * 2 + channel).read_unaligned() as f64
                    };
                    samples[channel][cursor] = if value.is_finite() {
                        value.clamp(-1.0, 1.0)
                    } else {
                        0.0
                    };
                }
                cursor = (cursor + 1) % SAMPLES;
            }
            input.ReleaseBuffer(frames)?;
            received = true;
        }
        if received {
            last_packet = Instant::now();
            let left = spectrum(&std::array::from_fn(|i| samples[0][(cursor + i) % SAMPLES]));
            let right = spectrum(&std::array::from_fn(|i| samples[1][(cursor + i) % SAMPLES]));
            // Combine spectral magnitudes so antiphase stereo stays audible.
            let bands: Vec<_> = left.into_iter().zip(right).map(|(a, b)| a.max(b)).collect();
            let status = if bands.iter().any(|&value| value > 0.0) {
                "playing"
            } else {
                "silent"
            };
            publish(bands, status);
        } else if last_packet.elapsed() > Duration::from_millis(120) {
            samples.fill([0.0; SAMPLES]);
            publish(vec![0.0; AUDIO_SPECTRUM_BANDS], "silent");
        }
        if device_checked.elapsed() >= Duration::from_secs(1) {
            let current = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)?
                .GetId()?;
            let current_id = current.as_wide().to_vec();
            CoTaskMemFree(Some(current.0.cast()));
            if current_id != original_id {
                break;
            }
            device_checked = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    client.Stop()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    #[ignore = "requires an audio output device; plays a quiet 0.6-second test tone"]
    fn loopback_follows_real_output() {
        use windows::Win32::Media::Audio::*;
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok().unwrap();
            let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).unwrap();
            let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia).unwrap();
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None).unwrap();
            let format = WAVEFORMATEX {
                wFormatTag: 3, nChannels: 2, nSamplesPerSec: SAMPLE_RATE as u32,
                nAvgBytesPerSec: SAMPLE_RATE as u32 * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0,
            };
            client.Initialize(AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
                1_000_000, 0, &format, None).unwrap();
            let output: IAudioRenderClient = client.GetService().unwrap();
            let capacity = client.GetBufferSize().unwrap();
            *audio_state().active.lock().unwrap() = true;
            *audio_state().last_read.lock().unwrap() = Instant::now();
            start();
            std::thread::sleep(Duration::from_millis(200));
            client.Start().unwrap();
            let mut phase = 0usize;
            let mut peak = 0.0_f64;
            for _ in 0..30 {
                let available = capacity - client.GetCurrentPadding().unwrap();
                if available > 0 {
                    let data = output.GetBuffer(available).unwrap().cast::<f32>();
                    for frame in 0..available as usize {
                        let value = (0.02 * (std::f64::consts::TAU * 1000.0 * phase as f64 / SAMPLE_RATE).sin()) as f32;
                        data.add(frame * 2).write_unaligned(value);
                        data.add(frame * 2 + 1).write_unaligned(value);
                        phase += 1;
                    }
                    output.ReleaseBuffer(available, 0).unwrap();
                }
                std::thread::sleep(Duration::from_millis(20));
                let snapshot = audio_state().spectrum.lock().unwrap();
                peak = snapshot.bands.iter().copied().fold(peak, f64::max);
            }
            client.Stop().unwrap();
            *audio_state().active.lock().unwrap() = false;
            assert!(peak > 0.2, "Loopback did not detect the output tone; peak={peak}");
        }
    }

    #[test]
    fn silence_and_invalid_samples_are_quiet() {
        for value in [0.0, f64::NAN, f64::INFINITY] {
            assert_eq!(spectrum(&[value; SAMPLES]), vec![0.0; AUDIO_SPECTRUM_BANDS]);
        }
    }

    #[test]
    fn spectrum_follows_frequency_and_volume() {
        let tone = |frequency: f64, volume: f64| {
            spectrum(&std::array::from_fn(|i| {
                volume * (std::f64::consts::TAU * frequency * i as f64 / SAMPLE_RATE).sin()
            }))
        };
        let peak = |bands: &[f64]| {
            bands
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(b.1))
                .unwrap()
                .0
        };
        let bass = tone(100.0, 0.5);
        let treble = tone(5000.0, 0.5);
        assert!(peak(&bass) < peak(&treble));
        let loud = tone(1000.0, 0.5);
        let quiet = tone(1000.0, 0.01);
        assert!(loud[peak(&loud)] > quiet[peak(&quiet)] + 0.3);
        assert!(loud
            .iter()
            .all(|v| v.is_finite() && (0.0..=1.0).contains(v)));
    }
}
