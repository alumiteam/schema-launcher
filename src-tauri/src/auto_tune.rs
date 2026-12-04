use crate::catalog::get_project_versions;
use crate::downloads::{
    download_verified_file, is_cancelled, DownloadSpec, InstallJobs, MAX_GENERIC_DOWNLOAD_BYTES,
};
use crate::error::coded_error;
use crate::instance_content::{
    list_instance_content, resolve_content_directory, valid_instance_content_name,
    InstanceContentItem,
};
use crate::java::{java_version_executable, read_install_runtime_metadata, resolve_loader_java_runtime};
use crate::launch::{recommended_auto_tune_memory, system_memory_mb};
use crate::minecraft::CatalogLock;
use crate::network::build_download_http_client;
use crate::paths::{atomic_save_file, config_dir, contained_path};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::task::JoinSet;

const HARDWARE_BENCHMARK_CACHE_VERSION: i32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareGPUAdapter {
    pub id: String,
    pub name: String,
    pub kind: String,
    #[serde(rename = "dedicatedMemoryMB", alias = "dedicatedMemoryMb")]
    pub dedicated_memory_mb: i32,
    #[serde(rename = "sharedMemoryMB", alias = "sharedMemoryMb")]
    pub shared_memory_mb: i32,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareBenchmark {
    pub id: String,
    pub measured_at: String,
    pub cpu_name: String,
    pub cpu_threads: usize,
    #[serde(rename = "totalMemoryMB", alias = "totalMemoryMb")]
    pub total_memory_mb: i32,
    #[serde(rename = "availableMemoryMB", alias = "availableMemoryMb")]
    pub available_memory_mb: i32,
    pub gpu_name: String,
    #[serde(rename = "gpuMemoryMB", alias = "gpuMemoryMb")]
    pub gpu_memory_mb: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpu_adapters: Option<Vec<HardwareGPUAdapter>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpu_renderer_name: Option<String>,
    pub cpu_score: f64,
    pub memory_bandwidth_m_bps: f64,
    pub gpu_frame_ms: f64,
    pub gpu_status: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareBenchmarkRequest {
    pub gpu_name: String,
    pub gpu_frame_ms: f64,
    pub gpu_status: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTuneRequest {
    pub instance_id: String,
    pub game_directory: String,
    pub java_path: String,
    #[serde(default, rename = "preferredGC", alias = "preferredGc")]
    pub preferred_gc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTuneMod {
    pub project_id: String,
    pub name: String,
    pub status: String,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTuneProfile {
    pub benchmark: HardwareBenchmark,
    pub java_path: String,
    pub java_major: i32,
    pub required_java_major: i32,
    #[serde(rename = "memoryMB", alias = "memoryMb")]
    pub memory_mb: i32,
    pub java_args: Vec<String>,
    pub collector: String,
    pub tier: String,
    pub mods: Vec<AutoTuneMod>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTuneInstallResult {
    pub installed: Vec<String>,
    pub skipped: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HardwareBenchmarkCache {
    pub version: i32,
    pub hardware_id: String,
    pub benchmark: HardwareBenchmark,
}

struct AutoTuneHardware {
    cpu_name: String,
    total_mb: i32,
    available_mb: i32,
    gpu_name: String,
    gpu_memory_mb: i32,
    gpu_adapters: Vec<HardwareGPUAdapter>,
}

fn bounded_autotune_text(text: &str) -> String {
    let clean: String = text.chars().filter(|c| !c.is_control() || *c == '\n').collect();
    let trimmed = clean.trim();
    if trimmed.chars().count() > 256 {
        trimmed.chars().take(256).collect()
    } else {
        trimmed.to_string()
    }
}

#[cfg(windows)]
fn inspect_autotune_windows_gpus() -> (Vec<HardwareGPUAdapter>, Vec<String>) {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};

    let mut adapters = Vec::new();
    let mut warnings = Vec::new();

    unsafe {
        if let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() {
            let mut index = 0u32;
            while let Ok(adapter) = factory.EnumAdapters1(index) {
                index += 1;
                if let Ok(desc) = adapter.GetDesc1() {
                    let name = String::from_utf16_lossy(&desc.Description);
                    let clean_name = name.trim_matches('\0').trim().to_string();
                    let lower = clean_name.to_lowercase();

                    let is_software = (desc.Flags & 2) != 0
                        || lower.contains("basic render")
                        || lower.contains("software adapter")
                        || lower.contains("swiftshader");

                    if is_software || clean_name.is_empty() {
                        continue;
                    }

                    let dedicated_mb = (desc.DedicatedVideoMemory / (1024 * 1024)) as i32;
                    let shared_mb = (desc.SharedSystemMemory / (1024 * 1024)) as i32;

                    let kind = if lower.contains("nvidia")
                        || desc.VendorId == 0x10DE
                        || (lower.contains("radeon")
                            && (lower.contains("rx")
                                || lower.contains("pro")
                                || lower.contains("vii")
                                || lower.contains("r9")
                                || lower.contains("r7")
                                || lower.contains("firepro")
                                || dedicated_mb >= 1024))
                    {
                        "discrete"
                    } else if lower.contains("intel") || desc.VendorId == 0x8086 {
                        if lower.contains("arc")
                            && !lower.contains("-core")
                            && (dedicated_mb >= 1024 || shared_mb == 0)
                        {
                            "discrete"
                        } else {
                            "integrated"
                        }
                    } else if dedicated_mb >= 512 && shared_mb == 0 {
                        "discrete"
                    } else if dedicated_mb <= 512 && shared_mb > 0 {
                        "integrated"
                    } else {
                        "unknown"
                    };

                    let id = format!("dxgi:{:08x}:{:08x}", desc.AdapterLuid.HighPart, desc.AdapterLuid.LowPart);
                    adapters.push(HardwareGPUAdapter {
                        id,
                        name: clean_name,
                        kind: kind.to_string(),
                        dedicated_memory_mb: dedicated_mb,
                        shared_memory_mb: shared_mb,
                        source: "dxgi".to_string(),
                    });
                }
            }
        } else {
            warnings.push("DXGI inspection unavailable".to_string());
        }
    }

    adapters.sort_by(|a, b| {
        let rank = |k: &str| match k {
            "discrete" => 2,
            "unknown" => 1,
            _ => 0,
        };
        let r_cmp = rank(&b.kind).cmp(&rank(&a.kind));
        if r_cmp == std::cmp::Ordering::Equal {
            b.dedicated_memory_mb.cmp(&a.dedicated_memory_mb)
        } else {
            r_cmp
        }
    });

    (adapters, warnings)
}

#[cfg(not(windows))]
fn inspect_autotune_windows_gpus() -> (Vec<HardwareGPUAdapter>, Vec<String>) {
    (Vec::new(), Vec::new())
}

#[cfg(any(target_os = "linux", test))]
fn parse_linux_cpu_name(text: &str) -> Option<String> {
    for prefix in ["model name", "Model", "Hardware", "Processor"] {
        for line in text.lines() {
            let Some((key, value)) = line.split_once(':') else {
                continue;
            };
            if key.trim() == prefix {
                let clean = bounded_autotune_text(value.trim());
                if !clean.is_empty() {
                    return Some(clean);
                }
            }
        }
    }
    None
}

#[cfg(not(windows))]
fn inspect_unix_cpu_name() -> Option<String> {
    #[cfg(target_os = "linux")]
    if let Ok(text) = std::fs::read_to_string("/proc/cpuinfo") {
        if let Some(name) = parse_linux_cpu_name(&text) {
            return Some(name);
        }
    }
    #[cfg(target_os = "macos")]
    for key in ["machdep.cpu.brand_string", "hw.model"] {
        if let Ok(out) = std::process::Command::new("sysctl").args(["-n", key]).output() {
            if out.status.success() {
                let clean = bounded_autotune_text(String::from_utf8_lossy(&out.stdout).trim());
                if !clean.is_empty() {
                    return Some(clean);
                }
            }
        }
    }
    None
}

fn inspect_autotune_hardware() -> (AutoTuneHardware, Vec<String>) {
    let mut warnings = Vec::new();
    let mut cpu_name = "Host CPU".to_string();
    let (total_mb, available_mb) = crate::launch::system_memory_mb();
    if total_mb <= 0 {
        warnings.push("System memory could not be inspected; a conservative 2 GB heap is recommended.".to_string());
    }

    #[cfg(not(windows))]
    {
        if let Some(detected_cpu) = inspect_unix_cpu_name() {
            cpu_name = detected_cpu;
        }
    }

    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY_LOCAL_MACHINE, KEY_QUERY_VALUE};
        use windows::core::w;

        unsafe {
            let mut hkey = windows::Win32::System::Registry::HKEY::default();
            if RegOpenKeyExW(
                HKEY_LOCAL_MACHINE,
                w!(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0"),
                Some(0),
                KEY_QUERY_VALUE,
                &mut hkey,
            )
            .is_ok()
            {
                let mut buf = [0u16; 256];
                let mut size = (buf.len() * 2) as u32;
                if RegQueryValueExW(
                    hkey,
                    w!("ProcessorNameString"),
                    None,
                    None,
                    Some(buf.as_mut_ptr() as *mut u8),
                    Some(&mut size),
                )
                .is_ok()
                {
                    let raw = String::from_utf16_lossy(&buf);
                    let clean = raw.trim_matches('\0').trim();
                    if !clean.is_empty() {
                        cpu_name = bounded_autotune_text(clean);
                    }
                }
                let _ = RegCloseKey(hkey);
            }

        }
    }

    let (adapters, gpu_warnings) = inspect_autotune_windows_gpus();
    warnings.extend(gpu_warnings);

    let (gpu_name, gpu_memory_mb) = if let Some(first) = adapters.first() {
        (first.name.clone(), first.dedicated_memory_mb)
    } else {
        ("Unknown GPU".to_string(), 0)
    };

    (
        AutoTuneHardware {
            cpu_name,
            total_mb,
            available_mb,
            gpu_name,
            gpu_memory_mb,
            gpu_adapters: adapters,
        },
        warnings,
    )
}

fn autotune_gpu_hardware_key(adapters: &[HardwareGPUAdapter]) -> String {
    let mut keys: Vec<String> = adapters
        .iter()
        .map(|a| format!("{}:{}:{}:{}", a.name, a.kind, a.dedicated_memory_mb, a.shared_memory_mb))
        .collect();
    keys.sort();
    keys.join("|")
}

fn hardware_id(hw: &AutoTuneHardware) -> String {
    let raw = format!(
        "{}|{}|{}|{}|{}|{}|{}|{}",
        std::env::consts::OS,
        std::env::consts::ARCH,
        hw.cpu_name,
        num_cpus(),
        hw.total_mb,
        hw.gpu_name,
        hw.gpu_memory_mb,
        autotune_gpu_hardware_key(&hw.gpu_adapters)
    );
    hex::encode(Sha256::digest(raw.as_bytes()))
}

fn num_cpus() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
}

static BENCHMARK_SINK: AtomicU64 = AtomicU64::new(0);

fn hardware_snapshot(hw: &AutoTuneHardware, warnings: Vec<String>) -> HardwareBenchmark {
    HardwareBenchmark {
        id: hardware_id(hw),
        measured_at: String::new(),
        cpu_name: hw.cpu_name.clone(),
        cpu_threads: num_cpus(),
        total_memory_mb: hw.total_mb,
        available_memory_mb: hw.available_mb,
        gpu_name: hw.gpu_name.clone(),
        gpu_memory_mb: hw.gpu_memory_mb,
        gpu_adapters: Some(hw.gpu_adapters.clone()),
        gpu_renderer_name: None,
        cpu_score: 0.0,
        memory_bandwidth_m_bps: 0.0,
        gpu_frame_ms: 0.0,
        gpu_status: "inspection-only".into(),
        warnings,
    }
}

fn run_hardware_benchmark_sync(
    hw: &AutoTuneHardware,
    warnings: Vec<String>,
    sample: HardwareBenchmarkRequest,
) -> HardwareBenchmark {
    let mut benchmark = hardware_snapshot(hw, warnings);
    let num_workers = benchmark.cpu_threads.min(8);

    let deadline = Instant::now() + Duration::from_millis(350);
    let start_cpu = Instant::now();
    let total_hashes = Arc::new(AtomicU64::new(0));

    std::thread::scope(|s| {
        for index in 0..num_workers {
            let total_ref = Arc::clone(&total_hashes);
            s.spawn(move || {
                let mut block = [index as u8; 64];
                let mut count = 0u64;
                while Instant::now() < deadline {
                    for _ in 0..256 {
                        let hash = Sha256::digest(&block);
                        block[..32].copy_from_slice(&hash);
                    }
                    count += 256;
                }
                total_ref.fetch_add(count, Ordering::Relaxed);
                BENCHMARK_SINK.fetch_add(block[0] as u64, Ordering::Relaxed);
            });
        }
    });

    let elapsed_us = start_cpu.elapsed().as_micros().max(1) as f64;
    let cpu_score = ((total_hashes.load(Ordering::Relaxed) as f64 / elapsed_us) * 10000.0).round() / 10.0;

    let buf_size = if hw.available_mb > 0 && hw.available_mb < 256 {
        1024 * 1024
    } else {
        16 * 1024 * 1024
    };

    let mut from = vec![0u8; buf_size];
    let mut to = vec![0u8; buf_size];
    for (i, b) in from.iter_mut().enumerate() {
        *b = (i % 256) as u8;
    }

    let start_mem = Instant::now();
    let mut copied_bytes: u64 = 0;
    while start_mem.elapsed() < Duration::from_millis(120) {
        to.copy_from_slice(&from);
        copied_bytes += buf_size as u64;
        std::mem::swap(&mut from, &mut to);
    }
    BENCHMARK_SINK.fetch_add(to[buf_size - 1] as u64, Ordering::Relaxed);
    let elapsed_sec = start_mem.elapsed().as_secs_f64().max(0.001);
    let memory_bandwidth_m_bps = ((copied_bytes as f64 / (1024.0 * 1024.0)) / elapsed_sec).round();

    benchmark.measured_at = Utc::now().to_rfc3339();
    benchmark.cpu_score = cpu_score;
    benchmark.memory_bandwidth_m_bps = memory_bandwidth_m_bps;
    benchmark.gpu_status = sample.gpu_status;
    if benchmark.gpu_status == "measured" {
        benchmark.gpu_frame_ms = ((sample.gpu_frame_ms * 1000.0).round() / 1000.0).max(0.001);
    } else {
        benchmark.warnings.push("GPU test unavailable; graphics settings were not inferred from an unmeasured score.".into());
    }
    if !sample.gpu_name.is_empty() {
        benchmark.gpu_renderer_name = Some(bounded_autotune_text(&sample.gpu_name));
    }
    benchmark
}

fn hardware_benchmark_path() -> Result<PathBuf, String> {
    let c_dir = config_dir().map_err(|e: String| {
        coded_error("autotune.cache", "could not locate config directory", Some(&e))
    })?;
    Ok(c_dir.join("hardware-benchmark.json"))
}

#[tauri::command]
pub async fn get_hardware_benchmark() -> Result<HardwareBenchmark, String> {
    let (hw, warnings) = inspect_autotune_hardware();
    let path = hardware_benchmark_path()?;

    if path.is_file() {
        if let Ok(data) = std::fs::read(&path) {
            if let Ok(cache) = serde_json::from_slice::<HardwareBenchmarkCache>(&data) {
                if cache.version == HARDWARE_BENCHMARK_CACHE_VERSION
                    && cache.hardware_id == hardware_id(&hw)
                {
                    let mut b = cache.benchmark;
                    b.available_memory_mb = hw.available_mb;
                    b.warnings.extend(warnings);
                    return Ok(b);
                }
            }
        }
    }

    Ok(hardware_snapshot(&hw, warnings))
}

#[tauri::command]
pub async fn run_hardware_benchmark(
    request: HardwareBenchmarkRequest,
) -> Result<HardwareBenchmark, String> {
    if !matches!(request.gpu_status.as_str(), "measured" | "unavailable" | "software")
        || (request.gpu_status == "measured"
            && !(0.0 < request.gpu_frame_ms && request.gpu_frame_ms.is_finite()))
    {
        return Err(coded_error(
            "autotune.gpuSample",
            "invalid GPU benchmark status",
            None,
        ));
    }

    let (hw, warnings) = inspect_autotune_hardware();
    let benchmark = tokio::task::spawn_blocking(move || {
        run_hardware_benchmark_sync(&hw, warnings, request)
    })
    .await
    .map_err(|e| coded_error("autotune.benchmark", "hardware benchmark failed", Some(&e)))?;

    let path = hardware_benchmark_path()?;
    let cache = HardwareBenchmarkCache {
        version: HARDWARE_BENCHMARK_CACHE_VERSION,
        hardware_id: benchmark.id.clone(),
        benchmark: benchmark.clone(),
    };
    if let Ok(serialized) = serde_json::to_vec_pretty(&cache) {
        let _ = atomic_save_file(&path, &serialized);
    }

    Ok(benchmark)
}

pub fn autotune_tier(bm: &HardwareBenchmark) -> &'static str {
    if bm.total_memory_mb < 8192 || bm.cpu_threads < 4 || bm.cpu_score < 500.0 {
        "compact"
    } else if bm.total_memory_mb >= 16384 && bm.cpu_threads >= 8 && bm.cpu_score >= 2000.0 {
        "performance"
    } else {
        "balanced"
    }
}

pub fn autotune_collector_flags(collector: &str, major: i32) -> Vec<String> {
    match collector {
        "zgc" if (21..=22).contains(&major) => vec![
            "-XX:+UseZGC".to_string(),
            "-XX:+ZGenerational".to_string(),
        ],
        "zgc" if major >= 17 => vec!["-XX:+UseZGC".to_string()],
        "shenandoah" if major >= 17 => vec!["-XX:+UseShenandoahGC".to_string()],
        "g1" if major >= 8 => vec![
            "-XX:+UseG1GC".to_string(),
            "-XX:+ParallelRefProcEnabled".to_string(),
            "-XX:MaxGCPauseMillis=50".to_string(),
        ],
        _ => Vec::new(),
    }
}

async fn probe_collector(java_path: &str, flags: &[String]) -> bool {
    let exe = java_version_executable(Path::new(java_path));
    let mut cmd = tokio::process::Command::new(exe);
    cmd.args(["-Xms16M", "-Xmx64M"]);
    cmd.args(flags);
    cmd.arg("-version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    match tokio::time::timeout(Duration::from_secs(4), cmd.status()).await {
        Ok(Ok(status)) => status.success(),
        _ => false,
    }
}

pub async fn resolve_collector_and_flags(
    preferred_gc: &str,
    java_path: &str,
    java_major: i32,
    cpu_threads: usize,
    total_memory_mb: i32,
    memory_mb: i32,
) -> Result<(String, Vec<String>, Vec<String>), String> {
    let mut warnings = Vec::new();
    let mut collector = preferred_gc.trim().to_ascii_lowercase();
    if collector.is_empty() || collector == "auto" {
        // Auto-select ZGC only on Java 21+ where Generational ZGC is available; G1 beats legacy ZGC on Java 17.
        collector = if java_major >= 21
            && cpu_threads >= 8
            && total_memory_mb >= 16384
            && memory_mb >= 6144
        {
            "zgc".to_string()
        } else {
            "g1".to_string()
        };
    }

    let mut flags = autotune_collector_flags(&collector, java_major);
    let mut supported = !flags.is_empty() && probe_collector(java_path, &flags).await;
    if !supported && collector == "zgc" && java_major >= 17 && flags.len() > 1 {
        let plain_zgc = vec!["-XX:+UseZGC".to_string()];
        if probe_collector(java_path, &plain_zgc).await {
            flags = plain_zgc;
            supported = true;
        }
    }

    if !supported {
        if collector != "g1" {
            warnings.push(
                "The selected Java build does not support the requested collector; G1 was selected."
                    .to_string(),
            );
        }
        collector = "g1".to_string();
        flags = autotune_collector_flags("g1", java_major);
        if flags.is_empty() || !probe_collector(java_path, &flags).await {
            flags = vec!["-XX:+UseG1GC".to_string()];
            if !probe_collector(java_path, &flags).await {
                return Err(coded_error(
                    "autotune.javaProbe",
                    "Java could not start with the proposed collector",
                    None,
                ));
            }
        }
    }

    Ok((collector, flags, warnings))
}

pub(crate) struct TunedJava {
    pub path: String,
    pub major: i32,
    pub memory_mb: i32,
    pub args: Vec<String>,
    pub collector: String,
    pub warnings: Vec<String>,
}

pub(crate) async fn tune_java(
    java_path: &str,
    required_major: i32,
    loader: &str,
    preferred_gc: &str,
) -> Result<TunedJava, String> {
    let preference = preferred_gc.trim().to_ascii_lowercase();
    if !matches!(preference.as_str(), "" | "auto" | "g1" | "zgc" | "shenandoah") {
        return Err(coded_error("autotune.collector", "unsupported garbage collector preference", None));
    }
    let required_major = required_major.max(8);
    let missing_java = || {
        coded_error(
            "autotune.javaMissing",
            &format!("install Java {required_major} to use this instance's automatic profile"),
            None,
        )
    };
    let java = tokio::time::timeout(
        Duration::from_secs(15),
        resolve_loader_java_runtime(java_path, required_major, loader),
    )
    .await
    .map_err(|_| missing_java())?
    .map_err(|err| if err.starts_with("[launch.javaVersion]") { err } else { missing_java() })?;

    let (total_mb, available_mb) = system_memory_mb();
    let memory_mb = recommended_auto_tune_memory(total_mb, available_mb);
    let (collector, flags, warnings) = resolve_collector_and_flags(
        &preference, &java.path, java.major, num_cpus(), total_mb, memory_mb,
    )
    .await?;
    let mut args = vec![format!("-Xms{}M", memory_mb.min(1024))];
    args.extend(flags);
    Ok(TunedJava { path: java.path, major: java.major, memory_mb, args, collector, warnings })
}

fn normalize_mod_token(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn local_mod_matches(local_mods: &[InstanceContentItem], target_id: &str) -> bool {
    let target = normalize_mod_token(target_id);
    if target.is_empty() {
        return false;
    }
    local_mods.iter().any(|m| {
        let mod_id = normalize_mod_token(&m.mod_id);
        let file = normalize_mod_token(&m.file_name);
        mod_id == target || file.starts_with(&target)
    })
}

fn mod_conflict_reason(
    project_id: &str,
    local_mods: &[InstanceContentItem],
) -> Option<&'static str> {
    if matches!(project_id, "sodium" | "embeddium")
        && (local_mod_matches(local_mods, "optifine")
            || local_mod_matches(local_mods, "optifabric"))
    {
        return Some("Conflicts with OptiFine already installed in this instance.");
    }
    if project_id == "embeddium" && local_mod_matches(local_mods, "rubidium") {
        return Some("Conflicts with Rubidium already installed in this instance.");
    }
    if project_id == "sodium"
        && (local_mod_matches(local_mods, "embeddium")
            || local_mod_matches(local_mods, "rubidium"))
    {
        return Some("Conflicts with Embeddium/Rubidium already installed in this instance.");
    }
    if project_id == "embeddium" && local_mod_matches(local_mods, "sodium") {
        return Some("Conflicts with Sodium already installed in this instance.");
    }
    None
}

fn loader_mod_candidates(
    loader: &str,
    local_mods: &[InstanceContentItem],
) -> Vec<(&'static str, &'static str, &'static str)> {
    match loader {
        "fabric" | "quilt" => vec![
            ("sodium", "Sodium", "Reduces rendering overhead."),
            (
                "lithium",
                "Lithium",
                "Reduces game logic and integrated server overhead.",
            ),
            (
                "ferrite-core",
                "FerriteCore",
                "Reduces memory used by Minecraft data structures.",
            ),
        ],
        "forge" => vec![
            ("embeddium", "Embeddium", "Rendering optimization for Forge."),
            (
                "ferrite-core",
                "FerriteCore",
                "Reduces memory used by Minecraft data structures.",
            ),
        ],
        "neoforge" => {
            let renderer = if local_mod_matches(local_mods, "embeddium")
                && !local_mod_matches(local_mods, "sodium")
            {
                ("embeddium", "Embeddium", "Rendering optimization for NeoForge.")
            } else {
                ("sodium", "Sodium", "Reduces rendering overhead.")
            };
            vec![
                renderer,
                (
                    "lithium",
                    "Lithium",
                    "Reduces game logic and integrated server overhead.",
                ),
                (
                    "ferrite-core",
                    "FerriteCore",
                    "Reduces memory used by Minecraft data structures.",
                ),
            ]
        }
        _ => Vec::new(),
    }
}

struct PlannedAutoTuneMod {
    entry: AutoTuneMod,
    file: Option<crate::catalog::CatalogProjectFile>,
}

async fn resolve_mod_candidates(
    game_version: &str,
    loader: &str,
    local_mods: &[InstanceContentItem],
) -> Vec<PlannedAutoTuneMod> {
    let lower_loader = loader.to_lowercase();
    let candidates = loader_mod_candidates(&lower_loader, local_mods);
    if candidates.is_empty() {
        return Vec::new();
    }

    let mut planned: Vec<Option<PlannedAutoTuneMod>> = (0..candidates.len()).map(|_| None).collect();
    let mut queries = JoinSet::new();

    for (idx, (p_id, p_name, reason)) in candidates.iter().enumerate() {
        if local_mod_matches(local_mods, p_id) {
            planned[idx] = Some(PlannedAutoTuneMod {
                entry: AutoTuneMod {
                    project_id: (*p_id).to_string(),
                    name: (*p_name).to_string(),
                    status: "installed".to_string(),
                    reason: "An existing local copy will be preserved.".to_string(),
                    version_id: None,
                },
                file: None,
            });
            continue;
        }
        if let Some(conflict) = mod_conflict_reason(p_id, local_mods) {
            planned[idx] = Some(PlannedAutoTuneMod {
                entry: AutoTuneMod {
                    project_id: (*p_id).to_string(),
                    name: (*p_name).to_string(),
                    status: "blocked".to_string(),
                    reason: conflict.to_string(),
                    version_id: None,
                },
                file: None,
            });
            continue;
        }

        let pid = (*p_id).to_string();
        let pname = (*p_name).to_string();
        let default_reason = (*reason).to_string();
        let gv = game_version.to_string();
        let ld = loader.to_string();
        let is_neoforge_sodium = lower_loader == "neoforge" && *p_id == "sodium";

        queries.spawn(async move {
            let mut active_id = pid;
            let mut active_name = pname;
            let mut res =
                get_project_versions("modrinth".to_string(), active_id.clone(), gv.clone(), ld.clone())
                    .await;

            // Older NeoForge releases (e.g. 1.20.x) use Embeddium instead of official Sodium.
            if is_neoforge_sodium && matches!(&res, Ok(v) if v.is_empty()) {
                if let Ok(embed_versions) = get_project_versions(
                    "modrinth".to_string(),
                    "embeddium".to_string(),
                    gv,
                    ld,
                )
                .await
                {
                    if !embed_versions.is_empty() {
                        active_id = "embeddium".to_string();
                        active_name = "Embeddium".to_string();
                        res = Ok(embed_versions);
                    }
                }
            }

            let built = match res {
                Ok(versions) => {
                    let matched = versions.into_iter().find_map(|version| {
                        let version_id = version.id;
                        let file = version
                            .files
                            .into_iter()
                            .fold(None, |acc: Option<crate::catalog::CatalogProjectFile>, f| {
                                if f.primary {
                                    Some(f)
                                } else {
                                    acc.or(Some(f))
                                }
                            })
                            .filter(|f| valid_instance_content_name(&f.name))?;
                        Some((version_id, file))
                    });
                    if let Some((version_id, file)) = matched {
                        PlannedAutoTuneMod {
                            entry: AutoTuneMod {
                                project_id: active_id,
                                name: active_name,
                                status: "recommended".to_string(),
                                reason: default_reason,
                                version_id: Some(version_id),
                            },
                            file: Some(file),
                        }
                    } else {
                        PlannedAutoTuneMod {
                            entry: AutoTuneMod {
                                project_id: active_id,
                                name: active_name,
                                status: "unsupported".to_string(),
                                reason: "No compatible Modrinth release for this Minecraft version and loader.".to_string(),
                                version_id: None,
                            },
                            file: None,
                        }
                    }
                }
                Err(_) => PlannedAutoTuneMod {
                    entry: AutoTuneMod {
                        project_id: active_id,
                        name: active_name,
                        status: "unavailable".to_string(),
                        reason: "Could not check Modrinth right now.".to_string(),
                        version_id: None,
                    },
                    file: None,
                },
            };
            (idx, built)
        });
    }

    while let Some(joined) = queries.join_next().await {
        if let Ok((idx, item)) = joined {
            planned[idx] = Some(item);
        }
    }

    planned.into_iter().flatten().collect()
}

fn installed_instance(request: &AutoTuneRequest) -> Result<crate::java::InstalledInstance, String> {
    read_install_runtime_metadata(&request.instance_id, &request.game_directory)?
        .map(|record| record.instance)
        .ok_or_else(|| {
        coded_error(
            "install.notInstalled",
            "install Minecraft before generating its tuning profile",
            None,
        )
    })
}

async fn plan_mods(
    request: &AutoTuneRequest,
    instance: &crate::java::InstalledInstance,
) -> Result<Vec<PlannedAutoTuneMod>, String> {
    if loader_mod_candidates(&instance.loader.to_ascii_lowercase(), &[]).is_empty() {
        return Ok(Vec::new());
    }
    let local_mods = list_instance_content(
        request.instance_id.clone(),
        request.game_directory.clone(),
        "mods".to_string(),
    )
    .await?;
    Ok(resolve_mod_candidates(
        &instance.version,
        &instance.loader,
        &local_mods,
    )
    .await)
}

#[tauri::command]
pub async fn get_auto_tune_profile(
    request: AutoTuneRequest,
) -> Result<AutoTuneProfile, String> {
    let instance = installed_instance(&request)?;
    let required_java_major = instance.java_major.max(8);
    let benchmark = get_hardware_benchmark().await?;
    let tuned = tune_java(&request.java_path, required_java_major, &instance.loader, &request.preferred_gc).await?;
    let mods = plan_mods(&request, &instance).await?.into_iter().map(|item| item.entry).collect();
    Ok(AutoTuneProfile {
        tier: autotune_tier(&benchmark).to_string(),
        benchmark,
        java_path: tuned.path,
        java_major: tuned.major,
        required_java_major,
        memory_mb: tuned.memory_mb,
        java_args: tuned.args,
        collector: tuned.collector,
        mods,
        warnings: tuned.warnings,
    })
}

struct AutoTuneJobGuard {
    jobs: Arc<InstallJobs>,
    instance_id: String,
}

impl Drop for AutoTuneJobGuard {
    fn drop(&mut self) {
        self.jobs.finish(&self.instance_id);
    }
}

#[tauri::command]
pub async fn install_auto_tune_mods(
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    request: AutoTuneRequest,
) -> Result<AutoTuneInstallResult, String> {
    let _lock = catalog_lock.0.lock().await;
    let cancel_rx = install_jobs.register(
        &request.instance_id,
        "catalog.busy",
        "this instance is already downloading",
    )?;
    let _job_guard = AutoTuneJobGuard {
        jobs: Arc::clone(install_jobs.inner()),
        instance_id: request.instance_id.clone(),
    };

    let instance = installed_instance(&request)?;
    let planned = plan_mods(&request, &instance).await?;
    let mut installed = Vec::new();
    let mut skipped = Vec::new();
    let mut warnings = Vec::new();

    let (_, mods_dir) = resolve_content_directory(&request.instance_id, &request.game_directory, "mods")?;
    let client = build_download_http_client(Duration::from_secs(15));

    for item in planned {
        if is_cancelled(&cancel_rx) {
            return Err(coded_error(
                "download.cancelled",
                "performance mod installation cancelled",
                None,
            ));
        }
        let m = item.entry;
        if m.status != "recommended" {
            if m.status == "unavailable" {
                warnings.push(format!("{}: could not fetch version from catalog", m.name));
            }
            skipped.push(m.name);
            continue;
        }

        let Some(file) = item.file else {
            warnings.push(format!("{}: no matching version found", m.name));
            skipped.push(m.name);
            continue;
        };

        if let Ok(dest) = contained_path(&mods_dir, &file.name) {
            let spec = DownloadSpec {
                url: file.url.clone(),
                sha1: file.sha1.clone(),
                size: file.size,
                ..Default::default()
            };
            match download_verified_file(
                &client,
                &spec,
                "",
                &dest,
                MAX_GENERIC_DOWNLOAD_BYTES,
                &cancel_rx,
                None,
                None,
            )
            .await
            {
                Ok(_) => {
                    installed.push(file.name);
                    continue;
                }
                Err(err) if err.starts_with("[download.cancelled]") || is_cancelled(&cancel_rx) => {
                    return Err(err);
                }
                Err(_) => {}
            }
        }
        warnings.push(format!("{}: download failed", m.name));
        skipped.push(m.name);
    }

    Ok(AutoTuneInstallResult {
        installed,
        skipped,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mod_item(file_name: &str, mod_id: &str) -> InstanceContentItem {
        InstanceContentItem {
            file_name: file_name.to_string(),
            display_name: mod_id.to_string(),
            version: "1.0.0".to_string(),
            size: 1024,
            enabled: true,
            modified_at: String::new(),
            directory: false,
            icon_data_url: String::new(),
            description: String::new(),
            mod_id: mod_id.to_string(),
        }
    }

    #[test]
    fn legacy_cache_exposes_memory_in_the_ui_format() {
        use serde_json::{from_value, json, to_value};
        let benchmark = json!({
            "id": "old", "measuredAt": "", "cpuName": "CPU", "cpuThreads": 8,
            "totalMemoryMb": 16384, "availableMemoryMb": 8192,
            "gpuName": "GPU", "gpuMemoryMb": 4096, "gpuAdapters": [{
                "id": "1", "name": "GPU", "kind": "discrete", "source": "dxgi",
                "dedicatedMemoryMb": 4096, "sharedMemoryMb": 8192
            }], "cpuScore": 1.0, "memoryBandwidthMBps": 12000.0, "gpuFrameMs": 2.0,
            "gpuStatus": "measured", "warnings": []
        });
        let result = to_value(from_value::<HardwareBenchmark>(benchmark).unwrap()).unwrap();
        assert_eq!(result["totalMemoryMB"], 16384);
        assert_eq!(result["availableMemoryMB"], 8192);
        assert_eq!(result["gpuMemoryMB"], 4096);
        assert_eq!(result["gpuAdapters"][0]["dedicatedMemoryMB"], 4096);
        assert_eq!(result["gpuAdapters"][0]["sharedMemoryMB"], 8192);
        let request: AutoTuneRequest = from_value(json!({
            "instanceId": "test", "gameDirectory": "", "javaPath": "", "preferredGC": "zgc"
        })).unwrap();
        assert_eq!(request.preferred_gc, "zgc");
    }

    #[test]
    fn parses_linux_cpu_model_name() {
        let cpuinfo = "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD Ryzen 7 7800X3D 8-Core Processor\n";
        assert_eq!(
            parse_linux_cpu_name(cpuinfo).as_deref(),
            Some("AMD Ryzen 7 7800X3D 8-Core Processor")
        );
        let arm_info = "Hardware\t: Apple Silicon\n";
        assert_eq!(parse_linux_cpu_name(arm_info).as_deref(), Some("Apple Silicon"));
    }

    #[test]
    fn matches_normalized_mod_ids_and_detects_conflicts() {
        let fabric_mods = vec![
            mod_item("ferritecore-6.0.1-fabric.jar", "ferritecore"),
            mod_item("sodium-fabric-0.5.11.jar", "sodium"),
        ];
        assert!(local_mod_matches(&fabric_mods, "ferrite-core"));
        assert!(local_mod_matches(&fabric_mods, "sodium"));
        assert!(!local_mod_matches(&fabric_mods, "lithium"));

        let optifine_mods = vec![mod_item("OptiFine_1.20.1_HD_U_I6.jar", "")];
        assert!(mod_conflict_reason("sodium", &optifine_mods).is_some());
        assert!(mod_conflict_reason("embeddium", &optifine_mods).is_some());
        assert!(mod_conflict_reason("ferrite-core", &optifine_mods).is_none());

        let forge_rubidium = vec![mod_item("rubidium-mc1.20.1-0.7.1.jar", "rubidium")];
        assert!(mod_conflict_reason("embeddium", &forge_rubidium).is_some());

        let neoforge_candidates = loader_mod_candidates("neoforge", &[]);
        assert_eq!(neoforge_candidates.len(), 3);
        assert_eq!(neoforge_candidates[0].0, "sodium");
        let forge_candidates = loader_mod_candidates("forge", &[]);
        assert_eq!(forge_candidates.iter().map(|c| c.0).collect::<Vec<_>>(), vec!["embeddium", "ferrite-core"]);
    }

    #[test]
    fn computes_stable_memory_budget_and_gc_flags() {
        use crate::launch::recommended_auto_tune_memory;
        assert_eq!(recommended_auto_tune_memory(0, 0), 2048);
        assert_eq!(recommended_auto_tune_memory(8192, 6000), 4096);
        assert_eq!(recommended_auto_tune_memory(16384, 8000), 6144);
        assert_eq!(recommended_auto_tune_memory(16384, 5000), 3840);
        assert_eq!(recommended_auto_tune_memory(32768, 24000), 8192);
        assert!(autotune_collector_flags("zgc", 21).contains(&"-XX:+ZGenerational".to_string()));
        assert!(!autotune_collector_flags("zgc", 24).contains(&"-XX:+ZGenerational".to_string()));
        assert!(autotune_collector_flags("g1", 17).contains(&"-XX:+UseG1GC".to_string()));
    }
}
