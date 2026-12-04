use crate::error::coded_error;
use crate::instance_content::{
    bounded_content_metadata, list_instance_content, resolve_content_directory,
};
use crate::minecraft::CatalogLock;
use crate::paths::{atomic_save_file, clean_path, config_dir, contained_path, safe_name};
use crate::worlds::{list_instance_worlds, list_world_backups};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const MAX_ADVENTURE_CHAPTERS: usize = 32;
const MAX_ADVENTURE_HISTORY_BYTES: u64 = 8 * 1024 * 1024;
const ADVENTURE_SAMPLE_BYTES: u64 = 32 * 1024;
const ADVENTURE_FINGERPRINT_METHOD: &str = "sha256-sampled-v1";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventurePassportRequest {
    pub instance_id: String,
    #[serde(default)]
    pub identity_id: Option<String>,
    pub game_directory: String,
    pub game_version: String,
    pub loader: String,
    pub loader_version: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventureChapterRequest {
    pub instance_id: String,
    #[serde(default)]
    pub identity_id: Option<String>,
    pub game_directory: String,
    pub game_version: String,
    pub loader: String,
    pub loader_version: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventureMod {
    pub file_name: String,
    pub display_name: String,
    pub version: String,
    pub mod_id: String,
    pub enabled: bool,
    pub size: i64,
    pub modified_at: String,
    pub content_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventureSnapshot {
    pub game_version: String,
    pub loader: String,
    pub loader_version: String,
    pub fingerprint: String,
    pub mods: Vec<AdventureMod>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventureChapter {
    pub id: String,
    pub note: String,
    pub created_at: String,
    pub snapshot: AdventureSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventureWorld {
    pub folder_name: String,
    pub name: String,
    pub modified_at: String,
    pub latest_backup_at: String,
    pub backup_count: i32,
    pub backup_state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdventurePassport {
    pub schema_version: i32,
    pub instance_id: String,
    pub first_observed_at: String,
    pub current: AdventureSnapshot,
    pub chapters: Vec<AdventureChapter>,
    pub worlds: Vec<AdventureWorld>,
    pub warnings: Vec<String>,
    pub max_chapters: usize,
    pub fingerprint_method: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdventureHistory {
    pub schema_version: i32,
    pub identity: String,
    pub fingerprint_method: String,
    #[serde(default)]
    pub first_observed_at: String,
    pub chapters: Vec<AdventureChapter>,
}

fn adventure_note(value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.chars().count() > 240 {
        return Err(coded_error(
            "passport.note",
            "chapter notes are limited to 240 characters",
            None,
        ));
    }
    for c in trimmed.chars() {
        if (c < ' ' && c != '\n' && c != '\t') || c == '\x7f' {
            return Err(coded_error(
                "passport.note",
                "chapter notes contain unsupported control characters",
                None,
            ));
        }
    }
    Ok(trimmed.to_string())
}

fn canonical_catalog_loader(loader: &str) -> &'static str {
    match loader.to_lowercase().as_str() {
        "fabric" => "fabric",
        "forge" => "forge",
        "neoforge" => "neoforge",
        "quilt" => "quilt",
        "liteloader" => "liteloader",
        "vanilla" => "vanilla",
        _ => "",
    }
}

fn adventure_request_metadata(req: &AdventurePassportRequest) -> Result<AdventureSnapshot, String> {
    let version = req.game_version.trim();
    let mut loader = req.loader.trim().to_lowercase();
    let mut loader_version = req.loader_version.trim().to_string();

    if !version.is_empty() && (!safe_name(version) || version.len() > 100) {
        return Err(coded_error(
            "passport.request",
            "invalid Minecraft version",
            None,
        ));
    }
    if loader.is_empty() {
        loader = "vanilla".to_string();
    }
    if loader != "vanilla" && canonical_catalog_loader(&loader).is_empty() {
        return Err(coded_error("passport.request", "unsupported loader", None));
    }
    if !loader_version.is_empty() && (!safe_name(&loader_version) || loader_version.len() > 100) {
        return Err(coded_error(
            "passport.request",
            "invalid loader version",
            None,
        ));
    }
    if loader == "vanilla" {
        loader_version.clear();
    }

    Ok(AdventureSnapshot {
        game_version: version.to_string(),
        loader,
        loader_version,
        fingerprint: String::new(),
        mods: Vec::new(),
    })
}

fn adventure_mod_sample_hash(path: &Path, expected_size: u64) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| {
        coded_error(
            "passport.read",
            "could not read a mod's composition sample",
            Some(&e.to_string()),
        )
    })?;
    let meta = file.metadata().map_err(|_| {
        coded_error(
            "passport.changed",
            "a mod changed while it was being inspected; refresh and try again",
            None,
        )
    })?;
    if !meta.is_file() || meta.len() != expected_size {
        return Err(coded_error(
            "passport.changed",
            "a mod changed while it was being inspected; refresh and try again",
            None,
        ));
    }

    let mut hasher = Sha256::new();
    hasher.update(b"schema-adventure-sample-v1\x00");
    hasher.update(&expected_size.to_be_bytes());

    let first = if expected_size > ADVENTURE_SAMPLE_BYTES * 2 {
        ADVENTURE_SAMPLE_BYTES
    } else {
        expected_size
    };

    let mut buf = vec![0u8; first as usize];
    file.read_exact(&mut buf).map_err(|_| {
        coded_error(
            "passport.changed",
            "a mod changed while it was being inspected; refresh and try again",
            None,
        )
    })?;
    hasher.update(&buf);

    if expected_size > ADVENTURE_SAMPLE_BYTES * 2 {
        file.seek(SeekFrom::End(-(ADVENTURE_SAMPLE_BYTES as i64)))
            .map_err(|e| {
                coded_error(
                    "passport.read",
                    "could not read a mod's composition sample",
                    Some(&e.to_string()),
                )
            })?;
        let mut tail = vec![0u8; ADVENTURE_SAMPLE_BYTES as usize];
        file.read_exact(&mut tail).map_err(|_| {
            coded_error(
                "passport.changed",
                "a mod changed while it was being inspected; refresh and try again",
                None,
            )
        })?;
        hasher.update(&tail);
    }

    Ok(hex::encode(hasher.finalize()))
}

fn adventure_snapshot_fingerprint(snapshot: &AdventureSnapshot) -> String {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct CompositionMod<'a> {
        file_name: &'a str,
        enabled: bool,
        size: i64,
        content_hash: &'a str,
    }

    let mut mods: Vec<CompositionMod> = snapshot
        .mods
        .iter()
        .map(|m| CompositionMod {
            file_name: &m.file_name,
            enabled: m.enabled,
            size: m.size,
            content_hash: &m.content_hash,
        })
        .collect();
    mods.sort_by(|a, b| a.file_name.cmp(b.file_name));

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct FingerprintPayload<'a> {
        method: &'static str,
        game_version: &'a str,
        loader: &'a str,
        loader_version: &'a str,
        mods: Vec<CompositionMod<'a>>,
    }

    let payload = FingerprintPayload {
        method: ADVENTURE_FINGERPRINT_METHOD,
        game_version: &snapshot.game_version,
        loader: &snapshot.loader,
        loader_version: &snapshot.loader_version,
        mods,
    };

    let data = serde_json::to_vec(&payload).unwrap_or_default();
    hex::encode(Sha256::digest(&data))
}

fn adventure_history_path(instance_dir: &Path, logical_id: &str) -> Result<(String, PathBuf), String> {
    let clean = clean_path(instance_dir);
    let identity_path = if cfg!(windows) {
        clean.to_string_lossy().to_lowercase()
    } else {
        clean.to_string_lossy().to_string()
    };
    let mut hasher = Sha256::new();
    hasher.update(identity_path.as_bytes());
    hasher.update(b"\x00");
    hasher.update(logical_id.as_bytes());
    let identity = hex::encode(hasher.finalize());

    let c_dir = config_dir().map_err(|e| {
        coded_error(
            "passport.read",
            "could not locate local chapter history",
            Some(&e.to_string()),
        )
    })?;
    let rel = format!("adventure-passports/{}.json", identity);
    let path = contained_path(&c_dir, &rel).map_err(|_| {
        coded_error(
            "passport.read",
            "the local chapter history path is unsafe",
            None,
        )
    })?;
    Ok((identity, path))
}

fn read_adventure_history(path: &Path, identity: &str) -> Result<AdventureHistory, String> {
    let default_history = AdventureHistory {
        schema_version: 1,
        identity: identity.to_string(),
        fingerprint_method: ADVENTURE_FINGERPRINT_METHOD.to_string(),
        first_observed_at: String::new(),
        chapters: Vec::new(),
    };

    if !path.exists() {
        return Ok(default_history);
    }

    let mut file = File::open(path).map_err(|e| {
        coded_error(
            "passport.historyRead",
            "could not read local chapter history",
            Some(&e.to_string()),
        )
    })?;
    let meta = file.metadata().map_err(|_| {
        coded_error(
            "passport.historyCorrupt",
            "local chapter history is damaged; the original file was preserved",
            None,
        )
    })?;
    if !meta.is_file() || meta.len() > MAX_ADVENTURE_HISTORY_BYTES {
        return Err(coded_error(
            "passport.historyCorrupt",
            "local chapter history is damaged or exceeds its size limit; the original file was preserved",
            None,
        ));
    }

    let mut data = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut data).map_err(|e| {
        coded_error(
            "passport.historyRead",
            "could not read local chapter history",
            Some(&e.to_string()),
        )
    })?;

    let parsed: AdventureHistory = serde_json::from_slice(&data).map_err(|_| {
        coded_error(
            "passport.historyCorrupt",
            "local chapter history is damaged; the original file was preserved",
            None,
        )
    })?;

    if parsed.schema_version != 1 || parsed.identity != identity || parsed.chapters.len() > MAX_ADVENTURE_CHAPTERS {
        return Err(coded_error(
            "passport.historyCorrupt",
            "local chapter history is damaged; the original file was preserved",
            None,
        ));
    }

    Ok(parsed)
}

async fn build_adventure_current(
    req: &AdventurePassportRequest,
) -> Result<(AdventurePassport, String, PathBuf), String> {
    let mut snapshot = adventure_request_metadata(req)?;

    let (inst_dir, mods_dir) = resolve_content_directory(&req.instance_id, &req.game_directory, "mods")?;

    let logical_id = req
        .identity_id
        .as_deref()
        .filter(|id| !id.is_empty())
        .unwrap_or(&req.instance_id);

    if !safe_name(logical_id) {
        return Err(coded_error(
            "passport.request",
            "invalid passport identity",
            None,
        ));
    }

    let (identity, history_path) = adventure_history_path(&inst_dir, logical_id)?;

    let items = list_instance_content(req.instance_id.clone(), req.game_directory.clone(), "mods".to_string()).await?;
    for item in items {
        let mod_path = mods_dir.join(&item.file_name);
        let meta = mod_path.metadata().map_err(|_| {
            coded_error(
                "passport.changed",
                "the mod list changed while it was being inspected; refresh and try again",
                None,
            )
        })?;
        let sample_hash = adventure_mod_sample_hash(&mod_path, meta.len())?;
        snapshot.mods.push(AdventureMod {
            file_name: item.file_name.clone(),
            display_name: bounded_content_metadata(&item.display_name),
            version: bounded_content_metadata(&item.version),
            mod_id: bounded_content_metadata(&item.mod_id),
            enabled: item.enabled,
            size: meta.len() as i64,
            modified_at: item.modified_at,
            content_hash: sample_hash,
        });
    }

    snapshot.mods.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    snapshot.fingerprint = adventure_snapshot_fingerprint(&snapshot);

    let mut passport = AdventurePassport {
        schema_version: 1,
        instance_id: logical_id.to_string(),
        first_observed_at: String::new(),
        current: snapshot,
        chapters: Vec::new(),
        worlds: Vec::new(),
        warnings: Vec::new(),
        max_chapters: MAX_ADVENTURE_CHAPTERS,
        fingerprint_method: ADVENTURE_FINGERPRINT_METHOD.to_string(),
    };

    let worlds = match list_instance_worlds(req.instance_id.clone(), req.game_directory.clone()).await {
        Ok(w) => w,
        Err(_) => {
            passport.warnings.push("passport.worldsUnavailable".to_string());
            return Ok((passport, identity, history_path));
        }
    };

    let backups = list_world_backups(req.instance_id.clone(), req.game_directory.clone()).await;
    let backups_err = backups.is_err();
    let backup_items = backups.unwrap_or_default();
    if backups_err {
        passport.warnings.push("passport.backupsUnavailable".to_string());
    }

    for world in worlds {
        let mut item = AdventureWorld {
            folder_name: world.folder_name.clone(),
            name: world.name,
            modified_at: world.modified_at.clone(),
            latest_backup_at: String::new(),
            backup_count: 0,
            backup_state: "none".to_string(),
        };

        if backups_err {
            item.backup_state = "unknown".to_string();
        } else {
            let mut latest_dt: Option<DateTime<Utc>> = None;
            for b in &backup_items {
                if b.world_folder == world.folder_name {
                    item.backup_count += 1;
                    if let Ok(dt) = DateTime::parse_from_rfc3339(&b.created_at) {
                        let dt_utc = dt.with_timezone(&Utc);
                        if latest_dt.map(|prev| dt_utc > prev).unwrap_or(true) {
                            latest_dt = Some(dt_utc);
                            item.latest_backup_at = b.created_at.clone();
                        }
                    }
                }
            }
            if item.backup_count > 0 {
                let mod_dt = DateTime::parse_from_rfc3339(&item.modified_at).map(|d| d.with_timezone(&Utc));
                let bak_dt = DateTime::parse_from_rfc3339(&item.latest_backup_at).map(|d| d.with_timezone(&Utc));
                match (mod_dt, bak_dt) {
                    (Ok(m), Ok(b)) => {
                        if m > b {
                            item.backup_state = "stale".to_string();
                        } else {
                            item.backup_state = "current".to_string();
                        }
                    }
                    _ => {
                        item.backup_state = "unknown".to_string();
                    }
                }
            }
        }

        passport.worlds.push(item);
    }

    Ok((passport, identity, history_path))
}

#[tauri::command]
pub async fn get_adventure_passport(
    catalog_lock: tauri::State<'_, std::sync::Arc<CatalogLock>>,
    request: AdventurePassportRequest,
) -> Result<AdventurePassport, String> {
    let _lock = catalog_lock.0.lock().await;

    let (mut passport, identity, path) = build_adventure_current(&request).await?;
    let history = read_adventure_history(&path, &identity)?;

    passport.chapters = history.chapters;
    passport.first_observed_at = history.first_observed_at;

    Ok(passport)
}

#[tauri::command]
pub async fn capture_adventure_chapter(
    catalog_lock: tauri::State<'_, std::sync::Arc<CatalogLock>>,
    request: AdventureChapterRequest,
) -> Result<AdventurePassport, String> {
    let note = adventure_note(&request.note)?;
    let _lock = catalog_lock.0.lock().await;

    let pass_req = AdventurePassportRequest {
        instance_id: request.instance_id,
        identity_id: request.identity_id,
        game_directory: request.game_directory,
        game_version: request.game_version,
        loader: request.loader,
        loader_version: request.loader_version,
    };

    let (mut passport, identity, path) = build_adventure_current(&pass_req).await?;
    let mut history = read_adventure_history(&path, &identity)?;

    let mut random_bytes = [0u8; 12];
    getrandom::fill(&mut random_bytes).map_err(|_| {
        coded_error(
            "passport.write",
            "could not create a chapter identifier",
            None,
        )
    })?;
    let chapter_id = hex::encode(random_bytes);
    let created_at = Utc::now().to_rfc3339();

    let chapter = AdventureChapter {
        id: chapter_id,
        note,
        created_at: created_at.clone(),
        snapshot: passport.current.clone(),
    };

    if history.first_observed_at.is_empty() {
        history.first_observed_at = created_at;
    }

    history.chapters.insert(0, chapter);
    if history.chapters.len() > MAX_ADVENTURE_CHAPTERS {
        history.chapters.truncate(MAX_ADVENTURE_CHAPTERS);
    }

    let mut data = serde_json::to_vec(&history).map_err(|_| {
        coded_error("passport.write", "could not encode the chapter", None)
    })?;

    while data.len() > MAX_ADVENTURE_HISTORY_BYTES as usize && history.chapters.len() > 1 {
        history.chapters.pop();
        data = serde_json::to_vec(&history).map_err(|_| {
            coded_error("passport.write", "could not encode the chapter", None)
        })?;
    }

    if data.len() > MAX_ADVENTURE_HISTORY_BYTES as usize {
        return Err(coded_error(
            "passport.limit",
            "the chapter exceeds the bounded history limit",
            None,
        ));
    }

    atomic_save_file(&path, &data).map_err(|e| {
        coded_error(
            "passport.write",
            "could not publish local chapter history",
            Some(&e.to_string()),
        )
    })?;

    passport.chapters = history.chapters;
    passport.first_observed_at = history.first_observed_at;

    Ok(passport)
}
