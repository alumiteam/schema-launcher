use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

const AUDIO_SPECTRUM_BANDS: usize = 32;
#[cfg(windows)]
const TICKS_PER_SEC: f64 = 10_000_000.0;
#[cfg(windows)]
const FILETIME_UNIX_EPOCH_TICKS: i64 = 11_644_473_600 * 10_000_000;
#[cfg(windows)]
const MAX_ARTWORK_BYTES: u64 = 12 * 1024 * 1024;
#[cfg(windows)]
const MEDIA_WORKER_IDLE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

#[path = "audio_capture.rs"]
mod capture;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSpectrum {
    pub bands: Vec<f64>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioMedia {
    pub title: String,
    pub artist: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    pub source: String,
    pub artwork: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artwork_key: Option<String>,
    pub playing: bool,
    pub can_toggle: bool,
    pub can_previous: bool,
    pub can_next: bool,
    pub position: f64,
    pub duration: f64,
    pub playback_rate: f64,
    pub can_seek: bool,
}

impl Default for AudioMedia {
    fn default() -> Self {
        Self {
            title: String::new(),
            artist: String::new(),
            album: None,
            source: String::new(),
            artwork: String::new(),
            artwork_key: None,
            playing: false,
            can_toggle: true,
            can_previous: true,
            can_next: true,
            position: 0.0,
            duration: 0.0,
            playback_rate: 1.0,
            can_seek: false,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLyrics {
    pub track_key: String,
    pub synced: String,
    pub plain: String,
    pub instrumental: bool,
    pub status: String,
}

pub struct AudioVisualizerState {
    active: Mutex<bool>,
    last_read: Mutex<Instant>,
    media: Mutex<AudioMedia>,
    spectrum: Mutex<AudioSpectrum>,
    lyrics_cache: Mutex<Option<AudioLyrics>>,
    #[cfg(windows)]
    capture_started: AtomicBool,
    #[cfg(windows)]
    worker_tx: Mutex<Option<std::sync::mpsc::Sender<MediaWorkerMsg>>>,
}

impl Default for AudioVisualizerState {
    fn default() -> Self {
        Self {
            active: Mutex::new(false),
            last_read: Mutex::new(Instant::now()),
            media: Mutex::new(AudioMedia::default()),
            spectrum: Mutex::new(AudioSpectrum {
                bands: vec![0.0; AUDIO_SPECTRUM_BANDS],
                status: "stopped".into(),
            }),
            lyrics_cache: Mutex::new(None),
            #[cfg(windows)]
            capture_started: AtomicBool::new(false),
            #[cfg(windows)]
            worker_tx: Mutex::new(None),
        }
    }
}

static AUDIO_STATE: OnceLock<AudioVisualizerState> = OnceLock::new();

pub fn audio_state() -> &'static AudioVisualizerState {
    AUDIO_STATE.get_or_init(AudioVisualizerState::default)
}

#[cfg(any(windows, test))]
fn format_media_source(raw: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("spotify") {
        return "Spotify".to_string();
    }
    if lower.contains("msedge") {
        return "Microsoft Edge".to_string();
    }
    if lower.contains("chrome") {
        return "Google Chrome".to_string();
    }
    if lower.contains("firefox") {
        return "Firefox".to_string();
    }
    if lower.contains("vlc") {
        return "VLC".to_string();
    }
    let base = raw.split('!').next().unwrap_or(raw).trim();
    if base.len() >= 4 && base[base.len() - 4..].eq_ignore_ascii_case(".exe") {
        base[..base.len() - 4].to_string()
    } else {
        base.to_string()
    }
}

#[cfg(any(windows, test))]
fn sanitize_image_mime(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    let valid_sub = lower.strip_prefix("image/").is_some_and(|sub| {
        !sub.is_empty()
            && sub
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'+' | b'-'))
    });
    if valid_sub {
        lower
    } else {
        "image/jpeg".to_string()
    }
}

#[cfg(any(windows, test))]
fn artwork_data_url(bytes: &[u8], content_type: &str) -> Option<String> {
    use base64::Engine;
    use image::{ImageFormat, ImageReader};
    use std::io::Cursor;

    let format = image::guess_format(bytes).ok();
    let mut mime = format.map_or_else(
        || sanitize_image_mime(content_type),
        |f| f.to_mime_type().into(),
    );
    let mut scaled = Cursor::new(Vec::new());
    let payload = if bytes.len() > 1024 * 1024
        && matches!(
            format,
            Some(ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP | ImageFormat::Bmp)
        ) {
        let mut reader = ImageReader::with_format(Cursor::new(bytes), format?);
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        limits.max_alloc = Some(128 * 1024 * 1024);
        reader.limits(limits);
        let thumb = reader.decode().ok()?.thumbnail(512, 512);
        thumb.write_to(&mut scaled, ImageFormat::Png).ok()?;
        mime = "image/png".into();
        scaled.get_ref().as_slice()
    } else {
        bytes
    };
    Some(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(payload)
    ))
}

#[cfg(any(windows, test))]
#[derive(Default)]
struct ArtworkCache {
    track_key: String,
    data_url: String,
    read_at: Option<Instant>,
}

#[cfg(any(windows, test))]
impl ArtworkCache {
    fn poll(
        &mut self,
        track: &str,
        known: &str,
        now: Instant,
        read: impl FnOnce() -> String,
    ) -> (Option<String>, String) {
        let changed = self.track_key != track;
        let acknowledged = known == track && !self.data_url.is_empty() && !changed;
        if changed
            || (!acknowledged
                && self
                    .read_at
                    .is_none_or(|last| now.duration_since(last).as_secs() >= 4))
        {
            self.track_key = track.to_owned();
            self.data_url = read();
            self.read_at = Some(now);
        }
        let key = (!self.data_url.is_empty()).then(|| track.to_owned());
        let artwork = if acknowledged {
            String::new()
        } else {
            self.data_url.clone()
        };
        (key, artwork)
    }
}

#[cfg(any(windows, test))]
#[allow(clippy::too_many_arguments)]
fn compute_timeline(
    start_ticks: i64,
    end_ticks: i64,
    pos_ticks: i64,
    last_updated_ticks: i64,
    now_ticks: i64,
    rate: f64,
    playing: bool,
    position_enabled: bool,
) -> (f64, f64, bool) {
    let safe_rate = if rate.is_finite() && rate > 0.0 {
        rate
    } else {
        1.0
    };
    let dur = ((end_ticks.saturating_sub(start_ticks)) as f64 / 10_000_000.0).max(0.0);
    let mut pos = (pos_ticks.saturating_sub(start_ticks)) as f64 / 10_000_000.0;
    if playing && now_ticks > 0 && last_updated_ticks > 0 {
        let elapsed = (now_ticks.saturating_sub(last_updated_ticks)) as f64 / 10_000_000.0;
        if elapsed > 0.0 {
            pos += elapsed * safe_rate;
        }
    }
    let pos = pos.clamp(0.0, dur);
    (pos, dur, dur > 0.0 && position_enabled)
}

#[cfg(any(windows, test))]
fn run_idle_worker<T>(
    rx: &std::sync::mpsc::Receiver<T>,
    idle_timeout: std::time::Duration,
    mut handle: impl FnMut(T),
) {
    while let Ok(msg) = rx.recv_timeout(idle_timeout) {
        handle(msg);
    }
}

#[cfg(windows)]
enum MediaControlAction {
    Toggle,
    Previous,
    Next,
    Seek(f64),
}

#[cfg(windows)]
enum MediaWorkerMsg {
    Poll {
        known_artwork: String,
        reply: std::sync::mpsc::SyncSender<Result<AudioMedia, String>>,
    },
    Control {
        action: MediaControlAction,
        reply: std::sync::mpsc::SyncSender<Result<(), String>>,
    },
}

#[cfg(windows)]
mod smtc {
    use super::*;
    use std::sync::mpsc;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionMediaProperties,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Storage::Streams::{DataReader, IRandomAccessStreamWithContentType};
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

    struct RoGuard;
    impl Drop for RoGuard {
        fn drop(&mut self) {
            unsafe { RoUninitialize() };
        }
    }

    struct TimelineTracker {
        track_key: String,
        raw_pos_ticks: i64,
        raw_updated_ticks: i64,
        position: f64,
        last_poll: Instant,
        seek_grace_until: Option<Instant>,
    }

    impl Default for TimelineTracker {
        fn default() -> Self {
            Self {
                track_key: String::new(),
                raw_pos_ticks: -1,
                raw_updated_ticks: -1,
                position: 0.0,
                last_poll: Instant::now(),
                seek_grace_until: None,
            }
        }
    }

    fn unix_now_filetime_ticks() -> i64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|d| {
                let secs = i64::try_from(d.as_secs()).ok()?;
                let sub = i64::from(d.subsec_nanos() / 100);
                secs.checked_mul(10_000_000)?
                    .checked_add(sub)?
                    .checked_add(FILETIME_UNIX_EPOCH_TICKS)
            })
            .unwrap_or(0)
    }

    fn active_session(
        manager: &GlobalSystemMediaTransportControlsSessionManager,
    ) -> Option<GlobalSystemMediaTransportControlsSession> {
        let current = manager.GetCurrentSession().ok();
        let current_playing = current
            .as_ref()
            .and_then(|s| s.GetPlaybackInfo().ok())
            .and_then(|info| info.PlaybackStatus().ok())
            == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
        if current_playing {
            return current;
        }
        if let Ok(sessions) = manager.GetSessions() {
            let count = sessions.Size().unwrap_or(0);
            for i in 0..count {
                if let Ok(candidate) = sessions.GetAt(i) {
                    let is_playing = candidate
                        .GetPlaybackInfo()
                        .ok()
                        .and_then(|info| info.PlaybackStatus().ok())
                        == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
                    if is_playing {
                        return Some(candidate);
                    }
                }
            }
        }
        current
    }

    fn read_thumbnail_data_url(
        props: &GlobalSystemMediaTransportControlsSessionMediaProperties,
    ) -> String {
        let Ok(thumb) = props.Thumbnail() else {
            return String::new();
        };
        let Ok(op) = thumb.OpenReadAsync() else {
            return String::new();
        };
        let Ok(stream): Result<IRandomAccessStreamWithContentType, _> = op.join() else {
            return String::new();
        };
        let size = stream.Size().unwrap_or(0);
        if size == 0 || size > MAX_ARTWORK_BYTES {
            return String::new();
        }
        let to_read = size as u32;
        let Ok(input) = stream.GetInputStreamAt(0) else {
            return String::new();
        };
        let Ok(reader) = DataReader::CreateDataReader(&input) else {
            return String::new();
        };
        let Ok(load_op) = reader.LoadAsync(to_read) else {
            return String::new();
        };
        if load_op.join().is_err() {
            return String::new();
        }
        let avail = reader.UnconsumedBufferLength().unwrap_or(0).min(to_read) as usize;
        if avail != to_read as usize {
            return String::new();
        }
        let mut buf = vec![0u8; avail];
        if reader.ReadBytes(&mut buf).is_err() {
            return String::new();
        }
        let mime = stream.ContentType().unwrap_or_default().to_string_lossy();
        artwork_data_url(&buf, &mime).unwrap_or_default()
    }

    fn poll_session(
        manager: &GlobalSystemMediaTransportControlsSessionManager,
        known_artwork: &str,
        art_cache: &mut ArtworkCache,
        tl_tracker: &mut TimelineTracker,
    ) -> AudioMedia {
        let Some(session) = active_session(manager) else {
            return AudioMedia::default();
        };
        let Ok(info) = session.GetPlaybackInfo() else {
            return AudioMedia::default();
        };
        let Ok(status) = info.PlaybackStatus() else {
            return AudioMedia::default();
        };
        if status != GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing
            && status != GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused
        {
            return AudioMedia::default();
        }
        let Ok(props_op) = session.TryGetMediaPropertiesAsync() else {
            return AudioMedia::default();
        };
        let Ok(props) = props_op.join() else {
            return AudioMedia::default();
        };
        let title = props
            .Title()
            .map(|s| s.to_string_lossy())
            .unwrap_or_default();
        if title.is_empty() {
            return AudioMedia::default();
        }

        let artist = props
            .Artist()
            .map(|s| s.to_string_lossy())
            .unwrap_or_default();
        let album_str = props
            .AlbumTitle()
            .map(|s| s.to_string_lossy())
            .unwrap_or_default();
        let source = format_media_source(
            &session
                .SourceAppUserModelId()
                .map(|s| s.to_string_lossy())
                .unwrap_or_default(),
        );
        let playing = status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;

        let controls = info.Controls().ok();
        let can_toggle = controls
            .as_ref()
            .map(|c| {
                c.IsPlayPauseToggleEnabled().unwrap_or(false)
                    || c.IsPlayEnabled().unwrap_or(false)
                    || c.IsPauseEnabled().unwrap_or(false)
            })
            .unwrap_or(true);
        let can_previous = controls
            .as_ref()
            .and_then(|c| c.IsPreviousEnabled().ok())
            .unwrap_or(false);
        let can_next = controls
            .as_ref()
            .and_then(|c| c.IsNextEnabled().ok())
            .unwrap_or(false);
        let position_enabled = controls
            .as_ref()
            .and_then(|c| c.IsPlaybackPositionEnabled().ok())
            .unwrap_or(false);

        let playback_rate = info
            .PlaybackRate()
            .and_then(|r| r.Value())
            .ok()
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or(1.0);

        let track_key = format!("{source}|{title}|{artist}|{album_str}");
        let (position, duration, can_seek) = if let Ok(tl) = session.GetTimelineProperties() {
            let start = tl.StartTime().map(|t| t.Duration).unwrap_or(0);
            let end = tl.EndTime().map(|t| t.Duration).unwrap_or(0);
            let pos = tl.Position().map(|t| t.Duration).unwrap_or(0);
            let updated = tl.LastUpdatedTime().map(|t| t.UniversalTime).unwrap_or(0);
            let now_t = unix_now_filetime_ticks();
            let (computed_pos, dur, seekable) = compute_timeline(
                start,
                end,
                pos,
                updated,
                now_t,
                playback_rate,
                playing,
                position_enabled,
            );
            let raw_pos = ((pos.saturating_sub(start)) as f64 / TICKS_PER_SEC).clamp(0.0, dur);
            let now = Instant::now();
            if tl_tracker.track_key != track_key {
                tl_tracker.track_key = track_key.clone();
                tl_tracker.raw_pos_ticks = pos;
                tl_tracker.raw_updated_ticks = updated;
                tl_tracker.last_poll = now;
                tl_tracker.seek_grace_until = None;
                // If computed_pos hit the end of the track on initial attach while playing,
                // LastUpdatedTime was stale from an earlier pause or loop.
                tl_tracker.position = if playing && dur > 0.0 && computed_pos >= dur - 0.05 {
                    raw_pos
                } else {
                    computed_pos
                };
            } else {
                let dt = now.duration_since(tl_tracker.last_poll).as_secs_f64();
                let in_seek_grace = tl_tracker.seek_grace_until.is_some_and(|until| now < until);
                let smtc_changed =
                    pos != tl_tracker.raw_pos_ticks || updated != tl_tracker.raw_updated_ticks;
                if in_seek_grace {
                    if playing {
                        tl_tracker.position =
                            (tl_tracker.position + dt * playback_rate).clamp(0.0, dur);
                    }
                    if (raw_pos - tl_tracker.position).abs() < 1.5 {
                        tl_tracker.seek_grace_until = None;
                    }
                } else if smtc_changed {
                    let fresh_elapsed =
                        if playing && updated > 0 && updated != tl_tracker.raw_updated_ticks {
                            ((now_t.saturating_sub(updated)) as f64 / TICKS_PER_SEC).clamp(0.0, 2.5)
                                * playback_rate
                        } else {
                            0.0
                        };
                    tl_tracker.position = (raw_pos + fresh_elapsed).clamp(0.0, dur);
                } else if playing {
                    let next = tl_tracker.position + dt * playback_rate;
                    tl_tracker.position = if dur > 0.0 && next >= dur {
                        0.0
                    } else {
                        next.clamp(0.0, dur)
                    };
                }
                tl_tracker.raw_pos_ticks = pos;
                tl_tracker.raw_updated_ticks = updated;
                tl_tracker.last_poll = now;
            }
            (tl_tracker.position, dur, seekable)
        } else {
            (0.0, 0.0, false)
        };

        let (artwork_key, artwork) =
            art_cache.poll(&track_key, known_artwork, Instant::now(), || {
                read_thumbnail_data_url(&props)
            });

        AudioMedia {
            title,
            artist,
            album: (!album_str.is_empty()).then_some(album_str),
            source,
            artwork,
            artwork_key,
            playing,
            can_toggle,
            can_previous,
            can_next,
            position,
            duration,
            playback_rate,
            can_seek,
        }
    }

    fn execute_control(
        manager: &GlobalSystemMediaTransportControlsSessionManager,
        action: MediaControlAction,
        tl_tracker: &mut TimelineTracker,
    ) -> Result<(), String> {
        let session = active_session(manager).ok_or("No active media session")?;
        match action {
            MediaControlAction::Toggle => {
                let is_playing = session
                    .GetPlaybackInfo()
                    .and_then(|info| info.PlaybackStatus())
                    .ok()
                    == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
                let toggled = session
                    .TryTogglePlayPauseAsync()
                    .and_then(|op| op.join())
                    .unwrap_or(false);
                if !toggled {
                    let fallback = if is_playing {
                        session.TryPauseAsync()
                    } else {
                        session.TryPlayAsync()
                    };
                    fallback
                        .and_then(|op| op.join())
                        .map_err(|e| format!("Media control failed: {e}"))?;
                }
                tl_tracker.last_poll = Instant::now();
            }
            MediaControlAction::Previous => {
                session
                    .TrySkipPreviousAsync()
                    .and_then(|op| op.join())
                    .map_err(|e| format!("Media control failed: {e}"))?;
                tl_tracker.position = 0.0;
                tl_tracker.last_poll = Instant::now();
            }
            MediaControlAction::Next => {
                session
                    .TrySkipNextAsync()
                    .and_then(|op| op.join())
                    .map_err(|e| format!("Media control failed: {e}"))?;
                tl_tracker.position = 0.0;
                tl_tracker.last_poll = Instant::now();
            }
            MediaControlAction::Seek(seconds) => {
                let info = session
                    .GetPlaybackInfo()
                    .map_err(|e| format!("Media control failed: {e}"))?;
                let can_seek_ctrl = info
                    .Controls()
                    .and_then(|c| c.IsPlaybackPositionEnabled())
                    .unwrap_or(false);
                let tl = session
                    .GetTimelineProperties()
                    .map_err(|e| format!("Media control failed: {e}"))?;
                let start = tl.StartTime().map(|t| t.Duration).unwrap_or(0);
                let end = tl.EndTime().map(|t| t.Duration).unwrap_or(0);
                let dur = ((end.saturating_sub(start)) as f64 / TICKS_PER_SEC).max(0.0);
                if !can_seek_ctrl || dur <= 0.0 {
                    return Err("This player does not support seeking".to_string());
                }
                let clamped = seconds.clamp(0.0, dur);
                let target_ticks = start.saturating_add((clamped * TICKS_PER_SEC).round() as i64);
                session
                    .TryChangePlaybackPositionAsync(target_ticks)
                    .and_then(|op| op.join())
                    .map_err(|e| format!("Media control failed: {e}"))?;
                let now = Instant::now();
                tl_tracker.position = clamped;
                tl_tracker.last_poll = now;
                tl_tracker.seek_grace_until = Some(now + std::time::Duration::from_millis(2200));
            }
        }
        Ok(())
    }

    fn worker_main(rx: mpsc::Receiver<MediaWorkerMsg>) {
        let _ro = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }
            .ok()
            .map(|()| RoGuard);
        let mut manager: Option<GlobalSystemMediaTransportControlsSessionManager> = None;
        let mut art_cache = ArtworkCache::default();
        let mut tl_tracker = TimelineTracker::default();

        run_idle_worker(&rx, MEDIA_WORKER_IDLE_TIMEOUT, |msg| {
            if manager.is_none() {
                manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                    .and_then(|op| op.join())
                    .ok();
            }
            match msg {
                MediaWorkerMsg::Poll {
                    known_artwork,
                    reply,
                } => {
                    let result = match manager.as_ref() {
                        Some(mgr) => {
                            let media =
                                poll_session(mgr, &known_artwork, &mut art_cache, &mut tl_tracker);
                            *audio_state()
                                .media
                                .lock()
                                .unwrap_or_else(|e| e.into_inner()) = media.clone();
                            Ok(media)
                        }
                        None => Ok(AudioMedia::default()),
                    };
                    let _ = reply.send(result);
                }
                MediaWorkerMsg::Control { action, reply } => {
                    let result = match manager.as_ref() {
                        Some(mgr) => execute_control(mgr, action, &mut tl_tracker),
                        None => Err("Media controls are not ready".to_string()),
                    };
                    let _ = reply.send(result);
                }
            }
        });
    }

    fn dispatch(mut msg: MediaWorkerMsg) -> Result<(), String> {
        let existing = {
            audio_state()
                .worker_tx
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone()
        };
        if let Some(tx) = existing {
            match tx.send(msg) {
                Ok(()) => return Ok(()),
                Err(mpsc::SendError(returned)) => msg = returned,
            }
        }
        let mut slot = audio_state()
            .worker_tx
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new()
            .name("schema-smtc".to_string())
            .spawn(move || worker_main(rx))
            .map_err(|e| format!("Failed to start media worker: {e}"))?;
        *slot = Some(tx.clone());
        drop(slot);
        tx.send(msg)
            .map_err(|_| "Media worker stopped before handling request".to_string())
    }

    pub fn poll_media(known_artwork: String) -> Result<AudioMedia, String> {
        let (tx, rx) = mpsc::sync_channel(1);
        dispatch(MediaWorkerMsg::Poll {
            known_artwork,
            reply: tx,
        })?;
        rx.recv()
            .map_err(|_| "Media worker did not respond".to_string())?
    }

    pub fn send_control(action: MediaControlAction) -> Result<(), String> {
        let (tx, rx) = mpsc::sync_channel(1);
        dispatch(MediaWorkerMsg::Control { action, reply: tx })?;
        rx.recv()
            .map_err(|_| "Media worker did not respond".to_string())?
    }
}

#[tauri::command]
pub async fn start_audio_visualizer() -> Result<(), String> {
    let mut guard = audio_state()
        .active
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *guard = true;
    let mut lr = audio_state()
        .last_read
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *lr = Instant::now();
    capture::start();
    Ok(())
}

#[tauri::command]
pub async fn stop_audio_visualizer() -> Result<(), String> {
    let mut guard = audio_state()
        .active
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *guard = false;
    let mut spec = audio_state()
        .spectrum
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    spec.bands.fill(0.0);
    spec.status = "stopped".to_string();
    let mut lyrics = audio_state()
        .lyrics_cache
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *lyrics = None;
    Ok(())
}

#[tauri::command]
pub async fn get_audio_spectrum() -> Result<AudioSpectrum, String> {
    let active = *audio_state()
        .active
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if !active {
        return Ok(AudioSpectrum {
            bands: vec![0.0; AUDIO_SPECTRUM_BANDS],
            status: "stopped".to_string(),
        });
    }

    let mut lr = audio_state()
        .last_read
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *lr = Instant::now();

    Ok(audio_state()
        .spectrum
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone())
}

#[tauri::command]
pub async fn get_audio_media(known_artwork: String) -> Result<AudioMedia, String> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(move || smtc::poll_media(known_artwork))
            .await
            .map_err(|e| format!("Media worker failed: {e}"))?
    }
    #[cfg(not(windows))]
    {
        let _ = known_artwork;
        Ok(AudioMedia::default())
    }
}

#[tauri::command]
pub async fn control_audio_media(action: String) -> Result<(), String> {
    if !matches!(action.as_str(), "toggle" | "previous" | "next") {
        return Err("Unknown media action".into());
    }
    #[cfg(windows)]
    {
        let op = match action.as_str() {
            "toggle" => MediaControlAction::Toggle,
            "previous" => MediaControlAction::Previous,
            _ => MediaControlAction::Next,
        };
        tokio::task::spawn_blocking(move || smtc::send_control(op))
            .await
            .map_err(|e| format!("Media control failed: {e}"))?
    }
    #[cfg(not(windows))]
    {
        Err("Media controls are not supported on this platform".into())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibEntry {
    #[serde(default)]
    track_name: Option<String>,
    #[serde(default)]
    artist_name: Option<String>,
    #[serde(default)]
    synced_lyrics: Option<String>,
    #[serde(default)]
    plain_lyrics: Option<String>,
    #[serde(default)]
    instrumental: Option<bool>,
    #[serde(default)]
    duration: Option<f64>,
}

fn clean_lyrics_title(raw: &str) -> String {
    let base = raw
        .split(" (feat.")
        .next()
        .unwrap_or(raw)
        .split(" [feat.")
        .next()
        .unwrap_or(raw)
        .split(" - Remaster")
        .next()
        .unwrap_or(raw)
        .trim();
    if base.is_empty() {
        raw.trim().to_string()
    } else {
        base.to_string()
    }
}

fn primary_artist_name(raw: &str) -> String {
    let mut best = raw.trim();
    for sep in [", ", " & ", "; ", " · ", " feat. ", " ft. ", " / "] {
        if let Some((head, _)) = best.split_once(sep) {
            let trimmed = head.trim();
            if !trimmed.is_empty() {
                best = trimmed;
            }
        }
    }
    best.to_string()
}

fn entry_has_usable_content(entry: &LrcLibEntry) -> bool {
    entry
        .synced_lyrics
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
        || entry
            .plain_lyrics
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
        || entry.instrumental.unwrap_or(false)
}

fn pick_best_lrclib_entry(list: Vec<LrcLibEntry>, duration: f64) -> Option<LrcLibEntry> {
    let has_dur = duration.is_finite() && duration > 1.0;
    let idx = list
        .iter()
        .position(|item| {
            item.synced_lyrics
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty())
                && (!has_dur || item.duration.is_some_and(|d| (d - duration).abs() <= 6.0))
        })
        .or_else(|| {
            list.iter().position(|item| {
                item.synced_lyrics
                    .as_deref()
                    .is_some_and(|s| !s.trim().is_empty())
            })
        })
        .or_else(|| {
            list.iter().position(|item| {
                entry_has_usable_content(item)
                    && (!has_dur || item.duration.is_some_and(|d| (d - duration).abs() <= 8.0))
            })
        })
        .or_else(|| list.iter().position(entry_has_usable_content));
    idx.and_then(|i| list.into_iter().nth(i))
}

async fn search_lrclib(client: &reqwest::Client, pairs: &[(&str, &str)]) -> Vec<LrcLibEntry> {
    let Ok(mut search_url) = url::Url::parse("https://lrclib.net/api/search") else {
        return Vec::new();
    };
    {
        let mut qp = search_url.query_pairs_mut();
        for (k, v) in pairs {
            if !v.trim().is_empty() {
                qp.append_pair(k, v.trim());
            }
        }
    }
    let Ok(resp) = client.get(search_url).send().await else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    resp.json::<Vec<LrcLibEntry>>().await.unwrap_or_default()
}

#[tauri::command]
pub async fn get_audio_lyrics(
    title: String,
    artist: String,
    album: String,
    duration: f64,
) -> Result<AudioLyrics, String> {
    let title = title.trim().to_string();
    let artist = artist.trim().to_string();
    let album = album.trim().to_string();
    if title.is_empty() {
        return Ok(AudioLyrics {
            status: "empty".into(),
            ..Default::default()
        });
    }
    let has_duration = duration.is_finite() && duration > 1.0;
    let track_key = format!("{title}|{artist}|{album}");
    if let Some(cached) = audio_state()
        .lyrics_cache
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
    {
        if cached.track_key == track_key
            && cached.status != "error"
            && (cached.status != "not_found" || !has_duration)
        {
            return Ok(cached);
        }
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .user_agent(crate::network::USER_AGENT)
        .build()
        .unwrap_or_default();

    let mut chosen: Option<LrcLibEntry> = None;

    if !artist.is_empty() && !album.is_empty() && has_duration {
        if let Ok(mut get_url) = url::Url::parse("https://lrclib.net/api/get") {
            get_url
                .query_pairs_mut()
                .append_pair("track_name", &title)
                .append_pair("artist_name", &artist)
                .append_pair("album_name", &album)
                .append_pair("duration", &format!("{}", duration.round() as u64));
            if let Ok(resp) = client.get(get_url).send().await {
                if resp.status().is_success() {
                    if let Ok(entry) = resp.json::<LrcLibEntry>().await {
                        if entry_has_usable_content(&entry) {
                            chosen = Some(entry);
                        }
                    }
                }
            }
        }
    }

    let cleaned = clean_lyrics_title(&title);
    let primary_artist = primary_artist_name(&artist);

    if chosen
        .as_ref()
        .and_then(|c| c.synced_lyrics.as_deref())
        .is_none_or(|s| s.trim().is_empty())
    {
        let mut list = if artist.is_empty() {
            search_lrclib(&client, &[("track_name", &cleaned)]).await
        } else {
            search_lrclib(
                &client,
                &[("track_name", &cleaned), ("artist_name", &artist)],
            )
            .await
        };
        if list.is_empty() && !primary_artist.is_empty() && primary_artist != artist {
            list = search_lrclib(
                &client,
                &[("track_name", &cleaned), ("artist_name", &primary_artist)],
            )
            .await;
        }
        if list.is_empty() {
            let q = if primary_artist.is_empty() {
                cleaned.clone()
            } else {
                format!("{cleaned} {primary_artist}")
            };
            let title_lower = cleaned.to_lowercase();
            let artist_lower = primary_artist.to_lowercase();
            let raw_list = search_lrclib(&client, &[("q", &q)]).await;
            list = raw_list
                .into_iter()
                .filter(|item| {
                    let title_ok = item.track_name.as_deref().is_some_and(|t| {
                        let tl = t.to_lowercase();
                        tl.contains(&title_lower) || title_lower.contains(&tl)
                    });
                    let artist_ok = artist_lower.is_empty()
                        || item.artist_name.as_deref().is_some_and(|a| {
                            let al = a.to_lowercase();
                            al.contains(&artist_lower) || artist_lower.contains(&al)
                        });
                    let dur_ok =
                        !has_duration || item.duration.is_some_and(|d| (d - duration).abs() <= 8.0);
                    title_ok && artist_ok && dur_ok
                })
                .collect();
        }
        if let Some(candidate) = pick_best_lrclib_entry(list, duration) {
            if candidate
                .synced_lyrics
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty())
                || chosen.is_none()
            {
                chosen = Some(candidate);
            }
        }
    }

    let result = match chosen {
        Some(entry) => {
            let instrumental = entry.instrumental.unwrap_or(false);
            let synced = entry.synced_lyrics.unwrap_or_default().trim().to_string();
            let plain = entry.plain_lyrics.unwrap_or_default().trim().to_string();
            let status = if !synced.is_empty() {
                "synced"
            } else if !plain.is_empty() {
                "plain"
            } else if instrumental {
                "instrumental"
            } else {
                "not_found"
            };
            AudioLyrics {
                track_key,
                synced,
                plain,
                instrumental,
                status: status.into(),
            }
        }
        None => AudioLyrics {
            track_key,
            synced: String::new(),
            plain: String::new(),
            instrumental: false,
            status: "not_found".into(),
        },
    };

    if result.status != "not_found" || has_duration {
        *audio_state()
            .lyrics_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(result.clone());
    }
    Ok(result)
}

#[tauri::command]
pub async fn seek_audio_media(seconds: f64) -> Result<(), String> {
    if !seconds.is_finite() || seconds < 0.0 {
        return Err("Invalid playback position".into());
    }
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(move || smtc::send_control(MediaControlAction::Seek(seconds)))
            .await
            .map_err(|e| format!("Media control failed: {e}"))?
    }
    #[cfg(not(windows))]
    {
        Err("This player does not support seeking".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn format_media_source_normalizes_known_players() {
        assert_eq!(
            format_media_source("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"),
            "Spotify"
        );
        assert_eq!(format_media_source("MSEdge.exe!App"), "Microsoft Edge");
        assert_eq!(format_media_source("Chrome!profile"), "Google Chrome");
        assert_eq!(format_media_source("firefox.exe"), "Firefox");
        assert_eq!(format_media_source("vlc.exe"), "VLC");
        assert_eq!(format_media_source("MusicBee.EXE!main"), "MusicBee");
        assert_eq!(
            clean_lyrics_title("Moving On (feat. Someone) - Remastered 2024"),
            "Moving On"
        );
    }

    #[test]
    fn sanitize_image_mime_allows_only_safe_image_types() {
        assert_eq!(sanitize_image_mime("image/png"), "image/png");
        assert_eq!(sanitize_image_mime("IMAGE/SVG+XML"), "image/svg+xml");
        assert_eq!(sanitize_image_mime("image/png;charset=utf-8"), "image/jpeg");
        assert_eq!(sanitize_image_mime("text/html"), "image/jpeg");
    }

    #[test]
    fn retries_late_album_art_and_suppresses_acknowledged_payload() {
        let mut cache = ArtworkCache::default();
        let now = Instant::now();
        assert_eq!(cache.poll("a", "", now, String::new), (None, String::new()));
        assert_eq!(cache.poll("a", "", now, || panic!()).0, None);
        let later = now + std::time::Duration::from_secs(5);
        assert_eq!(
            cache.poll("a", "", later, || "cover".into()),
            (Some("a".into()), "cover".into())
        );
        assert!(cache.poll("a", "a", later, || panic!()).1.is_empty());
        assert_eq!(cache.poll("b", "a", later, String::new).0, None);
    }

    #[test]
    fn large_bitmap_with_generic_mime_is_returned_as_small_png() {
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::RgbImage::new(800, 800)
            .write_to(&mut bytes, image::ImageFormat::Bmp)
            .unwrap();
        assert!(bytes.get_ref().len() > 1024 * 1024);
        let url = artwork_data_url(bytes.get_ref(), "application/octet-stream").unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
        assert!(url.len() < 1024 * 1024);
    }

    #[test]
    fn compute_timeline_advances_playing_and_clamps() {
        let start = 10_000_000_i64 * 100;
        let end = start + 10_000_000 * 200;
        let pos = start + 10_000_000 * 50;
        let updated = 10_000_000_i64 * 10;
        let now = updated + 10_000_000 * 5;
        let (p, d, seekable) = compute_timeline(start, end, pos, updated, now, 1.0, true, true);
        assert!((p - 55.0).abs() < 1e-6);
        assert!((d - 200.0).abs() < 1e-6);
        assert!(seekable);

        let (p_paused, _, _) = compute_timeline(start, end, pos, updated, now, 1.0, false, true);
        assert!((p_paused - 50.0).abs() < 1e-6);

        let (p_clamped, _, _) = compute_timeline(
            start,
            end,
            pos,
            updated,
            now + 10_000_000 * 500,
            1.0,
            true,
            false,
        );
        assert!((p_clamped - 200.0).abs() < 1e-6);
        #[cfg(windows)]
        assert_eq!(FILETIME_UNIX_EPOCH_TICKS, 116_444_736_000_000_000);
    }

    #[test]
    fn worker_stays_alive_while_active_and_exits_after_idle_timeout() {
        let (tx, rx) = mpsc::channel::<u32>();
        let (finished, result) = mpsc::channel();
        for i in 0..3 {
            tx.send(i).unwrap();
        }
        let handle = std::thread::spawn(move || {
            let mut received = Vec::new();
            run_idle_worker(&rx, Duration::from_millis(80), |i| {
                received.push(i);
                std::thread::sleep(Duration::from_millis(35));
            });
            finished.send(received).unwrap();
        });
        // Keep the sender open so only the idle timeout ends the worker.
        assert_eq!(result.recv_timeout(Duration::from_secs(5)).unwrap(), vec![0, 1, 2]);
        handle.join().unwrap();
    }

    #[test]
    fn lrclib_entry_handles_null_instrumental_and_picks_primary_artist_and_duration_match() {
        let parsed: LrcLibEntry = serde_json::from_str(
            r#"{"trackName":"Serpentskirt","artistName":"Cocteau Twins","plainLyrics":"Line 1\nLine 2","instrumental":null,"duration":237.0}"#,
        )
        .expect("nullable instrumental should deserialize");
        assert_eq!(parsed.instrumental, None);
        assert!(entry_has_usable_content(&parsed));

        assert_eq!(
            primary_artist_name("Cocteau Twins, Harold Budd"),
            "Cocteau Twins"
        );
        assert_eq!(
            primary_artist_name("Artist A & Artist B (feat. C)"),
            "Artist A"
        );

        let wrong_dur = LrcLibEntry {
            track_name: Some("Song".into()),
            artist_name: Some("Band".into()),
            synced_lyrics: Some("[00:10.00]Wrong".into()),
            plain_lyrics: None,
            instrumental: Some(false),
            duration: Some(120.0),
        };
        let exact_dur = LrcLibEntry {
            track_name: Some("Song".into()),
            artist_name: Some("Band".into()),
            synced_lyrics: Some("[00:10.00]Right".into()),
            plain_lyrics: None,
            instrumental: Some(false),
            duration: Some(238.0),
        };
        let picked = pick_best_lrclib_entry(vec![wrong_dur, exact_dur], 237.0).unwrap();
        assert_eq!(picked.synced_lyrics.as_deref(), Some("[00:10.00]Right"));
    }
}
