use crate::console::ConsoleManager;
use crate::downloads::{
    download_group, download_verified_file, is_cancelled, DownloadSpec, DownloadTask, InstallJobs,
    ProgressReporter,
};
use crate::error::coded_error;
use crate::java::{
    architecture_id, platform_id, java_version_executable, parse_java_major, read_install_record_data,
    resolve_loader_java_runtime, same_install_path, InstalledInstance,
};
use crate::network::{
    atomic_copy_file, build_download_http_client, fetch_json_bytes_with_client, get_with_retry,
    read_limited_body, valid_download_url, valid_hex_checksum, verify_bytes, verify_file,
    ReadLimitError,
};
use crate::paths::{
    atomic_write_bytes, clean_path, contained_path, create_unique_file, installation_root,
    safe_name, TempGuard,
};
use crate::zip_safety::{open_bounded_zip, zip_entry_is_supported_file};
use chrono::{DateTime, Utc};
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::{Digest as Sha1Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};
use tauri::AppHandle;
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{watch, Mutex as AsyncMutex};

pub const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
pub const ASSET_BASE_URL: &str = "https://resources.download.minecraft.net";
const FABRIC_METADATA_URL: &str = "https://meta.fabricmc.net/v2";
const QUILT_METADATA_URL: &str = "https://meta.quiltmc.org/v3";
const LITELOADER_METADATA_URL: &str = "https://dl.liteloader.com/versions/versions.json";
const NEOFORGE_MAVEN_URL: &str = "https://maven.neoforged.net";
const FORGE_MAVEN_URL: &str = "https://maven.minecraftforge.net";
const FORGE_PROMOTIONS_URL: &str =
    "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
const LITELOADER_TWEAKER: &str = "com.mumfrey.liteloader.launch.LiteLoaderTweaker";
const LITELOADER_SNAPSHOT_REPO: &str = "https://repo.mumfrey.com/content/repositories/snapshots/";
const LOADER_METADATA_LIMIT: usize = 16 * 1024 * 1024;
const INSTALLER_LOG_LIMIT: usize = 64 * 1024;

#[derive(Default)]
pub struct CatalogLock(pub AsyncMutex<()>);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftVersion {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub release_time: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionCatalog {
    pub latest_release: String,
    pub latest_snapshot: String,
    pub versions: Vec<MinecraftVersion>,
    pub cached: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestLatest {
    #[serde(default)]
    release: String,
    #[serde(default)]
    snapshot: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestVersion {
    #[serde(flatten)]
    base: MinecraftVersion,
    #[serde(default)]
    url: String,
    #[serde(default)]
    sha1: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct VersionManifest {
    latest: ManifestLatest,
    versions: Vec<ManifestVersion>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftOsRule {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub arch: String,
    #[serde(default)]
    pub version: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftRule {
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    pub os: MinecraftOsRule,
    #[serde(default)]
    pub features: HashMap<String, bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftExtract {
    #[serde(default)]
    pub exclude: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftLibraryDownloads {
    #[serde(default)]
    pub artifact: DownloadSpec,
    #[serde(default)]
    pub classifiers: HashMap<String, DownloadSpec>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftLibrary {
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub url: String,
    #[serde(default)]
    pub downloads: MinecraftLibraryDownloads,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rules: Vec<MinecraftRule>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub natives: HashMap<String, String>,
    #[serde(default)]
    pub extract: MinecraftExtract,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftArguments {
    #[serde(default)]
    pub game: Vec<Value>,
    #[serde(default)]
    pub jvm: Vec<Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftAssetIndex {
    #[serde(flatten)]
    pub spec: DownloadSpec,
    #[serde(default)]
    pub total_size: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftJavaVersion {
    #[serde(default)]
    pub component: String,
    #[serde(default)]
    pub major_version: i32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftLogging {
    #[serde(default)]
    pub argument: String,
    #[serde(default)]
    pub file: DownloadSpec,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionMetadata {
    #[serde(default)]
    pub id: String,
    #[serde(default, rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub main_class: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub inherits_from: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub minecraft_arguments: String,
    #[serde(default)]
    pub assets: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub jar: String,
    #[serde(default)]
    pub downloads: HashMap<String, DownloadSpec>,
    #[serde(default)]
    pub libraries: Vec<MinecraftLibrary>,
    #[serde(default)]
    pub arguments: MinecraftArguments,
    #[serde(default)]
    pub asset_index: MinecraftAssetIndex,
    #[serde(default)]
    pub java_version: MinecraftJavaVersion,
    #[serde(default)]
    pub logging: HashMap<String, MinecraftLogging>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRequest {
    #[serde(default)]
    pub instance_id: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub loader: String,
    #[serde(default)]
    pub loader_version: String,
    #[serde(default)]
    pub game_directory: String,
    #[serde(default)]
    pub java_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersion {
    pub version: String,
    #[serde(default)]
    pub stable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFile {
    pub path: String,
    #[serde(default)]
    pub size: i64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sha1: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRecord {
    #[serde(flatten)]
    pub instance: InstalledInstance,
    pub platform: String,
    pub arch: String,
    pub metadata: VersionMetadata,
    pub class_path: Vec<String>,
    pub natives_directory: String,
    #[serde(default)]
    pub files: Vec<InstalledFile>,
    pub complete: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetObject {
    #[serde(default)]
    hash: String,
    #[serde(default)]
    size: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetIndex {
    #[serde(default)]
    objects: HashMap<String, AssetObject>,
    #[serde(default, rename = "virtual")]
    is_virtual: bool,
    #[serde(default)]
    map_to_resources: bool,
}

pub fn minecraft_os() -> &'static str {
    if cfg!(target_os = "macos") {
        "osx"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

pub fn minecraft_arch() -> &'static str {
    match architecture_id() {
        "amd64" => "x86_64",
        "386" => "x86",
        "arm64" => "aarch64",
        other => other,
    }
}

#[cfg(windows)]
pub fn operating_system_version() -> String {
    #[repr(C)]
    struct OsVersionInfoW {
        dw_os_version_info_size: u32,
        dw_major_version: u32,
        dw_minor_version: u32,
        dw_build_number: u32,
        dw_platform_id: u32,
        sz_csd_version: [u16; 128],
    }
    #[link(name = "ntdll")]
    unsafe extern "system" {
        fn RtlGetVersion(lp_version_information: *mut OsVersionInfoW) -> i32;
    }
    let mut info = OsVersionInfoW {
        dw_os_version_info_size: std::mem::size_of::<OsVersionInfoW>() as u32,
        dw_major_version: 0,
        dw_minor_version: 0,
        dw_build_number: 0,
        dw_platform_id: 0,
        sz_csd_version: [0; 128],
    };
    unsafe {
        let _ = RtlGetVersion(&mut info);
    }
    format!(
        "{}.{}.{}",
        info.dw_major_version, info.dw_minor_version, info.dw_build_number
    )
}

#[cfg(not(windows))]
pub fn operating_system_version() -> String {
    static OS_VERSION: OnceLock<String> = OnceLock::new();
    OS_VERSION
        .get_or_init(|| {
            #[cfg(target_os = "macos")]
            if let Ok(out) = std::process::Command::new("sw_vers")
                .arg("-productVersion")
                .output()
            {
                if out.status.success() {
                    let ver = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if !ver.is_empty() {
                        return ver;
                    }
                }
            }
            #[cfg(target_os = "linux")]
            if let Ok(raw) = fs::read_to_string("/proc/sys/kernel/osrelease") {
                let ver = raw.trim().to_string();
                if !ver.is_empty() {
                    return ver;
                }
            }
            "0.0.0".to_string()
        })
        .clone()
}

fn rule_arch_matches(pattern: &str, actual_arch: &str) -> bool {
    let pat = format!("^(?:{pattern})$");
    let Ok(re) = Regex::new(&pat) else {
        return false;
    };
    if re.is_match(actual_arch) {
        return true;
    }
    match actual_arch {
        "aarch64" => re.is_match("arm64"),
        "arm64" => re.is_match("aarch64"),
        "x86_64" => re.is_match("amd64"),
        "amd64" => re.is_match("x86_64"),
        _ => false,
    }
}

pub fn rules_allow(rules: &[MinecraftRule], features: Option<&HashMap<String, bool>>) -> bool {
    if rules.is_empty() {
        return true;
    }
    let os_name = minecraft_os();
    let arch_name = minecraft_arch();
    let os_ver = operating_system_version();
    let mut allowed = false;
    for rule in rules {
        if !rule.os.name.is_empty() && rule.os.name != os_name {
            continue;
        }
        if !rule.os.arch.is_empty() && !rule_arch_matches(&rule.os.arch, arch_name) {
            continue;
        }
        if !rule.os.version.is_empty() {
            let Ok(re) = Regex::new(&rule.os.version) else {
                continue;
            };
            if !re.is_match(&os_ver) {
                continue;
            }
        }
        let mut feat_match = true;
        for (feature, wanted) in &rule.features {
            let actual = features.and_then(|f| f.get(feature).copied()).unwrap_or(false);
            if actual != *wanted {
                feat_match = false;
                break;
            }
        }
        if feat_match {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

fn loader_name_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9][A-Za-z0-9._+\-]{0,180}$").unwrap())
}

pub fn valid_loader_name(value: &str) -> bool {
    loader_name_regex().is_match(value) && !value.ends_with('.')
}

fn valid_sha1_hex(value: &str) -> bool {
    valid_hex_checksum(value, 20)
}

fn escape_path_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for byte in segment.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(*byte, b'-' | b'_' | b'.' | b'~') {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn escape_maven_path(path: &str) -> String {
    path.split('/')
        .map(escape_path_segment)
        .collect::<Vec<_>>()
        .join("/")
}

pub fn maven_path(name: &str) -> Result<String, String> {
    let mut parts_at = name.split('@');
    let coord = parts_at.next().unwrap_or("");
    let ext = match parts_at.next() {
        Some(e) => {
            if parts_at.next().is_some() {
                return Err(coded_error(
                    "download.metadata",
                    "invalid Maven library coordinate",
                    None,
                ));
            }
            e
        }
        None => "jar",
    };
    let parts: Vec<&str> = coord.split(':').collect();
    if parts.len() < 3 || parts.len() > 4 {
        return Err(coded_error(
            "download.metadata",
            "invalid Maven library coordinate",
            None,
        ));
    }
    for part in &parts {
        if !safe_name(part) {
            return Err(coded_error(
                "download.metadata",
                "unsafe Maven library coordinate",
                None,
            ));
        }
    }
    if !safe_name(ext) {
        return Err(coded_error(
            "download.metadata",
            "unsafe Maven library extension",
            None,
        ));
    }
    let mut file = format!("{}-{}", parts[1], parts[2]);
    if parts.len() == 4 {
        file.push('-');
        file.push_str(parts[3]);
    }
    Ok(format!(
        "{}/{}/{}/{file}.{ext}",
        parts[0].replace('.', "/"),
        parts[1],
        parts[2]
    ))
}

pub fn loader_maven_path(coordinate: &str) -> Result<String, String> {
    let (name, ext) = match coordinate.split_once('@') {
        Some((n, e)) if !e.is_empty() => (n, e),
        Some((n, _)) => (n, "jar"),
        None => (coordinate, "jar"),
    };
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 || parts.len() > 4 || !valid_loader_name(ext) {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "invalid loader Maven coordinate",
            None,
        ));
    }
    for (index, part) in parts.iter().enumerate() {
        let valid = if index == 2 {
            safe_name(part)
        } else {
            valid_loader_name(part)
        };
        if !valid {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                "unsafe loader Maven coordinate",
                None,
            ));
        }
    }
    for group in parts[0].split('.') {
        if !valid_loader_name(group) {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                "unsafe loader Maven group",
                None,
            ));
        }
    }
    let mut filename = format!("{}-{}", parts[1], parts[2]);
    if parts.len() == 4 {
        filename.push('-');
        filename.push_str(parts[3]);
    }
    Ok(format!(
        "{}/{}/{}/{filename}.{ext}",
        parts[0].replace('.', "/"),
        parts[1],
        parts[2]
    ))
}

pub fn compare_loader_numbers(first: &str, second: &str) -> std::cmp::Ordering {
    let split_nums = |s: &str| -> Vec<i64> {
        s.split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty())
            .map(|p| p.parse::<i64>().unwrap_or(0))
            .collect()
    };
    let left = split_nums(first);
    let right = split_nums(second);
    let max_len = left.len().max(right.len());
    for idx in 0..max_len {
        let a = *left.get(idx).unwrap_or(&0);
        let b = *right.get(idx).unwrap_or(&0);
        match a.cmp(&b) {
            std::cmp::Ordering::Equal => continue,
            ord => return ord,
        }
    }
    std::cmp::Ordering::Equal
}

pub fn compare_loader_prerelease(first: &str, second: &str) -> std::cmp::Ordering {
    let left: Vec<&str> = first.split('.').collect();
    let right: Vec<&str> = second.split('.').collect();
    for (&a_raw, &b_raw) in left.iter().zip(right.iter()) {
        let a_num = !a_raw.is_empty() && a_raw.bytes().all(|b| b.is_ascii_digit());
        let b_num = !b_raw.is_empty() && b_raw.bytes().all(|b| b.is_ascii_digit());
        if a_num && b_num {
            let a = a_raw.trim_start_matches('0');
            let b = b_raw.trim_start_matches('0');
            match a.len().cmp(&b.len()) {
                std::cmp::Ordering::Equal => match a.cmp(b) {
                    std::cmp::Ordering::Equal => continue,
                    ord => return ord,
                },
                ord => return ord,
            }
        } else if a_num != b_num {
            return if a_num {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            };
        } else {
            match a_raw.cmp(b_raw) {
                std::cmp::Ordering::Equal => continue,
                ord => return ord,
            }
        }
    }
    left.len().cmp(&right.len())
}

pub fn compare_loader_versions(first: &str, second: &str) -> std::cmp::Ordering {
    let (first_ver, first_build) = first.split_once('+').unwrap_or((first, ""));
    let (second_ver, second_build) = second.split_once('+').unwrap_or((second, ""));
    let (first_core, first_pre) = first_ver.split_once('-').unwrap_or((first_ver, ""));
    let (second_core, second_pre) = second_ver.split_once('-').unwrap_or((second_ver, ""));

    match compare_loader_numbers(first_core, second_core) {
        std::cmp::Ordering::Equal => {}
        ord => return ord,
    }
    if first_pre.is_empty() && !second_pre.is_empty() {
        return std::cmp::Ordering::Greater;
    }
    if !first_pre.is_empty() && second_pre.is_empty() {
        return std::cmp::Ordering::Less;
    }
    match compare_loader_prerelease(first_pre, second_pre) {
        std::cmp::Ordering::Equal => {}
        ord => return ord,
    }
    match compare_loader_numbers(first_build, second_build) {
        std::cmp::Ordering::Equal => first.cmp(second),
        ord => ord,
    }
}

pub fn legacy_forge_version(version: &str) -> bool {
    let mut parts = version.split('.');
    if parts.next() != Some("1") {
        return false;
    }
    parts
        .next()
        .and_then(|p| p.parse::<i32>().ok())
        .map(|minor| minor < 13)
        .unwrap_or(false)
}

fn legacy_forge_error() -> String {
    coded_error(
        "install.forgeLegacyUnsupported",
        "Forge installers for Minecraft before 1.13 are not supported by this launcher; choose a newer game version",
        None,
    )
}

fn neoforge_version_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^([0-9]+)\.([0-9]+)\.([0-9]+)(?:\.([0-9]+))?(?:-([A-Za-z0-9.]+))?(?:\+([A-Za-z0-9.\-]+))?$").unwrap()
    })
}

fn neoforge_special_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^0\.([0-9]+w[0-9]+[A-Za-z]+)\.[0-9]+(?:-[A-Za-z0-9.]+)?$").unwrap()
    })
}

fn neoforge_snapshot_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(snapshot|pre|rc)-([0-9]+)$").unwrap())
}

pub fn neoforge_minecraft_version(build: &str) -> Option<String> {
    if !valid_loader_name(build) {
        return None;
    }
    if let Some(caps) = neoforge_special_regex().captures(build) {
        let game = caps[1].to_string();
        return safe_name(&game).then_some(game);
    }
    let caps = neoforge_version_regex().captures(build)?;
    let major: i32 = caps[1].parse().ok()?;
    let minor: i32 = caps[2].parse().ok()?;
    let patch: i32 = caps[3].parse().ok()?;
    let fourth = caps.get(4).map(|m| m.as_str()).unwrap_or("");
    let tag = caps.get(6).map(|m| m.as_str()).unwrap_or("");

    let mut game = if major >= 26 && !fourth.is_empty() {
        let mut g = format!("{major}.{minor}");
        if patch != 0 {
            g.push_str(&format!(".{patch}"));
        }
        g
    } else if (20..26).contains(&major) && fourth.is_empty() {
        if major == 20 && minor < 2 {
            return None;
        }
        let mut g = format!("1.{major}");
        if minor != 0 {
            g.push_str(&format!(".{minor}"));
        }
        g
    } else {
        return None;
    };

    if !tag.is_empty() {
        if major >= 26 && neoforge_snapshot_regex().is_match(tag) {
            game.push('-');
            game.push_str(tag);
        } else {
            return None;
        }
    }
    safe_name(&game).then_some(game)
}

fn neoforge_coordinate(request: &InstallRequest) -> Result<(&'static str, String, String), String> {
    if request.version == "1.20.1" {
        let short = request
            .loader_version
            .strip_prefix("1.20.1-")
            .unwrap_or(&request.loader_version);
        if valid_loader_name(short) {
            return Ok(("forge", format!("1.20.1-{short}"), short.to_string()));
        }
    } else if let Some(game) = neoforge_minecraft_version(&request.loader_version) {
        if game == request.version {
            return Ok((
                "neoforge",
                request.loader_version.clone(),
                request.loader_version.clone(),
            ));
        }
    }
    Err(coded_error(
        "install.loaderInvalid",
        "NeoForge build is incompatible with the selected Minecraft version",
        None,
    ))
}

pub fn validate_loader_request(request: &InstallRequest) -> Result<(), String> {
    if request.loader.is_empty() || request.loader.eq_ignore_ascii_case("Vanilla") {
        return Ok(());
    }
    if !safe_name(&request.version) || !valid_loader_name(&request.loader_version) {
        return Err(coded_error(
            "install.loaderInvalid",
            "select a compatible mod loader version",
            None,
        ));
    }
    match request.loader.to_ascii_lowercase().as_str() {
        "fabric" | "quilt" | "liteloader" => Ok(()),
        "forge" => {
            if legacy_forge_version(&request.version) {
                Err(legacy_forge_error())
            } else {
                Ok(())
            }
        }
        "neoforge" => neoforge_coordinate(request).map(|_| ()),
        _ => Err(coded_error(
            "install.loaderInvalid",
            "unknown mod loader",
            None,
        )),
    }
}

fn parse_manifest(data: &[u8]) -> Result<VersionManifest, String> {
    let manifest: VersionManifest = serde_json::from_slice(data)
        .map_err(|e| coded_error("download.metadata", "invalid Minecraft metadata", Some(&e)))?;
    if manifest.versions.is_empty() {
        return Err(coded_error(
            "download.metadata",
            "Minecraft catalog is empty",
            None,
        ));
    }
    for v in &manifest.versions {
        if !safe_name(&v.base.id) || valid_download_url(&v.url).is_err() {
            return Err(coded_error(
                "download.metadata",
                &format!("Minecraft catalog contains invalid entry: {}", v.base.id),
                None,
            ));
        }
    }
    Ok(manifest)
}

async fn load_minecraft_manifest(
    catalog_lock: &CatalogLock,
    client: &reqwest::Client,
    manifest_url: &str,
    force: bool,
) -> Result<(VersionManifest, bool), String> {
    let _guard = catalog_lock.0.lock().await;
    let root = installation_root("")?;
    let path = contained_path(&root, "cache/version_manifest_v2.json")?;
    let cached_bytes = fs::read(&path).unwrap_or_default();
    let cached_res = parse_manifest(&cached_bytes);
    let fresh = fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|mtime| SystemTime::now().duration_since(mtime).ok())
        .map(|age| age < Duration::from_secs(6 * 3600))
        .unwrap_or(false);

    if !force && fresh {
        if let Ok(cached) = cached_res {
            return Ok((cached, true));
        }
    }

    match fetch_json_bytes_with_client(
        client,
        manifest_url,
        32 * 1024 * 1024,
        "download.network",
        "download.http",
        "download.metadata",
    )
    .await
    {
        Ok(data) => match parse_manifest(&data) {
            Ok(manifest) => {
                atomic_write_bytes(&path, &data, false).map_err(|e| {
                    coded_error(
                        "download.cache",
                        "could not cache Minecraft version catalog",
                        Some(&e),
                    )
                })?;
                Ok((manifest, false))
            }
            Err(err) => {
                if let Ok(cached) = cached_res {
                    Ok((cached, true))
                } else {
                    Err(err)
                }
            }
        },
        Err(err) => {
            if let Ok(cached) = cached_res {
                Ok((cached, true))
            } else {
                Err(err)
            }
        }
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn fetch_minecraft_versions(
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    force: bool,
) -> Result<VersionCatalog, String> {
    let client = build_download_http_client(Duration::from_secs(35));
    let (manifest, cached) = tokio::time::timeout(
        Duration::from_secs(35),
        load_minecraft_manifest(&catalog_lock, &client, MANIFEST_URL, force),
    )
    .await
    .map_err(|_| coded_error("download.network", "could not retrieve Minecraft catalog", None))??;

    Ok(VersionCatalog {
        latest_release: manifest.latest.release,
        latest_snapshot: manifest.latest.snapshot,
        versions: manifest.versions.into_iter().map(|v| v.base).collect(),
        cached,
    })
}

pub struct LoaderServices {
    pub client: reqwest::Client,
    pub fabric_base: String,
    pub quilt_base: String,
    pub lite_catalog_url: String,
    pub neo_base: String,
    pub manifest_url: String,
    pub forge_base: String,
    pub promotions_url: String,
}

impl Default for LoaderServices {
    fn default() -> Self {
        Self {
            client: build_download_http_client(Duration::from_secs(5 * 60)),
            fabric_base: FABRIC_METADATA_URL.to_string(),
            quilt_base: QUILT_METADATA_URL.to_string(),
            lite_catalog_url: LITELOADER_METADATA_URL.to_string(),
            neo_base: NEOFORGE_MAVEN_URL.to_string(),
            manifest_url: MANIFEST_URL.to_string(),
            forge_base: FORGE_MAVEN_URL.to_string(),
            promotions_url: FORGE_PROMOTIONS_URL.to_string(),
        }
    }
}

impl LoaderServices {
    async fn get_bytes(&self, address: &str, limit: usize) -> Result<Vec<u8>, String> {
        valid_download_url(address)?;
        let response = get_with_retry(&self.client, address).await.map_err(|e| {
            coded_error(
                "install.loaderMetadata",
                "could not retrieve official loader metadata",
                Some(&e.to_string()),
            )
        })?;
        let status = response.status();
        if status != StatusCode::OK {
            return Err(coded_error(
                "install.loaderMetadata",
                &format!("official loader server returned HTTP {}", status.as_u16()),
                None,
            ));
        }
        read_limited_body(response, limit).await.map_err(|err| match err {
            ReadLimitError::TooLarge => coded_error(
                "install.loaderMetadata",
                "loader metadata exceeded the size limit",
                None,
            ),
            ReadLimitError::Network(msg) => coded_error(
                "install.loaderMetadata",
                "could not read loader metadata",
                Some(&msg),
            ),
        })
    }

    async fn artifact_sha1(&self, artifact_url: &str) -> Result<String, String> {
        let data = self.get_bytes(&format!("{artifact_url}.sha1"), 4096).await.map_err(|e| {
            coded_error(
                "install.loaderDownload",
                "could not retrieve the official artifact checksum",
                Some(&e),
            )
        })?;
        let text = String::from_utf8_lossy(&data);
        let first = text.split_whitespace().next().unwrap_or("");
        if !valid_sha1_hex(first) {
            return Err(coded_error(
                "download.integrity",
                "official artifact checksum is invalid",
                None,
            ));
        }
        Ok(first.to_ascii_lowercase())
    }

    async fn forge_maven_versions(&self) -> Result<Vec<String>, String> {
        let data = self
            .get_bytes(
                &format!("{}/net/minecraftforge/forge/maven-metadata.xml", self.forge_base),
                LOADER_METADATA_LIMIT,
            )
            .await?;
        parse_forge_maven_xml(&data)
    }

    async fn neo_maven_versions(&self, artifact: &str) -> Result<Vec<String>, String> {
        let gav = escape_path_segment(&format!("net/neoforged/{artifact}"));
        let url = format!("{}/api/maven/versions/releases/{gav}", self.neo_base);
        let data = self.get_bytes(&url, LOADER_METADATA_LIMIT).await?;
        #[derive(Deserialize)]
        struct NeoResp {
            versions: Option<Vec<String>>,
        }
        let parsed: NeoResp = serde_json::from_slice(&data).map_err(|e| {
            coded_error(
                "install.loaderMetadata",
                "invalid NeoForge Maven catalog",
                Some(&e),
            )
        })?;
        let versions = parsed.versions.ok_or_else(|| {
            coded_error("install.loaderMetadata", "invalid NeoForge Maven catalog", None)
        })?;
        for v in &versions {
            if !valid_loader_name(v) {
                return Err(coded_error(
                    "install.loaderMetadata",
                    "NeoForge catalog contains an invalid version",
                    None,
                ));
            }
        }
        Ok(versions)
    }

    async fn neoforge_versions(&self, game_version: &str) -> Result<Vec<LoaderVersion>, String> {
        let artifact = if game_version == "1.20.1" {
            "forge"
        } else {
            "neoforge"
        };
        let versions = self.neo_maven_versions(artifact).await?;
        let mut result = Vec::new();
        let mut seen = HashSet::new();
        let prefix = format!("{game_version}-");
        for build in versions {
            let (compatible, ver) = if artifact == "forge" {
                (
                    build.starts_with(&prefix),
                    build.strip_prefix(&prefix).unwrap_or(&build).to_string(),
                )
            } else {
                let comp = neoforge_minecraft_version(&build)
                    .map(|g| g == game_version)
                    .unwrap_or(false);
                (comp, build.clone())
            };
            if compatible && valid_loader_name(&ver) && seen.insert(ver.clone()) {
                let stable = !ver.contains('-');
                result.push(LoaderVersion {
                    version: ver,
                    stable,
                });
            }
        }
        result.sort_by(|a, b| compare_loader_versions(&b.version, &a.version));
        Ok(result)
    }

    async fn liteloader_catalog(&self) -> Result<HashMap<String, Vec<LiteLoaderArtifact>>, String> {
        let data = self
            .get_bytes(&self.lite_catalog_url, LOADER_METADATA_LIMIT)
            .await?;
        parse_liteloader_catalog(&data)
    }

    async fn liteloader_versions(&self, game: &str) -> Result<Vec<LoaderVersion>, String> {
        let catalog = self.liteloader_catalog().await?;
        Ok(catalog
            .get(game)
            .map(|list| {
                list.iter()
                    .map(|a| LoaderVersion {
                        version: a.identifier.clone(),
                        stable: a.stable,
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn minecraft_versions(&self, loader: &str) -> Result<Vec<String>, String> {
        let mut games = Vec::new();
        match loader.trim().to_ascii_lowercase().as_str() {
            "vanilla" => {
                let data = self
                    .get_bytes(&self.manifest_url, LOADER_METADATA_LIMIT)
                    .await?;
                let manifest: VersionManifest = serde_json::from_slice(&data).map_err(|e| {
                    coded_error(
                        "install.loaderMetadata",
                        "invalid Minecraft version catalog",
                        Some(&e),
                    )
                })?;
                for v in manifest.versions {
                    games.push(v.base.id);
                }
            }
            "fabric" | "quilt" => {
                let base = if loader.trim().eq_ignore_ascii_case("Quilt") {
                    &self.quilt_base
                } else {
                    &self.fabric_base
                };
                let data = self
                    .get_bytes(&format!("{base}/versions/game"), LOADER_METADATA_LIMIT)
                    .await?;
                let versions: Vec<LoaderVersion> = serde_json::from_slice(&data).map_err(|e| {
                    coded_error(
                        "install.loaderMetadata",
                        "invalid loader Minecraft catalog",
                        Some(&e),
                    )
                })?;
                for v in versions {
                    games.push(v.version);
                }
            }
            "forge" => {
                for full in self.forge_maven_versions().await? {
                    if let Some((game, build)) = full.split_once('-') {
                        if safe_name(game)
                            && valid_loader_name(build)
                            && !legacy_forge_version(game)
                        {
                            games.push(game.to_string());
                        }
                    }
                }
            }
            "liteloader" => {
                let catalog = self.liteloader_catalog().await?;
                for (game, builds) in catalog {
                    if !builds.is_empty() {
                        games.push(game);
                    }
                }
                games.sort_by(|a, b| compare_loader_versions(b, a));
            }
            "neoforge" => {
                for build in self.neo_maven_versions("neoforge").await? {
                    if let Some(game) = neoforge_minecraft_version(&build) {
                        games.push(game);
                    }
                }
                for build in self.neo_maven_versions("forge").await? {
                    if let Some(suffix) = build.strip_prefix("1.20.1-") {
                        if valid_loader_name(suffix) {
                            games.push("1.20.1".to_string());
                            break;
                        }
                    }
                }
            }
            _ => {
                return Err(coded_error(
                    "install.loaderInvalid",
                    "unknown mod loader",
                    None,
                ))
            }
        }

        let mut result = Vec::with_capacity(games.len());
        let mut seen = HashSet::new();
        for g in games {
            if !safe_name(&g) {
                return Err(coded_error(
                    "install.loaderMetadata",
                    "loader catalog contains an unsafe Minecraft identifier",
                    None,
                ));
            }
            if seen.insert(g.clone()) {
                result.push(g);
            }
        }
        Ok(result)
    }

    pub async fn versions(
        &self,
        game_version: &str,
        loader: &str,
    ) -> Result<Vec<LoaderVersion>, String> {
        if !safe_name(game_version) {
            return Err(coded_error(
                "install.loaderInvalid",
                "select a valid Minecraft version",
                None,
            ));
        }
        match loader.trim().to_ascii_lowercase().as_str() {
            "vanilla" => Ok(Vec::new()),
            "fabric" | "quilt" => {
                let is_quilt = loader.trim().eq_ignore_ascii_case("Quilt");
                let base = if is_quilt {
                    &self.quilt_base
                } else {
                    &self.fabric_base
                };
                let url = format!(
                    "{base}/versions/loader/{}",
                    escape_path_segment(game_version)
                );
                let data = self.get_bytes(&url, LOADER_METADATA_LIMIT).await?;
                #[derive(Deserialize)]
                struct Entry {
                    loader: LoaderVersion,
                }
                let entries: Vec<Entry> = serde_json::from_slice(&data).map_err(|e| {
                    coded_error(
                        "install.loaderMetadata",
                        "invalid mod loader catalog",
                        Some(&e),
                    )
                })?;
                let mut result = Vec::with_capacity(entries.len());
                let mut seen = HashSet::new();
                for mut entry in entries {
                    if !valid_loader_name(&entry.loader.version) {
                        return Err(coded_error(
                            "install.loaderMetadata",
                            "loader catalog contains an invalid version",
                            None,
                        ));
                    }
                    if is_quilt {
                        entry.loader.stable = !entry.loader.version.contains('-');
                    }
                    if seen.insert(entry.loader.version.clone()) {
                        result.push(entry.loader);
                    }
                }
                if is_quilt {
                    result.sort_by(|a, b| compare_loader_versions(&b.version, &a.version));
                }
                Ok(result)
            }
            "neoforge" => self.neoforge_versions(game_version).await,
            "liteloader" => self.liteloader_versions(game_version).await,
            "forge" => {
                if legacy_forge_version(game_version) {
                    return Ok(Vec::new());
                }
                let versions = self.forge_maven_versions().await?;
                #[derive(Deserialize, Default)]
                struct Promotions {
                    #[serde(default)]
                    promos: HashMap<String, String>,
                }
                let promos: Promotions = self
                    .get_bytes(&self.promotions_url, 512 * 1024)
                    .await
                    .ok()
                    .and_then(|b| serde_json::from_slice(&b).ok())
                    .unwrap_or_default();
                let rec = promos
                    .promos
                    .get(&format!("{game_version}-recommended"))
                    .map(String::as_str)
                    .unwrap_or("");
                let prefix = format!("{game_version}-");
                let mut result = Vec::new();
                let mut seen = HashSet::new();
                for full in versions {
                    let Some(ver) = full.strip_prefix(&prefix) else {
                        continue;
                    };
                    if !valid_loader_name(ver) {
                        return Err(coded_error(
                            "install.loaderMetadata",
                            "Forge catalog contains an invalid version",
                            None,
                        ));
                    }
                    if seen.insert(ver.to_string()) {
                        result.push(LoaderVersion {
                            stable: ver == rec,
                            version: ver.to_string(),
                        });
                    }
                }
                result.sort_by(|a, b| compare_loader_versions(&b.version, &a.version));
                Ok(result)
            }
            _ => Err(coded_error(
                "install.loaderInvalid",
                "unknown mod loader",
                None,
            )),
        }
    }
}

pub fn parse_forge_maven_xml(data: &[u8]) -> Result<Vec<String>, String> {
    let text = std::str::from_utf8(data).map_err(|_| {
        coded_error("install.loaderMetadata", "invalid Forge Maven catalog", None)
    })?;
    let mut reader = Reader::from_str(text);
    reader.config_mut().trim_text(true);
    let mut path: Vec<String> = Vec::new();
    let mut versions: Vec<String> = Vec::new();
    let mut saw_versions_tag = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let name = e.local_name().as_ref().to_string();
                if path.as_slice() == ["metadata", "versioning"] && name == "versions" {
                    saw_versions_tag = true;
                }
                path.push(name);
            }
            Ok(Event::End(_)) => {
                path.pop();
            }
            Ok(Event::Text(t)) => {
                if path.as_slice() == ["metadata", "versioning", "versions", "version"] {
                    let v = t.as_ref().trim().to_string();
                    if !v.is_empty() {
                        versions.push(v);
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(coded_error(
                    "install.loaderMetadata",
                    "invalid Forge Maven catalog",
                    Some(&e),
                ))
            }
            _ => {}
        }
    }
    if !saw_versions_tag {
        return Err(coded_error(
            "install.loaderMetadata",
            "invalid Forge Maven catalog",
            None,
        ));
    }
    for v in &versions {
        if !valid_loader_name(v) {
            return Err(coded_error(
                "install.loaderMetadata",
                "Forge catalog contains an invalid version",
                None,
            ));
        }
    }
    Ok(versions)
}

#[derive(Debug, Clone, Default, Deserialize)]
struct LiteLoaderRepo {
    #[serde(default, rename = "type")]
    kind: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    stream: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawLiteLoaderArtifact {
    #[serde(default)]
    version: String,
    #[serde(default)]
    build: String,
    #[serde(default)]
    file: String,
    #[serde(default)]
    md5: String,
    #[serde(default)]
    stream: String,
    #[serde(default)]
    tweak_class: String,
    #[serde(default)]
    libraries: Vec<MinecraftLibrary>,
    #[serde(default)]
    timestamp: Option<Value>,
    #[serde(default)]
    last_successful_build: i32,
}

#[derive(Debug, Clone)]
struct LiteLoaderArtifact {
    raw: RawLiteLoaderArtifact,
    identifier: String,
    stable: bool,
    timestamp: i64,
    repository: LiteLoaderRepo,
}

#[derive(Deserialize)]
struct LiteLoaderStreamMap {
    #[serde(rename = "com.mumfrey:liteloader")]
    artifacts: Option<HashMap<String, RawLiteLoaderArtifact>>,
}

#[derive(Deserialize)]
struct LiteLoaderVersionEntry {
    #[serde(default)]
    repo: LiteLoaderRepo,
    artefacts: Option<LiteLoaderStreamMap>,
    snapshots: Option<LiteLoaderStreamMap>,
}

#[derive(Deserialize)]
struct LiteLoaderCatalogRoot {
    versions: Option<HashMap<String, LiteLoaderVersionEntry>>,
}

fn liteloader_md5_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[0-9a-fA-F]{1,32}$").unwrap())
}

fn liteloader_maven_ts_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[0-9]{8}\.[0-9]{6}$").unwrap())
}

fn parse_liteloader_catalog(data: &[u8]) -> Result<HashMap<String, Vec<LiteLoaderArtifact>>, String> {
    let root: LiteLoaderCatalogRoot = serde_json::from_slice(data).map_err(|e| {
        coded_error(
            "install.loaderMetadata",
            "invalid LiteLoader catalog",
            Some(&e),
        )
    })?;
    let versions = root.versions.ok_or_else(|| {
        coded_error("install.loaderMetadata", "invalid LiteLoader catalog", None)
    })?;
    let mut result = HashMap::with_capacity(versions.len());
    for (game, entry) in versions {
        if !safe_name(&game) {
            return Err(coded_error(
                "install.loaderMetadata",
                "LiteLoader catalog contains an unsafe Minecraft version",
                None,
            ));
        }
        let mut builds = Vec::new();
        let mut seen = HashSet::new();
        for (stream_opt, stream_name) in [
            (entry.artefacts.as_ref(), "RELEASE"),
            (entry.snapshots.as_ref(), "SNAPSHOT"),
        ] {
            let Some(stream) = stream_opt else {
                continue;
            };
            let Some(artifacts) = stream.artifacts.as_ref() else {
                return Err(coded_error(
                    "install.loaderMetadata",
                    "invalid LiteLoader artifact catalog",
                    None,
                ));
            };
            let mut keys: Vec<&String> = artifacts.keys().collect();
            keys.sort_by(|a, b| match ((*a == "latest"), (*b == "latest")) {
                (true, false) => std::cmp::Ordering::Less,
                (false, true) => std::cmp::Ordering::Greater,
                _ => a.cmp(b),
            });
            for key in keys {
                let mut raw = artifacts[key].clone();
                let ident = if raw.build.is_empty() {
                    raw.version.clone()
                } else {
                    raw.build.clone()
                };
                if !valid_loader_name(&raw.version)
                    || !valid_loader_name(&ident)
                    || !valid_loader_name(&raw.file)
                    || !raw.file.ends_with(".jar")
                    || !liteloader_md5_regex().is_match(&raw.md5)
                    || raw.tweak_class != LITELOADER_TWEAKER
                    || (!raw.stream.is_empty() && raw.stream != stream_name)
                {
                    return Err(coded_error(
                        "install.loaderMetadata",
                        "invalid LiteLoader artifact metadata",
                        None,
                    ));
                }
                let ts: i64 = match &raw.timestamp {
                    None | Some(Value::Null) => 0,
                    Some(Value::String(s)) => s.parse().map_err(|_| {
                        coded_error(
                            "install.loaderMetadata",
                            "invalid LiteLoader build timestamp",
                            None,
                        )
                    })?,
                    Some(Value::Number(n)) => n.as_i64().ok_or_else(|| {
                        coded_error(
                            "install.loaderMetadata",
                            "invalid LiteLoader build timestamp",
                            None,
                        )
                    })?,
                    _ => {
                        return Err(coded_error(
                            "install.loaderMetadata",
                            "invalid LiteLoader build timestamp",
                            None,
                        ))
                    }
                };
                if ts < 0 {
                    return Err(coded_error(
                        "install.loaderMetadata",
                        "invalid LiteLoader build timestamp",
                        None,
                    ));
                }
                raw.md5 = format!("{}{}", "0".repeat(32 - raw.md5.len()), raw.md5.to_ascii_lowercase());
                raw.stream = stream_name.to_string();
                if seen.insert(ident.clone()) {
                    builds.push(LiteLoaderArtifact {
                        raw,
                        identifier: ident,
                        stable: stream_name == "RELEASE",
                        timestamp: ts,
                        repository: entry.repo.clone(),
                    });
                }
            }
        }
        builds.sort_by(|a, b| {
            b.stable
                .cmp(&a.stable)
                .then_with(|| b.timestamp.cmp(&a.timestamp))
                .then_with(|| compare_loader_versions(&b.identifier, &a.identifier))
        });
        result.insert(game, builds);
    }
    Ok(result)
}

fn liteloader_https(address: &str) -> Result<String, String> {
    let mut parsed = url::Url::parse(address)
        .map_err(|e| coded_error("download.url", "invalid LiteLoader repository URL", Some(&e)))?;
    let host = crate::network::url_hostname(&parsed);
    if host == "dl.liteloader.com" && parsed.path().starts_with("/repo/") {
        let _ = parsed.set_host(Some("repo.mumfrey.com"));
        let rest = parsed.path().trim_start_matches("/repo/");
        parsed.set_path(&format!("/content/repositories/liteloader/{rest}"));
    }
    let final_host = crate::network::url_hostname(&parsed);
    if parsed.scheme() == "http" && !crate::network::is_loopback_host(&final_host) {
        let _ = parsed.set_scheme("https");
    }
    valid_download_url(parsed.as_str())?;
    Ok(parsed.to_string())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_loader_minecraft_versions(loader: String) -> Result<Vec<String>, String> {
    let services = LoaderServices::default();
    tokio::time::timeout(
        Duration::from_secs(45),
        services.minecraft_versions(&loader),
    )
    .await
    .map_err(|_| {
        coded_error(
            "install.loaderMetadata",
            "timed out retrieving mod loader catalog",
            None,
        )
    })?
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_loader_versions(
    game_version: String,
    loader: String,
) -> Result<Vec<LoaderVersion>, String> {
    let services = LoaderServices::default();
    tokio::time::timeout(
        Duration::from_secs(45),
        services.versions(&game_version, &loader),
    )
    .await
    .map_err(|_| {
        coded_error(
            "install.loaderMetadata",
            "timed out retrieving loader versions",
            None,
        )
    })?
}

fn validate_loader_profile(profile: &VersionMetadata, game_version: &str) -> Result<(), String> {
    if !safe_name(&profile.id)
        || profile.inherits_from != game_version
        || profile.main_class.trim().is_empty()
        || profile.main_class.contains([' ', '\t', '\r', '\n'])
        || profile.libraries.is_empty()
    {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "loader profile is invalid or incompatible with the selected Minecraft version",
            None,
        ));
    }
    Ok(())
}

fn loader_library_identity(name: &str) -> String {
    let (coord, ext) = match name.split_once('@') {
        Some((c, e)) if !e.is_empty() => (c, e),
        Some((c, _)) => (c, "jar"),
        None => (name, "jar"),
    };
    let parts: Vec<&str> = coord.split(':').collect();
    if parts.len() < 3 {
        return name.to_string();
    }
    let mut ident = format!("{}:{}@{ext}", parts[0], parts[1]);
    if parts.len() > 3 {
        ident.push(':');
        ident.push_str(&parts[3..].join(":"));
    }
    ident
}

pub fn merge_loader_profile(vanilla: &VersionMetadata, profile: &VersionMetadata) -> VersionMetadata {
    let mut merged = vanilla.clone();
    merged.id = profile.id.clone();
    merged.main_class = profile.main_class.clone();
    merged.inherits_from = vanilla.id.clone();
    merged.jar = vanilla.id.clone();
    if !profile.kind.is_empty() {
        merged.kind = profile.kind.clone();
    }
    merged.arguments.game.extend(profile.arguments.game.iter().cloned());
    merged.arguments.jvm.extend(profile.arguments.jvm.iter().cloned());
    if !profile.minecraft_arguments.is_empty() {
        merged.minecraft_arguments = profile.minecraft_arguments.clone();
        merged.arguments.game.clear();
    }
    if profile.java_version.major_version > merged.java_version.major_version {
        merged.java_version = profile.java_version.clone();
    }
    let mut positions: HashMap<String, usize> = HashMap::new();
    for (idx, lib) in merged.libraries.iter().enumerate() {
        positions.insert(loader_library_identity(&lib.name), idx);
    }
    for lib in &profile.libraries {
        let key = loader_library_identity(&lib.name);
        if let Some(&idx) = positions.get(&key) {
            merged.libraries[idx] = lib.clone();
        } else {
            positions.insert(key, merged.libraries.len());
            merged.libraries.push(lib.clone());
        }
    }
    merged
}

#[derive(Deserialize)]
struct ForgeInstallProfile {
    #[serde(default)]
    spec: i32,
    #[serde(default)]
    version: String,
    #[serde(default)]
    minecraft: String,
    #[serde(default)]
    json: String,
}

fn read_installer_entry(
    archive: &mut zip::ZipArchive<File>,
    name: &str,
    limit: usize,
) -> Result<Option<Vec<u8>>, String> {
    let idx = (0..archive.len()).find(|&i| {
        archive
            .by_index_raw(i)
            .map(|e| e.name() == name)
            .unwrap_or(false)
    });
    let Some(i) = idx else {
        return Ok(None);
    };
    let mut entry = archive.by_index(i).map_err(|e| {
        coded_error(
            "install.loaderProfileInvalid",
            "could not read Forge installer entry",
            Some(&e),
        )
    })?;
    if entry.size() > limit as u64 {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "Forge installer metadata is too large",
            None,
        ));
    }
    let mut data = Vec::new();
    (&mut entry)
        .take((limit + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                "could not read Forge installer entry",
                Some(&e),
            )
        })?;
    if data.len() > limit {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "Forge installer metadata is too large",
            None,
        ));
    }
    Ok(Some(data))
}

pub fn inspect_forge_installer(
    path: &Path,
    game_version: &str,
) -> Result<(VersionMetadata, i32), String> {
    let mut archive = open_bounded_zip(path, 20_000).map_err(|e| {
        coded_error(
            "install.loaderProfileInvalid",
            "Forge installer is not a valid archive",
            Some(&e),
        )
    })?;
    let install_data = read_installer_entry(&mut archive, "install_profile.json", LOADER_METADATA_LIMIT)?
        .ok_or_else(|| {
            coded_error(
                "install.loaderProfileInvalid",
                "Forge installer has no install profile",
                None,
            )
        })?;
    let install: ForgeInstallProfile = serde_json::from_slice(&install_data).map_err(|e| {
        coded_error(
            "install.loaderProfileInvalid",
            "invalid Forge install profile",
            Some(&e),
        )
    })?;
    if install.spec < 1 || install.json.is_empty() {
        return Err(legacy_forge_error());
    }
    if install.minecraft != game_version || !safe_name(&install.version) {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "Forge installer targets a different Minecraft version",
            None,
        ));
    }
    let entry_name = install.json.trim_start_matches('/');
    if Path::new(entry_name).is_absolute()
        || entry_name.contains('\\')
        || entry_name.contains(':')
        || entry_name.contains("..")
    {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "unsafe Forge profile path",
            None,
        ));
    }
    let prof_data = read_installer_entry(&mut archive, entry_name, LOADER_METADATA_LIMIT)?
        .ok_or_else(|| {
            coded_error(
                "install.loaderProfileInvalid",
                "Forge installer has no client profile",
                None,
            )
        })?;
    let profile: VersionMetadata = serde_json::from_slice(&prof_data).map_err(|e| {
        coded_error(
            "install.loaderProfileInvalid",
            "invalid Forge client profile",
            Some(&e),
        )
    })?;
    if profile.id != install.version {
        return Err(coded_error(
            "install.loaderProfileInvalid",
            "Forge install and launch profiles disagree",
            None,
        ));
    }
    validate_loader_profile(&profile, game_version)?;

    let mut java_major = 8i32;
    if let Ok(Some(manifest_bytes)) =
        read_installer_entry(&mut archive, "META-INF/MANIFEST.MF", 64 * 1024)
    {
        let unfolded = String::from_utf8_lossy(&manifest_bytes).replace("\r\n ", "");
        for line in unfolded.split('\n') {
            let Some(rest) = line.strip_prefix("Main-Class:") else {
                continue;
            };
            let class_path = format!("{}.class", rest.trim().replace('.', "/"));
            if let Ok(Some(class_bytes)) =
                read_installer_entry(&mut archive, &class_path, 4 * 1024 * 1024)
            {
                if class_bytes.len() >= 8
                    && u32::from_be_bytes([
                        class_bytes[0],
                        class_bytes[1],
                        class_bytes[2],
                        class_bytes[3],
                    ]) == 0xCAFE_BABE
                {
                    let version_u16 = u16::from_be_bytes([class_bytes[6], class_bytes[7]]) as i32;
                    let major = version_u16 - 44;
                    if major > java_major {
                        java_major = major;
                    }
                }
            }
        }
    }
    Ok((profile, java_major))
}

fn verify_loader_sha1(path: &Path, expected: &str) -> Result<(), String> {
    if !valid_sha1_hex(expected) {
        return Err(coded_error(
            "download.integrity",
            "invalid loader checksum",
            None,
        ));
    }
    let mut file = File::open(path).map_err(|e| {
        coded_error(
            "install.loaderDownload",
            "could not read the downloaded loader",
            Some(&e),
        )
    })?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 32 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| {
            coded_error(
                "install.loaderDownload",
                "could not verify downloaded loader",
                Some(&e),
            )
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    if !hex::encode(hasher.finalize()).eq_ignore_ascii_case(expected) {
        return Err(coded_error(
            "download.integrity",
            "downloaded loader checksum does not match the official artifact",
            None,
        ));
    }
    Ok(())
}

struct LauncherProfileBackup {
    filename: &'static str,
    data: Vec<u8>,
    readonly: bool,
}

fn prepare_forge_launcher_profiles(root: &Path) -> Result<Vec<LauncherProfileBackup>, String> {
    let mut backups = Vec::new();
    for filename in [
        "launcher_profiles.json",
        "launcher_profiles_microsoft_store.json",
    ] {
        let path = contained_path(root, filename)?;
        let mut file = match File::open(&path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => {
                return Err(coded_error(
                    "install.loaderProfileInvalid",
                    "could not read existing launcher profiles",
                    Some(&e),
                ))
            }
        };
        let meta = file.metadata().map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                "existing launcher profiles cannot be safely preserved",
                Some(&e),
            )
        })?;
        if !meta.is_file() || meta.len() > LOADER_METADATA_LIMIT as u64 {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                "existing launcher profiles cannot be safely preserved",
                None,
            ));
        }
        let mut data = Vec::new();
        (&mut file)
            .take((LOADER_METADATA_LIMIT + 1) as u64)
            .read_to_end(&mut data)
            .map_err(|e| {
                coded_error(
                    "install.loaderProfileInvalid",
                    "existing launcher profiles cannot be safely preserved",
                    Some(&e),
                )
            })?;
        if serde_json::from_slice::<serde::de::IgnoredAny>(&data).is_err() {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                "existing launcher profiles contain invalid JSON",
                None,
            ));
        }
        backups.push(LauncherProfileBackup {
            filename,
            data,
            readonly: meta.permissions().readonly(),
        });
    }
    if backups.is_empty() {
        let path = contained_path(root, "launcher_profiles.json")?;
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        let mut f = opts.open(&path).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                "could not create a launcher profile for Forge",
                Some(&e),
            )
        })?;
        f.write_all(br#"{"profiles":{},"settings":{}}"#).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                "could not initialize launcher profiles",
                Some(&e),
            )
        })?;
    }
    Ok(backups)
}

fn restore_forge_launcher_profiles(
    root: &Path,
    backups: &[LauncherProfileBackup],
) -> Result<(), String> {
    for backup in backups {
        let path = contained_path(root, backup.filename)?;
        atomic_write_bytes(&path, &backup.data, true).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                "could not restore existing launcher profiles after Forge installation",
                Some(&e),
            )
        })?;
        if backup.readonly {
            if let Ok(mut perms) = fs::metadata(&path).map(|m| m.permissions()) {
                perms.set_readonly(true);
                let _ = fs::set_permissions(&path, perms);
            }
        }
    }
    Ok(())
}

async fn append_tail_stream<R: tokio::io::AsyncRead + Unpin>(
    mut reader: R,
    tail: Arc<std::sync::Mutex<Vec<u8>>>,
    limit: usize,
) {
    let mut buf = [0u8; 4096];
    while let Ok(n) = reader.read(&mut buf).await {
        if n == 0 {
            break;
        }
        if let Ok(mut guard) = tail.lock() {
            if n >= limit {
                guard.clear();
                guard.extend_from_slice(&buf[n - limit..n]);
            } else {
                guard.extend_from_slice(&buf[..n]);
                if guard.len() > limit {
                    let drain = guard.len() - limit;
                    guard.drain(..drain);
                }
            }
        }
    }
}

async fn run_cancellable_java(
    executable: &Path,
    args: &[String],
    working_dir: &Path,
    cancel_rx: &watch::Receiver<bool>,
    limit: usize,
) -> (Result<(), String>, Vec<u8>) {
    let mut cmd = Command::new(executable);
    cmd.args(args)
        .current_dir(working_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return (Err(format!("failed to start Java installer: {e}")), Vec::new()),
    };
    let tail = Arc::new(std::sync::Mutex::new(Vec::with_capacity(limit.min(4096))));
    let out_handle = child.stdout.take().map(|s| {
        let t = tail.clone();
        tokio::spawn(async move { append_tail_stream(s, t, limit).await })
    });
    let err_handle = child.stderr.take().map(|s| {
        let t = tail.clone();
        tokio::spawn(async move { append_tail_stream(s, t, limit).await })
    });

    let mut rx = cancel_rx.clone();
    let timeout_fut = tokio::time::sleep(Duration::from_secs(10 * 60));
    tokio::pin!(timeout_fut);

    let run_res = loop {
        if is_cancelled(&rx) {
            let _ = child.start_kill();
            let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
            break Err("cancelled".to_string());
        }
        tokio::select! {
            wait_res = child.wait() => {
                match wait_res {
                    Ok(status) if status.success() => break Ok(()),
                    Ok(status) => break Err(format!("installer exited with code {}", status.code().unwrap_or(-1))),
                    Err(e) => break Err(format!("installer error: {e}")),
                }
            }
            _ = rx.changed() => {
                let _ = child.start_kill();
                let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
                break Err("cancelled".to_string());
            }
            _ = &mut timeout_fut => {
                let _ = child.start_kill();
                let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
                break Err("installer timed out".to_string());
            }
        }
    };

    let _ = tokio::time::timeout(Duration::from_secs(3), async {
        if let Some(h) = out_handle {
            let _ = h.await;
        }
        if let Some(h) = err_handle {
            let _ = h.await;
        }
    })
    .await;

    let log_bytes = tail.lock().map(|g| g.clone()).unwrap_or_default();
    (run_res, log_bytes)
}

async fn resolve_forge_java(
    requested: &str,
    required: i32,
    cancel_rx: &watch::Receiver<bool>,
) -> Result<(String, i32), String> {
    let min_req = required.max(8);
    let res = tokio::time::timeout(
        Duration::from_secs(15),
        resolve_loader_java_runtime(requested, min_req, "Forge"),
    )
    .await;
    if is_cancelled(cancel_rx) {
        return Err(coded_error(
            "install.cancelled",
            "Forge installation was cancelled",
            None,
        ));
    }
    match res {
        Ok(Ok(status)) => {
            if status.major < 8 {
                let exe = java_version_executable(Path::new(&status.path));
                let _ = parse_java_major(""); // keep consistent
                let _ = exe;
                return Err(coded_error(
                    "install.javaVersion",
                    "the selected Java version is too old for this Forge installer",
                    None,
                ));
            }
            Ok((status.path, status.major))
        }
        Ok(Err(err)) => {
            let code = if err.starts_with("[launch.javaVersion]") {
                "install.javaVersion"
            } else {
                "install.javaMissing"
            };
            Err(coded_error(
                code,
                "could not select a compatible Java runtime for this Forge installer",
                Some(&err),
            ))
        }
        Err(_) => Err(coded_error(
            "install.javaMissing",
            "could not select a compatible Java runtime for this Forge installer",
            None,
        )),
    }
}

impl LoaderServices {
    async fn install_lightweight(
        &self,
        request: &InstallRequest,
        vanilla: &VersionMetadata,
        root: &Path,
        reporter: &Arc<ProgressReporter>,
        loader: &str,
        base_url: &str,
        loader_coord: &str,
    ) -> Result<VersionMetadata, String> {
        reporter.phase("loader", &format!("{loader} {}", request.loader_version), &[]);
        let address = format!(
            "{base_url}/versions/loader/{}/{}/profile/json",
            escape_path_segment(&request.version),
            escape_path_segment(&request.loader_version)
        );
        let data = self.get_bytes(&address, LOADER_METADATA_LIMIT).await?;
        let mut profile: VersionMetadata = serde_json::from_slice(&data).map_err(|e| {
            coded_error(
                "install.loaderMetadata",
                &format!("invalid {loader} launch profile"),
                Some(&e),
            )
        })?;
        validate_loader_profile(&profile, &request.version)?;
        let expected_coord = format!("{loader_coord}{}", request.loader_version);
        if !profile.libraries.iter().any(|l| l.name == expected_coord) {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                &format!("{loader} profile does not contain the selected loader"),
                None,
            ));
        }

        for lib in &mut profile.libraries {
            if lib.downloads.artifact.path.is_empty() {
                lib.downloads.artifact.path = loader_maven_path(&lib.name)?;
            }
            contained_path(root, &format!("libraries/{}", lib.downloads.artifact.path))?;
            if lib.downloads.artifact.url.is_empty() {
                let base = if lib.url.is_empty() {
                    "https://libraries.minecraft.net/"
                } else {
                    lib.url.as_str()
                };
                lib.downloads.artifact.url = format!(
                    "{}/{}",
                    base.trim_end_matches('/'),
                    escape_maven_path(&lib.downloads.artifact.path)
                );
            }
            valid_download_url(&lib.downloads.artifact.url)?;
            if lib.downloads.artifact.sha1.is_empty() {
                lib.downloads.artifact.sha1 =
                    self.artifact_sha1(&lib.downloads.artifact.url).await?;
            } else if !valid_sha1_hex(&lib.downloads.artifact.sha1) {
                return Err(coded_error(
                    "download.integrity",
                    &format!("invalid {loader} artifact checksum"),
                    None,
                ));
            }
        }

        let profile_path = contained_path(
            root,
            &format!("versions/{}/{}.json", profile.id, profile.id),
        )?;
        atomic_write_bytes(&profile_path, &data, false).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                &format!("could not save {loader} launch profile"),
                Some(&e),
            )
        })?;
        Ok(merge_loader_profile(vanilla, &profile))
    }

    async fn install_maven_loader(
        &self,
        request: &InstallRequest,
        vanilla: &VersionMetadata,
        root: &Path,
        cancel_rx: &watch::Receiver<bool>,
        reporter: &Arc<ProgressReporter>,
        loader: &str,
        jar_url: &str,
        full_version: &str,
        short_version: &str,
    ) -> Result<VersionMetadata, String> {
        let (java, java_major) = resolve_forge_java(
            &request.java_path,
            vanilla.java_version.major_version,
            cancel_rx,
        )
        .await?;
        let failure_code = if loader == "NeoForge" {
            "install.neoforgeFailed"
        } else {
            "install.forgeFailed"
        };
        let loader_slug = loader.to_ascii_lowercase();
        reporter.phase("loader", &format!("{loader} {}", request.loader_version), &[]);
        let checksum = self.artifact_sha1(jar_url).await?;
        let installer_path = contained_path(
            root,
            &format!(".schema/installers/{loader_slug}-{full_version}-installer.jar"),
        )?;
        let spec = DownloadSpec {
            url: jar_url.to_string(),
            sha1: checksum.clone(),
            ..Default::default()
        };
        let label = installer_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        download_verified_file(
            &self.client,
            &spec,
            "",
            &installer_path,
            0,
            cancel_rx,
            Some((reporter.as_ref(), &label)),
            None,
        )
        .await?;
        verify_loader_sha1(&installer_path, &checksum)?;

        let (profile, required_java) = inspect_forge_installer(&installer_path, &request.version)?;
        let short_pat = format!("(?:^|-){}(?:$|-)", regex::escape(short_version));
        let short_re = Regex::new(&short_pat).map_err(|_| {
            coded_error("install.loaderInvalid", "invalid Forge version", None)
        })?;
        if !short_re.is_match(&profile.id) {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                &format!("{loader} installer profile does not match the selected loader version"),
                None,
            ));
        }
        if java_major < required_java {
            return Err(coded_error(
                "install.javaVersion",
                &format!(
                    "this {loader} installer requires Java {required_java} or newer; selected Java is {java_major}"
                ),
                None,
            ));
        }

        let backups = prepare_forge_launcher_profiles(root)?;
        let work_base = contained_path(root, ".schema/installer-work")?;
        fs::create_dir_all(&work_base).map_err(|e| {
            let _ = restore_forge_launcher_profiles(root, &backups);
            coded_error(
                failure_code,
                &format!("could not prepare {loader} installer workspace"),
                Some(&e),
            )
        })?;
        let mut rnd = [0u8; 8];
        let _ = getrandom::fill(&mut rnd);
        let work = work_base.join(format!("{loader_slug}-{}", hex::encode(rnd)));
        if let Err(e) = fs::create_dir(&work) {
            let _ = restore_forge_launcher_profiles(root, &backups);
            return Err(coded_error(
                failure_code,
                &format!("could not create {loader} installer workspace"),
                Some(&e),
            ));
        }
        struct WorkCleanup(PathBuf);
        impl Drop for WorkCleanup {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _work_guard = WorkCleanup(work.clone());

        reporter.phase("loader", &format!("{loader} installer"), &[]);
        let arguments = vec![
            "-Djava.awt.headless=true".to_string(),
            format!("-Djava.io.tmpdir={}", work.display()),
            format!("-Duser.home={}", work.display()),
            "-jar".to_string(),
            installer_path.to_string_lossy().into_owned(),
            "--installClient".to_string(),
            root.to_string_lossy().into_owned(),
        ];
        let (run_res, log_bytes) = run_cancellable_java(
            Path::new(&java),
            &arguments,
            &work,
            cancel_rx,
            INSTALLER_LOG_LIMIT,
        )
        .await;

        let restore_res = restore_forge_launcher_profiles(root, &backups);
        let log_relative = format!("logs/{loader_slug}-installer.log");
        let log_write_res = contained_path(root, &log_relative).and_then(|lp| {
            atomic_write_bytes(&lp, &log_bytes, false).map_err(|e| e.to_string())
        });

        if is_cancelled(cancel_rx) || run_res.as_ref().err().map(|e| e == "cancelled").unwrap_or(false)
        {
            return Err(coded_error(
                "install.cancelled",
                &format!("{loader} installation was cancelled"),
                None,
            ));
        }
        if let Err(err) = run_res {
            return Err(coded_error(
                failure_code,
                &format!("{loader} installer failed; see {log_relative}"),
                Some(&err),
            ));
        }
        restore_res?;
        if let Err(e) = log_write_res {
            return Err(coded_error(
                failure_code,
                &format!("could not save the {loader} installer log"),
                Some(&e),
            ));
        }

        let profile_path = contained_path(
            root,
            &format!("versions/{}/{}.json", profile.id, profile.id),
        )?;
        let installed_data = fs::read(&profile_path).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                &format!("{loader} installer did not create its launch profile"),
                Some(&e),
            )
        })?;
        if installed_data.len() > LOADER_METADATA_LIMIT {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                &format!("installed {loader} profile is too large"),
                None,
            ));
        }
        let mut installed: VersionMetadata = serde_json::from_slice(&installed_data).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                &format!("installed {loader} profile is invalid"),
                Some(&e),
            )
        })?;
        if installed.id != profile.id {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                &format!("installed {loader} profile does not match the selected installer"),
                None,
            ));
        }
        validate_loader_profile(&installed, &request.version)?;

        for lib in &mut installed.libraries {
            if lib.downloads.artifact.path.is_empty() {
                lib.downloads.artifact.path = loader_maven_path(&lib.name)?;
            }
            let lib_path = contained_path(root, &format!("libraries/{}", lib.downloads.artifact.path))?;
            let mut file = match File::open(&lib_path) {
                Ok(f) => f,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => {
                    return Err(coded_error(
                        "install.loaderProfileInvalid",
                        "could not read installed Forge library",
                        Some(&e),
                    ))
                }
            };
            let mut hasher = Sha1::new();
            let mut size: i64 = 0;
            let mut buf = [0u8; 32 * 1024];
            loop {
                let n = file.read(&mut buf).map_err(|e| {
                    coded_error(
                        "install.loaderProfileInvalid",
                        "could not verify installed Forge library",
                        Some(&e),
                    )
                })?;
                if n == 0 {
                    break;
                }
                size += n as i64;
                hasher.update(&buf[..n]);
            }
            let actual = hex::encode(hasher.finalize());
            if lib.downloads.artifact.size > 0 && lib.downloads.artifact.size != size {
                return Err(coded_error(
                    "download.integrity",
                    "installed Forge library size does not match metadata",
                    None,
                ));
            }
            if !lib.downloads.artifact.sha1.is_empty()
                && !actual.eq_ignore_ascii_case(&lib.downloads.artifact.sha1)
            {
                return Err(coded_error(
                    "download.integrity",
                    "installed Forge library checksum does not match metadata",
                    None,
                ));
            }
            lib.downloads.artifact.sha1 = actual;
            lib.downloads.artifact.size = size;
        }
        Ok(merge_loader_profile(vanilla, &installed))
    }

    async fn liteloader_artifact_url(
        &self,
        game: &str,
        artifact: &LiteLoaderArtifact,
    ) -> Result<String, String> {
        let mut repo = artifact.repository.clone();
        if artifact.raw.stream == "RELEASE" && repo.kind == "m2" {
            if let Ok(parsed) = url::Url::parse(&repo.url) {
                if crate::network::url_hostname(&parsed) == "dl.liteloader.com" {
                    repo.kind = "ivy".to_string();
                    repo.url = "https://dl.liteloader.com/versions/".to_string();
                }
            }
        }
        if artifact.raw.stream == "SNAPSHOT" && repo.stream != "SNAPSHOT" {
            repo = LiteLoaderRepo {
                kind: "m2".to_string(),
                url: LITELOADER_SNAPSHOT_REPO.to_string(),
                stream: "SNAPSHOT".to_string(),
            };
        }
        let base = liteloader_https(&repo.url)?;
        let mut base = format!("{}/com/mumfrey/liteloader/", base.trim_end_matches('/'));
        match repo.kind.as_str() {
            "ivy" => Ok(format!(
                "{base}{}/{}",
                escape_path_segment(game),
                escape_path_segment(&artifact.raw.file)
            )),
            "m2" => {
                base.push_str(&format!("{}/", escape_path_segment(&artifact.raw.version)));
                if artifact.raw.stream != "SNAPSHOT" {
                    return Ok(format!("{base}{}", escape_path_segment(&artifact.raw.file)));
                }
                let data = self
                    .get_bytes(&format!("{base}maven-metadata.xml"), LOADER_METADATA_LIMIT)
                    .await?;
                let (ver, snap_ts, snap_build) = parse_liteloader_snapshot_xml(&data)?;
                if ver != artifact.raw.version
                    || !liteloader_maven_ts_regex().is_match(&snap_ts)
                    || snap_build <= 0
                    || !artifact.raw.version.ends_with("-SNAPSHOT")
                {
                    return Err(coded_error(
                        "install.loaderMetadata",
                        "invalid LiteLoader snapshot Maven metadata",
                        None,
                    ));
                }
                let (stamp, build) = if artifact.raw.last_successful_build > 0 {
                    if artifact.timestamp <= 0 {
                        return Err(coded_error(
                            "install.loaderMetadata",
                            "LiteLoader snapshot timestamp is missing",
                            None,
                        ));
                    }
                    let dt = DateTime::<Utc>::from_timestamp(artifact.timestamp, 0).ok_or_else(
                        || {
                            coded_error(
                                "install.loaderMetadata",
                                "LiteLoader snapshot timestamp is invalid",
                                None,
                            )
                        },
                    )?;
                    (
                        dt.format("%Y%m%d.%H%M%S").to_string(),
                        artifact.raw.last_successful_build,
                    )
                } else {
                    (snap_ts, snap_build)
                };
                let filename = format!(
                    "liteloader-{}-{stamp}-{build}-release.jar",
                    artifact.raw.version.trim_end_matches("-SNAPSHOT")
                );
                Ok(format!("{base}{}", escape_path_segment(&filename)))
            }
            _ => Err(coded_error(
                "install.loaderMetadata",
                "unknown LiteLoader repository layout",
                None,
            )),
        }
    }

    async fn install_liteloader(
        &self,
        request: &InstallRequest,
        vanilla: &VersionMetadata,
        root: &Path,
        cancel_rx: &watch::Receiver<bool>,
        reporter: &Arc<ProgressReporter>,
    ) -> Result<VersionMetadata, String> {
        let catalog = self.liteloader_catalog().await?;
        let builds = catalog.get(&request.version).ok_or_else(|| {
            coded_error(
                "install.loaderInvalid",
                "LiteLoader build is incompatible with the selected Minecraft version",
                None,
            )
        })?;
        let selected = builds
            .iter()
            .find(|a| a.identifier == request.loader_version)
            .or_else(|| builds.iter().find(|a| a.raw.version == request.loader_version))
            .cloned()
            .ok_or_else(|| {
                coded_error(
                    "install.loaderInvalid",
                    "LiteLoader build is incompatible with the selected Minecraft version",
                    None,
                )
            })?;

        let mut profile = VersionMetadata {
            id: format!("liteloader-{}-{}", request.version, selected.identifier),
            inherits_from: request.version.clone(),
            main_class: "net.minecraft.launchwrapper.Launch".to_string(),
            ..Default::default()
        };
        if !safe_name(&profile.id) {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                "LiteLoader profile identifier is too long",
                None,
            ));
        }
        reporter.phase("loader", &format!("LiteLoader {}", selected.identifier), &[]);
        let address = self.liteloader_artifact_url(&request.version, &selected).await?;
        let loader_coord = format!("com.mumfrey:liteloader:{}", selected.identifier);
        let artifact_path = loader_maven_path(&loader_coord)?;
        let path = contained_path(root, &format!("libraries/{artifact_path}"))?;
        let mut spec = DownloadSpec {
            url: address,
            path: artifact_path,
            md5: selected.raw.md5.clone(),
            ..Default::default()
        };
        let label = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        download_verified_file(
            &self.client,
            &spec,
            "",
            &path,
            0,
            cancel_rx,
            Some((reporter.as_ref(), &label)),
            None,
        )
        .await?;
        if !verify_file(&path, spec.size, &spec.sha1, &spec.md5) {
            return Err(coded_error(
                "download.integrity",
                "LiteLoader artifact does not match its official MD5",
                None,
            ));
        }
        let mut f = File::open(&path).map_err(|e| e.to_string())?;
        let mut hasher = Sha1::new();
        let mut sz: i64 = 0;
        let mut buf = [0u8; 32 * 1024];
        loop {
            let n = f.read(&mut buf).map_err(|e| {
                coded_error(
                    "download.integrity",
                    "could not verify the installed LiteLoader artifact",
                    Some(&e),
                )
            })?;
            if n == 0 {
                break;
            }
            sz += n as i64;
            hasher.update(&buf[..n]);
        }
        spec.size = sz;
        spec.sha1 = hex::encode(hasher.finalize());

        let mut loader_lib = MinecraftLibrary {
            name: loader_coord,
            ..Default::default()
        };
        loader_lib.downloads.artifact = spec;
        profile.libraries.push(loader_lib);

        for mut lib in selected.raw.libraries.clone() {
            let art_path = loader_maven_path(&lib.name)?;
            let mut base = if lib.url.is_empty() {
                if lib.name.starts_with("org.ow2.asm:")
                    || lib.name.starts_with("net.sf.jopt-simple:")
                {
                    "https://repo.maven.apache.org/maven2/".to_string()
                } else {
                    "https://libraries.minecraft.net/".to_string()
                }
            } else {
                lib.url.clone()
            };
            base = liteloader_https(&base)?;
            let art_url = format!(
                "{}/{}",
                base.trim_end_matches('/'),
                escape_maven_path(&art_path)
            );
            let sha1 = self.artifact_sha1(&art_url).await?;
            lib.downloads.artifact.path = art_path;
            lib.downloads.artifact.url = art_url;
            lib.downloads.artifact.sha1 = sha1;
            profile.libraries.push(lib);
        }

        if !vanilla.arguments.game.is_empty() {
            profile.arguments.game = vec![json!("--tweakClass"), json!(LITELOADER_TWEAKER)];
        } else {
            if vanilla.minecraft_arguments.trim().is_empty() {
                return Err(coded_error(
                    "install.loaderProfileInvalid",
                    "Minecraft launch arguments are missing",
                    None,
                ));
            }
            profile.minecraft_arguments = format!(
                "{} --tweakClass {LITELOADER_TWEAKER}",
                vanilla.minecraft_arguments
            );
        }
        validate_loader_profile(&profile, &request.version)?;
        let data = serde_json::to_vec_pretty(&profile).map_err(|e| e.to_string())?;
        let profile_path = contained_path(
            root,
            &format!("versions/{}/{}.json", profile.id, profile.id),
        )?;
        atomic_write_bytes(&profile_path, &data, false).map_err(|e| {
            coded_error(
                "install.loaderProfileInvalid",
                "could not save LiteLoader launch profile",
                Some(&e),
            )
        })?;
        Ok(merge_loader_profile(vanilla, &profile))
    }

    async fn install_loader(
        &self,
        request: &InstallRequest,
        vanilla: &VersionMetadata,
        root: &Path,
        cancel_rx: &watch::Receiver<bool>,
        reporter: &Arc<ProgressReporter>,
    ) -> Result<VersionMetadata, String> {
        if request.loader.is_empty() || request.loader.eq_ignore_ascii_case("Vanilla") {
            return Ok(vanilla.clone());
        }
        validate_loader_request(request)?;
        if vanilla.id != request.version {
            return Err(coded_error(
                "install.loaderProfileInvalid",
                "loader base version does not match the selected game",
                None,
            ));
        }
        match request.loader.to_ascii_lowercase().as_str() {
            "fabric" => {
                self.install_lightweight(
                    request,
                    vanilla,
                    root,
                    reporter,
                    "Fabric",
                    &self.fabric_base,
                    "net.fabricmc:fabric-loader:",
                )
                .await
            }
            "quilt" => {
                self.install_lightweight(
                    request,
                    vanilla,
                    root,
                    reporter,
                    "Quilt",
                    &self.quilt_base,
                    "org.quiltmc:quilt-loader:",
                )
                .await
            }
            "forge" => {
                if legacy_forge_version(&request.version) {
                    return Err(legacy_forge_error());
                }
                let prefix = format!("{}-", request.version);
                let full_version = if request.loader_version.starts_with(&prefix) {
                    request.loader_version.clone()
                } else {
                    format!("{prefix}{}", request.loader_version)
                };
                if !safe_name(&full_version) {
                    return Err(coded_error(
                        "install.loaderInvalid",
                        "invalid Forge version",
                        None,
                    ));
                }
                let enc = escape_path_segment(&full_version);
                let jar_url = format!(
                    "{}/net/minecraftforge/forge/{enc}/forge-{enc}-installer.jar",
                    self.forge_base
                );
                let short = full_version.strip_prefix(&prefix).unwrap_or(&full_version);
                self.install_maven_loader(
                    request,
                    vanilla,
                    root,
                    cancel_rx,
                    reporter,
                    "Forge",
                    &jar_url,
                    &full_version,
                    short,
                )
                .await
            }
            "neoforge" => {
                let (artifact, version, build) = neoforge_coordinate(request)?;
                let enc = escape_path_segment(&version);
                let jar_url = format!(
                    "{}/releases/net/neoforged/{artifact}/{enc}/{artifact}-{enc}-installer.jar",
                    self.neo_base
                );
                self.install_maven_loader(
                    request,
                    vanilla,
                    root,
                    cancel_rx,
                    reporter,
                    "NeoForge",
                    &jar_url,
                    &version,
                    &build,
                )
                .await
            }
            "liteloader" => {
                self.install_liteloader(request, vanilla, root, cancel_rx, reporter)
                    .await
            }
            _ => Err(coded_error(
                "install.loaderInvalid",
                "unknown mod loader",
                None,
            )),
        }
    }
}

fn parse_liteloader_snapshot_xml(data: &[u8]) -> Result<(String, String, i32), String> {
    let text = std::str::from_utf8(data).map_err(|_| {
        coded_error(
            "install.loaderMetadata",
            "invalid LiteLoader snapshot Maven metadata",
            None,
        )
    })?;
    let mut reader = Reader::from_str(text);
    reader.config_mut().trim_text(true);
    let mut path: Vec<String> = Vec::new();
    let mut version = String::new();
    let mut ts = String::new();
    let mut build: i32 = 0;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                path.push(e.local_name().as_ref().to_string());
            }
            Ok(Event::End(_)) => {
                path.pop();
            }
            Ok(Event::Text(t)) => {
                let val = t.as_ref().trim().to_string();
                match path.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
                    ["metadata", "version"] => version = val,
                    ["metadata", "versioning", "snapshot", "timestamp"] => ts = val,
                    ["metadata", "versioning", "snapshot", "buildNumber"] => {
                        build = val.parse().unwrap_or(0);
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(coded_error(
                    "install.loaderMetadata",
                    "invalid LiteLoader snapshot Maven metadata",
                    Some(&e),
                ))
            }
            _ => {}
        }
    }
    Ok((version, ts, build))
}

struct NativeArchive {
    path: PathBuf,
    exclude: Vec<String>,
}

fn library_tasks(
    metadata: &VersionMetadata,
    root: &Path,
) -> Result<(Vec<DownloadTask>, Vec<String>, Vec<NativeArchive>), String> {
    let mut tasks = Vec::new();
    let mut class_path = Vec::new();
    let mut natives = Vec::new();
    let mut seen = HashSet::new();

    for library in &metadata.libraries {
        if !rules_allow(&library.rules, None) {
            continue;
        }
        let mut artifact = library.downloads.artifact.clone();
        if artifact.path.is_empty() && !library.name.is_empty() && library.downloads.classifiers.is_empty() {
            let p = maven_path(&library.name)?;
            if artifact.url.is_empty() {
                let base = if library.url.is_empty() {
                    "https://libraries.minecraft.net/"
                } else {
                    library.url.as_str()
                };
                artifact.url = format!("{}/{p}", base.trim_end_matches('/'));
            }
            artifact.path = p;
        }
        if !artifact.path.is_empty() {
            let full = contained_path(root, &format!("libraries/{}", artifact.path))?;
            if seen.insert(full.clone()) {
                class_path.push(full.to_string_lossy().into_owned());
                tasks.push(DownloadTask::new(artifact, full));
            }
        }
        if let Some(classifier_tmpl) = library.natives.get(minecraft_os()) {
            if !classifier_tmpl.is_empty() {
                let arch_bits = if architecture_id() == "386" { "32" } else { "64" };
                let classifier = classifier_tmpl.replace("${arch}", arch_bits);
                let Some(spec) = library.downloads.classifiers.get(&classifier) else {
                    return Err(coded_error(
                        "download.metadata",
                        "native library classifier is missing",
                        None,
                    ));
                };
                let full = contained_path(root, &format!("libraries/{}", spec.path))?;
                if seen.insert(full.clone()) {
                    tasks.push(DownloadTask::new(spec.clone(), full.clone()));
                }
                natives.push(NativeArchive {
                    path: full,
                    exclude: library.extract.exclude.clone(),
                });
            }
        }
    }
    Ok((tasks, class_path, natives))
}

fn extract_native(
    archive_path: &Path,
    directory: &Path,
    exclude: &[String],
    cancel_rx: &watch::Receiver<bool>,
) -> Result<(), String> {
    let mut archive = open_bounded_zip(archive_path, 20_000).map_err(|e| {
        coded_error(
            "install.natives",
            "could not open native library archive",
            Some(&e),
        )
    })?;
    let mut total: u64 = 0;
    for i in 0..archive.len() {
        if is_cancelled(cancel_rx) {
            return Err(coded_error("install.cancelled", "download was cancelled", None));
        }
        let mut entry = archive.by_index(i).map_err(|e| {
            coded_error(
                "install.natives",
                "could not read native library archive",
                Some(&e),
            )
        })?;
        let name = entry.name().replace('\\', "/");
        if name.starts_with("META-INF/") || exclude.iter().any(|p| name.starts_with(p)) {
            continue;
        }
        let dest = contained_path(directory, &name)?;
        if !zip_entry_is_supported_file(&entry) {
            return Err(coded_error(
                "install.path",
                "native archive contains a symbolic link",
                None,
            ));
        }
        if entry.is_dir() {
            fs::create_dir_all(&dest)
                .map_err(|e| coded_error("install.write", "could not create native dir", Some(&e)))?;
            continue;
        }
        let sz = entry.size();
        total = total.saturating_add(sz);
        if sz > 64 * 1024 * 1024 || total > 256 * 1024 * 1024 {
            return Err(coded_error(
                "install.natives",
                "native archive exceeds extraction limit",
                None,
            ));
        }
        let parent = dest.parent().ok_or_else(|| {
            coded_error("install.natives", "missing native parent directory", None)
        })?;
        let (mut tmp_file, tmp_path) =
            create_unique_file(parent, ".schema-native-", ".part", false).map_err(|e| {
                coded_error(
                    "install.natives",
                    "could not extract native library",
                    Some(&e),
                )
            })?;
        let mut guard = TempGuard {
            path: Some(tmp_path.clone()),
        };
        let written = std::io::copy(&mut (&mut entry).take(sz + 1), &mut tmp_file).map_err(|e| {
            coded_error(
                "install.natives",
                "could not extract native library",
                Some(&e),
            )
        })?;
        if written != sz {
            return Err(coded_error(
                "install.natives",
                "native library entry size does not match archive",
                None,
            ));
        }
        tmp_file.sync_all().map_err(|e| {
            coded_error(
                "install.natives",
                "could not extract native library",
                Some(&e),
            )
        })?;
        drop(tmp_file);
        fs::rename(&tmp_path, &dest).map_err(|e| {
            coded_error(
                "install.natives",
                "could not extract native library",
                Some(&e),
            )
        })?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&dest, fs::Permissions::from_mode(0o755));
        }
        guard.path = None;
    }
    Ok(())
}

async fn install_assets(
    client: &reqwest::Client,
    metadata: &VersionMetadata,
    root: &Path,
    instance_dir: &Path,
    cancel_rx: &watch::Receiver<bool>,
    reporter: &Arc<ProgressReporter>,
) -> Result<(), String> {
    if metadata.asset_index.spec.url.is_empty() {
        return Ok(());
    }
    if !safe_name(&metadata.asset_index.spec.id) {
        return Err(coded_error(
            "download.metadata",
            "invalid asset index identifier",
            None,
        ));
    }
    let index_path = contained_path(
        root,
        &format!("assets/indexes/{}.json", metadata.asset_index.spec.id),
    )?;
    download_verified_file(
        client,
        &metadata.asset_index.spec,
        "",
        &index_path,
        32 * 1024 * 1024,
        cancel_rx,
        None,
        None,
    )
    .await?;
    let data = fs::read(&index_path).map_err(|e| e.to_string())?;
    let index: AssetIndex = serde_json::from_slice(&data).map_err(|e| {
        coded_error(
            "download.metadata",
            "invalid Minecraft asset index",
            Some(&e),
        )
    })?;

    let mut tasks = Vec::with_capacity(index.objects.len());
    let mut seen = HashSet::new();
    for obj in index.objects.values() {
        if !valid_sha1_hex(&obj.hash) {
            return Err(coded_error("download.metadata", "invalid asset hash", None));
        }
        if !seen.insert(obj.hash.clone()) {
            continue;
        }
        let prefix = &obj.hash[..2];
        let dest = contained_path(root, &format!("assets/objects/{prefix}/{}", obj.hash))?;
        let spec = DownloadSpec {
            url: format!("{}/{prefix}/{}", ASSET_BASE_URL.trim_end_matches('/'), obj.hash),
            sha1: obj.hash.clone(),
            size: obj.size,
            ..Default::default()
        };
        tasks.push(DownloadTask::new(spec, dest));
    }
    reporter.phase("assets", "", &tasks);
    download_group(
        client.clone(),
        tasks,
        6,
        1024 * 1024 * 1024,
        cancel_rx.clone(),
        Some(reporter.clone()),
        None,
    )
    .await?;

    if index.is_virtual || index.map_to_resources {
        for (name, obj) in &index.objects {
            if is_cancelled(cancel_rx) {
                return Err(coded_error("install.cancelled", "download was cancelled", None));
            }
            let prefix = &obj.hash[..2];
            let source = root.join("assets").join("objects").join(prefix).join(&obj.hash);
            let mut destinations = Vec::new();
            if index.is_virtual {
                destinations.push(contained_path(
                    root,
                    &format!("assets/virtual/{}/{name}", metadata.asset_index.spec.id),
                )?);
            }
            if index.map_to_resources {
                destinations.push(contained_path(instance_dir, &format!("resources/{name}"))?);
            }
            for dest in destinations {
                if verify_file(&dest, obj.size, &obj.hash, "") {
                    continue;
                }
                atomic_copy_file(&source, &dest)?;
            }
        }
    }
    Ok(())
}

fn walk_regular_files(dir: &Path, cancel_rx: &watch::Receiver<bool>, out: &mut Vec<InstalledFile>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| {
        coded_error(
            "install.natives",
            "could not verify extracted native files",
            Some(&e),
        )
    })?;
    for entry_res in entries {
        if is_cancelled(cancel_rx) {
            return Err(coded_error("install.cancelled", "download was cancelled", None));
        }
        let entry = entry_res.map_err(|e| {
            coded_error(
                "install.natives",
                "could not verify extracted native files",
                Some(&e),
            )
        })?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path).map_err(|e| {
            coded_error(
                "install.natives",
                "could not verify extracted native files",
                Some(&e),
            )
        })?;
        if meta.file_type().is_symlink() {
            return Err(coded_error(
                "install.path",
                "symbolic links are not supported in managed installation paths",
                None,
            ));
        }
        if meta.is_dir() {
            walk_regular_files(&path, cancel_rx, out)?;
        } else if meta.is_file() {
            out.push(InstalledFile {
                path: path.to_string_lossy().into_owned(),
                size: meta.len() as i64,
                sha1: String::new(),
            });
        }
    }
    Ok(())
}

pub async fn install_instance_impl(
    app: Option<AppHandle>,
    jobs: &InstallJobs,
    catalog_lock: &CatalogLock,
    console: &ConsoleManager,
    request: InstallRequest,
) -> Result<InstalledInstance, String> {
    install_instance_with_downloads(app, jobs, catalog_lock, console, request, Vec::new()).await
}

pub async fn install_instance_with_downloads(
    app: Option<AppHandle>,
    jobs: &InstallJobs,
    catalog_lock: &CatalogLock,
    console: &ConsoleManager,
    mut request: InstallRequest,
    extra_downloads: Vec<DownloadTask>,
) -> Result<InstalledInstance, String> {
    if request.loader.eq_ignore_ascii_case("Forge") && legacy_forge_version(&request.version) {
        return Err(legacy_forge_error());
    }
    if !safe_name(&request.instance_id) || !safe_name(&request.version) {
        return Err(coded_error(
            "install.invalid",
            "invalid Minecraft instance or version identifier",
            None,
        ));
    }
    if request.loader.is_empty() {
        request.loader = "Vanilla".to_string();
    }
    if !matches!(
        request.loader.as_str(),
        "Vanilla" | "Fabric" | "Forge" | "NeoForge" | "Quilt" | "LiteLoader"
    ) {
        return Err(coded_error(
            "install.loader",
            "unsupported mod loader",
            None,
        ));
    }
    validate_loader_request(&request)?;

    let root = installation_root(&request.game_directory)?;
    let instance_dir = contained_path(&root, &format!("instances/{}", request.instance_id))?;

    let cancel_rx = {
        let _guard = catalog_lock.0.lock().await;
        if console.instance_directory_running(&instance_dir) {
            return Err(coded_error(
                "content.running",
                "stop this Minecraft instance before installing a version",
                None,
            ));
        }
        jobs.register(
            &request.instance_id,
            "install.busy",
            "this instance is already downloading",
        )?
    };
    struct JobFinish<'a> {
        jobs: &'a InstallJobs,
        id: String,
    }
    impl<'a> Drop for JobFinish<'a> {
        fn drop(&mut self) {
            self.jobs.finish(&self.id);
        }
    }
    let _job_guard = JobFinish {
        jobs,
        id: request.instance_id.clone(),
    };

    let reporter = Arc::new(ProgressReporter::new(
        app,
        "minecraft:download",
        &request.instance_id,
    ));
    reporter.phase("metadata", "", &[]);

    let services = LoaderServices::default();
    let res = install_instance_inner(
        &request,
        &root,
        &instance_dir,
        &cancel_rx,
        &reporter,
        &services,
        catalog_lock,
        extra_downloads,
    )
    .await;

    match &res {
        Ok(_) => reporter.phase("complete", "", &[]),
        Err(err) => reporter.fail(err, is_cancelled(&cancel_rx)),
    }
    res
}

async fn install_instance_inner(
    request: &InstallRequest,
    root: &Path,
    instance_dir: &Path,
    cancel_rx: &watch::Receiver<bool>,
    reporter: &Arc<ProgressReporter>,
    services: &LoaderServices,
    catalog_lock: &CatalogLock,
    mut extra_downloads: Vec<DownloadTask>,
) -> Result<InstalledInstance, String> {
    let (manifest, _) =
        load_minecraft_manifest(catalog_lock, &services.client, &services.manifest_url, false).await?;
    let entry = manifest
        .versions
        .into_iter()
        .find(|v| v.base.id == request.version)
        .ok_or_else(|| {
            coded_error(
                "install.version",
                "Minecraft version is not in the official catalog",
                None,
            )
        })?;
    let metadata_bytes = fetch_json_bytes_with_client(
        &services.client,
        &entry.url,
        32 * 1024 * 1024,
        "download.network",
        "download.http",
        "download.metadata",
    )
    .await?;
    verify_bytes(&metadata_bytes, 0, &entry.sha1)?;
    let mut metadata: VersionMetadata = serde_json::from_slice(&metadata_bytes).map_err(|e| {
        coded_error(
            "download.metadata",
            "invalid Minecraft version metadata",
            Some(&e),
        )
    })?;
    if metadata.id != request.version || metadata.main_class.is_empty() {
        return Err(coded_error(
            "download.metadata",
            "invalid Minecraft version metadata",
            None,
        ));
    }
    let version_dir = contained_path(root, &format!("versions/{}", request.version))?;
    let meta_json_path = version_dir.join(format!("{}.json", request.version));
    atomic_write_bytes(&meta_json_path, &metadata_bytes, false).map_err(|e| {
        coded_error(
            "install.write",
            "could not save Minecraft version metadata",
            Some(&e),
        )
    })?;

    let client_spec = metadata.downloads.get("client").cloned().ok_or_else(|| {
        coded_error(
            "download.metadata",
            "Minecraft metadata has no client download",
            None,
        )
    })?;
    let client_path = version_dir.join(format!("{}.jar", request.version));
    let phase = if extra_downloads.is_empty() { "client" } else { "files" };
    extra_downloads.insert(0, DownloadTask::new(client_spec.clone(), client_path.clone()));
    reporter.phase(phase, &request.version, &extra_downloads);
    download_group(
        services.client.clone(),
        extra_downloads,
        6,
        1024 * 1024 * 1024,
        cancel_rx.clone(),
        Some(reporter.clone()),
        None,
    )
    .await?;

    if request.loader != "Vanilla" {
        reporter.phase("loader", &request.loader, &[]);
        metadata = services
            .install_loader(request, &metadata, root, cancel_rx, reporter)
            .await?;
    }
    if !safe_name(&metadata.id) || metadata.main_class.is_empty() {
        return Err(coded_error(
            "download.metadata",
            "mod loader returned invalid Minecraft metadata",
            None,
        ));
    }

    fs::create_dir_all(instance_dir.join("mods")).map_err(|e| {
        coded_error(
            "install.write",
            "could not create instance directory",
            Some(&e),
        )
    })?;
    let native_dir = contained_path(instance_dir, &format!("natives/{}", metadata.id))?;
    let (tasks, mut class_path, natives) = library_tasks(&metadata, root)?;
    reporter.phase("libraries", "", &tasks);
    download_group(
        services.client.clone(),
        tasks.clone(),
        6,
        1024 * 1024 * 1024,
        cancel_rx.clone(),
        Some(reporter.clone()),
        None,
    )
    .await?;
    class_path.push(client_path.to_string_lossy().into_owned());

    install_assets(
        &services.client,
        &metadata,
        root,
        instance_dir,
        cancel_rx,
        reporter,
    )
    .await?;

    reporter.phase("natives", "", &[]);
    fs::create_dir_all(&native_dir).map_err(|e| {
        coded_error(
            "install.natives",
            "could not create natives directory",
            Some(&e),
        )
    })?;
    for native in natives {
        let p = native.path;
        let nd = native_dir.clone();
        let ex = native.exclude;
        let rx = cancel_rx.clone();
        tokio::task::spawn_blocking(move || extract_native(&p, &nd, &ex, &rx))
            .await
            .map_err(|e| coded_error("install.natives", "native extraction failed", Some(&e)))??;
    }

    if let Some(logging) = metadata.logging.get("client") {
        if !logging.file.url.is_empty() {
            let name = if logging.file.id.is_empty() {
                &logging.file.path
            } else {
                &logging.file.id
            };
            let log_cfg_path = contained_path(root, &format!("assets/log_configs/{name}"))?;
            download_verified_file(
                &services.client,
                &logging.file,
                "",
                &log_cfg_path,
                8 * 1024 * 1024,
                cancel_rx,
                None,
                None,
            )
            .await?;
        }
    }
    if is_cancelled(cancel_rx) {
        return Err(coded_error("install.cancelled", "download was cancelled", None));
    }

    let java_major = if metadata.java_version.major_version > 0 {
        metadata.java_version.major_version
    } else {
        8
    };
    let installed = InstalledInstance {
        instance_id: request.instance_id.clone(),
        version: request.version.clone(),
        loader: request.loader.clone(),
        loader_version: request.loader_version.clone(),
        directory: instance_dir.to_string_lossy().into_owned(),
        version_id: metadata.id.clone(),
        java_major,
        installed_at: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        root_directory: root.to_string_lossy().into_owned(),
    };

    let mut files = vec![InstalledFile {
        path: client_path.to_string_lossy().into_owned(),
        size: client_spec.size,
        sha1: client_spec.sha1,
    }];
    for t in tasks {
        files.push(InstalledFile {
            path: t.path.to_string_lossy().into_owned(),
            size: t.spec.size,
            sha1: t.spec.sha1,
        });
    }
    walk_regular_files(&native_dir, cancel_rx, &mut files)?;

    if !metadata.asset_index.spec.url.is_empty() {
        files.push(InstalledFile {
            path: root
                .join("assets")
                .join("indexes")
                .join(format!("{}.json", metadata.asset_index.spec.id))
                .to_string_lossy()
                .into_owned(),
            size: metadata.asset_index.spec.size,
            sha1: metadata.asset_index.spec.sha1.clone(),
        });
    }
    if let Some(logging) = metadata.logging.get("client") {
        if !logging.file.url.is_empty() {
            let name = if logging.file.id.is_empty() {
                &logging.file.path
            } else {
                &logging.file.id
            };
            files.push(InstalledFile {
                path: root
                    .join("assets")
                    .join("log_configs")
                    .join(name)
                    .to_string_lossy()
                    .into_owned(),
                size: logging.file.size,
                sha1: logging.file.sha1.clone(),
            });
        }
    }

    let record = InstallRecord {
        instance: installed.clone(),
        platform: platform_id().to_string(),
        arch: architecture_id().to_string(),
        metadata,
        class_path,
        natives_directory: native_dir.to_string_lossy().into_owned(),
        files,
        complete: true,
    };
    let rec_data = serde_json::to_vec_pretty(&record).map_err(|e| e.to_string())?;
    atomic_write_bytes(&instance_dir.join(".schema-install.json"), &rec_data, false).map_err(|e| {
        coded_error(
            "install.write",
            "could not save completed instance record",
            Some(&e),
        )
    })?;
    Ok(installed)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn install_instance(
    app: AppHandle,
    jobs: tauri::State<'_, Arc<InstallJobs>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    request: InstallRequest,
) -> Result<InstalledInstance, String> {
    install_instance_impl(Some(app), &jobs, &catalog_lock, &console, request).await
}

#[tauri::command(rename_all = "camelCase")]
pub fn cancel_install(
    jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
) -> Result<(), String> {
    jobs.cancel(&instance_id);
    Ok(())
}

pub fn read_install_record(
    instance_id: &str,
    directory: &str,
) -> Result<Option<InstallRecord>, String> {
    let (Some(data), root) = read_install_record_data(instance_id, directory)? else {
        return Ok(None);
    };
    let Ok(record) = serde_json::from_slice::<InstallRecord>(&data) else {
        return Ok(None);
    };
    let want_dir = root.join("instances").join(instance_id);
    if !record.complete
        || record.instance.instance_id != instance_id
        || !same_install_path(&record.instance.root_directory, &root)
        || !same_install_path(&record.instance.directory, &want_dir)
        || record.platform != platform_id()
        || record.arch != architecture_id()
        || !safe_name(&record.instance.version_id)
        || record.metadata.main_class.is_empty()
        || record.class_path.is_empty()
    {
        return Ok(None);
    }

    let mut path_info: HashMap<&str, fs::Metadata> = HashMap::new();
    let all_paths = record
        .class_path
        .iter()
        .map(String::as_str)
        .chain(std::iter::once(record.natives_directory.as_str()))
        .chain(record.files.iter().map(|f| f.path.as_str()));
    for p_str in all_paths {
        if path_info.contains_key(p_str) {
            continue;
        }
        let cleaned_p = clean_path(Path::new(p_str));
        let Ok(rel) = cleaned_p.strip_prefix(&root) else {
            return Ok(None);
        };
        if contained_path(&root, &rel.to_string_lossy()).is_err() {
            return Ok(None);
        }
        let Ok(meta) = fs::metadata(&cleaned_p) else {
            return Ok(None);
        };
        path_info.insert(p_str, meta);
    }
    for f in &record.files {
        let Some(meta) = path_info.get(f.path.as_str()) else {
            return Ok(None);
        };
        if !meta.is_file() || (f.size > 0 && meta.len() as i64 != f.size) {
            return Ok(None);
        }
    }

    if !record.metadata.asset_index.spec.url.is_empty() {
        if !safe_name(&record.metadata.asset_index.spec.id) {
            return Ok(None);
        }
        let index_path = root
            .join("assets")
            .join("indexes")
            .join(format!("{}.json", record.metadata.asset_index.spec.id));
        let Some(idx_bytes) = read_verified_asset_index(&index_path, &record.metadata.asset_index.spec) else {
            return Ok(None);
        };
        let Ok(index) = serde_json::from_slice::<AssetIndex>(&idx_bytes) else {
            return Ok(None);
        };
        let objects_root = root.join("assets").join("objects");
        let Ok(obj_root_meta) = fs::symlink_metadata(&objects_root) else {
            return Ok(None);
        };
        if !obj_root_meta.is_dir() || obj_root_meta.file_type().is_symlink() {
            return Ok(None);
        }
        let mut seen = HashSet::new();
        let mut prefixes = HashSet::new();
        for (name, obj) in &index.objects {
            if index.is_virtual {
                let Ok(mp) = contained_path(
                    &root,
                    &format!("assets/virtual/{}/{name}", record.metadata.asset_index.spec.id),
                ) else {
                    return Ok(None);
                };
                let Ok(m) = fs::symlink_metadata(&mp) else {
                    return Ok(None);
                };
                if !m.is_file() || m.len() as i64 != obj.size {
                    return Ok(None);
                }
            }
            if index.map_to_resources {
                let Ok(mp) = contained_path(&want_dir, &format!("resources/{name}")) else {
                    return Ok(None);
                };
                let Ok(m) = fs::symlink_metadata(&mp) else {
                    return Ok(None);
                };
                if !m.is_file() || m.len() as i64 != obj.size {
                    return Ok(None);
                }
            }
            if !seen.insert(&obj.hash) {
                continue;
            }
            if !valid_sha1_hex(&obj.hash) {
                return Ok(None);
            }
            let prefix = &obj.hash[..2];
            if prefixes.insert(prefix) {
                let Ok(pm) = fs::symlink_metadata(objects_root.join(prefix)) else {
                    return Ok(None);
                };
                if !pm.is_dir() || pm.file_type().is_symlink() {
                    return Ok(None);
                }
            }
            let Ok(om) = fs::symlink_metadata(objects_root.join(prefix).join(&obj.hash)) else {
                return Ok(None);
            };
            if !om.is_file() || om.len() as i64 != obj.size {
                return Ok(None);
            }
        }
    }
    Ok(Some(record))
}

fn read_verified_asset_index(path: &Path, spec: &DownloadSpec) -> Option<Vec<u8>> {
    const LIMIT: usize = 32 * 1024 * 1024;
    let file = File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > LIMIT as u64
        || (spec.size > 0 && meta.len() != spec.size as u64)
    {
        return None;
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(LIMIT as u64 + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() > LIMIT || verify_bytes(&bytes, spec.size, &spec.sha1).is_err() {
        return None;
    }
    if !spec.md5.is_empty() && !hex::encode(md5::Md5::digest(&bytes)).eq_ignore_ascii_case(&spec.md5) {
        return None;
    }
    Some(bytes)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_installed_instance(
    instance_id: String,
    game_directory: String,
) -> Result<Option<InstalledInstance>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(read_install_record(&instance_id, &game_directory)?.map(|record| record.instance))
    })
    .await
    .map_err(|e| coded_error("install.inspect", "could not inspect the installation", Some(&e)))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_index_verifies_the_same_bytes_it_returns() {
        let contents = br#"{"objects":{}}"#;
        let (mut file, path) =
            create_unique_file(&std::env::temp_dir(), "schema-asset-index-", ".json", false).unwrap();
        let _cleanup = TempGuard::new(path.clone());
        file.write_all(contents).unwrap();
        drop(file);
        let mut spec = DownloadSpec {
            size: contents.len() as i64,
            sha1: hex::encode(Sha1::digest(contents)),
            md5: hex::encode(md5::Md5::digest(contents)),
            ..Default::default()
        };
        assert_eq!(read_verified_asset_index(&path, &spec).as_deref(), Some(contents.as_slice()));
        spec.md5 = "0".repeat(32);
        assert!(read_verified_asset_index(&path, &spec).is_none());
    }
    use std::cmp::Ordering;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    #[test]
    fn loader_version_comparisons_and_maven_paths_match_contract() {
        assert_eq!(compare_loader_versions("0.16.10", "0.16.9"), Ordering::Greater);
        assert_eq!(compare_loader_versions("1.0.0", "1.0.0-rc.1"), Ordering::Greater);
        assert_eq!(
            compare_loader_versions("1.0.0+build.10", "1.0.0+build.2"),
            Ordering::Greater
        );
        assert!(legacy_forge_version("1.12.2"));
        assert!(!legacy_forge_version("1.13"));
        assert!(!legacy_forge_version("26.1"));

        assert_eq!(neoforge_minecraft_version("21.4.80-beta").as_deref(), Some("1.21.4"));
        assert_eq!(neoforge_minecraft_version("20.1.10").as_deref(), None);
        assert_eq!(neoforge_minecraft_version("26.1.0.4").as_deref(), Some("26.1"));
        assert_eq!(
            neoforge_minecraft_version("0.25w14a.1").as_deref(),
            Some("25w14a")
        );

        assert_eq!(
            loader_maven_path("net.fabricmc:intermediary:1.14.4 Pre-Release 5").unwrap(),
            "net/fabricmc/intermediary/1.14.4 Pre-Release 5/intermediary-1.14.4 Pre-Release 5.jar"
        );
        assert_eq!(
            maven_path("org.lwjgl:lwjgl:3.3.3:natives-windows").unwrap(),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar"
        );
    }

    #[test]
    fn parse_forge_maven_xml_extracts_versions() {
        let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
<metadata>
  <versioning>
    <versions>
      <version>1.21.4-54.1.0</version>
      <version>1.20.1-47.3.0</version>
    </versions>
  </versioning>
</metadata>"#;
        let vers = parse_forge_maven_xml(xml).unwrap();
        assert_eq!(vers, vec!["1.21.4-54.1.0", "1.20.1-47.3.0"]);
    }

    #[test]
    fn inspect_forge_installer_and_merge_profile() {
        let tmp = std::env::temp_dir().join(format!("schema-forge-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let jar = tmp.join("forge-installer.jar");

        // Minimal class file header with Java 17 bytecode major (44 + 17 = 61 = 0x003D)
        let mut cls = vec![0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 61];
        cls.extend_from_slice(&[0u8; 4]);

        {
            let f = File::create(&jar).unwrap();
            let mut zw = ZipWriter::new(f);
            zw.start_file("install_profile.json", SimpleFileOptions::default()).unwrap();
            zw.write_all(br#"{"spec":1,"version":"1.21.4-forge-54.1.0","minecraft":"1.21.4","json":"/version.json"}"#).unwrap();
            zw.start_file("version.json", SimpleFileOptions::default()).unwrap();
            zw.write_all(br#"{"id":"1.21.4-forge-54.1.0","inheritsFrom":"1.21.4","mainClass":"cpw.mods.bootstraplauncher.BootstrapLauncher","libraries":[{"name":"net.minecraftforge:forge:1.21.4-54.1.0"}]}"#).unwrap();
            zw.start_file("META-INF/MANIFEST.MF", SimpleFileOptions::default()).unwrap();
            zw.write_all(b"Manifest-Version: 1.0\r\nMain-Class: net.minecraftforge.installer.SimpleInstaller\r\n").unwrap();
            zw.start_file("net/minecraftforge/installer/SimpleInstaller.class", SimpleFileOptions::default()).unwrap();
            zw.write_all(&cls).unwrap();
            zw.finish().unwrap();
        }

        let (profile, req_java) = inspect_forge_installer(&jar, "1.21.4").unwrap();
        assert_eq!(profile.id, "1.21.4-forge-54.1.0");
        assert_eq!(req_java, 17);

        let vanilla = VersionMetadata {
            id: "1.21.4".into(),
            main_class: "net.minecraft.client.main.Main".into(),
            libraries: vec![MinecraftLibrary {
                name: "com.google.guava:guava:32.1.2-jre".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let merged = merge_loader_profile(&vanilla, &profile);
        assert_eq!(merged.libraries.len(), 2);
        assert_eq!(merged.inherits_from, "1.21.4");
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn read_install_record_validates_files_and_containment() {
        let tmp = std::env::temp_dir().join(format!("schema-rec-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let inst_dir = tmp.join("instances").join("demo");
        let lib_file = tmp.join("libraries").join("demo.jar");
        let natives_dir = inst_dir.join("natives").join("1.21.4");
        fs::create_dir_all(&natives_dir).unwrap();
        fs::create_dir_all(lib_file.parent().unwrap()).unwrap();
        fs::write(&lib_file, b"jarbytes").unwrap();

        let rec = InstallRecord {
            instance: InstalledInstance {
                instance_id: "demo".into(),
                version: "1.21.4".into(),
                loader: "Vanilla".into(),
                loader_version: String::new(),
                directory: inst_dir.to_string_lossy().into_owned(),
                version_id: "1.21.4".into(),
                java_major: 21,
                installed_at: "2026-01-01T00:00:00Z".into(),
                root_directory: tmp.to_string_lossy().into_owned(),
            },
            platform: platform_id().into(),
            arch: architecture_id().into(),
            metadata: VersionMetadata {
                id: "1.21.4".into(),
                main_class: "net.minecraft.client.main.Main".into(),
                ..Default::default()
            },
            class_path: vec![lib_file.to_string_lossy().into_owned()],
            natives_directory: natives_dir.to_string_lossy().into_owned(),
            files: vec![InstalledFile {
                path: lib_file.to_string_lossy().into_owned(),
                size: 8,
                sha1: String::new(),
            }],
            complete: true,
        };
        fs::write(
            inst_dir.join(".schema-install.json"),
            serde_json::to_vec(&rec).unwrap(),
        )
        .unwrap();

        let game_directory = tmp.to_string_lossy().into_owned();
        let loaded = tauri::async_runtime::block_on(get_installed_instance(
            "demo".into(),
            game_directory.clone(),
        ))
        .unwrap()
        .unwrap();
        assert_eq!(loaded.version_id, "1.21.4");

        // Size mismatch invalidates record
        fs::write(&lib_file, b"tampered-size").unwrap();
        let reloaded =
            tauri::async_runtime::block_on(get_installed_instance("demo".into(), game_directory))
                .unwrap();
        assert!(reloaded.is_none());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn rule_arch_matches_handles_arm64_and_x64_aliases() {
        assert!(rule_arch_matches("arm64", "aarch64"));
        assert!(rule_arch_matches("aarch64", "arm64"));
        assert!(rule_arch_matches("x86_64", "x86_64"));
        assert!(rule_arch_matches("amd64", "x86_64"));
        assert!(!rule_arch_matches("x86", "x86_64"));
        assert!(!rule_arch_matches("arm64", "x86_64"));
    }
}
