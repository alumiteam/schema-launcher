use crate::auth::{resolve_account_for_launch, AuthRuntime};
use crate::credentials::AuthState;
use crate::dialogs::open_directory_in_shell;
use crate::downloads::{
    download_verified_file, is_cancelled, DownloadSpec, DownloadTask, InstallJobs,
    ProgressReporter,
};
use crate::error::coded_error;
use crate::instance_content::{valid_instance_content_name, MAX_INSTANCE_CONTENT_BYTES};
use crate::java::resolve_java_runtime;
use crate::network::{
    build_restricted_http_client, fetch_json_bytes_with_client, fetch_metadata_bytes_with_client,
    is_loopback_host, url_hostname,
    valid_download_url, NO_REDIRECT_HTTP_CLIENT,
};
use crate::paths::{
    abs_clean, config_dir, contained_path, create_unique_file, installation_root, TempDirGuard, TempGuard,
};
use crate::zip_safety::{java_runtime_entry_path, open_bounded_zip, zip_entry_is_supported_file};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{oneshot, watch};

pub const HORIZON_RELEASES_API: &str =
    "https://dl.playhorizon.dev/dist/releases.json";
/// Location used before Horizon moved its catalog to `/dist/`. Only consulted
/// when the current catalog cannot be read or lists no compatible build.
const HORIZON_LEGACY_RELEASES_API: &str =
    "https://dl.playhorizon.dev/releases.json";
pub const HORIZON_WEBSITE_URL: &str = "https://playhorizon.dev";
pub const HORIZON_DOWNLOAD_JOB: &str = "__schema_horizon_client__";
const HORIZON_MAX_API_BYTES: usize = 4 * 1024 * 1024;
const HORIZON_MAX_ARCHIVE_FILES: usize = 8192;
const HORIZON_MAX_EXTRACT_BYTES: u64 = 1024 * 1024 * 1024;
const HORIZON_MAX_FILE_BYTES: u64 = 512 * 1024 * 1024;
const HORIZON_MAX_LOG_LINES: usize = 300;
const HORIZON_MAX_WORLDS: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonWorldEntry {
    pub folder_name: String,
    pub name: String,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonInstalledBuild {
    pub id: String,
    pub label: String,
    pub mc_version: String,
    pub java_major: i64,
    pub prepared: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonReleaseAsset {
    pub name: String,
    pub size: i64,
    pub download_url: String,
    #[serde(skip)]
    sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonReleaseInfo {
    pub build_id: String,
    pub tag: String,
    pub title: String,
    pub nightly: bool,
    pub published_at: String,
    pub commit_sha: String,
    pub html_url: String,
    pub asset: HorizonReleaseAsset,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonStatus {
    pub game_dir: String,
    pub resources_dir: String,
    pub minecraft_dir: String,
    pub minecraft_has_version: bool,
    pub installed_builds: Vec<HorizonInstalledBuild>,
    pub worlds: Vec<HorizonWorldEntry>,
    pub running: bool,
    pub pid: Option<u32>,
    pub active_action: String,
    pub platform_asset_name: String,
    pub logs: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonLaunchRequest {
    pub build_id: String,
    pub game_dir: String,
    pub quick_play: String,
    pub fullscreen: bool,
    pub account_id: String,
    pub username: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonPrepareRequest {
    pub build_id: String,
    pub minecraft_dir: String,
    pub schema_mc_dir: String,
    pub account_id: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonPrepareProgress {
    pub message: String,
    pub fraction: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonLogEvent {
    pub line: String,
    pub stream: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonExitEvent {
    pub action: String,
    pub exit_code: i32,
    pub stopped_by_user: bool,
}

#[derive(Default)]
struct ProcessInner {
    running: bool,
    pid: Option<u32>,
    active_action: String,
    stop_tx: Option<watch::Sender<bool>>,
    logs: VecDeque<String>,
}

#[derive(Default)]
pub struct HorizonProcessState {
    inner: Mutex<ProcessInner>,
}

impl HorizonProcessState {
    fn push_log(&self, line: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            if guard.logs.len() >= HORIZON_MAX_LOG_LINES {
                guard.logs.pop_front();
            }
            guard.logs.push_back(line.to_string());
        }
    }
}

pub fn horizon_platform_asset_candidates() -> &'static [&'static str] {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        &["horizon-windows-x64.zip"]
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        &["horizon-windows-arm64.zip", "horizon-windows-x64.zip"]
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        &["horizon-macos-arm64.zip"]
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        &["horizon-macos-x64.zip"]
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        &["horizon-linux-x86_64.tar.gz"]
    }
    #[cfg(not(any(
        all(target_os = "windows", any(target_arch = "x86_64", target_arch = "aarch64")),
        all(target_os = "macos", any(target_arch = "aarch64", target_arch = "x86_64")),
        all(target_os = "linux", target_arch = "x86_64")
    )))]
    {
        &["horizon-linux-x86_64.tar.gz"]
    }
}

fn client_exe_name() -> &'static str {
    if cfg!(windows) {
        "horizon-client.exe"
    } else {
        "horizon-client"
    }
}

fn prepare_exe_name() -> &'static str {
    if cfg!(windows) {
        "horizon-prepare.exe"
    } else {
        "horizon-prepare"
    }
}

fn hide_console_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

pub fn validate_horizon_download_url(raw: &str) -> Result<(), String> {
    valid_download_url(raw)?;
    let parsed = reqwest::Url::parse(raw)
        .map_err(|e| coded_error("horizon.url", "invalid Horizon download URL", Some(&e)))?;
    let host = url_hostname(&parsed);
    if is_loopback_host(&host) {
        return Err(coded_error(
            "horizon.url",
            "loopback Horizon download URL is not permitted",
            None,
        ));
    }
    if host != "dl.playhorizon.dev" || parsed.port().is_some() {
        return Err(coded_error(
            "horizon.url",
            "Horizon downloads are restricted to dl.playhorizon.dev",
            None,
        ));
    }
    Ok(())
}

fn validate_mojang_server_url(raw: &str) -> Result<(), String> {
    valid_download_url(raw)?;
    let parsed = reqwest::Url::parse(raw)
        .map_err(|e| coded_error("horizon.url", "invalid Mojang server URL", Some(&e)))?;
    let host = url_hostname(&parsed);
    if is_loopback_host(&host) {
        return Err(coded_error(
            "horizon.url",
            "loopback Mojang URL is not permitted",
            None,
        ));
    }
    let allowed = host == "piston-data.mojang.com"
        || host == "launcher.mojang.com"
        || host == "launchermeta.mojang.com"
        || host.ends_with(".mojang.com");
    if !allowed {
        return Err(coded_error(
            "horizon.url",
            "server.jar downloads must originate from official Mojang hosts",
            None,
        ));
    }
    Ok(())
}

fn valid_build_id(id: &str) -> Result<&str, String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.len() > 80
        || trimmed == "."
        || trimmed == ".."
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        return Err(coded_error(
            "horizon.buildId",
            "invalid Horizon build identifier",
            None,
        ));
    }
    Ok(trimmed)
}

fn managed_horizon_root() -> Result<PathBuf, String> {
    let cfg = config_dir()?;
    let base = cfg.parent().unwrap_or(&cfg);
    Ok(base.join("horizon"))
}

fn resolve_game_dir(custom: &str) -> PathBuf {
    let trimmed = custom.trim();
    if !trimmed.is_empty() {
        return PathBuf::from(trimmed);
    }
    managed_horizon_root()
        .map(|root| root.join("game"))
        .unwrap_or_else(|_| PathBuf::from("horizon-game"))
}

fn find_build_root(version_dir: &Path) -> Option<PathBuf> {
    let has_files = |dir: &Path| {
        dir.join(client_exe_name()).is_file()
            && dir.join(prepare_exe_name()).is_file()
            && dir.join("research-lock.json").is_file()
    };
    if has_files(version_dir) {
        return Some(version_dir.to_path_buf());
    }
    let entries = fs::read_dir(version_dir).ok()?;
    for entry in entries.flatten().take(16) {
        let p = entry.path();
        if p.is_dir() && has_files(&p) {
            return Some(p);
        }
    }
    None
}

#[derive(Deserialize)]
struct ResearchLockFile {
    minecraft: Option<ResearchLockMinecraft>,
}

#[derive(Deserialize)]
struct ResearchLockMinecraft {
    version: Option<String>,
    java_major: Option<i64>,
}

fn read_build_lock_meta(build_root: &Path) -> (String, i64) {
    let fallback = ("26.3".to_string(), 25);
    let Ok(bytes) = fs::read(build_root.join("research-lock.json")) else {
        return fallback;
    };
    let Ok(parsed) = serde_json::from_slice::<ResearchLockFile>(&bytes) else {
        return fallback;
    };
    let Some(mc) = parsed.minecraft else {
        return fallback;
    };
    let version = mc
        .version
        .filter(|v| {
            !v.is_empty()
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
        })
        .unwrap_or(fallback.0);
    let java_major = mc.java_major.filter(|m| *m >= 8).unwrap_or(fallback.1);
    (version, java_major)
}

fn build_display_label(id: &str) -> String {
    if let Some(rest) = id.strip_prefix("nightly-") {
        if rest.len() > 11 {
            return format!("Nightly · {}", &rest[11..]);
        }
        if !rest.is_empty() {
            return format!("Nightly · {rest}");
        }
        return "Nightly".to_string();
    }
    id.to_string()
}

pub fn parse_nightly_build_id(tag: &str, title: &str, published_at: &str) -> String {
    if tag != "nightly" {
        return tag.to_string();
    }
    let after = title.strip_prefix("Nightly ").unwrap_or_default();
    let mut parts = after.split(" · ");
    let date = parts
        .next()
        .filter(|d| d.len() == 10 && d.bytes().all(|b| b.is_ascii_digit() || b == b'-'))
        .or_else(|| published_at.get(..10))
        .unwrap_or("latest");
    let commit = parts
        .next()
        .map(str::trim)
        .filter(|c| !c.is_empty() && c.chars().all(|ch| ch.is_ascii_hexdigit()));
    match commit {
        Some(sha) => format!("nightly-{date}-{sha}"),
        None => format!("nightly-{date}"),
    }
}

fn resolve_minecraft_dir(
    custom_mc_dir: &str,
    schema_mc_dir: &str,
    mc_version: &str,
) -> (PathBuf, bool) {
    let has_ver = |dir: &Path| {
        let ver_dir = dir.join("versions").join(mc_version);
        ver_dir.join(format!("{mc_version}.json")).is_file()
            && ver_dir.join(format!("{mc_version}.jar")).is_file()
    };

    let custom_trimmed = custom_mc_dir.trim();
    if !custom_trimmed.is_empty() {
        let p = PathBuf::from(custom_trimmed);
        return (p.clone(), has_ver(&p));
    }

    let schema_trimmed = schema_mc_dir.trim();
    if !schema_trimmed.is_empty() {
        let p = PathBuf::from(schema_trimmed);
        if has_ver(&p) {
            return (p, true);
        }
    }

    let official = official_minecraft_dir();
    let schema_default = installation_root("").ok();

    if let Some(ref mc_dir) = official {
        if has_ver(mc_dir) {
            return (mc_dir.clone(), true);
        }
    }
    if let Some(ref schema_dir) = schema_default {
        if has_ver(schema_dir) {
            return (schema_dir.clone(), true);
        }
    }
    if let Some(mc_dir) = official.filter(|d| d.exists()) {
        return (mc_dir, false);
    }
    if !schema_trimmed.is_empty() {
        let p = PathBuf::from(schema_trimmed);
        if p.exists() {
            return (p, false);
        }
    }
    if let Some(schema_dir) = schema_default {
        return (schema_dir, false);
    }
    (PathBuf::from(".minecraft"), false)
}

fn official_minecraft_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        dirs::data_dir().map(|d| d.join(".minecraft"))
    }
    #[cfg(target_os = "macos")]
    {
        dirs::data_dir().map(|d| d.join("minecraft"))
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        dirs::home_dir().map(|h| h.join(".minecraft"))
    }
}

async fn check_build_prepared(prepare_bin: &Path, build_root: &Path, resources_dir: &Path) -> bool {
    if !resources_dir.exists() {
        return false;
    }
    let mut cmd = Command::new(prepare_bin);
    hide_console_window(&mut cmd);
    cmd.kill_on_drop(true)
        .arg("--check")
        .arg("--root")
        .arg(build_root)
        .arg("--output")
        .arg(resources_dir)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    match tokio::time::timeout(Duration::from_secs(15), cmd.status()).await {
        Ok(Ok(status)) => status.success(),
        _ => false,
    }
}

pub fn scan_horizon_worlds(game_dir: &Path) -> Vec<HorizonWorldEntry> {
    let saves = game_dir.join("saves");
    let Ok(entries) = fs::read_dir(&saves) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten().take(HORIZON_MAX_WORLDS) {
        let path = entry.path();
        if !path.is_dir() || !path.join("level.dat").is_file() {
            continue;
        }
        let folder_name = entry.file_name().to_string_lossy().into_owned();
        let modified_at = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .map(|t| DateTime::<Utc>::from(t).to_rfc3339())
            .unwrap_or_default();
        out.push(HorizonWorldEntry {
            name: folder_name.clone(),
            folder_name,
            modified_at,
        });
    }
    out.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    out
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QuickPlayMode<'a> {
    None,
    World(&'a str),
    Server(&'a str),
}

pub fn classify_quick_play_target<'a>(raw: &'a str, game_dir: &Path) -> QuickPlayMode<'a> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return QuickPlayMode::None;
    }
    let is_safe_world_name = !trimmed.contains('/')
        && !trimmed.contains('\\')
        && trimmed != "."
        && trimmed != ".."
        && game_dir.join("saves").join(trimmed).join("level.dat").is_file();
    if is_safe_world_name {
        return QuickPlayMode::World(trimmed);
    }
    if trimmed.contains(':') || trimmed.contains('.') {
        return QuickPlayMode::Server(trimmed);
    }
    QuickPlayMode::World(trimmed)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_horizon_status(
    custom_game_dir: String,
    custom_mc_dir: String,
    schema_mc_dir: String,
    selected_build_id: String,
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
) -> Result<HorizonStatus, String> {
    let preferred_build = selected_build_id.clone();
    let (root, game_dir, candidate_builds, worlds) = tauri::async_runtime::spawn_blocking(move || {
        let root = managed_horizon_root()?;
        let versions_dir = root.join("versions");
        let game_dir = resolve_game_dir(&custom_game_dir);

        let mut candidate_builds = Vec::new();
        if let Ok(entries) = fs::read_dir(&versions_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let Some(build_root) = find_build_root(&path) else {
                    continue;
                };
                let id = entry.file_name().to_string_lossy().into_owned();
                let modified = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .unwrap_or(UNIX_EPOCH);
                let metadata = read_build_lock_meta(&build_root);
                candidate_builds.push((modified, id, build_root, metadata));
            }
        }
        candidate_builds.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
        if let Some(index) = candidate_builds.iter()
            .position(|(_, id, _, _)| id == &preferred_build)
            .filter(|index| *index >= 32)
        {
            let selected = candidate_builds.remove(index);
            candidate_builds.truncate(31);
            candidate_builds.push(selected);
        } else {
            candidate_builds.truncate(32);
        }
        let worlds = scan_horizon_worlds(&game_dir);
        Ok::<_, String>((root, game_dir, candidate_builds, worlds))
    })
    .await
    .map_err(|e| coded_error("horizon.status", "could not read Horizon status", Some(&e)))??;
    let selected_index = candidate_builds
        .iter()
        .position(|(_, id, _, _)| *id == selected_build_id)
        .unwrap_or(0);

    let mut installed_builds = Vec::with_capacity(candidate_builds.len());
    let mut primary_mc_version = String::from("26.3");

    for (idx, (_ts, id, build_root, (mc_version, java_major))) in candidate_builds.into_iter().enumerate() {
        let prepared = if idx == selected_index {
            primary_mc_version = mc_version.clone();
            let resources_dir = root.join("resources").join(&mc_version);
            let prepare_bin = build_root.join(prepare_exe_name());
            check_build_prepared(&prepare_bin, &build_root, &resources_dir).await
        } else {
            false
        };
        installed_builds.push(HorizonInstalledBuild {
            label: build_display_label(&id),
            id,
            mc_version,
            java_major,
            prepared,
        });
    }

    let resources_dir = root.join("resources").join(&primary_mc_version);
    let (minecraft_dir, minecraft_has_version) =
        resolve_minecraft_dir(&custom_mc_dir, &schema_mc_dir, &primary_mc_version);

    let (running, pid, active_action, logs) = process_state
        .inner
        .lock()
        .map(|g| {
            (
                g.running,
                g.pid,
                g.active_action.clone(),
                g.logs.iter().cloned().collect(),
            )
        })
        .unwrap_or_default();

    Ok(HorizonStatus {
        game_dir: game_dir.to_string_lossy().into_owned(),
        resources_dir: resources_dir.to_string_lossy().into_owned(),
        minecraft_dir: minecraft_dir.to_string_lossy().into_owned(),
        minecraft_has_version,
        installed_builds,
        worlds,
        running,
        pid,
        active_action,
        platform_asset_name: horizon_platform_asset_candidates()
            .first()
            .copied()
            .unwrap_or_default()
            .to_string(),
        logs,
    })
}

/// One installable build taken from the catalog, before its checksum is known.
#[derive(Debug, Clone, PartialEq, Eq)]
struct HorizonCatalogCandidate {
    tag: String,
    title: String,
    published_at: String,
    asset_name: String,
    asset_size: i64,
    download_url: String,
    /// SHA-256 published in the catalog itself. When absent the checksum is read
    /// from the `SHA256SUMS` file that sits next to the archive.
    sha256: Option<String>,
}

fn release_checksum<'a>(sums: &'a str, filename: &str) -> Option<&'a str> {
    sums.lines().find_map(|line| {
        let (digest, name) = line.split_once(char::is_whitespace)?;
        (name.trim_start().trim_start_matches('*') == filename
            && digest.len() == 64
            && digest.bytes().all(|b| b.is_ascii_hexdigit()))
        .then_some(digest)
    })
}

fn catalog_text<'a>(
    object: &'a serde_json::Map<String, serde_json::Value>,
    keys: &[&str],
) -> Option<&'a str> {
    keys.iter()
        .find_map(|key| object.get(*key).and_then(serde_json::Value::as_str))
        .map(str::trim)
        .filter(|text| !text.is_empty())
}

fn catalog_digest(raw: &str) -> Option<String> {
    let raw = raw.trim();
    let digest = raw.strip_prefix("sha256:").unwrap_or(raw);
    (digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| digest.to_ascii_lowercase())
}

/// Fills one `{tag}` / `{file}` download template from the signed list, percent-encoding
/// each component the way Horizon's own launcher does.
fn fill_catalog_base(base: &str, tag: &str, file: &str) -> String {
    fn encode(text: &str) -> String {
        let mut out = String::with_capacity(text.len());
        for byte in text.bytes() {
            if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'@' | b'+') {
                out.push(byte as char);
            } else {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
        out
    }
    base.replace("{tag}", &encode(tag)).replace("{file}", &encode(file))
}

/// The first `YYYY-MM-DD` in `text`, if there is one.
fn catalog_date(text: &str) -> Option<&str> {
    let bytes = text.as_bytes();
    (0..bytes.len().saturating_sub(9)).find_map(|start| {
        let window = bytes.get(start..start + 10)?;
        let shaped = window.iter().enumerate().all(|(i, b)| match i {
            4 | 7 => *b == b'-',
            _ => b.is_ascii_digit(),
        });
        let boundary = start == 0 || !bytes[start - 1].is_ascii_digit();
        (shaped && boundary).then(|| &text[start..start + 10])
    })
}

/// Reads the release catalog. Horizon serves it as a signed envelope
/// (`{"payload": <base64 JSON>, "signatures": [...]}`) whose payload lists `tags`, each with
/// pinned `files` and the `bases` download templates. A plain list of releases, or an object
/// that wraps one, is accepted too, so a small change in the layout does not hide every build.
fn parse_horizon_catalog(
    body: &[u8],
    want_assets: &[&str],
) -> Result<(usize, Vec<HorizonCatalogCandidate>), String> {
    use serde_json::Value;

    use base64::Engine as _;

    let mut root: Value = serde_json::from_slice(body)
        .map_err(|e| coded_error("horizon.releases", "invalid Horizon release catalog", Some(&e)))?;
    // The signed envelope: the list itself is the base64 payload. (Only HTTPS from the
    // pinned Horizon host and the SHA-256 digests inside the list protect the download here.)
    if let Some(encoded) = root.get("payload").and_then(Value::as_str) {
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(encoded.trim())
            .map_err(|e| coded_error("horizon.releases", "invalid Horizon release catalog payload", Some(&e)))?;
        root = serde_json::from_slice(&decoded)
            .map_err(|e| coded_error("horizon.releases", "invalid Horizon release catalog payload", Some(&e)))?;
    } else if let Some(inner) = root.get("signed").filter(|inner| inner.is_object()) {
        root = inner.clone();
    }
    let bases: Vec<String> = root
        .get("bases")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .filter(|base| base.contains("{tag}") && base.contains("{file}"))
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let entries: Vec<&Value> = match &root {
        Value::Array(items) => items.iter().collect(),
        Value::Object(map) => ["tags", "releases", "builds", "items", "versions"]
            .iter()
            .find_map(|key| map.get(*key).and_then(Value::as_array))
            .map(|items| items.iter().collect())
            .unwrap_or_default(),
        _ => Vec::new(),
    };

    let mut out = Vec::new();
    for entry in &entries {
        let Some(release) = entry.as_object() else {
            continue;
        };
        if release.get("draft").and_then(Value::as_bool).unwrap_or(false) {
            continue;
        }
        let Some(tag) = catalog_text(release, &["tag_name", "tag", "version", "id"]) else {
            continue;
        };
        // Launcher releases are listed in the same catalog but are not game builds.
        if tag.starts_with("launcher") || valid_build_id(tag) != Ok(tag) {
            continue;
        }
        let Some(assets) = ["assets", "files", "artifacts"]
            .iter()
            .find_map(|key| release.get(*key).and_then(Value::as_array))
        else {
            continue;
        };

        let matched = want_assets.iter().find_map(|wanted| {
            assets.iter().find_map(|asset| {
                let asset = asset.as_object()?;
                if catalog_text(asset, &["name", "filename", "file"])? != *wanted {
                    return None;
                }
                let size = asset.get("size").and_then(Value::as_i64).unwrap_or(0);
                if size < 0 {
                    return None;
                }
                let sha256 = catalog_text(asset, &["sha256", "digest", "hash"]).and_then(catalog_digest);
                let url = match catalog_text(
                    asset,
                    &["browser_download_url", "download_url", "url", "href"],
                ) {
                    Some(url) => url.to_owned(),
                    // The signed list names download templates; take the first one on the Horizon host.
                    None => bases
                        .iter()
                        .map(|base| fill_catalog_base(base, tag, wanted))
                        .find(|url| validate_horizon_download_url(url).is_ok())
                        .unwrap_or_else(|| {
                            fill_catalog_base("https://dl.playhorizon.dev/{tag}/{file}", tag, wanted)
                        }),
                };
                validate_horizon_download_url(&url).ok()?;
                if sha256.is_none() {
                    // The checksum comes from the SHA256SUMS next to the archive,
                    // so the archive must really live in that folder.
                    let parsed = reqwest::Url::parse(&url).ok()?;
                    if parsed.path_segments()?.next_back() != Some(*wanted) {
                        return None;
                    }
                }
                Some((size, url, sha256))
            })
            .map(|(size, url, sha256)| (wanted, size, url, sha256))
        });
        let Some((asset_name, asset_size, download_url, sha256)) = matched else {
            continue;
        };

        let title = catalog_text(release, &["name", "title"]).unwrap_or(tag).to_string();
        // A signed list gives no per-build date: nightlies carry it in the title or the tag.
        let published_at = catalog_text(release, &["published_at", "date", "created_at"])
            .map(str::to_owned)
            .or_else(|| {
                catalog_date(&title)
                    .or_else(|| catalog_date(tag))
                    .map(|date| format!("{date}T00:00:00Z"))
            })
            .unwrap_or_default();
        out.push(HorizonCatalogCandidate {
            tag: tag.to_string(),
            title,
            published_at,
            asset_name: (*asset_name).to_string(),
            asset_size,
            download_url,
            sha256,
        });
    }
    Ok((entries.len(), out))
}

async fn load_horizon_catalog(
    address: &str,
    want_assets: &[&str],
) -> Result<(usize, Vec<HorizonReleaseInfo>), String> {
    let body = fetch_json_bytes_with_client(
        &NO_REDIRECT_HTTP_CLIENT,
        address,
        HORIZON_MAX_API_BYTES,
        "horizon.releases.net",
        "horizon.releases.http",
        "horizon.releases.meta",
    )
    .await?;
    let (entry_count, candidates) = parse_horizon_catalog(&body, want_assets)?;

    let mut resolved_digests: Vec<Option<Result<String, String>>> = candidates
        .iter()
        .map(|candidate| candidate.sha256.clone().map(Ok))
        .collect();
    let mut checksum_error = None;
    let mut sum_jobs = tokio::task::JoinSet::new();
    for (idx, candidate) in candidates.iter().enumerate() {
        if resolved_digests[idx].is_some() {
            continue;
        }
        let sums_url = reqwest::Url::parse(&candidate.download_url)
            .and_then(|url| url.join("SHA256SUMS"))
            .map_err(|e| coded_error("horizon.releases", "invalid Horizon checksum URL", Some(&e)))?;
        validate_horizon_download_url(sums_url.as_str())?;
        let asset_name = candidate.asset_name.clone();
        let url_string = sums_url.to_string();
        sum_jobs.spawn(async move {
            let sums = fetch_metadata_bytes_with_client(
                &NO_REDIRECT_HTTP_CLIENT,
                &url_string,
                64 * 1024,
                "horizon.releases.net",
                "horizon.releases.http",
                "horizon.releases.meta",
            )
            .await?;
            let Some(digest) = std::str::from_utf8(&sums)
                .ok()
                .and_then(|sums| release_checksum(sums, &asset_name))
            else {
                return Err(coded_error(
                    "horizon.releases",
                    "missing Horizon archive checksum",
                    None,
                ));
            };
            Ok((idx, digest.to_ascii_lowercase()))
        });
        if sum_jobs.len() >= 8 {
            if let Some(res) = sum_jobs.join_next().await {
                match res {
                    Ok(Ok((done_idx, digest))) => resolved_digests[done_idx] = Some(Ok(digest)),
                    Ok(Err(error)) => checksum_error = Some(error),
                    Err(join_err) => {
                        checksum_error = Some(coded_error(
                            "horizon.releases.net",
                            "could not retrieve Horizon checksums",
                            Some(&join_err),
                        ));
                    }
                }
            }
        }
    }
    while let Some(res) = sum_jobs.join_next().await {
        match res {
            Ok(Ok((done_idx, digest))) => resolved_digests[done_idx] = Some(Ok(digest)),
            Ok(Err(error)) => {
                checksum_error = Some(error);
            }
            Err(join_err) => {
                checksum_error = Some(coded_error(
                    "horizon.releases.net",
                    "could not retrieve Horizon checksums",
                    Some(&join_err),
                ));
            }
        }
    }

    let mut out = Vec::new();
    for (candidate, digest_slot) in candidates.into_iter().zip(resolved_digests) {
        let Some(Ok(digest)) = digest_slot else {
            continue;
        };

        let nightly = candidate.tag.starts_with("nightly");
        let commit_sha = candidate
            .title
            .split("·")
            .nth(1)
            .map(str::trim)
            .filter(|s| s.len() >= 6 && s.len() <= 16 && s.chars().all(|c| c.is_ascii_hexdigit()))
            .unwrap_or_default()
            .to_string();
        let build_id = parse_nightly_build_id(&candidate.tag, &candidate.title, &candidate.published_at);

        out.push(HorizonReleaseInfo {
            build_id,
            tag: candidate.tag,
            title: candidate.title,
            nightly,
            published_at: candidate.published_at,
            commit_sha,
            html_url: "https://playhorizon.dev/releases".to_string(),
            asset: HorizonReleaseAsset {
                name: candidate.asset_name,
                size: candidate.asset_size,
                download_url: candidate.download_url,
                sha256: digest,
            },
        });
    }
    if out.is_empty() {
        if let Some(error) = checksum_error {
            return Err(error);
        }
    }
    Ok((entry_count, out))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn fetch_horizon_releases() -> Result<Vec<HorizonReleaseInfo>, String> {
    let want_assets = horizon_platform_asset_candidates();
    let mut first_error = None;
    let mut reached_catalog = false;
    let mut listed_entries = 0;
    for address in [HORIZON_RELEASES_API, HORIZON_LEGACY_RELEASES_API] {
        match load_horizon_catalog(address, want_assets).await {
            Ok((entries, releases)) => {
                reached_catalog = true;
                listed_entries += entries;
                if !releases.is_empty() {
                    return Ok(releases);
                }
            }
            Err(error) => {
                first_error.get_or_insert(error);
            }
        }
    }
    if reached_catalog {
        if listed_entries > 0 {
            return Err(coded_error(
                "horizon.releases",
                "the Horizon catalog has no build for this platform",
                None,
            ));
        }
        return Ok(Vec::new());
    }
    Err(first_error.unwrap_or_else(|| {
        coded_error("horizon.releases", "could not load the Horizon release catalog", None)
    }))
}

fn ensure_unix_exec_perm(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(perms.mode() | 0o755);
            let _ = fs::set_permissions(path, perms);
        }
    }
    #[cfg(not(unix))]
    let _ = path;
}

fn extract_horizon_zip(
    archive_path: &Path,
    dest_dir: &Path,
    cancel_rx: &watch::Receiver<bool>,
) -> Result<(), String> {
    let mut archive = open_bounded_zip(archive_path, HORIZON_MAX_ARCHIVE_FILES)
        .map_err(|e| coded_error("horizon.extract", "invalid Horizon zip archive", Some(&e)))?;
    let mut total_bytes = 0u64;
    for index in 0..archive.len() {
        if is_cancelled(cancel_rx) {
            return Err(coded_error("horizon.cancelled", "download cancelled", None));
        }
        let mut entry = archive
            .by_index(index)
            .map_err(|e| coded_error("horizon.extract", "corrupt Horizon archive entry", Some(&e)))?;
        if entry.is_dir() {
            continue;
        }
        if !zip_entry_is_supported_file(&entry) {
            return Err(coded_error(
                "horizon.extract",
                "Horizon archive contains unsupported symlink or file entry",
                None,
            ));
        }
        let out_path = java_runtime_entry_path(dest_dir, entry.name())
            .map_err(|_| coded_error("horizon.extract", "unsafe Horizon archive entry path", None))?;
        let declared = entry.size();
        total_bytes = total_bytes.saturating_add(declared);
        if declared > HORIZON_MAX_FILE_BYTES || total_bytes > HORIZON_MAX_EXTRACT_BYTES {
            return Err(coded_error("horizon.extract", "Horizon archive exceeds size limit", None));
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| coded_error("horizon.write", "could not create folder", Some(&e)))?;
        }
        let mut out = fs::File::create(&out_path)
            .map_err(|e| coded_error("horizon.write", "could not extract file", Some(&e)))?;
        let mut limited = (&mut entry).take(HORIZON_MAX_FILE_BYTES.saturating_add(1));
        let copied = io::copy(&mut limited, &mut out)
            .map_err(|e| coded_error("horizon.extract", "archive read error", Some(&e)))?;
        if copied > HORIZON_MAX_FILE_BYTES {
            return Err(coded_error("horizon.extract", "entry exceeds unpacked limit", None));
        }
        let file_name = out_path.file_name().and_then(|n| n.to_str()).unwrap_or_default();
        if file_name == client_exe_name() || file_name == prepare_exe_name() {
            ensure_unix_exec_perm(&out_path);
        }
    }
    Ok(())
}

#[cfg(unix)]
fn extract_horizon_tar_gz(archive_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let status = std::process::Command::new("tar")
        .arg("-xzf")
        .arg(archive_path)
        .arg("-C")
        .arg(dest_dir)
        .status()
        .map_err(|e| coded_error("horizon.extract", "could not invoke system tar", Some(&e)))?;
    if !status.success() {
        return Err(coded_error("horizon.extract", "tar extraction failed", None));
    }
    if let Some(build_root) = find_build_root(dest_dir) {
        ensure_unix_exec_perm(&build_root.join(client_exe_name()));
        ensure_unix_exec_perm(&build_root.join(prepare_exe_name()));
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn install_horizon_build(
    app: AppHandle,
    build_id: String,
    jobs: tauri::State<'_, Arc<InstallJobs>>,
) -> Result<String, String> {
    let clean_id = valid_build_id(&build_id)?.to_string();

    let cancel_rx = jobs.register(
        HORIZON_DOWNLOAD_JOB,
        "horizon.busy",
        "Horizon build download is already running",
    )?;
    let reporter = Arc::new(ProgressReporter::new(
        Some(app.clone()),
        "horizon:download",
        HORIZON_DOWNLOAD_JOB,
    ));

    let res: Result<String, String> = async {
        let asset = fetch_horizon_releases().await?
            .into_iter()
            .find(|release| release.build_id == clean_id)
            .map(|release| release.asset)
            .ok_or_else(|| coded_error("horizon.asset", "refresh the Horizon release list and try again", None))?;
        let asset_name = asset.name;
        let root = managed_horizon_root()?;
        let staging_root = contained_path(&root, "staging")?;
        let versions_dir = contained_path(&root, "versions")?;
        let final_dir = contained_path(&versions_dir, &clean_id)?;
        fs::create_dir_all(&versions_dir)
            .map_err(|e| coded_error("horizon.write", "could not create versions dir", Some(&e)))?;
        let (file, download_file) = create_unique_file(&staging_root, "horizon-", ".tmp", false)
            .map_err(|e| coded_error("horizon.write", "could not create download file", Some(&e)))?;
        drop(file);
        let _file_guard = TempGuard::new(download_file.clone());
        let unpacked_staging = download_file.with_extension("unpacked");
        let client = build_restricted_http_client(Duration::from_secs(6 * 60), |u, hops| {
            if hops >= 10 {
                return Err("too many redirects".to_string());
            }
            validate_horizon_download_url(u.as_str())
        });
        let spec = DownloadSpec {
            url: asset.download_url,
            sha1: String::new(),
            md5: String::new(),
            size: asset.size,
            path: String::new(),
            id: asset_name.clone(),
        };
        let task = DownloadTask::new(spec.clone(), download_file.clone());
        reporter.phase("download", &asset_name, &[task]);
        download_verified_file(
            &client,
            &spec,
            &asset.sha256,
            &download_file,
            HORIZON_MAX_EXTRACT_BYTES,
            &cancel_rx,
            Some((&reporter, &asset_name)),
            Some(&validate_horizon_download_url),
        )
        .await?;

        fs::create_dir(&unpacked_staging)
            .map_err(|e| coded_error("horizon.write", "could not create unpack folder", Some(&e)))?;
        let _dir_guard = TempDirGuard::new(unpacked_staging.clone());
        let empty: [DownloadTask; 0] = [];
        reporter.phase("extract", &asset_name, &empty);
        if asset_name.ends_with(".zip") {
            extract_horizon_zip(&download_file, &unpacked_staging, &cancel_rx)?;
        } else {
            #[cfg(unix)]
            extract_horizon_tar_gz(&download_file, &unpacked_staging)?;
            #[cfg(not(unix))]
            return Err(coded_error(
                "horizon.asset",
                "tar.gz archives require Unix",
                None,
            ));
        }

        if find_build_root(&unpacked_staging).is_none() {
            return Err(coded_error(
                "horizon.archive",
                "horizon-client and research-lock.json were not found in the build archive",
                None,
            ));
        }

        if final_dir.exists() {
            fs::remove_dir_all(&final_dir).map_err(|e| {
                coded_error("horizon.write", "could not replace previous build folder", Some(&e))
            })?;
        }
        fs::rename(&unpacked_staging, &final_dir).map_err(|e| {
            coded_error("horizon.write", "could not store Horizon build", Some(&e))
        })?;
        reporter.phase("complete", "", &empty);
        Ok(clean_id)
    }
    .await;

    if let Err(err) = &res {
        let cancelled = is_cancelled(&cancel_rx);
        reporter.fail(err, cancelled);
    }
    jobs.finish(HORIZON_DOWNLOAD_JOB);
    res
}

#[tauri::command(rename_all = "camelCase")]
pub fn remove_horizon_build(
    build_id: String,
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
) -> Result<(), String> {
    let clean_id = valid_build_id(&build_id)?;
    if process_state
        .inner
        .lock()
        .map(|g| g.running)
        .unwrap_or(false)
    {
        return Err(coded_error(
            "horizon.running",
            "stop the running Horizon process before removing a build",
            None,
        ));
    }
    let versions_dir = managed_horizon_root()?.join("versions");
    let target = contained_path(&versions_dir, clean_id)
        .map_err(|e| coded_error("horizon.path", "invalid build path", Some(&e)))?;
    if target.exists() {
        fs::remove_dir_all(&target)
            .map_err(|e| coded_error("horizon.remove", "could not remove Horizon build", Some(&e)))?;
    }
    Ok(())
}

#[derive(Deserialize)]
struct VersionJsonDownloads {
    downloads: Option<VersionDownloadsSection>,
}

#[derive(Deserialize)]
struct VersionDownloadsSection {
    server: Option<VersionServerArtifact>,
}

#[derive(Deserialize)]
struct VersionServerArtifact {
    sha1: Option<String>,
    size: Option<i64>,
    url: Option<String>,
}

async fn resolve_or_fetch_server_jar(
    root: &Path,
    mc_dir: &Path,
    mc_version: &str,
) -> Result<Option<PathBuf>, String> {
    if let Ok(env_path) = std::env::var("HORIZON_SERVER_JAR") {
        let p = PathBuf::from(env_path.trim());
        if p.is_file() {
            return Ok(Some(p));
        }
    }
    let cache_dir = root.join("cache");
    let cached_jar = cache_dir.join(format!("{mc_version}-server.jar"));
    if cached_jar.is_file() {
        return Ok(Some(cached_jar));
    }

    let version_json = mc_dir
        .join("versions")
        .join(mc_version)
        .join(format!("{mc_version}.json"));
    let Ok(bytes) = fs::read(&version_json) else {
        return Ok(None);
    };
    let Ok(parsed) = serde_json::from_slice::<VersionJsonDownloads>(&bytes) else {
        return Ok(None);
    };
    let Some(server) = parsed.downloads.and_then(|d| d.server) else {
        return Ok(None);
    };
    let Some(server_url) = server.url.filter(|u| !u.is_empty()) else {
        return Ok(None);
    };
    validate_mojang_server_url(&server_url)?;
    fs::create_dir_all(&cache_dir)
        .map_err(|e| coded_error("horizon.write", "could not create server cache folder", Some(&e)))?;

    let (_cancel_tx, cancel_rx) = watch::channel(false);
    let client = build_restricted_http_client(Duration::from_secs(180), |u, hops| {
        if hops >= 8 {
            return Err("too many redirects".to_string());
        }
        validate_mojang_server_url(u.as_str())
    });
    let spec = DownloadSpec {
        url: server_url,
        sha1: server.sha1.unwrap_or_default(),
        md5: String::new(),
        size: server.size.unwrap_or(0).max(0),
        path: String::new(),
        id: format!("{mc_version}-server.jar"),
    };
    download_verified_file(
        &client,
        &spec,
        "",
        &cached_jar,
        128 * 1024 * 1024,
        &cancel_rx,
        None,
        Some(&validate_mojang_server_url),
    )
    .await?;
    Ok(Some(cached_jar))
}

#[derive(Deserialize)]
struct PrepareJsonLine {
    message: Option<String>,
    fraction: Option<f64>,
    error: Option<String>,
}

#[tauri::command(rename_all = "camelCase")]
pub async fn prepare_horizon_resources(
    app: AppHandle,
    request: HorizonPrepareRequest,
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
    auth_runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
) -> Result<(), String> {
    resolve_account_for_launch(&auth_runtime, &auth_state, &request.account_id).await?;
    let clean_id = valid_build_id(&request.build_id)?;
    let root = managed_horizon_root()?;
    let build_root = find_build_root(&root.join("versions").join(clean_id)).ok_or_else(|| {
        coded_error("horizon.missing", "selected Horizon build is not installed", None)
    })?;
    let prepare_bin = build_root.join(prepare_exe_name());
    let (mc_version, java_major) = read_build_lock_meta(&build_root);
    let (mc_dir, has_ver) = resolve_minecraft_dir(
        &request.minecraft_dir,
        &request.schema_mc_dir,
        &mc_version,
    );
    if !has_ver {
        return Err(coded_error(
            "horizon.mcMissing",
            &format!("Minecraft {mc_version} files were not found in selected folder"),
            None,
        ));
    }

    let java_status = resolve_java_runtime("", java_major as i32).await?;
    if !java_status.available {
        return Err(coded_error(
            "horizon.javaMissing",
            &format!("Java {java_major} runtime is required to prepare Horizon {mc_version} resources"),
            None,
        ));
    }
    let java_home = PathBuf::from(&java_status.path)
        .parent()
        .and_then(|bin| bin.parent())
        .map(Path::to_path_buf);

    let server_jar = resolve_or_fetch_server_jar(&root, &mc_dir, &mc_version).await?;

    let resources_dir = root.join("resources").join(&mc_version);
    fs::create_dir_all(&resources_dir)
        .map_err(|e| coded_error("horizon.write", "could not create resources folder", Some(&e)))?;

    let mut cmd = Command::new(&prepare_bin);
    hide_console_window(&mut cmd);
    cmd.current_dir(&build_root)
        .arg("--prepare")
        .arg("--root")
        .arg(&build_root)
        .arg("--output")
        .arg(&resources_dir)
        .arg("--minecraft-dir")
        .arg(&mc_dir)
        .arg("--complete")
        .arg("--progress")
        .arg("json")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(jar) = server_jar {
        cmd.arg("--server-jar").arg(jar);
    }
    if let Some(jh) = java_home {
        cmd.arg("--java-home").arg(jh);
    }

    let tracked = spawn_tracked_horizon_process(
        app,
        process_state.inner().clone(),
        "prepare",
        cmd,
        None,
        true,
    )
    .await?;

    let outcome = tracked.done_rx.await.map_err(|_| {
        coded_error(
            "horizon.prepareFailed",
            "Horizon preparation ended unexpectedly",
            None,
        )
    })?;
    if outcome.stopped_by_user {
        return Err(coded_error(
            "horizon.cancelled",
            "Horizon preparation stopped",
            None,
        ));
    }
    if outcome.exit_code != 0 {
        let msg = outcome
            .last_error
            .unwrap_or_else(|| format!("horizon-prepare exited with code {}", outcome.exit_code));
        return Err(coded_error("horizon.prepareFailed", &msg, None));
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn launch_horizon_client(
    app: AppHandle,
    request: HorizonLaunchRequest,
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
    auth_runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
) -> Result<u32, String> {
    let identity =
        resolve_account_for_launch(&auth_runtime, &auth_state, &request.account_id).await?;
    let clean_id = valid_build_id(&request.build_id)?;
    let root = managed_horizon_root()?;
    let build_root = find_build_root(&root.join("versions").join(clean_id)).ok_or_else(|| {
        coded_error("horizon.missing", "selected Horizon build is not installed", None)
    })?;
    let client_bin = build_root.join(client_exe_name());
    let prepare_bin = build_root.join(prepare_exe_name());
    let (mc_version, _) = read_build_lock_meta(&build_root);
    let resources_dir = root.join("resources").join(&mc_version);

    if !check_build_prepared(&prepare_bin, &build_root, &resources_dir).await {
        return Err(coded_error(
            "horizon.notPrepared",
            "prepare Minecraft 26.3 resources before starting Horizon",
            None,
        ));
    }

    let game_dir = resolve_game_dir(&request.game_dir);
    fs::create_dir_all(&game_dir)
        .map_err(|e| coded_error("horizon.write", "could not create Horizon game dir", Some(&e)))?;

    let session_json = serde_json::json!({
        "name": identity.username,
        "uuid": identity.uuid,
        "access_token": identity.access_token,
        "user_type": "msa"
    })
    .to_string();

    let mut cmd = Command::new(&client_bin);
    hide_console_window(&mut cmd);
    cmd.current_dir(&game_dir)
        .arg("--resources")
        .arg(&resources_dir)
        .arg("--game-dir")
        .arg(&game_dir)
        .arg("--home")
        .arg(&game_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if request.fullscreen {
        cmd.arg("--fullscreen");
    }
    match classify_quick_play_target(&request.quick_play, &game_dir) {
        QuickPlayMode::None => {}
        QuickPlayMode::World(w) => {
            cmd.arg("--quickPlaySingleplayer").arg(w);
        }
        QuickPlayMode::Server(addr) => {
            cmd.arg("--quickPlayMultiplayer").arg(addr);
        }
    }
    cmd.arg("--session-stdin").stdin(Stdio::piped());

    spawn_tracked_horizon_process(
        app,
        process_state.inner().clone(),
        "play",
        cmd,
        Some(session_json),
        false,
    )
    .await
    .map(|tracked| tracked.pid)
}

struct TrackedProcessOutcome {
    exit_code: i32,
    stopped_by_user: bool,
    last_error: Option<String>,
}

struct SpawnedHorizonProcess {
    pid: u32,
    done_rx: oneshot::Receiver<TrackedProcessOutcome>,
}

fn trim_horizon_error_line(line: &str) -> String {
    const MAX_CHARS: usize = 240;
    let trimmed = line.trim();
    if trimmed.chars().count() <= MAX_CHARS {
        return trimmed.to_string();
    }
    let prefix: String = trimmed.chars().take(MAX_CHARS - 1).collect();
    format!("{prefix}…")
}

fn emit_horizon_log(
    app: Option<&AppHandle>,
    state: &HorizonProcessState,
    stream_name: &str,
    line: String,
    target: &Mutex<Option<String>>,
) {
    if let Ok(mut guard) = target.lock() {
        *guard = Some(trim_horizon_error_line(&line));
    }
    state.push_log(&line);
    if let Some(handle) = app {
        let _ = handle.emit(
            "horizon:log",
            HorizonLogEvent {
                line,
                stream: stream_name.into(),
            },
        );
    }
}

/// Drains a child stdout/stderr stream lossily so non-UTF8 OS messages never stall the pipe.
async fn drain_horizon_stream<R: AsyncRead + Unpin + Send + 'static>(
    stream: Option<R>,
    app: Option<AppHandle>,
    state: Arc<HorizonProcessState>,
    stream_name: &'static str,
    parse_prepare_json: bool,
    last_line: Arc<Mutex<Option<String>>>,
    last_json_error: Arc<Mutex<Option<String>>>,
) {
    let Some(reader) = stream else { return };
    let mut reader = BufReader::new(reader);
    let mut buf = Vec::new();
    while let Ok(read) = reader.read_until(b'\n', &mut buf).await {
        if read == 0 {
            break;
        }
        let line = String::from_utf8_lossy(&buf)
            .trim_end_matches(['\r', '\n'])
            .to_string();
        buf.clear();
        if line.is_empty() {
            continue;
        }
        if parse_prepare_json {
            if let Ok(parsed) = serde_json::from_str::<PrepareJsonLine>(&line) {
                let is_err = parsed.error.as_ref().is_some_and(|e| !e.trim().is_empty());
                let text = parsed
                    .error
                    .as_ref()
                    .or(parsed.message.as_ref())
                    .cloned()
                    .unwrap_or_default();
                if !text.is_empty() {
                    let target = if is_err { &last_json_error } else { &last_line };
                    emit_horizon_log(app.as_ref(), &state, stream_name, text.clone(), target);
                }
                if let Some(handle) = app.as_ref() {
                    let _ = handle.emit(
                        "horizon:prepare",
                        HorizonPrepareProgress {
                            message: text,
                            fraction: parsed.fraction,
                        },
                    );
                }
                continue;
            }
        }
        emit_horizon_log(app.as_ref(), &state, stream_name, line, &last_line);
    }
}

async fn spawn_tracked_horizon_process(
    app: AppHandle,
    state_arc: Arc<HorizonProcessState>,
    action: &str,
    mut cmd: Command,
    stdin_payload: Option<String>,
    parse_prepare_json: bool,
) -> Result<SpawnedHorizonProcess, String> {
    let (stop_tx, mut stop_rx) = watch::channel(false);
    let (done_tx, done_rx) = oneshot::channel();
    {
        let mut guard = state_arc
            .inner
            .lock()
            .map_err(|_| coded_error("horizon.lock", "process state lock poisoned", None))?;
        if guard.running {
            return Err(coded_error(
                "horizon.busy",
                "another Horizon task or client is already running",
                None,
            ));
        }
        guard.running = true;
        guard.pid = None;
        guard.active_action = action.to_string();
        guard.stop_tx = Some(stop_tx);
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            if let Ok(mut guard) = state_arc.inner.lock() {
                guard.running = false;
                guard.pid = None;
                guard.active_action.clear();
                guard.stop_tx = None;
            }
            return Err(coded_error(
                "horizon.spawn",
                "could not start Horizon executable",
                Some(&e),
            ));
        }
    };

    if let (Some(mut stdin), Some(payload)) = (child.stdin.take(), stdin_payload) {
        let _ = stdin.write_all(payload.as_bytes()).await;
        let _ = stdin.write_all(b"\n").await;
        let _ = stdin.flush().await;
        let _ = stdin.shutdown().await;
    }

    let pid = child.id().unwrap_or(0);
    if let Ok(mut guard) = state_arc.inner.lock() {
        guard.pid = Some(pid);
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let action_owned = action.to_string();

    tauri::async_runtime::spawn(async move {
        let last_line = Arc::new(Mutex::new(None));
        let last_json_error = Arc::new(Mutex::new(None));
        let out_task = tauri::async_runtime::spawn(drain_horizon_stream(
            stdout,
            Some(app.clone()),
            state_arc.clone(),
            "stdout",
            parse_prepare_json,
            last_line.clone(),
            last_json_error.clone(),
        ));
        let err_task = tauri::async_runtime::spawn(drain_horizon_stream(
            stderr,
            Some(app.clone()),
            state_arc.clone(),
            "stderr",
            false,
            last_line.clone(),
            last_json_error.clone(),
        ));

        let mut stopped_by_user = false;
        let exit_code = tokio::select! {
            status = child.wait() => {
                status.map(|s| s.code().unwrap_or(1)).unwrap_or(1)
            }
            _ = stop_rx.changed() => {
                stopped_by_user = true;
                let _ = child.kill().await;
                let _ = child.wait().await;
                -1
            }
        };

        let _ = tokio::join!(out_task, err_task);

        let last_error = last_json_error
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .or_else(|| last_line.lock().ok().and_then(|g| g.clone()));

        if let Ok(mut guard) = state_arc.inner.lock() {
            guard.running = false;
            guard.pid = None;
            guard.active_action.clear();
            guard.stop_tx = None;
        }
        let _ = app.emit(
            "horizon:exit",
            HorizonExitEvent {
                action: action_owned,
                exit_code,
                stopped_by_user,
            },
        );
        let _ = done_tx.send(TrackedProcessOutcome {
            exit_code,
            stopped_by_user,
            last_error,
        });
    });

    Ok(SpawnedHorizonProcess { pid, done_rx })
}

#[tauri::command(rename_all = "camelCase")]
pub fn stop_horizon_process(
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
) -> Result<(), String> {
    let mut guard = process_state
        .inner
        .lock()
        .map_err(|_| coded_error("horizon.lock", "process state lock poisoned", None))?;
    if let Some(tx) = guard.stop_tx.take() {
        let _ = tx.send(true);
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn select_horizon_folder(
    app: AppHandle,
    kind: String,
) -> Result<String, String> {
    let title = if kind == "minecraft" {
        "Minecraft"
    } else {
        "Horizon"
    };
    let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    Ok(match dialog.pick_folder().await {
        Some(folder) => abs_clean(folder.path())
            .unwrap_or_else(|_| folder.path().to_path_buf())
            .to_string_lossy()
            .into_owned(),
        None => String::new(),
    })
}

#[tauri::command(rename_all = "camelCase")]
pub fn open_horizon_folder(
    path: String,
    content: Option<HorizonContentKind>,
) -> Result<(), String> {
    let mut dir = resolve_game_dir(&path);
    if let Some(kind) = content {
        dir = contained_path(&dir, kind.directory())?;
    }
    fs::create_dir_all(&dir).map_err(|e| {
        coded_error(
            "directory.openFailed",
            "could not create Horizon folder",
            Some(&e),
        )
    })?;
    open_directory_in_shell(&dir)
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HorizonContentKind {
    Mods,
    Resourcepacks,
    Shaderpacks,
}

impl HorizonContentKind {
    fn directory(self) -> &'static str {
        match self {
            Self::Mods => "horizon-mods",
            Self::Resourcepacks => "resourcepacks",
            Self::Shaderpacks => "shaderpacks",
        }
    }

    fn extensions(self) -> &'static [&'static str] {
        match self {
            Self::Mods => &["hmod"],
            Self::Resourcepacks => &["zip"],
            Self::Shaderpacks => &["zip", "hshader"],
        }
    }

    fn accepts(self, name: &str) -> bool {
        valid_instance_content_name(name)
            && !name.starts_with('.')
            && Path::new(name)
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| self.extensions().contains(&ext))
    }
}

#[derive(Serialize)]
pub struct HorizonContentFile {
    name: String,
    stored: bool,
    size: u64,
}

fn read_horizon_content(
    dir: &Path,
    kind: HorizonContentKind,
) -> io::Result<Vec<HorizonContentFile>> {
    let entries = match fs::read_dir(dir) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        result => result?,
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let Some(name) = entry.file_name().into_string().ok() else {
            continue;
        };
        let original = name.strip_suffix(".disabled").unwrap_or(&name);
        if !kind.accepts(original) || !entry.file_type().is_ok_and(|ty| ty.is_file()) {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            items.push(HorizonContentFile {
                stored: original != name,
                name: original.into(),
                size: meta.len(),
            });
        }
    }
    items.sort_by(|a, b| a.stored.cmp(&b.stored).then_with(|| a.name.cmp(&b.name)));
    Ok(items)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn list_horizon_content(
    game_dir: String,
    kind: HorizonContentKind,
) -> Result<Vec<HorizonContentFile>, String> {
    let dir = contained_path(&resolve_game_dir(&game_dir), kind.directory())?;
    tauri::async_runtime::spawn_blocking(move || read_horizon_content(&dir, kind))
        .await
        .map_err(|e| coded_error("content.read", "could not list Horizon content", Some(&e)))?
        .map_err(|e| coded_error("content.read", "could not list Horizon content", Some(&e)))
}

#[cfg(windows)]
fn move_horizon_file_without_replace(source: &Path, target: &Path) -> io::Result<()> {
    use windows::core::{HRESULT, HSTRING};
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS};
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};

    fn native_path(path: &Path) -> io::Result<HSTRING> {
        let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
        let name = path.file_name().ok_or(io::ErrorKind::InvalidInput)?;
        Ok(HSTRING::from(fs::canonicalize(parent)?.join(name).as_os_str()))
    }

    let source = native_path(source)?;
    let target = native_path(target)?;
    // Zero flags require a same-volume move and fail if the target already exists.
    unsafe { MoveFileExW(&source, &target, MOVE_FILE_FLAGS(0)) }.map_err(|error| {
        if [ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS]
            .iter()
            .any(|code| error.code() == HRESULT::from_win32(code.0))
        {
            io::Error::new(io::ErrorKind::AlreadyExists, error)
        } else {
            io::Error::other(error)
        }
    })
}

#[cfg(not(windows))]
fn move_horizon_file_without_replace(source: &Path, target: &Path) -> io::Result<()> {
    // shortcut: requires hard links, use a native no-replace move for volumes without them.
    fs::hard_link(source, target)?;
    fs::remove_file(source).inspect_err(|_| {
        let _ = fs::remove_file(target);
    })
}

fn move_horizon_file(source: &Path, target: &Path) -> Result<(), String> {
    move_horizon_file_without_replace(source, target).map_err(|e| {
        let code = if e.kind() == io::ErrorKind::AlreadyExists {
            "content.collision"
        } else {
            "content.write"
        };
        coded_error(code, "could not move Horizon content file", Some(&e))
    })
}

fn edit_horizon_content(
    state: &HorizonProcessState,
) -> Result<std::sync::MutexGuard<'_, ProcessInner>, String> {
    let guard = state
        .inner
        .lock()
        .map_err(|_| coded_error("horizon.lock", "process state lock poisoned", None))?;
    if guard.running {
        return Err(coded_error(
            "content.running",
            "stop Horizon before changing its files",
            None,
        ));
    }
    Ok(guard)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn import_horizon_content(
    app: AppHandle,
    game_dir: String,
    kind: HorizonContentKind,
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
) -> Result<(), String> {
    drop(edit_horizon_content(&process_state)?);
    let mut dialog = rfd::AsyncFileDialog::new().add_filter("Horizon", kind.extensions());
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(selected) = dialog.pick_file().await else {
        return Ok(());
    };
    let Some(name) = selected
        .path()
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| kind.accepts(name))
    else {
        return Err(coded_error(
            "content.type",
            "unsupported Horizon file extension",
            None,
        ));
    };
    let dir = contained_path(&resolve_game_dir(&game_dir), kind.directory())?;
    let state = Arc::clone(process_state.inner());
    let source = selected.path().to_path_buf();
    let original = name.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let write_error =
            |e| coded_error("content.write", "could not copy Horizon content", Some(&e));
        let mut input = fs::File::open(source).map_err(write_error)?;
        let meta = input.metadata().map_err(write_error)?;
        if !meta.is_file() || meta.len() > MAX_INSTANCE_CONTENT_BYTES {
            return Err(coded_error(
                "content.limit",
                "Horizon content must be a file of up to 512 MiB",
                None,
            ));
        }
        let (mut out, temp_path) =
            create_unique_file(&dir, ".schema-import-", ".tmp", false).map_err(write_error)?;
        let _temp = TempGuard::new(temp_path.clone());
        let copied = io::copy(
            &mut input.by_ref().take(MAX_INSTANCE_CONTENT_BYTES + 1),
            &mut out,
        )
        .map_err(write_error)?;
        if copied > MAX_INSTANCE_CONTENT_BYTES {
            return Err(coded_error(
                "content.limit",
                "Horizon content exceeds 512 MiB",
                None,
            ));
        }
        out.sync_all().map_err(write_error)?;
        drop(out);
        let archive = open_bounded_zip(&temp_path, HORIZON_MAX_ARCHIVE_FILES)
            .map_err(|e| coded_error("content.type", "invalid Horizon package", Some(&e)))?;
        if !archive.file_names().any(|entry| match kind {
            HorizonContentKind::Mods => entry == "horizon-mod.toml",
            HorizonContentKind::Resourcepacks => entry == "pack.mcmeta",
            HorizonContentKind::Shaderpacks => {
                if original.ends_with(".hshader") {
                    entry == "horizon-shaders.toml"
                } else {
                    entry.starts_with("shaders/") && !entry.ends_with('/')
                }
            }
        }) {
            return Err(coded_error(
                "content.type",
                "package does not match the selected Horizon content type",
                None,
            ));
        }
        drop(archive);
        let _guard = edit_horizon_content(&state)?;
        if contained_path(&dir, &format!("{original}.disabled"))?.exists() {
            return Err(coded_error(
                "content.collision",
                "this Horizon file is already stored",
                None,
            ));
        }
        move_horizon_file(&temp_path, &contained_path(&dir, &original)?)
    })
    .await
    .map_err(|e| {
        coded_error(
            "content.write",
            "could not import Horizon content",
            Some(&e),
        )
    })?
}

fn set_horizon_file_stored(
    dir: &Path,
    kind: HorizonContentKind,
    name: &str,
    stored: bool,
) -> Result<(), String> {
    if !kind.accepts(name) {
        return Err(coded_error(
            "content.path",
            "invalid Horizon file name",
            None,
        ));
    }
    let active = contained_path(dir, name)?;
    let disabled = contained_path(dir, &format!("{name}.disabled"))?;
    let (source, target) = if stored {
        (active, disabled)
    } else {
        (disabled, active)
    };
    if !fs::symlink_metadata(&source).is_ok_and(|m| m.is_file()) {
        return Err(coded_error(
            "content.path",
            "Horizon content file is missing",
            None,
        ));
    }
    move_horizon_file(&source, &target)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn set_horizon_content_stored(
    game_dir: String,
    kind: HorizonContentKind,
    name: String,
    stored: bool,
    process_state: tauri::State<'_, Arc<HorizonProcessState>>,
) -> Result<(), String> {
    let dir = contained_path(&resolve_game_dir(&game_dir), kind.directory())?;
    let state = Arc::clone(process_state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = edit_horizon_content(&state)?;
        set_horizon_file_stored(&dir, kind, &name, stored)
    })
    .await
    .map_err(|e| {
        coded_error(
            "content.write",
            "could not move Horizon content file",
            Some(&e),
        )
    })?
}

#[cfg(test)]
mod tests {
    use super::*;

    // catalog-tests-start
    const WINDOWS_ZIP: &[&str] = &["horizon-windows-x64.zip"];

    fn catalog_candidates(json: &str) -> Vec<HorizonCatalogCandidate> {
        parse_horizon_catalog(json.as_bytes(), WINDOWS_ZIP).unwrap().1
    }

    #[test]
    fn catalog_reads_the_previous_release_list_layout() {
        let found = catalog_candidates(
            r#"[{"tag_name":"v0.2.97","name":"Horizon 0.2.97","draft":false,
                "published_at":"2026-12-01T10:00:00Z","assets":[
                  {"name":"horizon-windows-x64.zip","size":123,
                   "browser_download_url":"https://dl.playhorizon.dev/v0.2.97/horizon-windows-x64.zip"}]}]"#,
        );
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].tag, "v0.2.97");
        assert_eq!(found[0].asset_size, 123);
        assert_eq!(found[0].sha256, None, "the checksum comes from SHA256SUMS");
    }

    #[test]
    fn catalog_accepts_a_wrapped_list_with_pinned_checksums() {
        let hash = "AB".repeat(32);
        let found = catalog_candidates(&format!(
            r#"{{"releases":[{{"tag":"nightly-2026-12-20-c666da0","title":"Nightly 2026-12-20 · c666da0",
                "assets":[{{"filename":"horizon-windows-x64.zip","size":9,
                  "url":"https://dl.playhorizon.dev/objects/{hash}","digest":"sha256:{hash}"}}]}}]}}"#
        ));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].sha256.as_deref(), Some("ab".repeat(32).as_str()));
        assert!(found[0].download_url.starts_with("https://dl.playhorizon.dev/objects/"));
        assert_eq!(
            parse_nightly_build_id(&found[0].tag, &found[0].title, &found[0].published_at),
            "nightly-2026-12-20-c666da0"
        );
    }

    #[test]
    fn catalog_skips_launcher_drafts_and_untrusted_downloads() {
        let hash = "cd".repeat(32);
        let asset_on = |host: &str| {
            format!(
                r#"[{{"name":"horizon-windows-x64.zip","size":1,"sha256":"{hash}",
                   "browser_download_url":"https://{host}/objects/{hash}"}}]"#
            )
        };
        let json = format!(
            r#"[
              {{"tag_name":"launcher@0.2.114","assets":{ok}}},
              {{"tag_name":"v1.0.0","draft":true,"assets":{ok}}},
              {{"tag_name":"v1.0.1","assets":{evil}}},
              {{"tag_name":"v1.0.2","assets":[{{"name":"other.zip","size":1}}]}},
              {{"tag_name":"bad/tag","assets":{ok}}},
              {{"tag_name":"v1.0.3","assets":{ok}}}
            ]"#,
            ok = asset_on("dl.playhorizon.dev"),
            evil = asset_on("example.com"),
        );
        let (entries, found) = parse_horizon_catalog(json.as_bytes(), WINDOWS_ZIP).unwrap();
        assert_eq!(entries, 6);
        assert_eq!(found.iter().map(|c| c.tag.as_str()).collect::<Vec<_>>(), ["v1.0.3"]);
    }

    #[test]
    fn catalog_needs_a_pinned_checksum_or_a_sibling_checksum_file() {
        // No pinned checksum and the archive is not next to a SHA256SUMS file.
        let json = r#"[{"tag_name":"v1.0.0","assets":[{"name":"horizon-windows-x64.zip","size":1,
            "browser_download_url":"https://dl.playhorizon.dev/objects/not-the-asset-name"}]}]"#;
        assert!(catalog_candidates(json).is_empty());
        // Without any URL the previous per-tag layout is assumed.
        let json = r#"[{"tag_name":"v1.0.0","assets":[{"name":"horizon-windows-x64.zip","size":1}]}]"#;
        assert_eq!(
            catalog_candidates(json)[0].download_url,
            "https://dl.playhorizon.dev/v1.0.0/horizon-windows-x64.zip"
        );
    }

    #[test]
    fn catalog_rejects_invalid_json_and_reports_entry_count() {
        assert!(parse_horizon_catalog(b"not json", WINDOWS_ZIP).is_err());
        let (entries, found) = parse_horizon_catalog(b"{\"releases\":[]}", WINDOWS_ZIP).unwrap();
        assert_eq!((entries, found.len()), (0, 0));
    }

    fn signed_catalog(payload: &str) -> Vec<u8> {
        use base64::Engine as _;
        let encoded = base64::engine::general_purpose::STANDARD.encode(payload);
        format!(r#"{{"payload":"{encoded}","signatures":["c2ln"]}}"#).into_bytes()
    }

    #[test]
    fn catalog_reads_the_signed_envelope_served_by_horizon() {
        let sha_game = "a".repeat(64);
        let sha_old = "b".repeat(64);
        let payload = format!(
            r#"{{"format":2,"role":"releases","epoch":1,"seq":9,"issued_at":"2026-12-24T10:00:00Z",
            "bases":["https://dl.playhorizon.dev/{{tag}}/{{file}}"],
            "objects":{{}},"links":null,
            "tags":[
              {{"tag":"nightly-2026-12-24-ee172b7","title":"Nightly 2026-12-24 · ee172b7","sums":"{sums}","minecraft":"26.3",
                "files":[{{"name":"horizon-linux-x86_64.tar.gz","sha256":"{other}","size":5}},
                         {{"name":"horizon-windows-x64.zip","sha256":"{sha_game}","size":123456}}]}},
              {{"tag":"v2026.10.13","title":"Horizon 2026.10.13","sums":"{sums}",
                "files":[{{"name":"horizon-windows-x64.zip","sha256":"{sha_old}","size":99}}]}},
              {{"tag":"sdk-c666da0","title":"Nightly Mod SDK c666da0","sums":"{sums}",
                "files":[{{"name":"api-x86_64-pc-windows-gnu-server.tar.xz","sha256":"{other}","size":7}}]}},
              {{"tag":"launcher@0.2.123","title":"Horizon launcher 0.2.123","sums":"{sums}",
                "files":[{{"name":"horizon-windows-x64.zip","sha256":"{other}","size":7}}]}}
            ]}}"#,
            sums = "c".repeat(64),
            other = "d".repeat(64),
        );
        let (count, builds) =
            parse_horizon_catalog(&signed_catalog(&payload), &["horizon-windows-x64.zip"]).unwrap();
        assert_eq!(count, 4);
        assert_eq!(builds.len(), 2, "{builds:?}");
        let nightly = &builds[0];
        assert_eq!(nightly.tag, "nightly-2026-12-24-ee172b7");
        assert_eq!(nightly.title, "Nightly 2026-12-24 · ee172b7");
        assert_eq!(
            nightly.download_url,
            "https://dl.playhorizon.dev/nightly-2026-12-24-ee172b7/horizon-windows-x64.zip"
        );
        assert_eq!(nightly.sha256.as_deref(), Some(sha_game.as_str()));
        assert_eq!(nightly.asset_size, 123456);
        assert_eq!(nightly.published_at, "2026-12-24T00:00:00Z");
        let stable = &builds[1];
        assert_eq!(stable.tag, "v2026.10.13");
        assert_eq!(stable.sha256.as_deref(), Some(sha_old.as_str()));
        assert_eq!(stable.published_at, "");
    }

    #[test]
    fn catalog_signed_envelope_ignores_foreign_hosts_and_bad_payloads() {
        let payload = format!(
            r#"{{"bases":["https://evil.example/{{tag}}/{{file}}"],"tags":[
              {{"tag":"nightly-2026-12-24","title":"Nightly 2026-12-24","sums":"{d}",
                "files":[{{"name":"horizon-windows-x64.zip","sha256":"{d}","size":1}}]}}]}}"#,
            d = "e".repeat(64)
        );
        // A foreign base is skipped; the Horizon host template is used instead.
        let (_, builds) =
            parse_horizon_catalog(&signed_catalog(&payload), &["horizon-windows-x64.zip"]).unwrap();
        assert_eq!(builds.len(), 1);
        assert!(builds[0].download_url.starts_with("https://dl.playhorizon.dev/nightly-2026-12-24/"));

        assert!(parse_horizon_catalog(br#"{"payload":"!!!not base64!!!","signatures":[]}"#, &[]).is_err());
        let not_json = {
            use base64::Engine as _;
            let encoded = base64::engine::general_purpose::STANDARD.encode("not json");
            format!(r#"{{"payload":"{encoded}","signatures":[]}}"#)
        };
        assert!(parse_horizon_catalog(not_json.as_bytes(), &[]).is_err());
    }

    #[test]
    fn catalog_download_templates_are_percent_encoded() {
        assert_eq!(
            fill_catalog_base("https://dl.playhorizon.dev/{tag}/{file}", "a/b", "c d.zip"),
            "https://dl.playhorizon.dev/a%2Fb/c%20d.zip"
        );
        assert_eq!(catalog_date("Nightly 2026-12-24 · ee172b7"), Some("2026-12-24"));
        assert_eq!(catalog_date("nightly-2026-12-24-ee172b7"), Some("2026-12-24"));
        assert_eq!(catalog_date("v2026.10.13"), None);
    }
    // catalog-tests-end

    #[test]
    fn reads_only_matching_sha256_from_release_checksums() {
        let hash = "ab".repeat(32);
        let sums = format!("invalid  client.zip\n{hash} *client.zip\n");
        assert_eq!(release_checksum(&sums, "client.zip"), Some(hash.as_str()));
        assert_eq!(release_checksum(&sums, "other.zip"), None);
    }

    #[test]
    fn horizon_content_uses_client_folders_and_formats() {
        use HorizonContentKind::*;
        assert_eq!(Mods.directory(), "horizon-mods");
        assert!(Mods.accepts("zoom.hmod"));
        assert!(!Mods.accepts("../zoom.hmod"));
        assert!(!Mods.accepts("sodium.jar"));
        assert!(!Resourcepacks.accepts("pbr.hshader"));
        assert!(Shaderpacks.accepts("pbr.hshader"));
        assert!(Shaderpacks.accepts("iris.zip"));
    }

    #[test]
    fn horizon_content_is_recoverable_and_does_not_clobber_existing_files() {
        let dir = std::env::temp_dir().join(format!("schema-horizon-content-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let _dir_guard = TempDirGuard::new(dir.clone());
        let active = dir.join("zoom.hmod");
        fs::write(&active, b"installed").unwrap();

        let kind = HorizonContentKind::Mods;
        set_horizon_file_stored(&dir, kind, "zoom.hmod", true).unwrap();
        let items = read_horizon_content(&dir, kind).unwrap();
        assert_eq!(items.len(), 1);
        assert!(items[0].stored);
        assert!(!active.exists());

        fs::write(&active, b"new copy").unwrap();
        assert!(set_horizon_file_stored(&dir, kind, "zoom.hmod", false)
            .unwrap_err()
            .starts_with("[content.collision]"));
        assert_eq!(fs::read(&active).unwrap(), b"new copy");
        fs::remove_file(&active).unwrap();
        set_horizon_file_stored(&dir, kind, "zoom.hmod", false).unwrap();
        assert_eq!(fs::read(active).unwrap(), b"installed");
    }

    #[test]
    fn validates_horizon_and_mojang_urls() {
        assert!(validate_horizon_download_url(
            "https://dl.playhorizon.dev/nightly/horizon-windows-x64.zip"
        )
        .is_ok());
        assert!(validate_horizon_download_url("https://evil.example.com/horizon.zip").is_err());
        assert!(validate_horizon_download_url("http://127.0.0.1/horizon.zip").is_err());
        assert!(validate_mojang_server_url("https://piston-data.mojang.com/v1/objects/abc/server.jar").is_ok());
        assert!(validate_mojang_server_url("https://evil.example.com/server.jar").is_err());
    }

    #[test]
    fn parses_nightly_build_ids() {
        assert_eq!(
            parse_nightly_build_id("nightly", "Nightly 2026-11-13 · 9f42064", "2026-11-13T20:00:00Z"),
            "nightly-2026-11-13-9f42064"
        );
        assert_eq!(
            parse_nightly_build_id("v2026.10.13", "Horizon 2026.10.13", "2026-10-13T10:00:00Z"),
            "v2026.10.13"
        );
    }

    #[test]
    fn classifies_quick_play_targets() {
        let dir = PathBuf::from(".");
        assert_eq!(classify_quick_play_target("", &dir), QuickPlayMode::None);
        assert_eq!(
            classify_quick_play_target("play.example.com:25565", &dir),
            QuickPlayMode::Server("play.example.com:25565")
        );
        assert_eq!(
            classify_quick_play_target("Survival", &dir),
            QuickPlayMode::World("Survival")
        );
    }

    #[test]
    fn scans_worlds_with_level_dat_only() {
        let dir = std::env::temp_dir().join("schema-horizon-worlds-direct-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("saves/WorldOne")).unwrap();
        fs::write(dir.join("saves/WorldOne/level.dat"), b"test").unwrap();
        fs::create_dir_all(dir.join("saves/NotAWorld")).unwrap();
        let worlds = scan_horizon_worlds(&dir);
        assert_eq!(worlds.len(), 1);
        assert_eq!(worlds[0].folder_name, "WorldOne");
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn drain_horizon_stream_handles_non_utf8_and_prepare_errors() {
        let state = Arc::new(HorizonProcessState::default());
        let last_line = Arc::new(Mutex::new(None));
        let last_json_error = Arc::new(Mutex::new(None));
        let mut raw = Vec::new();
        raw.extend_from_slice(b"{\"message\":\"Importing jar\",\"fraction\":0.25}\n");
        raw.extend_from_slice(b"warning: \xff\xfe invalid bytes\n");
        raw.extend_from_slice(b"{\"error\":\"missing 26.3.jar\"}\n");
        raw.extend_from_slice(b"trailing line\n");

        drain_horizon_stream(
            Some(std::io::Cursor::new(raw)),
            None,
            state.clone(),
            "stdout",
            true,
            last_line.clone(),
            last_json_error.clone(),
        )
        .await;

        assert_eq!(
            last_json_error.lock().unwrap().as_deref(),
            Some("missing 26.3.jar")
        );
        assert_eq!(last_line.lock().unwrap().as_deref(), Some("trailing line"));
        let logs = &state.inner.lock().unwrap().logs;
        assert_eq!(logs.len(), 4);
        assert_eq!(logs[0], "Importing jar");
        assert!(logs[1].contains("invalid bytes"));
    }
}
