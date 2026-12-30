use crate::auth::{canonical_loopback_origin, resolve_account_identity};
use crate::credentials::AuthState;
use crate::error::coded_error;
use crate::network::{read_limited_body, ReadLimitError};
use crate::paths::{atomic_save_file, config_dir, contained_path};
use base64::Engine;
use reqwest::header::{ACCEPT, AUTHORIZATION};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Mutex;
use url::Url;

const MAX_SKIN_BYTES: usize = 1024 * 1024;
const MAX_PROFILE_METADATA_BYTES: usize = 1024 * 1024;
const MAX_SAVED_SKINS: usize = 16;
const MAX_SKIN_LIBRARY_ENTRIES: usize = 256;
const MAX_SKIN_PRESET_BYTES: u64 = ((1024 * 1024 + 2) / 3 * 4 + 1024) as u64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileCape {
    pub id: String,
    pub alias: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_data_url: Option<String>,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileAppearance {
    pub account_id: String,
    pub provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skin_data_url: Option<String>,
    pub skin_model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cape_data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manage_url: Option<String>,
    pub can_upload_skin: bool,
    pub can_manage_capes: bool,
    pub capes: Vec<ProfileCape>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_cape_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSkin {
    pub id: String,
    pub name: String,
    pub skin_data_url: String,
    pub skin_model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SkinPresetRecord {
    pub version: i32,
    pub id: String,
    pub name: String,
    pub skin_model: String,
    pub png_base64: String,
}

fn appearance_manage_url(provider: &str) -> Option<String> {
    match provider {
        "elyby" => Some("https://ely.by/skins".to_string()),
        "microsoft" => Some("https://www.minecraft.net/msaprofile/mygames/editskin".to_string()),
        _ => None,
    }
}

pub fn decode_skin_png(encoded: &str, model: &str) -> Result<Vec<u8>, String> {
    if model != "classic" && model != "slim" {
        return Err(coded_error(
            "skins.modelInvalid",
            "select a classic or slim skin model",
            None,
        ));
    }

    let b64_clean: String = encoded.chars().filter(|c| !c.is_whitespace()).collect();
    let data = base64::engine::general_purpose::STANDARD
        .decode(&b64_clean)
        .map_err(|_| {
            coded_error("skins.fileInvalid", "select a valid PNG skin", None)
        })?;

    if data.len() > MAX_SKIN_BYTES {
        return Err(coded_error(
            "skins.fileTooLarge",
            "skin PNG must be at most 1 MiB",
            None,
        ));
    }

    let img = image::load_from_memory(&data).map_err(|_| {
        coded_error("skins.fileInvalid", "select a valid PNG skin", None)
    })?;

    let width = img.width();
    let height = img.height();

    if width != 64 || (height != 32 && height != 64) || (model == "slim" && height != 64) {
        return Err(coded_error(
            "skins.dimensions",
            "skin must be 64×64 or classic 64×32",
            None,
        ));
    }

    Ok(data)
}

fn skin_data_url(data: &[u8]) -> String {
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(data)
    )
}

fn valid_skin_preset_id(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn skin_preset_id(data: &[u8], model: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(model.as_bytes());
    hasher.update(b"\x00");
    hasher.update(data);
    hex::encode(hasher.finalize())
}

fn validate_skin_preset_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 64 {
        return Err(coded_error(
            "skins.presetName",
            "choose a name of up to 64 characters",
            None,
        ));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(coded_error(
            "skins.presetName",
            "skin names cannot contain control characters",
            None,
        ));
    }
    Ok(trimmed.to_string())
}

fn skin_library_dir(create: bool) -> Result<PathBuf, String> {
    let c_dir = config_dir().map_err(|e: String| {
        coded_error("skins.libraryStorage", "unsafe skin library directory", Some(&e))
    })?;
    let path = contained_path(&c_dir, "skins").map_err(|e| {
        coded_error("skins.libraryStorage", "unsafe skin library directory", Some(&e.to_string()))
    })?;
    if !path.exists() {
        if create {
            std::fs::create_dir_all(&path).map_err(|e| {
                coded_error("skins.libraryStorage", "could not create the skin library", Some(&e.to_string()))
            })?;
        }
    } else if !path.is_dir() {
        return Err(coded_error(
            "skins.libraryStorage",
            "skin library must be a regular directory",
            None,
        ));
    }
    Ok(path)
}

#[tauri::command]
pub async fn list_saved_skins() -> Result<Vec<SavedSkin>, String> {
    let dir = skin_library_dir(false)?;
    if !dir.is_dir() {
        return Ok(Vec::new());
    }

    let entries = std::fs::read_dir(&dir).map_err(|e| {
        coded_error("skins.libraryStorage", "could not list saved skins", Some(&e.to_string()))
    })?;

    let mut presets = Vec::new();
    let mut count = 0;

    for entry in entries.flatten() {
        count += 1;
        if count > MAX_SKIN_LIBRARY_ENTRIES {
            return Err(coded_error(
                "skins.libraryStorage",
                "skin library contains too many files",
                None,
            ));
        }

        let file_name = entry.file_name().to_string_lossy().to_string();
        if !file_name.ends_with(".json") {
            continue;
        }
        let id = file_name.trim_end_matches(".json");
        if !valid_skin_preset_id(id) {
            continue;
        }

        let file_path = entry.path();
        let meta = match file_path.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_SKIN_PRESET_BYTES {
            continue;
        }

        let data = match std::fs::read(&file_path) {
            Ok(d) => d,
            Err(_) => continue,
        };

        let record: SkinPresetRecord = match serde_json::from_slice(&data) {
            Ok(r) => r,
            Err(_) => continue,
        };

        if record.version != 1 || record.id != id {
            continue;
        }

        let image_bytes = match decode_skin_png(&record.png_base64, &record.skin_model) {
            Ok(b) => b,
            Err(_) => continue,
        };

        if skin_preset_id(&image_bytes, &record.skin_model) != id {
            continue;
        }

        presets.push(SavedSkin {
            id: id.to_string(),
            name: record.name,
            skin_data_url: skin_data_url(&image_bytes),
            skin_model: record.skin_model,
        });

        if presets.len() == MAX_SAVED_SKINS {
            break;
        }
    }

    presets.sort_by(|a, b| {
        let cmp = a.name.to_lowercase().cmp(&b.name.to_lowercase());
        if cmp == std::cmp::Ordering::Equal {
            a.id.cmp(&b.id)
        } else {
            cmp
        }
    });

    Ok(presets)
}

#[tauri::command]
pub async fn save_skin_preset(
    name: String,
    png_base64: String,
    model: String,
) -> Result<SavedSkin, String> {
    let valid_name = validate_skin_preset_name(&name)?;
    let image_bytes = decode_skin_png(&png_base64, &model)?;
    let id = skin_preset_id(&image_bytes, &model);

    let dir = skin_library_dir(true)?;
    let target_path = contained_path(&dir, &format!("{}.json", id))?;

    let existing_list = list_saved_skins().await?;
    let already_exists = existing_list.iter().any(|s| s.id == id);

    if !already_exists && existing_list.len() >= MAX_SAVED_SKINS {
        return Err(coded_error(
            "skins.libraryFull",
            "the wardrobe holds up to 16 skins",
            None,
        ));
    }

    let raw_b64 = base64::engine::general_purpose::STANDARD.encode(&image_bytes);
    let record = SkinPresetRecord {
        version: 1,
        id: id.clone(),
        name: valid_name.clone(),
        skin_model: model.clone(),
        png_base64: raw_b64,
    };

    let serialized = serde_json::to_vec_pretty(&record).map_err(|e| {
        coded_error("skins.libraryStorage", "could not encode saved skin", Some(&e.to_string()))
    })?;

    atomic_save_file(&target_path, &serialized).map_err(|e| {
        coded_error("skins.libraryStorage", "could not save the skin preset", Some(&e.to_string()))
    })?;

    Ok(SavedSkin {
        id,
        name: valid_name,
        skin_data_url: skin_data_url(&image_bytes),
        skin_model: model,
    })
}

#[tauri::command]
pub async fn delete_skin_preset(id: String) -> Result<(), String> {
    if !valid_skin_preset_id(&id) {
        return Err(coded_error(
            "skins.presetInvalid",
            "invalid saved skin identifier",
            None,
        ));
    }

    let dir = skin_library_dir(false)?;
    if !dir.is_dir() {
        return Ok(());
    }

    let target_path = contained_path(&dir, &format!("{}.json", id))?;
    if target_path.is_file() {
        let _ = std::fs::remove_file(target_path);
    }

    Ok(())
}

fn validated_texture_url_for(
    provider: &str,
    raw: &str,
    local_test_origin: Option<&str>,
) -> Result<String, String> {
    let parsed = Url::parse(raw).map_err(|_| {
        coded_error("skins.response", "provider returned an unsupported texture URL", None)
    })?;
    let path = parsed.path();
    if let Some(origin) = local_test_origin {
        if provider == "microsoft"
            && path.starts_with("/texture/")
            && canonical_loopback_origin(&parsed).as_deref() == Some(origin)
        {
            return Ok(parsed.to_string());
        }
    }

    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(coded_error(
            "skins.response",
            "provider returned an unsupported texture URL",
            None,
        ));
    }

    let host = parsed.host_str().unwrap_or("").to_lowercase();

    let allowed = (host == "textures.minecraft.net" && path.starts_with("/texture/"))
        || (provider == "elyby"
            && ((host == "ely.by" && path.starts_with("/storage/"))
                || (host == "skinsystem.ely.by"
                    && (path.starts_with("/skins/") || path.starts_with("/cloaks/")))
                || (host == "textures.ely.by")));

    if !allowed {
        return Err(coded_error(
            "skins.response",
            "provider returned an unsupported texture URL",
            None,
        ));
    }

    let mut upgraded = parsed.clone();
    let _ = upgraded.set_scheme("https");
    Ok(upgraded.to_string())
}

async fn fetch_profile_texture(
    client: &reqwest::Client,
    provider: &str,
    url_str: &str,
    local_test_origin: Option<&str>,
) -> Result<String, String> {
    let validated = validated_texture_url_for(provider, url_str, local_test_origin)?;
    let resp = client
        .get(&validated)
        .header(ACCEPT, "image/png")
        .send()
        .await
        .map_err(|e| coded_error("skins.network", "could not download profile texture", Some(&e.to_string())))?;

    if !resp.status().is_success() {
        return Err(coded_error(
            "skins.network",
            "profile texture is unavailable",
            None,
        ));
    }

    let bytes = read_limited_body(resp, MAX_SKIN_BYTES).await.map_err(|err| match err {
        ReadLimitError::TooLarge => coded_error("skins.response", "profile texture is too large", None),
        ReadLimitError::Network(msg) => coded_error("skins.response", "could not read profile texture", Some(&msg)),
    })?;

    let img = image::load_from_memory(&bytes).map_err(|_| {
        coded_error("skins.response", "profile texture is not a supported PNG", None)
    })?;

    if img.width() == 0 || img.height() == 0 || img.width() > 1024 || img.height() > 1024 {
        return Err(coded_error(
            "skins.response",
            "profile texture has unsupported dimensions",
            None,
        ));
    }

    Ok(skin_data_url(&bytes))
}

async fn read_profile_metadata(response: reqwest::Response) -> serde_json::Value {
    read_limited_body(response, MAX_PROFILE_METADATA_BYTES)
        .await
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn get_profile_appearance(
    runtime: tauri::State<'_, std::sync::Arc<crate::auth::AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    account_id: String,
) -> Result<ProfileAppearance, String> {
    let (provider, uuid) = account_id.split_once(':').ok_or_else(|| {
        coded_error("auth.accountMissing", "selected account is unavailable", None)
    })?;

    if provider == "offline" {
        return Ok(ProfileAppearance {
            account_id,
            provider: "offline".to_string(),
            skin_data_url: None,
            skin_model: "classic".to_string(),
            cape_data_url: None,
            manage_url: None,
            can_upload_skin: false,
            can_manage_capes: false,
            capes: Vec::new(),
            active_cape_id: None,
        });
    }

    let client = &*crate::network::SHARED_API_CLIENT;

    if provider == "elyby" {
        let endpoint = format!("https://authserver.ely.by/session/profile/{}", uuid);
        let resp = client.get(&endpoint).timeout(std::time::Duration::from_secs(15)).send().await.map_err(|e| {
            coded_error("skins.network", "the appearance service is unavailable", Some(&e.to_string()))
        })?;

        if !resp.status().is_success() {
            return Ok(ProfileAppearance {
                account_id,
                provider: "elyby".to_string(),
                skin_data_url: None,
                skin_model: "classic".to_string(),
                cape_data_url: None,
                manage_url: appearance_manage_url("elyby"),
                can_upload_skin: false,
                can_manage_capes: false,
                capes: Vec::new(),
                active_cape_id: None,
            });
        }

        let val = read_profile_metadata(resp).await;
        let mut skin_url = None;
        let mut cape_url = None;
        let mut skin_model = "classic".to_string();

        if let Some(props) = val.get("properties").and_then(|p| p.as_array()) {
            for prop in props {
                if prop.get("name").and_then(|n| n.as_str()) == Some("textures") {
                    if let Some(raw_b64) = prop.get("value").and_then(|v| v.as_str()) {
                        if let Ok(dec) = base64::engine::general_purpose::STANDARD.decode(raw_b64) {
                            if let Ok(tex_val) = serde_json::from_slice::<serde_json::Value>(&dec) {
                                if let Some(tex) = tex_val.get("textures") {
                                    if let Some(s) = tex.get("SKIN") {
                                        skin_url = s.get("url").and_then(|u| u.as_str()).map(String::from);
                                        if s.get("metadata")
                                            .and_then(|m| m.get("model"))
                                            .and_then(|m| m.as_str())
                                            == Some("slim")
                                        {
                                            skin_model = "slim".to_string();
                                        }
                                    }
                                    if let Some(c) = tex.get("CAPE") {
                                        cape_url = c.get("url").and_then(|u| u.as_str()).map(String::from);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let skin_data_url = if let Some(u) = skin_url {
            fetch_profile_texture(&client, "elyby", &u, None).await.ok()
        } else {
            None
        };

        let cape_data_url = if let Some(u) = cape_url {
            fetch_profile_texture(&client, "elyby", &u, None).await.ok()
        } else {
            None
        };

        return Ok(ProfileAppearance {
            account_id,
            provider: "elyby".to_string(),
            skin_data_url,
            skin_model,
            cape_data_url,
            manage_url: appearance_manage_url("elyby"),
            can_upload_skin: false,
            can_manage_capes: false,
            capes: Vec::new(),
            active_cape_id: None,
        });
    }

    if provider == "microsoft" {
        let launch_id = resolve_account_identity(&runtime, &auth_state, &account_id, "").await?;
        let bearer = &launch_id.access_token;
        let test_origin = runtime.local_test_origin();

        let profile_url = runtime.profile_endpoint();
        let resp = client
            .get(profile_url)
            .header(AUTHORIZATION, format!("Bearer {}", bearer))
            .send()
            .await
            .map_err(|e| {
                coded_error("skins.network", "the appearance service is unavailable", Some(&e.to_string()))
            })?;

        if !resp.status().is_success() {
            return Ok(ProfileAppearance {
                account_id,
                provider: "microsoft".to_string(),
                skin_data_url: None,
                skin_model: "classic".to_string(),
                cape_data_url: None,
                manage_url: appearance_manage_url("microsoft"),
                can_upload_skin: true,
                can_manage_capes: true,
                capes: Vec::new(),
                active_cape_id: None,
            });
        }

        let val = read_profile_metadata(resp).await;
        let mut skin_url = None;
        let mut skin_model = "classic".to_string();
        let mut active_cape_id = None;
        let mut active_cape_url = None;
        let mut capes = Vec::new();

        if let Some(skins) = val.get("skins").and_then(|s| s.as_array()) {
            for s in skins {
                if s.get("state").and_then(|st| st.as_str()) == Some("ACTIVE") {
                    skin_url = s.get("url").and_then(|u| u.as_str()).map(String::from);
                    if s.get("variant").and_then(|v| v.as_str()) == Some("SLIM") {
                        skin_model = "slim".to_string();
                    }
                    break;
                }
            }
        }

        if let Some(cape_list) = val.get("capes").and_then(|c| c.as_array()) {
            for c in cape_list {
                let id = c.get("id").and_then(|i| i.as_str()).unwrap_or("").to_string();
                let alias = c.get("alias").and_then(|a| a.as_str()).unwrap_or("").to_string();
                let is_active = c.get("state").and_then(|s| s.as_str()) == Some("ACTIVE");
                let c_url = c.get("url").and_then(|u| u.as_str()).unwrap_or("").to_string();

                let mut img_data = None;
                if is_active {
                    active_cape_id = Some(id.clone());
                    active_cape_url = Some(c_url.clone());
                }
                if !c_url.is_empty() {
                    img_data = fetch_profile_texture(&client, "microsoft", &c_url, test_origin).await.ok();
                }

                capes.push(ProfileCape {
                    id,
                    alias,
                    image_data_url: img_data,
                    active: is_active,
                });
            }
        }

        let skin_data_url = if let Some(u) = skin_url {
            fetch_profile_texture(&client, "microsoft", &u, test_origin).await.ok()
        } else {
            None
        };

        let cape_data_url = if let Some(u) = active_cape_url {
            fetch_profile_texture(&client, "microsoft", &u, test_origin).await.ok()
        } else {
            None
        };

        return Ok(ProfileAppearance {
            account_id,
            provider: "microsoft".to_string(),
            skin_data_url,
            skin_model,
            cape_data_url,
            manage_url: appearance_manage_url("microsoft"),
            can_upload_skin: true,
            can_manage_capes: true,
            capes,
            active_cape_id,
        });
    }

    Err(coded_error("auth.accountMissing", "unsupported account provider", None))
}

#[tauri::command]
pub async fn upload_profile_skin(
    runtime: tauri::State<'_, std::sync::Arc<crate::auth::AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    account_id: String,
    png_base64: String,
    model: String,
) -> Result<ProfileAppearance, String> {
    let data = decode_skin_png(&png_base64, &model)?;
    let launch_id = resolve_account_identity(&runtime, &auth_state, &account_id, "").await?;

    let form = reqwest::multipart::Form::new()
        .text("variant", model)
        .part(
            "file",
            reqwest::multipart::Part::bytes(data)
                .file_name("skin.png")
                .mime_str("image/png")
                .map_err(|e| coded_error("skins.fileInvalid", "invalid mime", Some(&e.to_string())))?,
        );

    let profile_base = runtime.profile_endpoint().trim_end_matches('/');
    let resp = crate::network::SHARED_API_CLIENT
        .post(format!("{profile_base}/skins"))
        .timeout(std::time::Duration::from_secs(20))
        .header(AUTHORIZATION, format!("Bearer {}", launch_id.access_token))
        .multipart(form)
        .send()
        .await
        .map_err(|e| coded_error("skins.network", "skin upload was interrupted", Some(&e.to_string())))?;

    if !resp.status().is_success() {
        return Err(coded_error(
            "skins.rejected",
            "the provider rejected this appearance change; check the account on its website",
            None,
        ));
    }

    get_profile_appearance(runtime, auth_state, account_id).await
}

#[tauri::command]
pub async fn reset_profile_skin(
    runtime: tauri::State<'_, std::sync::Arc<crate::auth::AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    account_id: String,
) -> Result<ProfileAppearance, String> {
    let launch_id = resolve_account_identity(&runtime, &auth_state, &account_id, "").await?;

    let profile_base = runtime.profile_endpoint().trim_end_matches('/');
    let resp = crate::network::SHARED_API_CLIENT
        .delete(format!("{profile_base}/skins/active"))
        .timeout(std::time::Duration::from_secs(20))
        .header(AUTHORIZATION, format!("Bearer {}", launch_id.access_token))
        .send()
        .await
        .map_err(|e| coded_error("skins.network", "appearance service is unavailable", Some(&e.to_string())))?;

    if !resp.status().is_success() {
        return Err(coded_error(
            "skins.rejected",
            "the provider rejected this appearance change; check the account on its website",
            None,
        ));
    }

    get_profile_appearance(runtime, auth_state, account_id).await
}

#[tauri::command]
pub async fn set_profile_cape(
    runtime: tauri::State<'_, std::sync::Arc<crate::auth::AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    account_id: String,
    cape_id: String,
) -> Result<ProfileAppearance, String> {
    let launch_id = resolve_account_identity(&runtime, &auth_state, &account_id, "").await?;
    let profile_base = runtime.profile_endpoint().trim_end_matches('/');
    let client = &*crate::network::SHARED_API_CLIENT;

    let resp = if cape_id.trim().is_empty() {
        client
            .delete(format!("{profile_base}/capes/active"))
            .timeout(std::time::Duration::from_secs(20))
            .header(AUTHORIZATION, format!("Bearer {}", launch_id.access_token))
            .send()
            .await
    } else {
        client
            .put(format!("{profile_base}/capes/active"))
            .timeout(std::time::Duration::from_secs(20))
            .header(AUTHORIZATION, format!("Bearer {}", launch_id.access_token))
            .json(&serde_json::json!({ "capeId": cape_id }))
            .send()
            .await
    };

    let response = resp.map_err(|e| {
        coded_error("skins.network", "appearance service is unavailable", Some(&e.to_string()))
    })?;

    if !response.status().is_success() {
        return Err(coded_error(
            "skins.capeInvalid",
            "select a cape owned by this account",
            None,
        ));
    }

    get_profile_appearance(runtime, auth_state, account_id).await
}

#[cfg(test)]
mod tests {
    use super::validated_texture_url_for;

    #[test]
    fn validated_texture_url_limits_local_override_to_configured_loopback_textures() {
        assert_eq!(
            validated_texture_url_for(
                "microsoft",
                "http://textures.minecraft.net/texture/abc123",
                None
            )
            .unwrap(),
            "https://textures.minecraft.net/texture/abc123"
        );
        assert_eq!(
            validated_texture_url_for(
                "microsoft",
                "http://127.0.0.1:4567/texture/skin.png",
                Some("http://127.0.0.1:4567")
            )
            .unwrap(),
            "http://127.0.0.1:4567/texture/skin.png"
        );
        assert!(validated_texture_url_for(
            "microsoft",
            "http://127.0.0.1:9999/texture/skin.png",
            Some("http://127.0.0.1:4567")
        )
        .is_err());
        assert!(validated_texture_url_for(
            "microsoft",
            "http://127.0.0.1:4567/profile",
            Some("http://127.0.0.1:4567")
        )
        .is_err());
        assert!(validated_texture_url_for(
            "microsoft",
            "http://evil.example/texture/skin.png",
            Some("http://127.0.0.1:4567")
        )
        .is_err());
    }
}
