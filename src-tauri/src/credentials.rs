use crate::config::supported_credential_provider;
use crate::error::coded_error;
use crate::paths::{atomic_write_bytes, config_path};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use zeroize::Zeroizing;

pub const MAX_CREDENTIAL_BYTES: usize = 2 * 1024 * 1024;
const BUILTIN_MICROSOFT_CLIENT_ID: &str = "d4a2991b-dfd5-470b-b8e8-bd345435c4c7";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountCredential {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub username: String,
    pub uuid: String,
    #[serde(default)]
    pub client_id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub client_token: String,
    #[serde(default)]
    pub refresh_token: String,
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub expires_at: String,
    #[serde(default)]
    pub xuid: String,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialVault {
    pub version: u32,
    #[serde(default)]
    pub accounts: BTreeMap<String, AccountCredential>,
    #[serde(default)]
    pub integrations: BTreeMap<String, String>,
}

impl Default for CredentialVault {
    fn default() -> Self {
        Self {
            version: 1,
            accounts: BTreeMap::new(),
            integrations: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    pub curse_forge_configured: bool,
    pub microsoft_configured: bool,
    pub secure_storage: bool,
}

#[derive(Default)]
pub struct AuthState {
    loaded: bool,
    pub vault: CredentialVault,
}

pub fn secure_credential_storage() -> bool {
    cfg!(windows)
}

pub fn valid_microsoft_client_id(value: &str) -> bool {
    let b = value.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
}

pub fn configured_microsoft_client_id() -> String {
    match std::env::var("SCHEMA_MICROSOFT_CLIENT_ID") {
        Ok(v) if !v.is_empty() => v.trim().to_string(),
        _ => BUILTIN_MICROSOFT_CLIENT_ID.to_string(),
    }
}

fn credential_path() -> Result<PathBuf, String> {
    let cfg = config_path()?;
    let parent = cfg
        .parent()
        .ok_or_else(|| coded_error("auth.storage", "missing configuration directory", None))?;
    Ok(parent.join("credentials.dat"))
}

#[cfg(windows)]
pub fn protect_credential_bytes(data: &[u8], decrypt: bool) -> Result<Vec<u8>, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if data.is_empty() || data.len() > MAX_CREDENTIAL_BYTES {
        return Err("invalid credential payload size".to_string());
    }
    let blob_in = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut blob_out = CRYPT_INTEGER_BLOB::default();
    let res = unsafe {
        if decrypt {
            CryptUnprotectData(
                &blob_in,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut blob_out,
            )
        } else {
            CryptProtectData(
                &blob_in,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut blob_out,
            )
        }
    };
    if let Err(e) = res {
        return Err(e.to_string());
    }
    struct LocalGuard(*mut u8);
    impl Drop for LocalGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let _ = LocalFree(Some(HLOCAL(self.0 as _)));
                }
            }
        }
    }
    let _local = LocalGuard(blob_out.pbData);
    if (blob_out.cbData as usize) > MAX_CREDENTIAL_BYTES {
        return Err("credential payload exceeds limit".to_string());
    }
    if blob_out.cbData == 0 || blob_out.pbData.is_null() {
        return Err("empty DPAPI output".to_string());
    }
    let slice = unsafe { std::slice::from_raw_parts_mut(blob_out.pbData, blob_out.cbData as usize) };
    let out = slice.to_vec();
    if decrypt {
        slice.fill(0);
    }
    Ok(out)
}

#[cfg(not(windows))]
pub fn protect_credential_bytes(_data: &[u8], _decrypt: bool) -> Result<Vec<u8>, String> {
    Err("DPAPI unavailable on non-Windows platforms".to_string())
}

fn read_protected_credentials(path: &PathBuf) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
    let meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    if !meta.file_type().is_file() || meta.len() > MAX_CREDENTIAL_BYTES as u64 {
        return Err("invalid credential store".to_string());
    }
    let encrypted = fs::read(path).map_err(|e| e.to_string())?;
    let plain = protect_credential_bytes(&encrypted, true)?;
    Ok(Some(Zeroizing::new(plain)))
}

fn write_protected_credentials(path: &PathBuf, data: &[u8]) -> Result<(), String> {
    let encrypted = protect_credential_bytes(data, false)?;
    atomic_write_bytes(path, &encrypted, true).map_err(|e| e.to_string())
}

fn prune_unsupported_credentials(vault: &mut CredentialVault) -> bool {
    let before = vault.accounts.len();
    vault
        .accounts
        .retain(|id, cred| id == &cred.id && supported_credential_provider(id, &cred.kind));
    vault.accounts.len() != before
}

impl AuthState {
    pub fn load_vault(&mut self) -> Result<(), String> {
        if self.loaded {
            return Ok(());
        }
        let mut vault = CredentialVault::default();
        if secure_credential_storage() {
            let path = credential_path()?;
            if let Some(plain) = read_protected_credentials(&path)
                .map_err(|_| coded_error("auth.storage", "could not read secure credentials", None))?
            {
                if plain.len() > MAX_CREDENTIAL_BYTES {
                    return Err(coded_error(
                        "auth.storage",
                        "secure credential store is invalid",
                        None,
                    ));
                }
                vault = serde_json::from_slice::<CredentialVault>(&plain).map_err(|_| {
                    coded_error("auth.storage", "secure credential store is invalid", None)
                })?;
                if vault.version != 1 {
                    return Err(coded_error(
                        "auth.storage",
                        "secure credential store is invalid",
                        None,
                    ));
                }
            }
        }
        if prune_unsupported_credentials(&mut vault) {
            self.persist_vault(vault)?;
        } else {
            self.vault = vault;
        }
        self.loaded = true;
        Ok(())
    }

    pub fn persist_vault(&mut self, mut next: CredentialVault) -> Result<(), String> {
        prune_unsupported_credentials(&mut next);
        if secure_credential_storage() {
            let path = credential_path()?;
            let encoded = Zeroizing::new(serde_json::to_vec(&next).map_err(|_| {
                coded_error("auth.storage", "could not encode secure credentials", None)
            })?);
            write_protected_credentials(&path, &encoded).map_err(|_| {
                coded_error("auth.storage", "could not save secure credentials", None)
            })?;
        }
        self.vault = next;
        Ok(())
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_integration_status() -> Result<IntegrationStatus, String> {
    Ok(IntegrationStatus {
        curse_forge_configured: crate::catalog::curseforge_base().is_ok(),
        microsoft_configured: valid_microsoft_client_id(&configured_microsoft_client_id()),
        secure_storage: secure_credential_storage(),
    })
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrips_json_credentials() {
        let sample = br#"{"version":1,"accounts":{},"integrations":{"curseforge":"test"}}"#;
        let encrypted = protect_credential_bytes(sample, false).unwrap();
        assert_ne!(encrypted, sample);
        let decrypted = protect_credential_bytes(&encrypted, true).unwrap();
        assert_eq!(decrypted, sample);
    }
}
