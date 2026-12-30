use crate::downloads::{
    download_group, download_verified_file, is_cancelled, DownloadSpec, DownloadTask, InstallJobs,
    ProgressReporter,
};
use crate::console::ConsoleManager;
use crate::error::coded_error;
use crate::java::InstalledInstance;
use crate::minecraft::{install_instance_impl, CatalogLock, InstallRequest};
use crate::network::{
    build_download_http_client, read_limited_body, valid_download_url, verify_file, USER_AGENT,
};
use crate::paths::{
    atomic_write_bytes, contained_path, create_unique_file, installation_root, safe_name,
    settings_data_path, TempDirGuard, TempGuard,
};
use crate::zip_safety::{open_bounded_zip, zip_entry_is_supported_file};
use base64::Engine;
use image::imageops::FilterType;
use image::{GenericImageView, ImageFormat};
use reqwest::header::{ACCEPT, USER_AGENT as REQ_USER_AGENT};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha1::Digest as Sha1Digest;
use sha2::Sha256;
use std::fs::{self, File};
use std::io::{Cursor, Read};
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, SystemTime};
use tauri::AppHandle;
use url::Url;

const MODRINTH_API: &str = "https://api.modrinth.com/v2";
const CURSEFORGE_PROXY: &str = "https://schema-launcher-curseforge.ander-schema.workers.dev/v1";

pub(crate) fn curseforge_base() -> Result<String, String> {
    let runtime = std::env::var("SCHEMA_CURSEFORGE_PROXY_URL").ok();
    let base = [runtime.as_deref(), option_env!("SCHEMA_CURSEFORGE_PROXY_URL")]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|value| !value.is_empty())
        .unwrap_or(CURSEFORGE_PROXY)
        .trim_end_matches('/');
    let valid = Url::parse(base).ok().is_some_and(|url| {
        url.has_host() && url.username().is_empty() && url.password().is_none()
            && url.query().is_none() && url.fragment().is_none()
            && (url.scheme() == "https" || (url.scheme() == "http"
                && crate::network::is_loopback_host(&crate::network::url_hostname(&url))))
    });
    if valid {
        Ok(base.to_owned())
    } else {
        Err(coded_error("catalog.apiKeyMissing", "CurseForge proxy URL is missing or invalid", None))
    }
}
static CATALOG_METADATA_CLIENT: LazyLock<reqwest::Client> =
    LazyLock::new(|| build_download_http_client(Duration::from_secs(25)));

// Url::join would drop the /v1, /v2 segment of a base without a trailing slash.
fn api_url(base: &str, path: &str) -> Result<Url, String> {
    Url::parse(&format!("{base}/{}", path.trim_start_matches('/'))).map_err(|e| e.to_string())
}

fn extract_screenshot_urls(raw_array: Option<&Value>, featured: Option<&str>) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut push_valid = |candidate: Option<&str>| {
        let Some(raw) = candidate.map(str::trim).filter(|s| !s.is_empty()) else {
            return;
        };
        if valid_download_url(raw)
            .map(|parsed| parsed.scheme() == "https")
            .unwrap_or(false)
            && seen.insert(raw.to_string())
        {
            out.push(raw.to_string());
        }
    };
    if let Some(arr) = raw_array.and_then(|v| v.as_array()) {
        for entry in arr {
            if let Some(s) = entry.as_str() {
                push_valid(Some(s));
            } else if let Some(obj) = entry.as_object() {
                let primary = obj.get("url").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty());
                let raw_url = obj.get("raw_url").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty());
                let thumb = obj.get("thumbnailUrl").and_then(|v| v.as_str());
                // Modrinth gallery entries put `_350.webp` in `url` and full resolution in `raw_url`.
                push_valid(raw_url.or(primary).or(thumb));
            }
        }
    }
    push_valid(featured);
    out
}
fn extract_curseforge_logo_url(item: &serde_json::Value) -> String {
    let Some(logo) = item.get("logo") else {
        return String::new();
    };
    let primary = logo.get("url").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
    let thumb = logo.get("thumbnailUrl").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
    primary.or(thumb).unwrap_or("").to_string()
}

pub(crate) const MAX_CATALOG_ICON_BYTES: usize = 4 * 1024 * 1024;
const MAX_CATALOG_ICON_DIM: u32 = 256;
const MAX_CATALOG_ICON_SOURCE_DIM: u32 = 4096;
const MAX_CATALOG_ICON_CACHE_ENTRIES: usize = 256;
const MAX_SCHEMA_PRESET_BYTES: usize = 1536 * 1024;

pub async fn modrinth_projects_by_hash(
    hashes: &[String],
) -> Result<std::collections::HashMap<String, String>, String> {
    let response = CATALOG_METADATA_CLIENT
        .post(api_url(MODRINTH_API, "version_files")?)
        .header(REQ_USER_AGENT, USER_AGENT)
        .json(&serde_json::json!({ "hashes": hashes, "algorithm": "sha512" }))
        .send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?;
    let bytes = read_limited_body(response, 16 * 1024 * 1024)
        .await.map_err(|_| "Could not read Modrinth fingerprint response")?;
    let matches: std::collections::HashMap<String, Value> =
        serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
    Ok(matches.into_iter().filter_map(|(hash, version)| {
        let project = version["project_id"].as_str()?;
        catalog_id_valid(project).then(|| (hash, project.to_string()))
    }).collect())
}

pub async fn curseforge_files_by_fingerprint(
    fingerprints: &[u32],
) -> Result<Vec<(u32, String, String, i64)>, String> {
    let response = CATALOG_METADATA_CLIENT
        .post(api_url(&curseforge_base()?, "fingerprints/432")?)
        .header(REQ_USER_AGENT, USER_AGENT)
        .json(&serde_json::json!({ "fingerprints": fingerprints }))
        .send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?;
    let bytes = read_limited_body(response, 16 * 1024 * 1024)
        .await.map_err(|_| "Could not read CurseForge fingerprint response")?;
    let result: Value = serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
    Ok(result["data"]["exactMatches"].as_array().into_iter().flatten().filter_map(|entry| {
        let file = &entry["file"];
        let fingerprint = u32::try_from(file["fileFingerprint"].as_u64()?).ok()?;
        let id = file["modId"].as_u64()?.to_string();
        let sha1 = file["hashes"].as_array()?.iter().find(|hash| hash["algo"].as_u64() == Some(1))?;
        Some((fingerprint, id, sha1["value"].as_str()?.to_string(), file["fileLength"].as_i64()?))
    }).collect())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProject {
    pub id: String,
    pub source: String,
    pub kind: String,
    pub title: String,
    pub slug: String,
    pub description: String,
    #[serde(rename = "iconURL", alias = "iconUrl")]
    pub icon_url: String,
    pub downloads: i64,
    #[serde(rename = "webURL", alias = "webUrl")]
    pub web_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub screenshots: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub categories: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub game_versions: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub loaders: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchRequest {
    pub source: String,
    pub kind: String,
    pub query: String,
    pub game_version: String,
    pub loader: String,
    pub offset: usize,
    pub limit: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchResult {
    pub projects: Vec<CatalogProject>,
    pub total: usize,
    pub offset: usize,
    pub limit: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProjectFile {
    pub id: String,
    pub name: String,
    pub url: String,
    pub size: i64,
    pub primary: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sha1: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sha512: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub md5: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogDependency {
    pub project_id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub version_id: String,
    #[serde(rename = "type")]
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProjectVersion {
    pub id: String,
    pub project_id: String,
    pub source: String,
    pub name: String,
    pub version_number: String,
    #[serde(default)]
    pub game_versions: Vec<String>,
    #[serde(default)]
    pub loaders: Vec<String>,
    pub published: String,
    #[serde(default)]
    pub release_channel: String,
    #[serde(default)]
    pub files: Vec<CatalogProjectFile>,
    #[serde(default)]
    pub dependencies: Vec<CatalogDependency>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogInstallRequest {
    pub source: String,
    pub project_id: String,
    pub version_id: String,
    pub kind: String,
    pub instance_id: String,
    pub game_directory: String,
    pub java_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogInstalledFile {
    pub path: String,
    pub name: String,
    pub project_id: String,
    pub version_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogInstallResult {
    pub instance_id: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed: Option<InstalledInstance>,
    pub files: Vec<CatalogInstalledFile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minecraft_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loader: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModRecord {
    pub source: String,
    pub project_id: String,
    pub version_id: String,
    pub file: CatalogProjectFile,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub game_versions: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub loaders: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dependencies: Vec<CatalogDependency>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CatalogRegistry {
    #[serde(default)]
    pub mods: Vec<CatalogModRecord>,
}

pub fn load_catalog_registry(instance_dir: &Path) -> Result<CatalogRegistry, String> {
    let registry_path = instance_dir.join(".schema-catalog.json");
    if !registry_path.exists() {
        return Ok(CatalogRegistry::default());
    }
    let data = fs::read(&registry_path)
        .map_err(|e| coded_error("catalog.record", "could not read installed mod registry", Some(&e)))?;
    if data.len() > 4 * 1024 * 1024 {
        return Err(coded_error("catalog.record", "installed mod registry exceeds size limit", None));
    }
    serde_json::from_slice(&data)
        .map_err(|e| coded_error("catalog.record", "installed mod registry is damaged", Some(&e)))
}

pub fn save_catalog_registry(instance_dir: &Path, registry: &CatalogRegistry) -> Result<(), String> {
    let registry_path = instance_dir.join(".schema-catalog.json");
    let data = serde_json::to_vec_pretty(registry)
        .map_err(|e| coded_error("catalog.record", "could not serialize mod registry", Some(&e)))?;
    atomic_write_bytes(&registry_path, &data, false)
        .map_err(|e| coded_error("catalog.write", "could not save installed mod registry", Some(&e)))
}

fn publish_catalog_mod(
    staged: &Path,
    target: &Path,
    instance_dir: &Path,
    registry: &CatalogRegistry,
) -> Result<(), String> {
    let write_error = |e| coded_error("catalog.write", "could not replace mod file", Some(&e));
    let mut backup = None;
    match fs::symlink_metadata(target) {
        Ok(meta) if meta.is_file() => {
            let (file, path) = create_unique_file(
                target.parent().ok_or_else(|| write_error(std::io::ErrorKind::InvalidInput.into()))?,
                ".schema-mod-backup-", ".tmp", false,
            ).map_err(write_error)?;
            drop(file);
            let guard = TempGuard::new(path.clone());
            fs::copy(target, &path).map_err(write_error)?;
            backup = Some((path, guard));
        }
        Ok(_) => return Err(write_error(std::io::ErrorKind::InvalidInput.into())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(write_error(e)),
    }

    fs::rename(staged, target).map_err(write_error)?;
    if let Err(error) = save_catalog_registry(instance_dir, registry) {
        let rollback = if let Some((path, mut guard)) = backup {
            let result = fs::rename(&path, target);
            guard.path = None;
            result.map_err(|e| format!("{e}; previous mod saved at {}", path.display()))
        } else {
            fs::remove_file(target).map_err(|e| e.to_string())
        };
        return match rollback {
            Ok(()) => Err(error),
            Err(rollback_error) => Err(coded_error(
                "catalog.write", "could not restore mod after registry write failed",
                Some(&format!("{error}; {rollback_error}")),
            )),
        };
    }
    Ok(())
}

pub fn catalog_id_valid(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub fn normalize_catalog_loader(loader: &str) -> String {
    match loader.to_ascii_lowercase().as_str() {
        "fabric" => "fabric".to_string(),
        "forge" => "forge".to_string(),
        "neoforge" => "neoforge".to_string(),
        "quilt" => "quilt".to_string(),
        "liteloader" => "liteloader".to_string(),
        _ => String::new(),
    }
}

pub fn curse_loader_type(loader: &str) -> &'static str {
    match loader.to_ascii_lowercase().as_str() {
        "forge" => "1",
        "fabric" => "4",
        "quilt" => "5",
        "neoforge" => "6",
        _ => "0",
    }
}

pub fn curse_loader_name(code: i64) -> Option<&'static str> {
    match code {
        1 => Some("forge"),
        4 => Some("fabric"),
        5 => Some("quilt"),
        6 => Some("neoforge"),
        _ => None,
    }
}

pub fn version_matches_game_version(versions: &[String], target: &str) -> bool {
    let target = target.trim();
    if target.is_empty() {
        return true;
    }
    versions.iter().any(|v| v.trim().eq_ignore_ascii_case(target))
}

pub fn version_matches_loader(loaders: &[String], target: &str) -> bool {
    let norm = normalize_catalog_loader(target);
    if norm.is_empty() {
        return true;
    }
    loaders
        .iter()
        .any(|l| normalize_catalog_loader(l) == norm)
}

pub fn extract_curseforge_versions_and_loaders(
    item: &Value,
    target_game_version: &str,
    target_loader_code: i64,
    require_loader: bool,
) -> (Vec<String>, Vec<String>, bool) {
    let mut game_versions = Vec::new();
    let mut loaders = Vec::new();
    let mut seen_gv = std::collections::HashSet::new();
    let mut seen_loaders = std::collections::HashSet::new();
    let target_gv = target_game_version.trim();
    let mut matched_pair = target_gv.is_empty() && (!require_loader || target_loader_code == 0);
    let mut has_index_metadata = false;

    if let Some(indexes) = item.get("latestFilesIndexes").and_then(|v| v.as_array()) {
        if !indexes.is_empty() {
            has_index_metadata = true;
        }
        for idx in indexes {
            let gv = idx
                .get("gameVersion")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            let loader_code = idx.get("modLoader").and_then(|v| v.as_i64()).unwrap_or(0);
            if !gv.is_empty() && seen_gv.insert(gv.to_ascii_lowercase()) {
                game_versions.push(gv.to_string());
            }
            if let Some(loader_str) = curse_loader_name(loader_code) {
                if seen_loaders.insert(loader_str.to_string()) {
                    loaders.push(loader_str.to_string());
                }
            }
            let gv_ok = target_gv.is_empty() || gv.eq_ignore_ascii_case(target_gv);
            let loader_ok =
                !require_loader || target_loader_code == 0 || loader_code == target_loader_code;
            if gv_ok && loader_ok {
                matched_pair = true;
            }
        }
    }

    if let Some(files) = item.get("latestFiles").and_then(|v| v.as_array()) {
        if !files.is_empty() {
            has_index_metadata = true;
        }
        for f in files {
            let mut file_has_gv = target_gv.is_empty();
            let mut file_has_loader = !require_loader || target_loader_code == 0;
            if let Some(gvs) = f.get("gameVersions").and_then(|v| v.as_array()) {
                for entry in gvs.iter().filter_map(|v| v.as_str()).map(str::trim) {
                    if entry.is_empty() {
                        continue;
                    }
                    let norm_loader = normalize_catalog_loader(entry);
                    if !norm_loader.is_empty() {
                        if seen_loaders.insert(norm_loader.clone()) {
                            loaders.push(norm_loader.clone());
                        }
                        if require_loader
                            && target_loader_code != 0
                            && curse_loader_name(target_loader_code) == Some(norm_loader.as_str())
                        {
                            file_has_loader = true;
                        }
                    } else if entry.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
                        if seen_gv.insert(entry.to_ascii_lowercase()) {
                            game_versions.push(entry.to_string());
                        }
                        if !target_gv.is_empty() && entry.eq_ignore_ascii_case(target_gv) {
                            file_has_gv = true;
                        }
                    }
                }
            }
            if file_has_gv && file_has_loader {
                matched_pair = true;
            }
        }
    }

    let compatible = if has_index_metadata { matched_pair } else { true };
    (game_versions, loaders, compatible)
}

fn valid_catalog_icon_url(address: &str) -> Result<Url, String> {
    let parsed = Url::parse(address).map_err(|e| coded_error("catalog.iconURL", "invalid public catalog image URL", Some(&e)))?;
    if address.len() > 4096
        || address.trim() != address
        || parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
    {
        return Err(coded_error("catalog.iconURL", "invalid public catalog image URL", None));
    }
    match parsed.host_str().unwrap_or("") {
        "cdn.modrinth.com" | "media.forgecdn.net" | "edge.forgecdn.net" => Ok(parsed),
        _ => Err(coded_error("catalog.iconURL", "unsupported catalog image host", None)),
    }
}

pub fn catalog_icon_data_url(data: &[u8]) -> Option<String> {
    if data.is_empty() || data.len() > MAX_CATALOG_ICON_BYTES {
        return None;
    }
    let mut reader = image::ImageReader::new(Cursor::new(data)).with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_CATALOG_ICON_SOURCE_DIM);
    limits.max_image_height = Some(MAX_CATALOG_ICON_SOURCE_DIM);
    reader.limits(limits);
    let img = reader.decode().ok()?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 || w > MAX_CATALOG_ICON_SOURCE_DIM || h > MAX_CATALOG_ICON_SOURCE_DIM {
        return None;
    }
    let target = if w > MAX_CATALOG_ICON_DIM || h > MAX_CATALOG_ICON_DIM {
        img.resize(MAX_CATALOG_ICON_DIM, MAX_CATALOG_ICON_DIM, FilterType::Lanczos3)
    } else {
        img
    };
    let mut out = Cursor::new(Vec::new());
    target.write_to(&mut out, ImageFormat::Png).ok()?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(out.into_inner());
    Some(format!("data:image/png;base64,{encoded}"))
}

pub fn prune_catalog_icon_cache(cache_dir: &Path) {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, SystemTime)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("png") {
            let mod_time = entry.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH);
            files.push((path, mod_time));
        }
    }
    if files.len() <= MAX_CATALOG_ICON_CACHE_ENTRIES {
        return;
    }
    files.sort_by_key(|(_, t)| *t);
    let to_remove = files.len() - MAX_CATALOG_ICON_CACHE_ENTRIES;
    for (p, _) in files.into_iter().take(to_remove) {
        let _ = fs::remove_file(p);
    }
}

pub async fn get_catalog_icon_impl(address: &str) -> Result<String, String> {
    let url = valid_catalog_icon_url(address)?;
    // Version prefix busts previously cached 64px thumbnails.
    let hash = format!("{:x}", Sha256::digest(format!("v2:{address}").as_bytes()));
    let cache_dir = settings_data_path("cache/catalog-icons")?;
    let cache_file = contained_path(&cache_dir, &format!("{hash}.png"))?;

    if let Ok(data) = fs::read(&cache_file) {
        if !data.is_empty() && data.len() <= MAX_CATALOG_ICON_BYTES {
            let encoded = base64::engine::general_purpose::STANDARD.encode(&data);
            return Ok(format!("data:image/png;base64,{encoded}"));
        }
    }

    let response = crate::network::SHARED_DOWNLOAD_CLIENT
        .get(url)
        .timeout(Duration::from_secs(10))
        .header(ACCEPT, "image/png, image/jpeg, image/webp")
        .send()
        .await
        .map_err(|e| coded_error("catalog.iconNetwork", "could not retrieve the catalog image", Some(&e)))?;

    if response.status() != StatusCode::OK {
        return Err(coded_error(
            "catalog.iconHTTP",
            &format!("catalog image returned HTTP {}", response.status().as_u16()),
            None,
        ));
    }

    let bytes = read_limited_body(response, MAX_CATALOG_ICON_BYTES)
        .await
        .map_err(|_| coded_error("catalog.iconImage", "could not read the bounded catalog image", None))?;

    let preview = catalog_icon_data_url(&bytes)
        .ok_or_else(|| coded_error("catalog.iconImage", "invalid catalog image", None))?;

    if let Some(png_base64) = preview.strip_prefix("data:image/png;base64,") {
        if let Ok(raw_png) = base64::engine::general_purpose::STANDARD.decode(png_base64) {
            let _ = fs::create_dir_all(&cache_dir);
            let _ = atomic_write_bytes(&cache_file, &raw_png, false);
            prune_catalog_icon_cache(&cache_dir);
        }
    }

    Ok(preview)
}

fn public_schema_preset_address(addr: IpAddr) -> bool {
    crate::network::is_public_ip(addr)
}

pub async fn fetch_schema_preset_impl(raw_url: &str) -> Result<String, String> {
    let parsed = Url::parse(raw_url.trim()).map_err(|e| coded_error("preset.url", "invalid theme URL", Some(&e)))?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || raw_url.len() > 4096
    {
        return Err(coded_error(
            "preset.url",
            "theme URLs require public HTTPS without credentials or fragments",
            None,
        ));
    }
    let host = parsed.host_str().unwrap_or("").trim_end_matches('.');
    if host.is_empty() || host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return Err(coded_error("preset.private", "theme URLs cannot target local hosts", None));
    }

    let port = parsed.port_or_known_default().unwrap_or(443);
    let resolved = tokio::net::lookup_host(format!("{host}:{port}"))
        .await
        .map_err(|e| coded_error("preset.network", "could not resolve theme host", Some(&e)))?;

    let addrs: Vec<SocketAddr> = resolved.collect();
    if addrs.is_empty() {
        return Err(coded_error("preset.network", "could not resolve theme host", None));
    }
    for a in &addrs {
        if !public_schema_preset_address(a.ip()) {
            return Err(coded_error(
                "preset.private",
                "theme host resolves to a local or reserved address",
                None,
            ));
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .connect_timeout(Duration::from_secs(4))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                return attempt.error("too many redirects");
            }
            let u = attempt.url();
            if u.scheme() != "https" {
                return attempt.error("redirect must use HTTPS");
            }
            attempt.follow()
        }))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| coded_error("preset.network", "could not initialize preset client", Some(&e)))?;

    let response = client
        .get(parsed)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| coded_error("preset.network", "could not retrieve theme preset", Some(&e)))?;

    if response.status() != StatusCode::OK {
        return Err(coded_error(
            "preset.http",
            &format!("theme host returned HTTP {}", response.status().as_u16()),
            None,
        ));
    }

    let bytes = read_limited_body(response, MAX_SCHEMA_PRESET_BYTES)
        .await
        .map_err(|_| coded_error("preset.size", "theme preset exceeds 1.5 MiB", None))?;

    let doc: Value = serde_json::from_slice(&bytes)
        .map_err(|_| coded_error("preset.format", "invalid Schema theme preset", None))?;

    if doc.get("format").and_then(|v| v.as_str()) != Some("schema-theme")
        || doc.get("version").and_then(|v| v.as_i64()) != Some(1)
        || !doc.get("appearance").map(|v| v.is_object()).unwrap_or(false)
    {
        return Err(coded_error("preset.format", "invalid Schema theme preset", None));
    }

    String::from_utf8(bytes).map_err(|e| coded_error("preset.format", "theme preset is not UTF-8", Some(&e)))
}

async fn query_modrinth(
    client: &reqwest::Client,
    path: &str,
    params: &[(&str, &str)],
) -> Result<Value, String> {
    let mut url = api_url(MODRINTH_API, path)?;
    {
        let mut q = url.query_pairs_mut();
        for (k, v) in params {
            q.append_pair(k, v);
        }
    }
    let res = client
        .get(url)
        .header(ACCEPT, "application/json")
        .header(REQ_USER_AGENT, crate::network::USER_AGENT)
        .send()
        .await
        .map_err(|e| coded_error("catalog.network", "could not retrieve project catalog data", Some(&e)))?;

    if res.status() == StatusCode::TOO_MANY_REQUESTS {
        return Err(coded_error("catalog.rateLimit", "catalog rate limit reached", None));
    }
    if res.status() != StatusCode::OK {
        return Err(coded_error("catalog.http", &format!("catalog server returned HTTP {}", res.status().as_u16()), None));
    }
    let bytes = read_limited_body(res, 16 * 1024 * 1024)
        .await
        .map_err(|_| coded_error("catalog.metadata", "metadata exceeded size limit", None))?;
    serde_json::from_slice(&bytes).map_err(|e| coded_error("catalog.metadata", "invalid catalog metadata", Some(&e)))
}

async fn query_curseforge(
    client: &reqwest::Client,
    path: &str,
    params: &[(&str, &str)],
) -> Result<Value, String> {
    let mut url = api_url(&curseforge_base()?, path)?;
    {
        let mut q = url.query_pairs_mut();
        for (k, v) in params {
            q.append_pair(k, v);
        }
    }
    let res = client
        .get(url)
        .header(ACCEPT, "application/json")
        .header(REQ_USER_AGENT, crate::network::USER_AGENT)
        .send()
        .await
        .map_err(|e| coded_error("catalog.network", "could not retrieve project catalog data", Some(&e)))?;

    if res.status() == StatusCode::TOO_MANY_REQUESTS {
        return Err(coded_error("catalog.rateLimit", "catalog rate limit reached", None));
    }
    if res.status() != StatusCode::OK {
        return Err(coded_error("catalog.http", &format!("catalog server returned HTTP {}", res.status().as_u16()), None));
    }
    let bytes = read_limited_body(res, 16 * 1024 * 1024)
        .await
        .map_err(|_| coded_error("catalog.metadata", "metadata exceeded size limit", None))?;
    serde_json::from_slice(&bytes).map_err(|e| coded_error("catalog.metadata", "invalid catalog metadata", Some(&e)))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn search_projects(request: CatalogSearchRequest) -> Result<CatalogSearchResult, String> {
    let client = &*CATALOG_METADATA_CLIENT;
    let source = request.source.to_ascii_lowercase();
    let offset = request.offset;
    let limit = request.limit.clamp(1, 50);

    if source == "modrinth" {
        let mut facets = Vec::new();
        let project_type = match request.kind.as_str() {
            "modpack" => "modpack",
            "resourcepack" => "resourcepack",
            "shader" => "shader",
            _ => "mod",
        };
        facets.push(format!("[\"project_type:{project_type}\"]"));

        let loader = normalize_catalog_loader(&request.loader);
        if !loader.is_empty() && project_type == "mod" {
            facets.push(format!("[\"categories:{loader}\"]"));
        }
        if !request.game_version.is_empty() {
            facets.push(format!("[\"versions:{}\"]", request.game_version));
        }
        let facets_str = format!("[{}]", facets.join(","));

        let limit_str = limit.to_string();
        let offset_str = offset.to_string();
        let params = vec![
            ("query", request.query.as_str()),
            ("limit", limit_str.as_str()),
            ("offset", offset_str.as_str()),
            ("facets", facets_str.as_str()),
        ];
        let val = query_modrinth(client, "/search", &params).await?;
        let hits = val["hits"].as_array().map(Vec::as_slice).unwrap_or_default();
        let total = val.get("total_hits").and_then(|v| v.as_u64()).unwrap_or(0) as usize;

        let mut projects = Vec::new();
        for hit in hits {
            let id = hit.get("project_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let title = hit.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let slug = hit.get("slug").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let description = hit.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let icon_url = hit.get("icon_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let downloads = hit.get("downloads").and_then(|v| v.as_i64()).unwrap_or(0);
            let categories: Vec<String> = hit
                .get("categories")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|s| s.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let game_versions: Vec<String> = hit
                .get("versions")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|s| s.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let loaders: Vec<String> = categories
                .iter()
                .map(|c| normalize_catalog_loader(c))
                .filter(|l| !l.is_empty())
                .collect();
            if !version_matches_game_version(&game_versions, &request.game_version) {
                continue;
            }
            if project_type == "mod" && !loader.is_empty() && !version_matches_loader(&loaders, &loader) {
                continue;
            }
            let screenshots = extract_screenshot_urls(
                hit.get("gallery"),
                hit.get("featured_gallery").and_then(|v| v.as_str()),
            );

            projects.push(CatalogProject {
                id: id.clone(),
                source: "modrinth".to_string(),
                kind: request.kind.clone(),
                title,
                slug: slug.clone(),
                description,
                icon_url,
                downloads,
                web_url: format!("https://modrinth.com/{project_type}/{slug}"),
                body: None,
                screenshots,
                categories,
                game_versions,
                loaders,
            });
        }
        return Ok(CatalogSearchResult {
            projects,
            total,
            offset,
            limit,
        });
    }

    if source == "curseforge" {
        const SEARCH_WINDOW: usize = 10_000;
        let page_size = limit.min(SEARCH_WINDOW.saturating_sub(offset));
        if page_size == 0 {
            return Err(coded_error("catalog.page", "CurseForge search offset is outside the result window", None));
        }
        let class_id = match request.kind.as_str() {
            "modpack" => "4471",
            "resourcepack" => "12",
            "shader" => "6552",
            _ => "6",
        };
        let index_str = offset.to_string();
        let page_size_str = page_size.to_string();
        let loader_type = curse_loader_type(&request.loader);
        let require_loader = request.kind == "mod" && loader_type != "0";
        let loader_code = loader_type.parse::<i64>().unwrap_or(0);

        let mut params = vec![
            ("gameId", "432"),
            ("classId", class_id),
            ("sortField", "6"), // CurseForge TotalDownloads
            ("sortOrder", "desc"),
            ("index", index_str.as_str()),
            ("pageSize", page_size_str.as_str()),
        ];
        let query = request.query.trim();
        if !query.is_empty() {
            params.push(("searchFilter", query));
        }
        if !request.game_version.is_empty() {
            params.push(("gameVersion", request.game_version.as_str()));
        }
        if require_loader {
            params.push(("modLoaderType", loader_type));
        }

        let val = query_curseforge(client, "/mods/search", &params).await?;
        let data = val["data"].as_array().map(Vec::as_slice).unwrap_or_default();
        let total = val.get("pagination").and_then(|p| p.get("totalCount")).and_then(|v| v.as_u64()).unwrap_or(0).min(SEARCH_WINDOW as u64) as usize;

        let mut projects = Vec::new();
        for item in data {
            let (game_versions, loaders, compatible) = extract_curseforge_versions_and_loaders(
                item,
                &request.game_version,
                loader_code,
                require_loader,
            );
            if !compatible {
                continue;
            }
            let id = item.get("id").and_then(|v| v.as_i64()).unwrap_or(0).to_string();
            let title = item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let slug = item.get("slug").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let description = item.get("summary").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let icon_url = extract_curseforge_logo_url(item);
            let downloads = item.get("downloadCount").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
            let web_url = item.get("links").and_then(|l| l.get("websiteUrl")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let screenshots = extract_screenshot_urls(item.get("screenshots"), None);

            projects.push(CatalogProject {
                id,
                source: "curseforge".to_string(),
                kind: request.kind.clone(),
                title,
                slug,
                description,
                icon_url,
                downloads,
                web_url,
                body: None,
                screenshots,
                categories: Vec::new(),
                game_versions,
                loaders,
            });
        }
        return Ok(CatalogSearchResult {
            projects,
            total,
            offset,
            limit: page_size,
        });
    }

    Err(coded_error("catalog.source", "unsupported project catalog", None))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_project_details(source: String, id: String) -> Result<CatalogProject, String> {
    if !catalog_id_valid(&id) {
        return Err(coded_error("catalog.id", "invalid project identifier", None));
    }
    let client = &*CATALOG_METADATA_CLIENT;
    let src = source.to_ascii_lowercase();

    if src == "modrinth" {
        let val = query_modrinth(client, &format!("/project/{id}"), &[]).await?;
        let title = val.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let slug = val.get("slug").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let description = val.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let body = val.get("body").and_then(|v| v.as_str()).map(String::from);
        let icon_url = val.get("icon_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let downloads = val.get("downloads").and_then(|v| v.as_i64()).unwrap_or(0);
        let kind = val.get("project_type").and_then(|v| v.as_str()).unwrap_or("mod").to_string();
        let categories = val.get("categories").and_then(|v| v.as_array()).map(|arr| arr.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default();
        let game_versions = val.get("game_versions").and_then(|v| v.as_array()).map(|arr| arr.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default();
        let loaders = val.get("loaders").and_then(|v| v.as_array()).map(|arr| arr.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default();
        let screenshots = extract_screenshot_urls(val.get("gallery"), None);

        return Ok(CatalogProject {
            id,
            source: "modrinth".to_string(),
            kind: match kind.as_str() {
                "modpack" => "modpack".to_string(),
                "resourcepack" => "resourcepack".to_string(),
                "shader" => "shader".to_string(),
                _ => "mod".to_string(),
            },
            title,
            slug: slug.clone(),
            description,
            icon_url,
            downloads,
            web_url: format!("https://modrinth.com/{kind}/{slug}"),
            body,
            screenshots,
            categories,
            game_versions,
            loaders,
        });
    }

    if src == "curseforge" {
        let val = query_curseforge(client, &format!("/mods/{id}"), &[]).await?;
        let data = val.get("data").ok_or_else(|| coded_error("catalog.metadata", "invalid CurseForge project", None))?;
        let title = data.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let slug = data.get("slug").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let description = data.get("summary").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let icon_url = extract_curseforge_logo_url(data);
        let downloads = data.get("downloadCount").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
        let web_url = data.get("links").and_then(|l| l.get("websiteUrl")).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let class_id = data.get("classId").and_then(|v| v.as_i64()).unwrap_or(6);
        let screenshots = extract_screenshot_urls(data.get("screenshots"), None);

        let body_val = query_curseforge(client, &format!("/mods/{id}/description"), &[]).await.ok();
        let body = body_val.and_then(|b| b.get("data").and_then(|v| v.as_str()).map(String::from));
        let (game_versions, loaders, _) = extract_curseforge_versions_and_loaders(data, "", 0, false);

        return Ok(CatalogProject {
            id,
            source: "curseforge".to_string(),
            kind: match class_id {
                4471 => "modpack".to_string(),
                12 => "resourcepack".to_string(),
                6552 => "shader".to_string(),
                _ => "mod".to_string(),
            },
            title,
            slug,
            description,
            icon_url,
            downloads,
            web_url,
            body,
            screenshots,
            categories: Vec::new(),
            game_versions,
            loaders,
        });
    }

    Err(coded_error("catalog.source", "unsupported project catalog", None))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_project_versions(
    source: String,
    id: String,
    game_version: String,
    loader: String,
) -> Result<Vec<CatalogProjectVersion>, String> {
    if !catalog_id_valid(&id) {
        return Err(coded_error("catalog.id", "invalid project identifier", None));
    }
    let client = &*CATALOG_METADATA_CLIENT;
    let src = source.to_ascii_lowercase();

    if src == "modrinth" {
        let mut params = Vec::new();
        if !loader.is_empty() {
            let l = normalize_catalog_loader(&loader);
            if !l.is_empty() {
                params.push(("loaders", format!("[\"{l}\"]")));
            }
        }
        if !game_version.is_empty() {
            params.push(("game_versions", format!("[\"{game_version}\"]")));
        }
        let p_refs: Vec<(&str, &str)> = params.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let val = query_modrinth(client, &format!("/project/{id}/version"), &p_refs).await?;
        let arr = val.as_array().map(Vec::as_slice).unwrap_or_default();

        let mut list = Vec::new();
        for item in arr {
            let vid = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let pid = item.get("project_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let version_number = item.get("version_number").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let published = item.get("date_published").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let game_versions: Vec<String> = item.get("game_versions").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default();
            let loaders: Vec<String> = item.get("loaders").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default();
            if !version_matches_game_version(&game_versions, &game_version) {
                continue;
            }
            if !loader.is_empty() && !version_matches_loader(&loaders, &loader) {
                continue;
            }

            let mut files = Vec::new();
            if let Some(f_arr) = item.get("files").and_then(|v| v.as_array()) {
                for f in f_arr {
                    let fname = f.get("filename").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let furl = f.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let fsize = f.get("size").and_then(|v| v.as_i64()).unwrap_or(0);
                    let primary = f.get("primary").and_then(|v| v.as_bool()).unwrap_or(false);
                    let sha1 = f.get("hashes").and_then(|h| h.get("sha1")).and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let sha512 = f.get("hashes").and_then(|h| h.get("sha512")).and_then(|v| v.as_str()).unwrap_or("").to_string();
                    files.push(CatalogProjectFile {
                        id: fname.clone(),
                        name: fname,
                        url: furl,
                        size: fsize,
                        primary,
                        sha1,
                        sha512,
                        md5: String::new(),
                    });
                }
            }
            if files.is_empty() {
                continue;
            }

            let dependencies = item["dependencies"].as_array().into_iter().flatten().filter_map(|dep| {
                Some(CatalogDependency {
                    project_id: dep["project_id"].as_str().unwrap_or_default().to_string(),
                    version_id: dep["version_id"].as_str().unwrap_or_default().to_string(),
                    kind: dep["dependency_type"].as_str()?.to_string(),
                })
            }).collect();
            list.push(CatalogProjectVersion {
                id: vid,
                project_id: pid,
                source: "modrinth".to_string(),
                name,
                version_number,
                game_versions,
                loaders,
                published,
                release_channel: item["version_type"].as_str().unwrap_or_default().to_string(),
                files,
                dependencies,
            });
        }
        return Ok(list);
    }

    if src == "curseforge" {
        let mut params = vec![("pageSize", "50")];
        let loader_type = curse_loader_type(&loader);
        if loader_type != "0" {
            params.push(("modLoaderType", loader_type));
        }
        if !game_version.is_empty() {
            params.push(("gameVersion", game_version.as_str()));
        }

        let val = query_curseforge(client, &format!("/mods/{id}/files"), &params).await?;
        let data = val["data"].as_array().map(Vec::as_slice).unwrap_or_default();

        let mut list = Vec::new();
        for file in data {
            let fid = file.get("id").and_then(|v| v.as_i64()).unwrap_or(0).to_string();
            let mod_id = file.get("modId").and_then(|v| v.as_i64()).unwrap_or(0).to_string();
            let display_name = file.get("displayName").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let file_name = file.get("fileName").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let file_date = file.get("fileDate").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let file_length = file.get("fileLength").and_then(|v| v.as_i64()).unwrap_or(0);
            let download_url = file.get("downloadUrl").and_then(|v| v.as_str()).unwrap_or("").to_string();

            let mut sha1 = String::new();
            let mut md5 = String::new();
            if let Some(hashes) = file.get("hashes").and_then(|v| v.as_array()) {
                for h in hashes {
                    match h.get("algo").and_then(|v| v.as_i64()) {
                        Some(1) => sha1 = h.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        Some(2) => md5 = h.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        _ => {}
                    }
                }
            }

            let raw_tags: Vec<String> = file
                .get("gameVersions")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|s| s.as_str().map(|s| s.trim().to_string())).collect())
                .unwrap_or_default();
            let mut gv = Vec::new();
            let mut file_loaders = Vec::new();
            for tag in raw_tags {
                if tag.is_empty() {
                    continue;
                }
                let norm_loader = normalize_catalog_loader(&tag);
                if !norm_loader.is_empty() {
                    if !file_loaders.contains(&norm_loader) {
                        file_loaders.push(norm_loader);
                    }
                } else {
                    gv.push(tag);
                }
            }
            if !version_matches_game_version(&gv, &game_version) {
                continue;
            }
            if !loader.is_empty() && !file_loaders.is_empty() && !version_matches_loader(&file_loaders, &loader) {
                continue;
            }

            let dependencies = file["dependencies"].as_array().into_iter().flatten().filter_map(|dep| {
                let kind = match dep["relationType"].as_u64()? {
                    3 => "required",
                    5 => "incompatible",
                    _ => return None,
                };
                Some(CatalogDependency {
                    project_id: dep["modId"].as_u64()?.to_string(),
                    version_id: String::new(),
                    kind: kind.to_string(),
                })
            }).collect();
            list.push(CatalogProjectVersion {
                id: fid.clone(),
                project_id: mod_id,
                source: "curseforge".to_string(),
                name: display_name.clone(),
                version_number: display_name,
                game_versions: gv,
                loaders: file_loaders,
                published: file_date,
                release_channel: match file["releaseType"].as_u64() {
                    Some(1) => "release",
                    Some(2) => "beta",
                    Some(3) => "alpha",
                    _ => "",
                }.to_string(),
                files: vec![CatalogProjectFile {
                    id: fid,
                    name: file_name,
                    url: download_url,
                    size: file_length,
                    primary: true,
                    sha1,
                    sha512: String::new(),
                    md5,
                }],
                dependencies,
            });
        }
        return Ok(list);
    }

    Err(coded_error("catalog.source", "unsupported project catalog", None))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_catalog_icon(url: String) -> Result<String, String> {
    get_catalog_icon_impl(&url).await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn fetch_schema_preset(url: String) -> Result<String, String> {
    fetch_schema_preset_impl(&url).await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn cancel_catalog_install(
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
) -> Result<(), String> {
    install_jobs.cancel(&instance_id);
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn install_catalog_project(
    app: AppHandle,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    request: CatalogInstallRequest,
) -> Result<CatalogInstallResult, String> {
    let _guard = catalog_lock.0.lock().await;
    if !safe_name(&request.instance_id) {
        return Err(coded_error("catalog.invalid", "invalid catalog installation request", None));
    }

    let cancel_rx = install_jobs.register(
        &request.instance_id,
        "catalog.busy",
        "this instance is already downloading",
    )?;
    let p = Arc::new(ProgressReporter::new(
        Some(app.clone()),
        "catalog:download",
        &request.instance_id,
    ));

    let res = install_catalog_project_internal(&request, &p, &cancel_rx).await;
    // install_instance_impl takes the same lock and job id itself; holding them here deadlocked modpacks.
    drop(_guard);
    install_jobs.finish(&request.instance_id);
    let res = match res {
        Ok((mut result, Some(inst_req))) => {
            match install_instance_impl(
                Some(app.clone()),
                &install_jobs,
                &catalog_lock,
                &console,
                inst_req,
            )
            .await
            {
                Ok(installed) => {
                    result.installed = Some(installed);
                    Ok(result)
                }
                Err(e) => {
                    if let Ok(root) = installation_root(&request.game_directory) {
                        if let Ok(inst_dir) =
                            contained_path(&root, &format!("instances/{}", request.instance_id))
                        {
                            let _ = fs::remove_dir_all(inst_dir);
                        }
                    }
                    Err(e)
                }
            }
        }
        Ok((result, None)) => Ok(result),
        Err(e) => Err(e),
    };

    match res {
        Ok(r) => {
            p.phase("complete", "", &[]);
            Ok(r)
        }
        Err(e) => {
            p.fail(&e, false);
            Err(e)
        }
    }
}

const MAX_PACK_OVERRIDE_BYTES: u64 = 2 * 1024 * 1024 * 1024;

fn extract_pack_overrides<R: Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    dest_dir: &Path,
    max_total_bytes: u64,
) -> Result<(), String> {
    let mut remaining_bytes = max_total_bytes;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| coded_error("catalog.packFormat", "corrupt zip entry", Some(&e)))?;
        let name = entry.name().to_string();
        let sub = if name.starts_with("overrides/") {
            Some("overrides/")
        } else if name.starts_with("client-overrides/") {
            Some("client-overrides/")
        } else {
            None
        };
        if let Some(prefix) = sub {
            if !zip_entry_is_supported_file(&entry) {
                return Err(coded_error(
                    "catalog.packFormat",
                    "pack archive contains an unsupported or symbolic-link entry",
                    None,
                ));
            }
            let rel = &name[prefix.len()..];
            if !rel.is_empty() && !name.ends_with('/') {
                if entry.size() > remaining_bytes {
                    return Err(coded_error(
                        "catalog.packFormat",
                        "pack overrides exceed size limit",
                        None,
                    ));
                }
                let dest = contained_path(dest_dir, rel)?;
                if let Some(parent) = dest.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let mut out = File::create(&dest).map_err(|e| {
                    coded_error("catalog.write", "could not extract pack override", Some(&e))
                })?;
                let mut limited = (&mut entry).take(remaining_bytes.saturating_add(1));
                let written = std::io::copy(&mut limited, &mut out).map_err(|e| {
                    coded_error("catalog.write", "could not extract pack override", Some(&e))
                })?;
                if written > remaining_bytes {
                    return Err(coded_error(
                        "catalog.packFormat",
                        "pack overrides exceed size limit",
                        None,
                    ));
                }
                remaining_bytes -= written;
            }
        }
    }
    Ok(())
}

async fn install_catalog_project_internal(
    request: &CatalogInstallRequest,
    p: &Arc<ProgressReporter>,
    cancel_rx: &tokio::sync::watch::Receiver<bool>,
) -> Result<(CatalogInstallResult, Option<InstallRequest>), String> {
    p.phase("metadata", "", &[]);
    if is_cancelled(cancel_rx) {
        return Err(coded_error("install.cancelled", "installation cancelled by user", None));
    }

    let root = installation_root(&request.game_directory)?;
    let inst_dir = contained_path(&root, &format!("instances/{}", request.instance_id))?;

    let _details = get_project_details(request.source.clone(), request.project_id.clone()).await?;
    let versions = get_project_versions(request.source.clone(), request.project_id.clone(), String::new(), String::new()).await?;
    let version = versions
        .into_iter()
        .find(|v| v.id == request.version_id)
        .ok_or_else(|| coded_error("catalog.versionNotFound", "selected project version was not found", None))?;

    let file = version
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| version.files.first())
        .cloned()
        .ok_or_else(|| coded_error("catalog.metadata", "project version has no downloadable file", None))?;

    if request.kind == "resourcepack" || request.kind == "shader" {
        let sub = if request.kind == "shader" { "shaderpacks" } else { "resourcepacks" };
        let target_dir = contained_path(&inst_dir, sub)?;
        fs::create_dir_all(&target_dir)
            .map_err(|e| coded_error("content.write", "could not create content directory", Some(&e)))?;

        let target_file = contained_path(&target_dir, &file.name)?;
        let client = build_download_http_client(Duration::from_secs(30));

        p.phase("files", &file.name, &[]);
        download_verified_file(
            &client,
            &DownloadSpec {
                url: file.url.clone(),
                sha1: file.sha1.clone(),
                size: file.size,
                ..Default::default()
            },
            "",
            &target_file,
            0,
            cancel_rx,
            None,
            None,
        )
        .await?;

        return Ok((CatalogInstallResult {
            instance_id: request.instance_id.clone(),
            kind: request.kind.clone(),
            installed: None,
            files: vec![CatalogInstalledFile {
                path: target_file.to_string_lossy().into_owned(),
                name: file.name.clone(),
                project_id: request.project_id.clone(),
                version_id: request.version_id.clone(),
            }],
            minecraft_version: None,
            loader: None,
        }, None));
    }

    if request.kind == "mod" {
        let mut registry = load_catalog_registry(&inst_dir)?;
        let mods_dir = contained_path(&inst_dir, "mods")?;
        fs::create_dir_all(&mods_dir)
            .map_err(|e| coded_error("content.write", "could not create mods directory", Some(&e)))?;

        let target_file = contained_path(&mods_dir, &file.name)?;
        registry.mods.retain(|m| !(m.source == request.source && m.project_id == request.project_id));
        registry.mods.push(CatalogModRecord {
            source: request.source.clone(),
            project_id: request.project_id.clone(),
            version_id: request.version_id.clone(),
            file: file.clone(),
            game_versions: version.game_versions.clone(),
            loaders: version.loaders.clone(),
            dependencies: version.dependencies.clone(),
        });
        if is_cancelled(cancel_rx) {
            return Err(coded_error("install.cancelled", "download was cancelled", None));
        }
        let expected_size = file.size.max(0);
        if verify_file(&target_file, expected_size, &file.sha1, "") {
            save_catalog_registry(&inst_dir, &registry)?;
        } else {
            let (temp, stage) = create_unique_file(&mods_dir, ".schema-mod-", ".tmp", false)
                .map_err(|e| coded_error("catalog.write", "could not stage mod file", Some(&e)))?;
            drop(temp);
            let _temp = TempGuard::new(stage.clone());
            p.phase("files", &file.name, &[]);
            download_verified_file(
                &build_download_http_client(Duration::from_secs(30)),
                &DownloadSpec {
                    url: file.url.clone(),
                    sha1: file.sha1.clone(),
                    size: expected_size,
                    ..Default::default()
                },
                "", &stage, 0, cancel_rx, None, None,
            ).await?;
            publish_catalog_mod(&stage, &target_file, &inst_dir, &registry)?;
        }

        return Ok((CatalogInstallResult {
            instance_id: request.instance_id.clone(),
            kind: "mod".to_string(),
            installed: None,
            files: vec![CatalogInstalledFile {
                path: target_file.to_string_lossy().into_owned(),
                name: file.name.clone(),
                project_id: request.project_id.clone(),
                version_id: request.version_id.clone(),
            }],
            minecraft_version: None,
            loader: None,
        }, None));
    }

    if request.kind == "modpack" {
        if inst_dir.exists() {
            return Err(coded_error(
                "catalog.instanceExists",
                "modpacks require a new instance; an existing directory will not be overwritten",
                None,
            ));
        }

        let staging = root.join(".schema").join("catalog-work");
        fs::create_dir_all(&staging)
            .map_err(|e| coded_error("catalog.write", "could not create pack staging directory", Some(&e)))?;
        let (pack_zip, tmp_pack_path) = create_unique_file(&staging, "pack-", ".zip", false)
            .map_err(|e| coded_error("catalog.write", "could not create temporary pack file", Some(&e)))?;
        drop(pack_zip);
        let _guard = TempGuard {
            path: Some(tmp_pack_path.clone()),
        };

        p.phase("pack", &file.name, &[]);
        let client = build_download_http_client(Duration::from_secs(60));
        download_verified_file(
            &client,
            &DownloadSpec {
                url: file.url.clone(),
                sha1: file.sha1.clone(),
                size: file.size,
                ..Default::default()
            },
            "",
            &tmp_pack_path,
            0,
            cancel_rx,
            None,
            None,
        )
        .await?;

        let mut archive = open_bounded_zip(&tmp_pack_path, 20_000)
            .map_err(|e| coded_error("catalog.packFormat", "corrupt pack archive", Some(&e)))?;

        let mut mrpack_index_data: Option<Vec<u8>> = None;
        let mut cf_manifest_data: Option<Vec<u8>> = None;

        const MAX_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;
        for i in 0..archive.len() {
            let mut entry = archive
                .by_index(i)
                .map_err(|e| coded_error("catalog.packFormat", "corrupt zip entry", Some(&e)))?;
            let is_mrpack = entry.name() == "modrinth.index.json";
            let is_cf = !is_mrpack && entry.name() == "manifest.json";
            if !is_mrpack && !is_cf {
                continue;
            }
            if entry.size() > MAX_MANIFEST_BYTES {
                return Err(coded_error(
                    "catalog.packFormat",
                    "pack manifest exceeds size limit",
                    None,
                ));
            }
            let mut d = Vec::with_capacity(entry.size().min(MAX_MANIFEST_BYTES) as usize);
            entry
                .by_ref()
                .take(MAX_MANIFEST_BYTES + 1)
                .read_to_end(&mut d)
                .map_err(|e| {
                    coded_error(
                        "catalog.packFormat",
                        "could not read pack manifest",
                        Some(&e),
                    )
                })?;
            if d.len() as u64 > MAX_MANIFEST_BYTES {
                return Err(coded_error(
                    "catalog.packFormat",
                    "pack manifest exceeds size limit",
                    None,
                ));
            }
            if is_mrpack {
                mrpack_index_data = Some(d);
            } else {
                cf_manifest_data = Some(d);
            }
        }

        let temp_inst_dir = root.join("instances").join(format!("pack-pending-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_inst_dir);
        fs::create_dir_all(&temp_inst_dir)
            .map_err(|e| coded_error("catalog.write", "could not create pending instance directory", Some(&e)))?;

        let mut temp_guard = TempDirGuard::new(temp_inst_dir.clone());

        let mut mc_ver = "1.21.4".to_string();
        let mut loader_name = "Fabric".to_string();
        let mut loader_ver = String::new();
        let mut files_to_download: Vec<(String, DownloadSpec)> = Vec::new();

        if let Some(data) = mrpack_index_data {
            let index: Value = serde_json::from_slice(&data)
                .map_err(|_| coded_error("catalog.packFormat", "invalid modrinth.index.json", None))?;
            if let Some(deps) = index.get("dependencies").and_then(|v| v.as_object()) {
                if let Some(v) = deps.get("minecraft").and_then(|s| s.as_str()) {
                    mc_ver = v.to_string();
                }
                if let Some(v) = deps.get("fabric-loader").and_then(|s| s.as_str()) {
                    loader_name = "Fabric".to_string();
                    loader_ver = v.to_string();
                } else if let Some(v) = deps.get("quilt-loader").and_then(|s| s.as_str()) {
                    loader_name = "Quilt".to_string();
                    loader_ver = v.to_string();
                } else if let Some(v) = deps.get("forge").and_then(|s| s.as_str()) {
                    loader_name = "Forge".to_string();
                    loader_ver = v.to_string();
                } else if let Some(v) = deps.get("neoforge").and_then(|s| s.as_str()) {
                    loader_name = "NeoForge".to_string();
                    loader_ver = v.to_string();
                }
            }
            if let Some(flist) = index.get("files").and_then(|v| v.as_array()) {
                for f in flist {
                    // Server-only files are not needed on the client.
                    if f.get("env").and_then(|e| e.get("client")).and_then(|v| v.as_str()) == Some("unsupported") {
                        continue;
                    }
                    let path = f.get("path").and_then(|v| v.as_str()).unwrap_or("");
                    let size = f.get("fileSize").and_then(|v| v.as_i64()).unwrap_or(0);
                    let sha1 = f.get("hashes").and_then(|h| h.get("sha1")).and_then(|v| v.as_str()).unwrap_or("").to_string();
                    if let Some(first_url) = f["downloads"][0].as_str() {
                        files_to_download.push((
                            path.to_string(),
                            DownloadSpec {
                                url: first_url.to_string(),
                                sha1,
                                size,
                                ..Default::default()
                            },
                        ));
                    }
                }
            }
        } else if let Some(data) = cf_manifest_data {
            let manifest: Value = serde_json::from_slice(&data)
                .map_err(|_| coded_error("catalog.packFormat", "invalid CurseForge manifest.json", None))?;
            if let Some(v) = manifest.get("minecraft").and_then(|m| m.get("version")).and_then(|s| s.as_str()) {
                mc_ver = v.to_string();
            }
            if let Some(loaders) = manifest.get("minecraft").and_then(|m| m.get("modLoaders")).and_then(|l| l.as_array()) {
                for l in loaders {
                    if let Some(lid) = l.get("id").and_then(|s| s.as_str()) {
                        if let Some((name, v)) = lid.split_once('-') {
                            loader_name = match name.to_ascii_lowercase().as_str() {
                                "forge" => "Forge".to_string(),
                                "fabric" => "Fabric".to_string(),
                                "quilt" => "Quilt".to_string(),
                                "neoforge" => "NeoForge".to_string(),
                                _ => "Vanilla".to_string(),
                            };
                            loader_ver = v.to_string();
                        }
                    }
                }
            }
            // CurseForge packs list mods by id only; resolve each to a download URL concurrently.
            let cf_ids: Vec<(i64, i64)> = manifest
                .get("files")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|f| {
                            Some((
                                f.get("projectID")?.as_i64()?,
                                f.get("fileID")?.as_i64()?,
                            ))
                        })
                        .collect()
                })
                .unwrap_or_default();

            if !cf_ids.is_empty() {
                let workers = cf_ids.len().min(8);
                let queue = Arc::new(std::sync::Mutex::new(cf_ids.into_iter()));
                let mut set = tokio::task::JoinSet::new();
                for _ in 0..workers {
                    let client = client.clone();
                    let queue = queue.clone();
                    let rx = cancel_rx.clone();
                    set.spawn(async move {
                        let mut resolved = Vec::new();
                        loop {
                            if is_cancelled(&rx) {
                                return Err(coded_error(
                                    "install.cancelled",
                                    "installation cancelled by user",
                                    None,
                                ));
                            }
                            let next = queue.lock().ok().and_then(|mut iter| iter.next());
                            let Some((pid, fid)) = next else {
                                return Ok(resolved);
                            };
                            let val =
                                query_curseforge(&client, &format!("/mods/{pid}/files/{fid}"), &[])
                                    .await?;
                            let Some(data) = val.get("data") else { continue };
                            let name = data.get("fileName").and_then(|v| v.as_str()).unwrap_or("");
                            // shortcut: files with third-party distribution disabled have no URL and are skipped.
                            let Some(url) = data.get("downloadUrl").and_then(|v| v.as_str()) else {
                                continue;
                            };
                            if name.is_empty() {
                                continue;
                            }
                            let sha1 = data
                                .get("hashes")
                                .and_then(|v| v.as_array())
                                .and_then(|h| {
                                    h.iter()
                                        .find(|x| x.get("algo").and_then(|a| a.as_i64()) == Some(1))
                                })
                                .and_then(|x| x.get("value"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            resolved.push((
                                format!("mods/{name}"),
                                DownloadSpec {
                                    url: url.to_string(),
                                    sha1,
                                    size: data.get("fileLength").and_then(|v| v.as_i64()).unwrap_or(0),
                                    ..Default::default()
                                },
                            ));
                        }
                    });
                }
                while let Some(res) = set.join_next().await {
                    match res {
                        Ok(Ok(batch)) => files_to_download.extend(batch),
                        Ok(Err(e)) => {
                            set.abort_all();
                            return Err(e);
                        }
                        Err(e) => {
                            set.abort_all();
                            return Err(coded_error(
                                "catalog.network",
                                "modpack metadata worker failed",
                                Some(&e),
                            ));
                        }
                    }
                }
            }
        }

        // Extract overrides with symlink rejection and total byte budget
        extract_pack_overrides(&mut archive, &temp_inst_dir, MAX_PACK_OVERRIDE_BYTES)?;

        // Download files concurrently
        let mut download_tasks = Vec::with_capacity(files_to_download.len());
        for (rel_path, spec) in files_to_download {
            let dest = contained_path(&temp_inst_dir, &rel_path)?;
            download_tasks.push(DownloadTask::new(spec, dest));
        }
        p.phase("files", "", &download_tasks);
        download_group(
            client.clone(),
            download_tasks,
            8,
            0,
            cancel_rx.clone(),
            Some(p.clone()),
            None,
        )
        .await?;

        p.phase("minecraft", &mc_ver, &[]);
        let inst_req = InstallRequest {
            instance_id: request.instance_id.clone(),
            version: mc_ver.clone(),
            loader: loader_name.clone(),
            loader_version: loader_ver.clone(),
            game_directory: root.to_string_lossy().into_owned(),
            java_path: request.java_path.clone(),
        };

        // Atomic publish to final destination
        fs::rename(&temp_inst_dir, &inst_dir)
            .map_err(|e| coded_error("catalog.write", "could not publish modpack instance", Some(&e)))?;
        temp_guard.path = None; // disarm guard

        return Ok((
            CatalogInstallResult {
                instance_id: request.instance_id.clone(),
                kind: "modpack".to_string(),
                installed: None,
                files: Vec::new(),
                minecraft_version: Some(mc_ver),
                loader: Some(loader_name),
            },
            Some(inst_req),
        ));
    }

    Err(coded_error("catalog.kind", "unsupported catalog kind", None))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedModpackResult {
    pub name: String,
    pub installed: InstalledInstance,
}

fn copy_dir_to_zip(
    zip: &mut zip::ZipWriter<File>,
    options: zip::write::SimpleFileOptions,
    base: &Path,
    dir: &Path,
    prefix: &str,
    skip_files: &std::collections::HashSet<String>,
) -> Result<(), String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            copy_dir_to_zip(zip, options, base, &path, prefix, skip_files)?;
        } else if meta.is_file() {
            let Ok(rel) = path.strip_prefix(base) else {
                continue;
            };
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if skip_files.contains(&rel_str) {
                continue;
            }
            let entry_name = if prefix.is_empty() {
                rel_str
            } else {
                format!("{prefix}/{rel_str}")
            };
            let mut file = File::open(&path)
                .map_err(|e| coded_error("catalog.write", "could not read instance file for export", Some(&e)))?;
            zip.start_file(&entry_name, options)
                .map_err(|e| coded_error("catalog.write", "could not write zip entry", Some(&e)))?;
            std::io::copy(&mut file, zip)
                .map_err(|e| coded_error("catalog.write", "could not copy file into archive", Some(&e)))?;
        }
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn export_modpack_archive(
    app: AppHandle,
    instance_id: String,
    name: String,
    version: String,
    loader: String,
    loader_version: String,
    game_directory: String,
    format: String,
) -> Result<String, String> {
    let fmt = match format.trim().to_ascii_lowercase().as_str() {
        "mrpack" | "modrinth" => "mrpack",
        "curseforge" | "cf" => "curseforge",
        "schema" | "zip" => "schema",
        _ => return Err(coded_error("catalog.packFormat", "unsupported export format", None)),
    };
    let root = installation_root(&game_directory)?;
    let inst_dir = contained_path(&root, &format!("instances/{instance_id}"))?;
    if !inst_dir.exists() {
        return Err(coded_error("catalog.notFound", "instance directory does not exist", None));
    }

    let safe_file = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.') { c } else { '_' })
        .collect::<String>()
        .trim()
        .to_string();
    let base_name = if safe_file.is_empty() { instance_id.clone() } else { safe_file };
    let ext = if fmt == "mrpack" { "mrpack" } else { "zip" };
    let file_name = format!("{base_name}.{ext}");

    let mut dialog = rfd::AsyncFileDialog::new()
        .set_title("Export modpack")
        .set_file_name(&file_name)
        .add_filter(
            if fmt == "mrpack" { "Modrinth Modpack" } else { "Modpack ZIP" },
            &[ext],
        );
    if let Some(window) = tauri::Manager::get_webview_window(&app, "main") {
        dialog = dialog.set_parent(&window);
    }
    let picked = dialog.save_file().await;
    let Some(handle) = picked else {
        return Ok(String::new());
    };
    let out_path = handle.path().to_path_buf();

    let out_file = File::create(&out_path)
        .map_err(|e| coded_error("catalog.write", "could not create export archive", Some(&e)))?;
    let mut zip = zip::ZipWriter::new(out_file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let mut skip_files = std::collections::HashSet::new();
    let loader_lower = loader.to_ascii_lowercase();
    let prefix = if fmt == "schema" { "" } else { "overrides" };

    if fmt == "mrpack" {
        let mut deps = serde_json::Map::new();
        deps.insert("minecraft".to_string(), Value::String(version.clone()));
        if !loader_version.is_empty() {
            match loader_lower.as_str() {
                "fabric" => { deps.insert("fabric-loader".to_string(), Value::String(loader_version.clone())); }
                "quilt" => { deps.insert("quilt-loader".to_string(), Value::String(loader_version.clone())); }
                "forge" => { deps.insert("forge".to_string(), Value::String(loader_version.clone())); }
                "neoforge" => { deps.insert("neoforge".to_string(), Value::String(loader_version.clone())); }
                _ => {}
            }
        }
        let mut files = Vec::new();
        if let Ok(registry) = load_catalog_registry(&inst_dir) {
            for m in registry.mods {
                let rel = format!("mods/{}", m.file.name);
                if inst_dir.join(&rel).is_file() && !m.file.url.is_empty() && !m.file.sha1.is_empty() {
                    let mut hashes = serde_json::Map::new();
                    hashes.insert("sha1".to_string(), Value::String(m.file.sha1));
                    if !m.file.sha512.is_empty() {
                        hashes.insert("sha512".to_string(), Value::String(m.file.sha512));
                    }
                    files.push(serde_json::json!({
                        "path": rel,
                        "hashes": hashes,
                        "env": { "client": "required", "server": "required" },
                        "downloads": [m.file.url],
                        "fileSize": m.file.size.max(0),
                    }));
                    skip_files.insert(rel);
                }
            }
        }
        let index = serde_json::json!({
            "formatVersion": 1,
            "game": "minecraft",
            "versionId": "1.0.0",
            "name": name,
            "dependencies": deps,
            "files": files,
        });
        let bytes = serde_json::to_vec_pretty(&index)
            .map_err(|e| coded_error("catalog.write", "could not serialize modrinth index", Some(&e)))?;
        zip.start_file("modrinth.index.json", options)
            .map_err(|e| coded_error("catalog.write", "could not write modrinth.index.json", Some(&e)))?;
        std::io::Write::write_all(&mut zip, &bytes)
            .map_err(|e| coded_error("catalog.write", "could not write modrinth.index.json", Some(&e)))?;
    } else if fmt == "curseforge" {
        let mut mod_loaders = Vec::new();
        if loader_lower != "vanilla" && !loader_version.is_empty() {
            mod_loaders.push(serde_json::json!({
                "id": format!("{loader_lower}-{loader_version}"),
                "primary": true,
            }));
        }
        let manifest = serde_json::json!({
            "minecraft": {
                "version": version,
                "modLoaders": mod_loaders,
            },
            "manifestType": "minecraftModpack",
            "manifestVersion": 1,
            "name": name,
            "version": "1.0.0",
            "author": "",
            "files": [],
            "overrides": "overrides",
        });
        let bytes = serde_json::to_vec_pretty(&manifest)
            .map_err(|e| coded_error("catalog.write", "could not serialize CurseForge manifest", Some(&e)))?;
        zip.start_file("manifest.json", options)
            .map_err(|e| coded_error("catalog.write", "could not write manifest.json", Some(&e)))?;
        std::io::Write::write_all(&mut zip, &bytes)
            .map_err(|e| coded_error("catalog.write", "could not write manifest.json", Some(&e)))?;
    } else {
        let meta = serde_json::json!({
            "format": "schema-instance",
            "formatVersion": 1,
            "name": name,
            "version": version,
            "loader": loader,
            "loaderVersion": loader_version,
        });
        let bytes = serde_json::to_vec_pretty(&meta)
            .map_err(|e| coded_error("catalog.write", "could not serialize schema manifest", Some(&e)))?;
        zip.start_file("schema-instance.json", options)
            .map_err(|e| coded_error("catalog.write", "could not write schema-instance.json", Some(&e)))?;
        std::io::Write::write_all(&mut zip, &bytes)
            .map_err(|e| coded_error("catalog.write", "could not write schema-instance.json", Some(&e)))?;
    }

    for folder in ["mods", "config", "resourcepacks", "shaderpacks"] {
        let dir = inst_dir.join(folder);
        if dir.is_dir() {
            copy_dir_to_zip(&mut zip, options, &inst_dir, &dir, prefix, &skip_files)?;
        }
    }
    let options_txt = inst_dir.join("options.txt");
    if options_txt.is_file() {
        let entry_name = if prefix.is_empty() {
            "options.txt".to_string()
        } else {
            format!("{prefix}/options.txt")
        };
        let mut f = File::open(&options_txt)
            .map_err(|e| coded_error("catalog.write", "could not read options.txt", Some(&e)))?;
        zip.start_file(&entry_name, options)
            .map_err(|e| coded_error("catalog.write", "could not write options.txt", Some(&e)))?;
        std::io::copy(&mut f, &mut zip)
            .map_err(|e| coded_error("catalog.write", "could not copy options.txt", Some(&e)))?;
    }
    zip.finish()
        .map_err(|e| coded_error("catalog.write", "could not finalize export archive", Some(&e)))?;

    Ok(out_path.to_string_lossy().into_owned())
}

fn extract_plain_instance_zip<R: Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    dest_dir: &Path,
    max_total_bytes: u64,
) -> Result<(), String> {
    let mut remaining = max_total_bytes;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| coded_error("catalog.packFormat", "corrupt zip entry", Some(&e)))?;
        let name = entry.name().replace('\\', "/");
        if name.ends_with('/') || name == "schema-instance.json" {
            continue;
        }
        let allowed = name == "options.txt"
            || ["mods/", "config/", "resourcepacks/", "shaderpacks/"]
                .iter()
                .any(|p| name.starts_with(p));
        if !allowed {
            continue;
        }
        if !zip_entry_is_supported_file(&entry) {
            return Err(coded_error(
                "catalog.packFormat",
                "archive contains an unsupported or symbolic-link entry",
                None,
            ));
        }
        let dest = contained_path(dest_dir, &name)?;
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut out = File::create(&dest)
            .map_err(|e| coded_error("catalog.write", "could not extract instance file", Some(&e)))?;
        let mut limited = (&mut entry).take(remaining.saturating_add(1));
        let written = std::io::copy(&mut limited, &mut out)
            .map_err(|e| coded_error("catalog.write", "could not extract instance file", Some(&e)))?;
        if written > remaining {
            return Err(coded_error("catalog.packFormat", "archive exceeds size limit", None));
        }
        remaining -= written;
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn import_modpack_archive(
    app: AppHandle,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    instance_id: String,
    game_directory: String,
    java_path: String,
) -> Result<Option<ImportedModpackResult>, String> {
    let mut dialog = rfd::AsyncFileDialog::new()
        .set_title("Import modpack")
        .add_filter("Modpack (.mrpack, .zip)", &["mrpack", "zip"]);
    if let Some(window) = tauri::Manager::get_webview_window(&app, "main") {
        dialog = dialog.set_parent(&window);
    }
    let picked = dialog.pick_file().await;
    let Some(handle) = picked else {
        return Ok(None);
    };
    let archive_path = handle.path().to_path_buf();
    let fallback_name = archive_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Imported Instance".to_string());

    let root = installation_root(&game_directory)?;
    let inst_dir = contained_path(&root, &format!("instances/{instance_id}"))?;
    if inst_dir.exists() {
        return Err(coded_error(
            "catalog.instanceExists",
            "modpacks require a new instance; an existing directory will not be overwritten",
            None,
        ));
    }

    let cancel_rx = install_jobs.register(
        &instance_id,
        "catalog.busy",
        "another installation is already running for this instance",
    )?;
    let p = Arc::new(ProgressReporter::new(Some(app.clone()), "catalog:download", &instance_id));

    let res = async {
        let mut archive = open_bounded_zip(&archive_path, 20_000)
            .map_err(|e| coded_error("catalog.packFormat", "corrupt pack archive", Some(&e)))?;
        let mut mrpack_index_data: Option<Vec<u8>> = None;
        let mut cf_manifest_data: Option<Vec<u8>> = None;
        let mut schema_manifest_data: Option<Vec<u8>> = None;
        const MAX_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;
        for i in 0..archive.len() {
            let mut entry = archive
                .by_index(i)
                .map_err(|e| coded_error("catalog.packFormat", "corrupt zip entry", Some(&e)))?;
            let target = match entry.name() {
                "modrinth.index.json" => &mut mrpack_index_data,
                "manifest.json" => &mut cf_manifest_data,
                "schema-instance.json" => &mut schema_manifest_data,
                _ => continue,
            };
            if entry.size() > MAX_MANIFEST_BYTES {
                return Err(coded_error("catalog.packFormat", "pack manifest exceeds size limit", None));
            }
            let mut buf = Vec::with_capacity(entry.size().min(MAX_MANIFEST_BYTES) as usize);
            entry
                .by_ref()
                .take(MAX_MANIFEST_BYTES + 1)
                .read_to_end(&mut buf)
                .map_err(|e| coded_error("catalog.packFormat", "could not read pack manifest", Some(&e)))?;
            *target = Some(buf);
        }

        let temp_inst_dir = root.join("instances").join(format!("import-pending-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_inst_dir);
        fs::create_dir_all(&temp_inst_dir)
            .map_err(|e| coded_error("catalog.write", "could not create pending instance directory", Some(&e)))?;
        let mut temp_guard = TempDirGuard::new(temp_inst_dir.clone());

        let mut pack_name = fallback_name;
        let mut mc_ver = "1.21.4".to_string();
        let mut loader_name = "Vanilla".to_string();
        let mut loader_ver = String::new();
        let mut files_to_download: Vec<(String, DownloadSpec)> = Vec::new();
        let mut plain_extract = false;

        if let Some(data) = mrpack_index_data {
            let index: Value = serde_json::from_slice(&data)
                .map_err(|_| coded_error("catalog.packFormat", "invalid modrinth.index.json", None))?;
            if let Some(n) = index.get("name").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                pack_name = n.trim().to_string();
            }
            if let Some(deps) = index.get("dependencies").and_then(|v| v.as_object()) {
                if let Some(v) = deps.get("minecraft").and_then(|s| s.as_str()) {
                    mc_ver = v.to_string();
                }
                if let Some(v) = deps.get("fabric-loader").and_then(|s| s.as_str()) {
                    loader_name = "Fabric".to_string();
                    loader_ver = v.to_string();
                } else if let Some(v) = deps.get("quilt-loader").and_then(|s| s.as_str()) {
                    loader_name = "Quilt".to_string();
                    loader_ver = v.to_string();
                } else if let Some(v) = deps.get("forge").and_then(|s| s.as_str()) {
                    loader_name = "Forge".to_string();
                    loader_ver = v.to_string();
                } else if let Some(v) = deps.get("neoforge").and_then(|s| s.as_str()) {
                    loader_name = "NeoForge".to_string();
                    loader_ver = v.to_string();
                }
            }
            if let Some(flist) = index.get("files").and_then(|v| v.as_array()) {
                for f in flist {
                    if f.get("env").and_then(|e| e.get("client")).and_then(|v| v.as_str()) == Some("unsupported") {
                        continue;
                    }
                    let path = f.get("path").and_then(|v| v.as_str()).unwrap_or("");
                    let size = f.get("fileSize").and_then(|v| v.as_i64()).unwrap_or(0);
                    let sha1 = f.get("hashes").and_then(|h| h.get("sha1")).and_then(|v| v.as_str()).unwrap_or("").to_string();
                    if let Some(first_url) = f["downloads"][0].as_str() {
                        files_to_download.push((
                            path.to_string(),
                            DownloadSpec {
                                url: first_url.to_string(),
                                sha1,
                                size,
                                ..Default::default()
                            },
                        ));
                    }
                }
            }
        } else if let Some(data) = cf_manifest_data {
            let manifest: Value = serde_json::from_slice(&data)
                .map_err(|_| coded_error("catalog.packFormat", "invalid CurseForge manifest.json", None))?;
            if let Some(n) = manifest.get("name").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                pack_name = n.trim().to_string();
            }
            if let Some(v) = manifest.get("minecraft").and_then(|m| m.get("version")).and_then(|s| s.as_str()) {
                mc_ver = v.to_string();
            }
            if let Some(loaders) = manifest.get("minecraft").and_then(|m| m.get("modLoaders")).and_then(|l| l.as_array()) {
                for l in loaders {
                    if let Some(lid) = l.get("id").and_then(|s| s.as_str()) {
                        if let Some((name, v)) = lid.split_once('-') {
                            loader_name = match name.to_ascii_lowercase().as_str() {
                                "forge" => "Forge".to_string(),
                                "fabric" => "Fabric".to_string(),
                                "quilt" => "Quilt".to_string(),
                                "neoforge" => "NeoForge".to_string(),
                                _ => "Vanilla".to_string(),
                            };
                            loader_ver = v.to_string();
                        }
                    }
                }
            }
            let client = &*crate::network::SHARED_DOWNLOAD_CLIENT;
            let cf_ids: Vec<(i64, i64)> = manifest
                .get("files")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|f| Some((f.get("projectID")?.as_i64()?, f.get("fileID")?.as_i64()?)))
                        .collect()
                })
                .unwrap_or_default();
            if !cf_ids.is_empty() {
                let workers = cf_ids.len().min(8);
                let queue = Arc::new(std::sync::Mutex::new(cf_ids.into_iter()));
                let mut set = tokio::task::JoinSet::new();
                for _ in 0..workers {
                    let client = client.clone();
                    let queue = queue.clone();
                    let rx = cancel_rx.clone();
                    set.spawn(async move {
                        let mut resolved = Vec::new();
                        loop {
                            if is_cancelled(&rx) {
                                return Err(coded_error("install.cancelled", "installation cancelled by user", None));
                            }
                            let next = queue.lock().ok().and_then(|mut iter| iter.next());
                            let Some((pid, fid)) = next else {
                                return Ok(resolved);
                            };
                            let val = query_curseforge(&client, &format!("/mods/{pid}/files/{fid}"), &[]).await?;
                            let Some(data) = val.get("data") else { continue };
                            let name = data.get("fileName").and_then(|v| v.as_str()).unwrap_or("");
                            let Some(url) = data.get("downloadUrl").and_then(|v| v.as_str()) else { continue };
                            if name.is_empty() { continue; }
                            let sha1 = data
                                .get("hashes")
                                .and_then(|v| v.as_array())
                                .and_then(|h| h.iter().find(|x| x.get("algo").and_then(|a| a.as_i64()) == Some(1)))
                                .and_then(|x| x.get("value"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            resolved.push((
                                format!("mods/{name}"),
                                DownloadSpec {
                                    url: url.to_string(),
                                    sha1,
                                    size: data.get("fileLength").and_then(|v| v.as_i64()).unwrap_or(0),
                                    ..Default::default()
                                },
                            ));
                        }
                    });
                }
                while let Some(res) = set.join_next().await {
                    match res {
                        Ok(Ok(batch)) => files_to_download.extend(batch),
                        Ok(Err(e)) => {
                            set.abort_all();
                            return Err(e);
                        }
                        Err(e) => {
                            set.abort_all();
                            return Err(coded_error("catalog.network", "modpack metadata worker failed", Some(&e)));
                        }
                    }
                }
            }
        } else if let Some(data) = schema_manifest_data {
            plain_extract = true;
            let meta: Value = serde_json::from_slice(&data)
                .map_err(|_| coded_error("catalog.packFormat", "invalid schema-instance.json", None))?;
            if let Some(n) = meta.get("name").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                pack_name = n.trim().to_string();
            }
            if let Some(v) = meta.get("version").and_then(|s| s.as_str()).filter(|s| !s.is_empty()) {
                mc_ver = v.to_string();
            }
            if let Some(l) = meta.get("loader").and_then(|s| s.as_str()).filter(|s| !s.is_empty()) {
                loader_name = l.to_string();
            }
            if let Some(lv) = meta.get("loaderVersion").and_then(|s| s.as_str()) {
                loader_ver = lv.to_string();
            }
        } else {
            plain_extract = true;
        }

        if plain_extract {
            extract_plain_instance_zip(&mut archive, &temp_inst_dir, MAX_PACK_OVERRIDE_BYTES)?;
        } else {
            extract_pack_overrides(&mut archive, &temp_inst_dir, MAX_PACK_OVERRIDE_BYTES)?;
        }

        if !files_to_download.is_empty() {
            let mut download_tasks = Vec::with_capacity(files_to_download.len());
            for (rel_path, spec) in files_to_download {
                let dest = contained_path(&temp_inst_dir, &rel_path)?;
                download_tasks.push(DownloadTask::new(spec, dest));
            }
            p.phase("files", "", &download_tasks);
            // Same 60 s budget as the existing modpack install: mod jars can be large.
            download_group(
                build_download_http_client(Duration::from_secs(60)),
                download_tasks,
                12,
                0,
                cancel_rx.clone(),
                Some(p.clone()),
                None,
            )
            .await?;
        }

        fs::rename(&temp_inst_dir, &inst_dir)
            .map_err(|e| coded_error("catalog.write", "could not publish imported instance", Some(&e)))?;
        temp_guard.path = None;

        Ok((
            pack_name,
            InstallRequest {
                instance_id: instance_id.clone(),
                version: mc_ver,
                loader: loader_name,
                loader_version: loader_ver,
                game_directory: root.to_string_lossy().into_owned(),
                java_path,
            },
        ))
    }
    .await;

    install_jobs.finish(&instance_id);
    match res {
        Ok((pack_name, inst_req)) => {
            p.phase("minecraft", &inst_req.version, &[]);
            match install_instance_impl(
                Some(app.clone()),
                &install_jobs,
                &catalog_lock,
                &console,
                inst_req,
            )
            .await
            {
                Ok(installed) => {
                    p.phase("complete", "", &[]);
                    Ok(Some(ImportedModpackResult { name: pack_name, installed }))
                }
                Err(e) => {
                    let _ = fs::remove_dir_all(&inst_dir);
                    p.fail(&e, false);
                    Err(e)
                }
            }
        }
        Err(e) => {
            p.fail(&e, false);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_mod_rolls_back_on_registry_write_failure() {
        let (file, path) = create_unique_file(&std::env::temp_dir(), "schema-catalog-", ".tmp", true).unwrap();
        let _file = TempGuard::new(path.clone());
        drop(file);
        let dir = path.with_extension("dir");
        fs::create_dir(&dir).unwrap();
        let _dir = TempDirGuard::new(dir.clone());
        fs::create_dir(dir.join(".schema-catalog.json")).unwrap();
        let staged = dir.join("mod.tmp");
        let target = dir.join("mod.jar");
        let registry = CatalogRegistry::default();
        fs::write(&staged, b"new").unwrap();
        assert!(publish_catalog_mod(&staged, &target, &dir, &registry).is_err());
        assert!(!target.exists());
        fs::write(&target, b"original").unwrap();
        fs::write(&staged, b"new").unwrap();
        assert!(publish_catalog_mod(&staged, &target, &dir, &registry).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"original");
    }

    #[test]
    fn catalog_urls_match_frontend_field_names() {
        let project: CatalogProject = serde_json::from_value(serde_json::json!({
            "id": "pack", "source": "modrinth", "kind": "modpack",
            "title": "Pack", "slug": "pack", "description": "", "downloads": 1,
            "iconUrl": "https://cdn.modrinth.com/icon.png",
            "webUrl": "https://modrinth.com/modpack/pack"
        })).unwrap();
        let value = serde_json::to_value(project).unwrap();
        assert_eq!(value["iconURL"], "https://cdn.modrinth.com/icon.png");
        assert_eq!(value["webURL"], "https://modrinth.com/modpack/pack");
        assert!(value.get("iconUrl").is_none());
    }

    #[test]
    fn api_url_keeps_version_segment() {
        assert_eq!(api_url(MODRINTH_API, "/search").unwrap().as_str(), "https://api.modrinth.com/v2/search");
        assert_eq!(api_url("https://proxy.example/v1", "mods/1/files").unwrap().as_str(), "https://proxy.example/v1/mods/1/files");
    }

    #[test]
    fn public_schema_preset_address_rejects_private_and_loopback() {
        assert!(!public_schema_preset_address("127.0.0.1".parse().unwrap()));
        assert!(!public_schema_preset_address("10.0.0.1".parse().unwrap()));
        assert!(!public_schema_preset_address("192.168.1.1".parse().unwrap()));
        assert!(!public_schema_preset_address("172.16.0.1".parse().unwrap()));
        assert!(!public_schema_preset_address("::1".parse().unwrap()));
        assert!(!public_schema_preset_address("fe80::1".parse().unwrap()));
        assert!(!public_schema_preset_address("2001:db8::1".parse().unwrap()));
        assert!(public_schema_preset_address("1.1.1.1".parse().unwrap()));
        assert!(public_schema_preset_address("8.8.8.8".parse().unwrap()));
        assert!(public_schema_preset_address("2606:4700:4700::1111".parse().unwrap()));
    }

    #[test]
    fn valid_catalog_icon_url_enforces_whitelist() {
        assert!(valid_catalog_icon_url("https://cdn.modrinth.com/icon.png").is_ok());
        assert!(valid_catalog_icon_url("https://media.forgecdn.net/icon.png").is_ok());
        assert!(valid_catalog_icon_url("https://edge.forgecdn.net/icon.png").is_ok());
        assert!(valid_catalog_icon_url("http://cdn.modrinth.com/icon.png").is_err());
        assert!(valid_catalog_icon_url("https://evil.com/icon.png").is_err());
        assert!(valid_catalog_icon_url("https://user@cdn.modrinth.com/icon.png").is_err());
    }

    #[test]
    fn catalog_id_and_loader_normalization() {
        assert!(catalog_id_valid("fabric-api"));
        assert!(catalog_id_valid("123456"));
        assert!(!catalog_id_valid("../bad"));
        assert!(!catalog_id_valid(""));
        assert_eq!(normalize_catalog_loader("Fabric"), "fabric");
        assert_eq!(normalize_catalog_loader("NeoForge"), "neoforge");
        assert_eq!(curse_loader_type("Forge"), "1");
        assert_eq!(curse_loader_type("Fabric"), "4");
    }

    #[test]
    fn extract_screenshot_urls_supports_modrinth_and_curseforge_safely() {
        let modrinth_search = serde_json::json!([
            "https://cdn.modrinth.com/a.png",
            "http://insecure.example/b.png",
            "https://cdn.modrinth.com/a.png",
            "https://user:pass@cdn.modrinth.com/c.png"
        ]);
        assert_eq!(
            extract_screenshot_urls(Some(&modrinth_search), Some("https://cdn.modrinth.com/featured.png")),
            vec![
                "https://cdn.modrinth.com/a.png".to_string(),
                "https://cdn.modrinth.com/featured.png".to_string()
            ]
        );

        let curse_details = serde_json::json!([
            {"url": "https://media.forgecdn.net/1.png", "thumbnailUrl": "https://media.forgecdn.net/1-thumb.png"},
            {"url": "", "thumbnailUrl": "https://media.forgecdn.net/2-thumb.png"},
            {"url": "javascript:alert(1)"}
        ]);
        assert_eq!(
            extract_screenshot_urls(Some(&curse_details), None),
            vec![
                "https://media.forgecdn.net/1.png".to_string(),
                "https://media.forgecdn.net/2-thumb.png".to_string()
            ]
        );
    }

    #[test]
    fn extract_screenshots_prefers_modrinth_raw_url_over_thumbnail() {
        let modrinth_gallery = serde_json::json!([
            {
                "url": "https://cdn.modrinth.com/data/abc/images/thumb_350.webp",
                "raw_url": "https://cdn.modrinth.com/data/abc/images/full.png"
            },
            {
                "url": "https://cdn.modrinth.com/data/abc/images/only_url.png",
                "raw_url": "   "
            }
        ]);
        assert_eq!(
            extract_screenshot_urls(Some(&modrinth_gallery), None),
            vec![
                "https://cdn.modrinth.com/data/abc/images/full.png".to_string(),
                "https://cdn.modrinth.com/data/abc/images/only_url.png".to_string()
            ]
        );
    }

    #[test]
    fn curseforge_logo_prefers_full_url_over_thumbnail() {
        let with_full = serde_json::json!({
            "logo": {
                "url": "https://media.forgecdn.net/avatars/full.png",
                "thumbnailUrl": "https://media.forgecdn.net/avatars/thumbnails/thumb.png"
            }
        });
        assert_eq!(
            extract_curseforge_logo_url(&with_full),
            "https://media.forgecdn.net/avatars/full.png"
        );

        let fallback = serde_json::json!({
            "logo": {
                "url": " ",
                "thumbnailUrl": "https://media.forgecdn.net/avatars/thumbnails/thumb.png"
            }
        });
        assert_eq!(
            extract_curseforge_logo_url(&fallback),
            "https://media.forgecdn.net/avatars/thumbnails/thumb.png"
        );
        assert_eq!(extract_curseforge_logo_url(&serde_json::json!({})), "");
    }

    #[test]
    fn catalog_icon_data_url_preserves_high_resolution_up_to_256() {
        let source = image::DynamicImage::ImageRgba8(image::RgbaImage::new(1280, 1280));
        let mut raw = Cursor::new(Vec::new());
        source.write_to(&mut raw, ImageFormat::Png).unwrap();
        let encoded = catalog_icon_data_url(&raw.into_inner()).unwrap();
        let b64 = encoded.strip_prefix("data:image/png;base64,").unwrap();
        let decoded_bytes = base64::engine::general_purpose::STANDARD.decode(b64).unwrap();
        let decoded = image::load_from_memory(&decoded_bytes).unwrap();
        assert_eq!(decoded.dimensions(), (256, 256));
    }

    #[test]
    fn curseforge_version_and_loader_verification_rejects_mismatched_items() {
        let item = serde_json::json!({
            "latestFilesIndexes": [
                {"gameVersion": "1.20.1", "modLoader": 1},
                {"gameVersion": "1.21.1", "modLoader": 4}
            ]
        });
        let (gvs, loaders, ok_match) = extract_curseforge_versions_and_loaders(&item, "1.21.1", 4, true);
        assert!(ok_match);
        assert_eq!(gvs, vec!["1.20.1".to_string(), "1.21.1".to_string()]);
        assert_eq!(loaders, vec!["forge".to_string(), "fabric".to_string()]);

        // Has 1.21.1 for Fabric (4) and 1.20.1 for Forge (1), so 1.21.1 + Forge (1) is NOT compatible!
        let (_, _, bad_pair) = extract_curseforge_versions_and_loaders(&item, "1.21.1", 1, true);
        assert!(!bad_pair);

        // Resource pack / shader (require_loader = false) only checks gameVersion.
        let (_, _, ok_pack) = extract_curseforge_versions_and_loaders(&item, "1.21.1", 0, false);
        assert!(ok_pack);
        let (_, _, bad_pack) = extract_curseforge_versions_and_loaders(&item, "1.19.2", 0, false);
        assert!(!bad_pack);
    }

    #[test]
    fn extract_pack_overrides_enforces_byte_budget() {
        use std::io::Write;
        use zip::write::SimpleFileOptions;
        use zip::ZipWriter;

        let mut buf = Cursor::new(Vec::new());
        {
            let mut zw = ZipWriter::new(&mut buf);
            zw.start_file("overrides/config/test.cfg", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(b"1234567890").unwrap();
            zw.finish().unwrap();
        }
        let zip_bytes = buf.into_inner();
        let tmp_dir = std::env::temp_dir().join(format!("schema-override-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp_dir);
        fs::create_dir_all(&tmp_dir).unwrap();

        let mut archive = zip::ZipArchive::new(Cursor::new(&zip_bytes)).unwrap();
        assert!(extract_pack_overrides(&mut archive, &tmp_dir, 5).is_err());

        let mut archive_ok = zip::ZipArchive::new(Cursor::new(&zip_bytes)).unwrap();
        assert!(extract_pack_overrides(&mut archive_ok, &tmp_dir, 10).is_ok());
        assert_eq!(
            fs::read_to_string(tmp_dir.join("config").join("test.cfg")).unwrap(),
            "1234567890"
        );
        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
