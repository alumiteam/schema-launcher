use crate::config::{valid_config_object, ConfigState, MAX_CONFIG_BYTES};
use crate::error::coded_error;
use crate::paths::{contained_path, installation_root, settings_data_path, TempGuard};
use chrono::{DateTime, Utc};
use serde::Serialize;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

const MAX_SETTINGS_BACKUPS: usize = 10;
static BACKUP_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsBackup {
    pub id: String,
    pub created_at: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageCacheInfo {
    pub files: usize,
    pub bytes: u64,
}

fn valid_backup_id(name: &str) -> bool {
    // Keep snapshot filenames readable across launcher upgrades.
    let Some(rest) = name.strip_prefix("schema-") else {
        return false;
    };
    let Some(rest) = rest.strip_suffix(".json") else {
        return false;
    };
    let Some((ts, suffix)) = rest.split_once('-') else {
        return false;
    };
    if suffix.is_empty() || !suffix.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    let b = ts.as_bytes();
    b.len() == 26
        && b[0..8].iter().all(u8::is_ascii_digit)
        && b[8] == b'T'
        && b[9..15].iter().all(u8::is_ascii_digit)
        && b[15] == b'.'
        && b[16..25].iter().all(u8::is_ascii_digit)
        && b[25] == b'Z'
}

fn format_rfc3339_utc(time: std::time::SystemTime) -> String {
    let dt: DateTime<Utc> = time.into();
    dt.to_rfc3339_opts(chrono::SecondsFormat::AutoSi, true)
}

pub fn list_backups_in_dir(dir: &Path) -> Result<Vec<SettingsBackup>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    };
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !valid_backup_id(&name) {
            continue;
        }
        let Ok(ft) = entry.file_type() else { continue };
        if !ft.is_file() {
            continue;
        }
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        let len = meta.len();
        if len < 2 || len > MAX_CONFIG_BYTES as u64 {
            continue;
        }
        let created_at = meta
            .modified()
            .map(format_rfc3339_utc)
            .unwrap_or_else(|_| format_rfc3339_utc(std::time::SystemTime::now()));
        out.push(SettingsBackup {
            id: name,
            created_at,
            bytes: len,
        });
    }
    out.sort_by(|a, b| b.id.cmp(&a.id));
    Ok(out)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn list_settings_backups(
    state: tauri::State<'_, Arc<Mutex<ConfigState>>>,
) -> Result<Vec<SettingsBackup>, String> {
    let _guard = state
        .lock()
        .map_err(|_| coded_error("config.lock", "configuration lock poisoned", None))?;
    let dir = settings_data_path("settings-backups")?;
    list_backups_in_dir(&dir)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn create_settings_backup(
    state: tauri::State<'_, Arc<Mutex<ConfigState>>>,
    json: String,
) -> Result<SettingsBackup, String> {
    let _guard = state
        .lock()
        .map_err(|_| coded_error("config.lock", "configuration lock poisoned", None))?;
    if json.len() > MAX_CONFIG_BYTES || !valid_config_object(json.as_bytes()) {
        return Err(coded_error("config.invalid", "invalid settings snapshot", None));
    }
    let dir = settings_data_path("settings-backups")?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let stamp = Utc::now().format("%Y%m%dT%H%M%S.%9fZ").to_string();
    let pid = std::process::id();
    let mut created_path = None;
    for _ in 0..64 {
        let seq = BACKUP_SEQ.fetch_add(1, Ordering::Relaxed);
        let id = format!("schema-{stamp}-{pid}{seq}.json");
        let candidate = dir.join(&id);
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        match opts.open(&candidate) {
            Ok(mut file) => {
                let mut guard = TempGuard {
                    path: Some(candidate.clone()),
                };
                use std::io::Write;
                file.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
                file.sync_all().map_err(|e| e.to_string())?;
                guard.path = None;
                created_path = Some((id, candidate));
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }

    let (new_id, _) = created_path
        .ok_or_else(|| coded_error("config.backup", "could not allocate settings snapshot", None))?;

    let backups = list_backups_in_dir(&dir)?;
    let mut remaining = MAX_SETTINGS_BACKUPS - 1;
    for old in &backups {
        if old.id == new_id {
            continue;
        }
        if remaining > 0 {
            remaining -= 1;
            continue;
        }
        let target = contained_path(&dir, &old.id)?;
        fs::remove_file(target).map_err(|e| e.to_string())?;
    }

    backups
        .into_iter()
        .find(|b| b.id == new_id)
        .ok_or_else(|| coded_error("config.backup", "settings snapshot disappeared", None))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn read_settings_backup(
    state: tauri::State<'_, Arc<Mutex<ConfigState>>>,
    id: String,
) -> Result<String, String> {
    let _guard = state
        .lock()
        .map_err(|_| coded_error("config.lock", "configuration lock poisoned", None))?;
    if !valid_backup_id(&id) {
        return Err(coded_error(
            "maintenance.path",
            "invalid snapshot identifier",
            None,
        ));
    }
    let path = settings_data_path(&format!("settings-backups/{id}"))?;
    let meta = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
    if !meta.file_type().is_file() || meta.len() > MAX_CONFIG_BYTES as u64 {
        return Err(coded_error("config.invalid", "invalid settings snapshot", None));
    }
    let file = File::open(&path).map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    file.take((MAX_CONFIG_BYTES + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|e| e.to_string())?;
    if data.len() > MAX_CONFIG_BYTES || !valid_config_object(&data) {
        return Err(coded_error("config.invalid", "invalid settings snapshot", None));
    }
    String::from_utf8(data).map_err(|e| e.to_string())
}

pub fn delete_backup_in_dir(dir: &Path, id: &str) -> Result<(), String> {
    if !valid_backup_id(id) {
        return Err(coded_error(
            "maintenance.path",
            "invalid snapshot identifier",
            None,
        ));
    }
    let target = contained_path(dir, id)?;
    let meta = match fs::symlink_metadata(&target) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.to_string()),
    };
    if !meta.file_type().is_file() {
        return Err(coded_error("config.invalid", "invalid settings snapshot", None));
    }
    fs::remove_file(&target).map_err(|e| e.to_string())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn delete_settings_backup(
    state: tauri::State<'_, Arc<Mutex<ConfigState>>>,
    id: String,
) -> Result<(), String> {
    let _guard = state
        .lock()
        .map_err(|_| coded_error("config.lock", "configuration lock poisoned", None))?;
    let dir = settings_data_path("settings-backups")?;
    delete_backup_in_dir(&dir, &id)
}

static IMAGE_CACHE_LOCK: Mutex<()> = Mutex::new(());

fn image_cache_maintenance(clear: bool) -> Result<ImageCacheInfo, String> {
    let _guard = IMAGE_CACHE_LOCK.lock().map_err(|e| e.to_string())?;
    let mut info = ImageCacheInfo { files: 0, bytes: 0 };
    let primary_dir = settings_data_path("cache/catalog-icons")?;
    let mut dirs = vec![primary_dir.clone()];
    if let Ok(root) = installation_root("") {
        if let Ok(legacy_dir) = contained_path(&root, "cache/catalog-icons") {
            if legacy_dir != primary_dir {
                dirs.push(legacy_dir);
            }
        }
    }
    for dir in dirs {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.to_string()),
        };
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.len() != 68 || !name.ends_with(".png") {
                continue;
            }
            if !name[..64].bytes().all(|b| b.is_ascii_hexdigit()) {
                continue;
            }
            let target = contained_path(&dir, &name)?;
            let meta = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
            if !meta.file_type().is_file() {
                continue;
            }
            let size = meta.len();
            if clear {
                fs::remove_file(&target).map_err(|e| e.to_string())?;
            }
            info.files += 1;
            info.bytes += size;
        }
    }
    Ok(info)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_image_cache_info() -> Result<ImageCacheInfo, String> {
    image_cache_maintenance(false)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn clear_image_cache() -> Result<ImageCacheInfo, String> {
    image_cache_maintenance(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_id_validation_matches_legacy_pattern() {
        assert!(valid_backup_id("schema-20261108T132000.123456789Z-42.json"));
        assert!(!valid_backup_id("../evil.json"));
        assert!(!valid_backup_id("schema-corrupt-1.json"));
    }

    #[test]
    fn deletes_valid_settings_backup_and_rejects_traversal() {
        let tmp = std::env::temp_dir().join(format!("schema-backup-del-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let id = "schema-20261122T190000.123456789Z-1.json";
        let file = tmp.join(id);
        fs::write(&file, b"{}").unwrap();

        assert!(delete_backup_in_dir(&tmp, "../evil.json").is_err());
        assert!(delete_backup_in_dir(&tmp, id).is_ok());
        assert!(!file.exists());
        assert!(delete_backup_in_dir(&tmp, id).is_ok());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn image_cache_maintenance_counts_and_clears_catalog_icons() {
        let _env = crate::paths::TEST_ENV_LOCK.lock().unwrap();
        let tmp = std::env::temp_dir().join(format!("schema-img-cache-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        std::env::set_var("SCHEMA_CONFIG_DIR", &tmp);

        let cache_dir = settings_data_path("cache/catalog-icons").unwrap();
        fs::create_dir_all(&cache_dir).unwrap();
        let valid_name = format!("{}.png", "a".repeat(64));
        fs::write(cache_dir.join(&valid_name), b"12345").unwrap();

        let info = image_cache_maintenance(false).unwrap();
        assert_eq!(info.files, 1);
        assert_eq!(info.bytes, 5);

        let cleared = image_cache_maintenance(true).unwrap();
        assert_eq!(cleared.files, 1);
        assert_eq!(image_cache_maintenance(false).unwrap().files, 0);

        std::env::remove_var("SCHEMA_CONFIG_DIR");
        let _ = fs::remove_dir_all(&tmp);
    }
}
