use crate::error::coded_error;
use crate::paths::{atomic_write_bytes, config_path, create_unique_file, TempGuard};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub const MAX_CONFIG_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigResult {
    pub json: String,
    pub path: String,
    pub exists: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup_path: Option<String>,
}

#[derive(Default)]
pub struct ConfigState {
    recovered_hash: Option<[u8; 32]>,
    recovered_backup: Option<PathBuf>,
    startup_cache: Option<(PathBuf, ConfigResult)>,
}

impl ConfigState {
    pub fn cache_startup_config(&mut self, result: ConfigResult) {
        self.startup_cache = Some((PathBuf::from(&result.path), result));
    }

    pub fn take_startup_cache(&mut self, path: &Path) -> Option<ConfigResult> {
        if self.startup_cache.as_ref().is_some_and(|(p, _)| p == path) {
            self.startup_cache.take().map(|(_, r)| r)
        } else {
            self.startup_cache = None;
            None
        }
    }
}

pub fn supported_credential_provider(id: &str, provider: &str) -> bool {
    matches!(provider, "microsoft" | "elyby")
        && id.strip_prefix(provider).is_some_and(|rest| rest.starts_with(':'))
}

pub fn valid_config_object(data: &[u8]) -> bool {
    parse_config_object(data).is_some()
}

fn parse_config_object(data: &[u8]) -> Option<Value> {
    let text = std::str::from_utf8(data).ok()?.trim_start_matches('\u{feff}').trim();
    if !text.starts_with('{') {
        return None;
    }
    serde_json::from_str(text).ok()
}

fn prune_unsupported_config_accounts(doc: &mut Value) -> bool {
    let active = doc["activeAccountId"].as_str().unwrap_or("").to_owned();
    let Some(accounts) = doc.get_mut("accounts").and_then(Value::as_array_mut) else {
        return false;
    };
    let previous_count = accounts.len();
    let mut kept_active = false;
    accounts.retain(|raw| {
        let id = raw.get("id").and_then(Value::as_str).unwrap_or("");
        let typ = raw.get("type").and_then(Value::as_str).unwrap_or("");
        let keep = (typ == "offline" && id.starts_with("offline:"))
            || supported_credential_provider(id, typ);
        kept_active |= keep && id == active;
        keep
    });
    let removed = accounts.len() != previous_count;
    if !kept_active && (removed || !active.is_empty()) {
        let next_active = accounts
            .first()
            .and_then(|v| v.get("id"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        doc["activeAccountId"] = Value::String(next_active);
        return true;
    }
    removed
}

fn write_config_document(path: &Path, bytes: &[u8]) -> Result<(), String> {
    atomic_write_bytes(path, bytes, true)
        .map_err(|e| coded_error("config.write", "could not save schema.json", Some(&e)))
}

pub fn load_config_locked(state: &mut ConfigState) -> Result<ConfigResult, String> {
    load_config_document_locked(state).map(|(result, _)| result)
}

pub(crate) fn load_config_document_locked(
    state: &mut ConfigState,
) -> Result<(ConfigResult, Option<Value>), String> {
    let path = config_path()?;
    let mut result = ConfigResult {
        json: String::new(),
        path: path.to_string_lossy().into_owned(),
        exists: false,
        error_code: None,
        backup_path: None,
    };

    let mut source = match File::open(&path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok((result, None)),
        Err(e) => {
            result.exists = true;
            return Err(coded_error("config.read", "could not read schema.json", Some(&e)));
        }
    };
    // The first-run decision is based on file existence, not JSON validity.
    result.exists = true;

    let mut data = Vec::new();
    let mut limited = (&mut source).take((MAX_CONFIG_BYTES + 1) as u64);
    limited
        .read_to_end(&mut data)
        .map_err(|e| coded_error("config.read", "could not read schema.json", Some(&e)))?;

    let issue_code = if data.len() > MAX_CONFIG_BYTES {
        "config.tooLarge"
    } else if let Some(mut document) = parse_config_object(&data) {
        if prune_unsupported_config_accounts(&mut document) {
            data = serde_json::to_vec(&document)
                .map_err(|e| coded_error("config.write", "could not encode schema.json", Some(&e)))?;
            drop(source); // Release Windows handle before replacing schema.json.
            write_config_document(&path, &data)?;
        }
        let mut text = String::from_utf8(data)
            .map_err(|e| coded_error("config.read", "invalid UTF-8 in schema.json", Some(&e)))?;
        if text.starts_with('\u{feff}') {
            let bom_bytes = text.len() - text.trim_start_matches('\u{feff}').len();
            text.drain(..bom_bytes);
        }
        result.json = text;
        return Ok((result, Some(document)));
    } else {
        "config.corrupt"
    };

    let hash: [u8; 32] = Sha256::digest(&data).into();
    if issue_code != "config.tooLarge" {
        if let (Some(prev_hash), Some(prev_backup)) =
            (state.recovered_hash, state.recovered_backup.as_ref())
        {
            if prev_hash == hash && prev_backup.exists() {
                result.error_code = Some(issue_code.to_owned());
                result.backup_path = Some(prev_backup.to_string_lossy().into_owned());
                return Ok((result, None));
            }
        }
    }

    source
        .seek(SeekFrom::Start(0))
        .map_err(|e| coded_error("config.backup", "could not preserve damaged schema.json", Some(&e)))?;
    let parent = path
        .parent()
        .ok_or_else(|| coded_error("config.backup", "missing config directory", None))?;
    let (mut backup, backup_path) = create_unique_file(parent, "schema-corrupt-", ".json", true)
        .map_err(|e| coded_error("config.backup", "could not preserve damaged schema.json", Some(&e)))?;
    let mut guard = TempGuard {
        path: Some(backup_path.clone()),
    };
    io::copy(&mut source, &mut backup)
        .map_err(|e| coded_error("config.backup", "could not preserve damaged schema.json", Some(&e)))?;
    backup
        .sync_all()
        .map_err(|e| coded_error("config.backup", "could not finish the configuration backup", Some(&e)))?;
    drop(backup);
    guard.path = None;

    state.recovered_hash = Some(hash);
    state.recovered_backup = Some(backup_path.clone());
    result.error_code = Some(issue_code.to_owned());
    result.backup_path = Some(backup_path.to_string_lossy().into_owned());
    Ok((result, None))
}

pub fn save_config_locked(state: &mut ConfigState, document: &str) -> Result<String, String> {
    if document.len() > MAX_CONFIG_BYTES {
        return Err(coded_error(
            "config.tooLarge",
            "schema.json exceeds the 2 MiB size limit",
            None,
        ));
    }
    let mut parsed = parse_config_object(document.as_bytes()).ok_or_else(|| {
        coded_error(
            "config.invalid",
            "schema.json must contain a valid JSON object",
            None,
        )
    })?;
    let normalized = if prune_unsupported_config_accounts(&mut parsed) {
        Some(serde_json::to_vec(&parsed)
            .map_err(|e| coded_error("config.write", "could not encode schema.json", Some(&e)))?)
    } else {
        None
    };
    drop(parsed);
    let path = config_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| coded_error("config.write", "could not create the configuration directory", Some(&e)))?;
    }
    // Preserve any preexisting damaged file before overwriting.
    let _ = load_config_locked(state)?;
    write_config_document(&path, normalized.as_deref().unwrap_or(document.as_bytes()))?;
    state.recovered_backup = None;
    state.recovered_hash = None;
    state.startup_cache = None;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn load_config(state: tauri::State<'_, Arc<Mutex<ConfigState>>>) -> Result<ConfigResult, String> {
    if let Ok(path) = config_path() {
        if let Ok(mut guard) = state.lock() {
            if let Some(cached) = guard.take_startup_cache(&path) {
                return Ok(cached);
            }
        }
    }
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = state.lock()
            .map_err(|_| coded_error("config.lock", "configuration lock poisoned", None))?;
        load_config_locked(&mut guard)
    })
    .await
    .map_err(|e| coded_error("config.read", "could not load schema.json", Some(&e)))?
}

#[tauri::command(rename_all = "camelCase")]
pub async fn save_config(
    state: tauri::State<'_, Arc<Mutex<ConfigState>>>,
    json: String,
) -> Result<String, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = state.lock()
            .map_err(|_| coded_error("config.lock", "configuration lock poisoned", None))?;
        save_config_locked(&mut guard, &json)
    })
    .await
    .map_err(|e| coded_error("config.write", "could not save schema.json", Some(&e)))?
}

#[cfg(test)]
mod tests {
    use super::*;

    struct ConfigEnvGuard;
    impl Drop for ConfigEnvGuard {
        fn drop(&mut self) {
            unsafe { std::env::remove_var("SCHEMA_CONFIG_DIR") };
        }
    }

    #[test]
    fn saves_loads_and_backs_up_corrupt_config() {
        let _env_guard = crate::paths::TEST_ENV_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let tmp = std::env::temp_dir().join(format!("schema-cfg-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        unsafe { std::env::set_var("SCHEMA_CONFIG_DIR", &tmp) };
        let _clean = ConfigEnvGuard;

        let mut state = ConfigState::default();
        let initial = load_config_locked(&mut state).unwrap();
        assert!(!initial.exists);
        assert!(initial.json.is_empty());

        let doc = r#"{"customPlugin":42,"accounts":[{"id":"offline:a","type":"offline","username":"Alex"},{"id":"legacy:x","type":"legacy"}],"activeAccountId":"legacy:x"}"#;
        save_config_locked(&mut state, doc).unwrap();
        let loaded = load_config_locked(&mut state).unwrap();
        assert!(loaded.exists);
        let v: Value = serde_json::from_str(&loaded.json).unwrap();
        assert_eq!(v["customPlugin"], 42);
        assert_eq!(v["accounts"].as_array().unwrap().len(), 1);
        assert_eq!(v["activeAccountId"], "offline:a");

        let unchanged = "\u{feff}{ \"settings\": { \"theme\": \"dark\" }, \"plugin\": 42 }\n";
        fs::write(tmp.join("schema.json"), unchanged).unwrap();
        let (loaded, parsed) = load_config_document_locked(&mut state).unwrap();
        assert_eq!(loaded.json, unchanged.trim_start_matches('\u{feff}'));
        assert_eq!(parsed.unwrap()["settings"]["theme"], "dark");
        assert_eq!(fs::read_to_string(tmp.join("schema.json")).unwrap(), unchanged);

        // Write corrupt bytes and verify backup deduplication
        fs::write(tmp.join("schema.json"), b"{not valid json").unwrap();
        let c1 = load_config_locked(&mut state).unwrap();
        let c2 = load_config_locked(&mut state).unwrap();
        assert_eq!(c1.error_code.as_deref(), Some("config.corrupt"));
        assert_eq!(c1.backup_path, c2.backup_path);
        assert!(Path::new(c1.backup_path.as_ref().unwrap()).exists());

        unsafe { std::env::remove_var("SCHEMA_CONFIG_DIR") };
        let _ = fs::remove_dir_all(&tmp);
    }
}
