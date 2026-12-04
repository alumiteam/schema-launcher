use crate::catalog::{
    catalog_icon_data_url, get_catalog_icon_impl, get_project_details, modrinth_projects_by_hash,
    MAX_CATALOG_ICON_BYTES,
};
use crate::console::ConsoleManager;
use crate::dialogs::open_directory_in_shell;
use crate::downloads::InstallJobs;
use crate::error::coded_error;
use crate::minecraft::CatalogLock;
use crate::mod_conflicts::{
    compute_sha512, manifest_impl_version, parse_forge_mod_metadata, read_zip_entry_bounded,
};
use crate::paths::{
    contained_path, installation_root,
    safe_name,
};
use crate::zip_safety::open_bounded_zip;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub const MAX_INSTANCE_CONTENT_BYTES: u64 = 512 * 1024 * 1024;
pub const MAX_METADATA_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceContentItem {
    pub file_name: String,
    pub display_name: String,
    pub version: String,
    pub size: i64,
    pub enabled: bool,
    pub modified_at: String,
    pub directory: bool,
    #[serde(rename = "iconDataURL", alias = "iconDataUrl")]
    pub icon_data_url: String,
    pub description: String,
    pub mod_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentTrashItem {
    pub id: String,
    pub batch: String,
    pub file_name: String,
    pub kind: String,
    pub size: i64,
    pub deleted_at: String,
}

pub fn valid_instance_content_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 240
        && name.trim() == name
        && !name.ends_with('.')
        && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|', '\0'])
}

pub fn bounded_content_metadata(value: &str) -> String {
    let clean: String = value.chars().filter(|c| !c.is_control() || *c == '\n').collect();
    let trimmed = clean.trim();
    if trimmed.chars().count() > 256 {
        trimmed.chars().take(256).collect()
    } else {
        trimmed.to_string()
    }
}

pub fn valid_content_kind(kind: &str) -> bool {
    matches!(kind, "mods" | "resourcepacks" | "shaderpacks")
}

pub fn resolve_content_directory(
    instance_id: &str,
    game_directory: &str,
    kind: &str,
) -> Result<(PathBuf, PathBuf), String> {
    if !safe_name(instance_id) || !valid_content_kind(kind) {
        return Err(coded_error("content.invalid", "invalid content request", None));
    }
    let root = installation_root(game_directory)?;
    let inst = contained_path(&root, &format!("instances/{instance_id}"))?;
    let sub = contained_path(&inst, kind)?;
    Ok((inst, sub))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn delete_managed_instance(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
) -> Result<(), String> {
    let _guard = catalog_lock.0.lock().await;
    if !safe_name(&instance_id) {
        return Err(coded_error(
            "content.invalid",
            "invalid instance identifier",
            None,
        ));
    }
    let root = installation_root(&game_directory)?;
    let directory = contained_path(&root, &format!("instances/{instance_id}"))?;
    if install_jobs.is_busy(&instance_id) || console.instance_directory_running(&directory) {
        return Err(coded_error(
            "install.busy",
            "the instance is running or downloading",
            None,
        ));
    }
    tokio::task::spawn_blocking(move || delete_instance_directory(&directory))
        .await
        .map_err(|error| coded_error("content.delete", "instance deletion failed", Some(&error)))?
}

fn delete_instance_directory(directory: &Path) -> Result<(), String> {
    for target in directory.parent().into_iter().chain(std::iter::once(directory)) {
        let metadata = match fs::symlink_metadata(target) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => {
                return Err(coded_error(
                    "content.delete",
                    "could not inspect instance directory",
                    Some(&error),
                ));
            }
        };
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
            if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
                return Err(coded_error(
                    "install.path",
                    "refusing to delete a redirected instance directory",
                    None,
                ));
            }
        }
        if !metadata.is_dir() || metadata.file_type().is_symlink() {
            return Err(coded_error(
                "install.path",
                "expected a managed instance directory",
                None,
            ));
        }
    }
    fs::remove_dir_all(directory).map_err(|error| {
        coded_error("content.delete", "could not remove instance files", Some(&error))
    })
}

fn metadata_icon(value: &Value) -> Option<String> {
    let icon = value.get("icon")?;
    icon.as_str()
        .or_else(|| icon.get("128").and_then(Value::as_str))
        .or_else(|| icon.as_object()?.values().find_map(Value::as_str))
        .map(str::to_owned)
}

const PACK_ICON_NAMES: &[&str] = &[
    "pack.png",
    "icon.png",
    "logo.png",
    "pack.webp",
    "icon.webp",
    "preview.png",
    "preview.jpg",
    "preview.jpeg",
    "preview.webp",
];

fn pack_icon_priority(name: &str) -> Option<usize> {
    PACK_ICON_NAMES
        .iter()
        .position(|candidate| name.eq_ignore_ascii_case(candidate))
}

fn read_folder_pack_icon(folder: &Path) -> Option<String> {
    let mut candidates: Vec<_> = fs::read_dir(folder)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            Some((pack_icon_priority(&name)?, name))
        })
        .collect();
    candidates.sort_unstable();
    candidates.into_iter().find_map(|(_, name)| {
        let path = contained_path(folder, &name).ok()?.canonicalize().ok()?;
        if path.parent() != Some(folder) || !path.is_file() {
            return None;
        }
        let mut bytes = Vec::new();
        fs::File::open(path)
            .ok()?
            .take(MAX_CATALOG_ICON_BYTES as u64 + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        catalog_icon_data_url(&bytes)
    })
}

fn read_archive_pack_icon(archive: &mut zip::ZipArchive<fs::File>) -> Option<String> {
    let mut candidates: Vec<_> = archive
        .file_names()
        .filter_map(|name| {
            let (nested, file) = match name.rsplit_once('/') {
                Some((folder, file)) if valid_instance_content_name(folder) => (true, file),
                Some(_) => return None,
                None => (false, name),
            };
            Some((nested, pack_icon_priority(file)?, name.to_owned()))
        })
        .collect();
    candidates.sort_unstable();
    candidates
        .into_iter()
        .take(PACK_ICON_NAMES.len())
        .find_map(|(_, _, name)| {
            let bytes = read_zip_entry_bounded(archive, &name, MAX_CATALOG_ICON_BYTES).ok()?;
            catalog_icon_data_url(&bytes)
        })
}

fn read_archive_metadata(
    path: &Path,
    kind: &str,
    fallback_name: &str,
    include_icon: bool,
) -> (String, String, String, String, String) {
    let mut display_name = fallback_name.to_string();
    let mut version = String::new();
    let mut mod_id = String::new();
    let mut description = String::new();
    let mut icon_data_url = String::new();

    let Ok(mut archive) = open_bounded_zip(path, 20_000) else {
        return (display_name, version, mod_id, description, icon_data_url);
    };

    let mut icon_bytes: Option<Vec<u8>> = None;
    let mut icon_path = None;
    let meta_limit = MAX_METADATA_BYTES as usize;
    let icon_limit = 1024 * 1024;

    if kind == "mods" {
        if let Ok(data) = read_zip_entry_bounded(&mut archive, "fabric.mod.json", meta_limit) {
            if let Ok(val) = serde_json::from_slice::<Value>(&data) {
                icon_path = metadata_icon(&val);
                if let Some(n) = val.get("name").and_then(|v| v.as_str()) {
                    display_name = n.to_string();
                }
                if let Some(v) = val.get("version").and_then(|v| v.as_str()) {
                    version = v.to_string();
                }
                if let Some(id) = val.get("id").and_then(|v| v.as_str()) {
                    mod_id = id.to_string();
                }
                if let Some(d) = val.get("description").and_then(|v| v.as_str()) {
                    description = d.to_string();
                }
            }
        } else if let Ok(data) = read_zip_entry_bounded(&mut archive, "quilt.mod.json", meta_limit) {
            if let Ok(val) = serde_json::from_slice::<Value>(&data) {
                if let Some(l) = val.get("quilt_loader") {
                    if let Some(id) = l.get("id").and_then(|v| v.as_str()) {
                        mod_id = id.to_string();
                    }
                    if let Some(v) = l.get("version").and_then(|v| v.as_str()) {
                        version = v.to_string();
                    }
                    if let Some(m) = l.get("metadata") {
                        icon_path = metadata_icon(m);
                        if let Some(n) = m.get("name").and_then(|v| v.as_str()) {
                            display_name = n.to_string();
                        }
                        if let Some(d) = m.get("description").and_then(|v| v.as_str()) {
                            description = d.to_string();
                        }
                    }
                }
            }
        } else if let Ok(data) = read_zip_entry_bounded(&mut archive, "META-INF/neoforge.mods.toml", meta_limit)
            .or_else(|_| read_zip_entry_bounded(&mut archive, "META-INF/mods.toml", meta_limit))
        {
            let jar_ver = read_zip_entry_bounded(&mut archive, "META-INF/MANIFEST.MF", meta_limit)
                .map(|mf| manifest_impl_version(&mf))
                .unwrap_or_default();
            if let Some((n, v, id, d, logo)) = parse_forge_mod_metadata(&data, &jar_ver) {
                display_name = n;
                version = v;
                mod_id = id;
                description = d;
                icon_path = logo;
            }
        }

        if include_icon {
            for name in icon_path.iter().map(String::as_str).chain(["icon.png", "logo.png"]) {
                if let Ok(data) = read_zip_entry_bounded(&mut archive, name, icon_limit) {
                    icon_bytes = Some(data);
                    break;
                }
            }
        }
    } else {
        // resourcepacks or shaderpacks
        if let Ok(data) = read_zip_entry_bounded(&mut archive, "pack.mcmeta", meta_limit) {
            if let Ok(val) = serde_json::from_slice::<Value>(&data) {
                if let Some(p) = val.get("pack") {
                    if let Some(d) = p.get("description").and_then(|v| v.as_str()) {
                        description = d.to_string();
                    }
                }
            }
        }
        if include_icon {
            icon_data_url = read_archive_pack_icon(&mut archive).unwrap_or_default();
        }
    }

    if let Some(bytes) = icon_bytes {
        if let Some(url) = catalog_icon_data_url(&bytes) {
            icon_data_url = url;
        }
    }

    (display_name, version, mod_id, description, icon_data_url)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn list_instance_content(
    instance_id: String,
    game_directory: String,
    kind: String,
) -> Result<Vec<InstanceContentItem>, String> {
    let (_, directory) = resolve_content_directory(&instance_id, &game_directory, &kind)?;
    if !directory.exists() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(&directory)
        .map_err(|e| coded_error("content.read", "could not read content directory", Some(&e)))?;

    let mut items = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !valid_instance_content_name(&name) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let is_dir = meta.is_dir();
        let path = entry.path();
        let enabled = !name.ends_with(".disabled");
        let base_name = name.strip_suffix(".disabled").unwrap_or(&name);

        let mod_time = meta
            .modified()
            .ok()
            .and_then(|t| {
                let dt: DateTime<Utc> = t.into();
                Some(dt.to_rfc3339())
            })
            .unwrap_or_default();

        let (display_name, version, mod_id, description, icon_data_url) = if !is_dir {
            read_archive_metadata(&path, &kind, base_name, false)
        } else {
            (base_name.to_string(), String::new(), String::new(), String::new(), String::new())
        };

        items.push(InstanceContentItem {
            file_name: name,
            display_name,
            version,
            size: meta.len() as i64,
            enabled,
            modified_at: mod_time,
            directory: is_dir,
            icon_data_url,
            description,
            mod_id,
        });
    }

    items.sort_by(|a, b| a.file_name.to_ascii_lowercase().cmp(&b.file_name.to_ascii_lowercase()));
    Ok(items)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn set_instance_content_enabled(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    instance_id: String,
    game_directory: String,
    kind: String,
    file_name: String,
    enabled: bool,
) -> Result<(), String> {
    let _guard = catalog_lock.0.lock().await;
    let (inst_dir, directory) = resolve_content_directory(&instance_id, &game_directory, &kind)?;
    if kind == "mods" && console.instance_directory_running(&inst_dir) {
        return Err(coded_error("content.running", "stop this instance before modifying mods", None));
    }

    let current_path = contained_path(&directory, &file_name)?;
    if !current_path.exists() {
        return Err(coded_error("content.notFound", "item was not found", None));
    }

    let is_currently_disabled = file_name.ends_with(".disabled");
    if enabled == !is_currently_disabled {
        return Ok(()); // already in requested state
    }

    let new_name = if enabled {
        file_name.strip_suffix(".disabled").unwrap_or(&file_name).to_string()
    } else {
        format!("{file_name}.disabled")
    };

    let target_path = contained_path(&directory, &new_name)?;
    if target_path.exists() {
        return Err(coded_error(
            "content.collision",
            "a file with the target name already exists",
            None,
        ));
    }

    fs::rename(current_path, target_path)
        .map_err(|e| coded_error("content.write", "could not toggle content item state", Some(&e)))?;

    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn remove_instance_content(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    instance_id: String,
    game_directory: String,
    kind: String,
    file_name: String,
) -> Result<(), String> {
    let _guard = catalog_lock.0.lock().await;
    let (inst_dir, directory) = resolve_content_directory(&instance_id, &game_directory, &kind)?;
    if kind == "mods" && console.instance_directory_running(&inst_dir) {
        return Err(coded_error("content.running", "stop this instance before modifying mods", None));
    }

    let current_path = contained_path(&directory, &file_name)?;
    if !current_path.exists() {
        return Err(coded_error("content.notFound", "item was not found", None));
    }

    let trash_dir = contained_path(&inst_dir, ".schema-content-trash")?;
    let batch_name = format!("{kind}-{}", std::process::id());
    let batch_dir = contained_path(&trash_dir, &batch_name)?;
    fs::create_dir_all(&batch_dir)
        .map_err(|e| coded_error("content.write", "could not create trash folder", Some(&e)))?;

    let trash_target = contained_path(&batch_dir, &file_name)?;
    fs::rename(current_path, trash_target)
        .map_err(|e| coded_error("content.write", "could not move item to trash", Some(&e)))?;

    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn import_instance_content(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    instance_id: String,
    game_directory: String,
    kind: String,
) -> Result<Vec<InstanceContentItem>, String> {
    let _guard = catalog_lock.0.lock().await;
    let (inst_dir, directory) = resolve_content_directory(&instance_id, &game_directory, &kind)?;
    if kind == "mods" && console.instance_directory_running(&inst_dir) {
        return Err(coded_error("content.running", "stop this instance before modifying mods", None));
    }
    fs::create_dir_all(&directory)
        .map_err(|e| coded_error("content.write", "could not create content directory", Some(&e)))?;

    let filter_name = match kind.as_str() {
        "mods" => "Java Mods (*.jar)",
        _ => "ZIP Archives (*.zip)",
    };
    let extensions = match kind.as_str() {
        "mods" => vec!["jar"],
        _ => vec!["zip"],
    };

    let files = rfd::AsyncFileDialog::new()
        .set_title("Schema — Select Content to Import")
        .add_filter(filter_name, &extensions)
        .pick_files()
        .await;

    let Some(selected) = files else {
        return list_instance_content(instance_id, game_directory, kind).await;
    };

    for handle in selected {
        let src = handle.path();
        let fname = src.file_name().and_then(|s| s.to_str()).unwrap_or("");
        if !valid_instance_content_name(fname) {
            continue;
        }
        let Ok(meta) = fs::metadata(src) else {
            continue;
        };
        if meta.len() > MAX_INSTANCE_CONTENT_BYTES {
            continue;
        }
        let dest = contained_path(&directory, fname)?;
        let _ = fs::copy(src, dest);
    }

    list_instance_content(instance_id, game_directory, kind).await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn open_instance_content_directory(
    instance_id: String,
    game_directory: String,
    kind: String,
) -> Result<(), String> {
    let (_, directory) = resolve_content_directory(&instance_id, &game_directory, &kind)?;
    fs::create_dir_all(&directory)
        .map_err(|e| coded_error("content.write", "could not create content directory", Some(&e)))?;
    open_directory_in_shell(&directory)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn list_content_trash(
    instance_id: String,
    game_directory: String,
) -> Result<Vec<ContentTrashItem>, String> {
    let (inst_dir, _) = resolve_content_directory(&instance_id, &game_directory, "mods")?;
    let trash_dir = contained_path(&inst_dir, ".schema-content-trash")?;
    if !trash_dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    let entries = fs::read_dir(&trash_dir)
        .map_err(|e| coded_error("content.read", "could not read content trash", Some(&e)))?;

    for batch_entry in entries.flatten() {
        let batch_path = batch_entry.path();
        if !batch_path.is_dir() {
            continue;
        }
        let batch_name = batch_entry.file_name().to_string_lossy().into_owned();
        let kind = batch_name.split('-').next().unwrap_or("mods").to_string();

        let Ok(files) = fs::read_dir(&batch_path) else {
            continue;
        };
        for f in files.flatten() {
            let fname = f.file_name().to_string_lossy().into_owned();
            let Ok(meta) = f.metadata() else {
                continue;
            };
            let mod_time = meta
                .modified()
                .ok()
                .map(|t| {
                    let dt: DateTime<Utc> = t.into();
                    dt.to_rfc3339()
                })
                .unwrap_or_default();

            items.push(ContentTrashItem {
                id: format!("{batch_name}/{fname}"),
                batch: batch_name.clone(),
                file_name: fname,
                kind: kind.clone(),
                size: meta.len() as i64,
                deleted_at: mod_time,
            });
        }
    }

    items.sort_by(|a, b| b.deleted_at.cmp(&a.deleted_at));
    Ok(items)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn clear_content_trash(
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    instance_id: String,
    game_directory: String,
) -> Result<(), String> {
    let _guard = catalog_lock.0.lock().await;
    let (inst_dir, _) = resolve_content_directory(&instance_id, &game_directory, "mods")?;
    let trash_dir = contained_path(&inst_dir, ".schema-content-trash")?;
    if trash_dir.exists() {
        fs::remove_dir_all(trash_dir)
            .map_err(|e| coded_error("content.write", "could not clear content trash", Some(&e)))?;
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn restore_content_trash_item(
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    instance_id: String,
    game_directory: String,
    batch: String,
    file_name: String,
) -> Result<(), String> {
    let _guard = catalog_lock.0.lock().await;
    let kind = batch.split('-').next().unwrap_or("mods");
    let (inst_dir, target_dir) = resolve_content_directory(&instance_id, &game_directory, kind)?;

    let trash_dir = contained_path(&inst_dir, ".schema-content-trash")?;
    let batch_dir = contained_path(&trash_dir, &batch)?;
    let src_file = contained_path(&batch_dir, &file_name)?;

    if !src_file.exists() {
        return Err(coded_error("content.missing", "trash item not found", None));
    }

    fs::create_dir_all(&target_dir)
        .map_err(|e| coded_error("content.write", "could not create target directory", Some(&e)))?;
    let dst_file = contained_path(&target_dir, &file_name)?;
    if dst_file.exists() {
        return Err(coded_error(
            "content.collision",
            "a file with this name already exists in destination",
            None,
        ));
    }

    fs::rename(src_file, dst_file)
        .map_err(|e| coded_error("content.write", "could not restore trash item", Some(&e)))?;

    let _ = fs::remove_dir(&batch_dir);
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_instance_content_icon(
    instance_id: String,
    game_directory: String,
    kind: String,
    file_name: String,
) -> Result<String, String> {
    if !valid_instance_content_name(&file_name) {
        return Err(coded_error("content.invalid", "invalid icon filename", None));
    }
    let (_, directory) = resolve_content_directory(&instance_id, &game_directory, &kind)?;
    let path = contained_path(&directory, &file_name)?;
    if !path.exists() {
        return Ok(String::new());
    }
    let (icon, hash) = tokio::task::spawn_blocking(move || {
        if path.is_dir() {
            if kind == "mods" {
                return (String::new(), None);
            }
            let (Ok(folder), Ok(root)) = (path.canonicalize(), directory.canonicalize()) else {
                return (String::new(), None);
            };
            if folder.parent() != Some(root.as_path()) {
                return (String::new(), None);
            }
            return (read_folder_pack_icon(&folder).unwrap_or_default(), None);
        }
        let icon = read_archive_metadata(&path, &kind, &file_name, true).4;
        let hash = if icon.is_empty()
            && kind != "mods"
            && fs::symlink_metadata(&path)
                .is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_INSTANCE_CONTENT_BYTES)
        {
            compute_sha512(&path).ok()
        } else {
            None
        };
        (icon, hash)
    })
    .await
    .map_err(|error| coded_error("content.read", "could not load content icon", Some(&error)))?;

    let Some(hash) = hash else {
        return Ok(icon);
    };
    let preview = tokio::time::timeout(std::time::Duration::from_secs(10), async {
        let mut projects = modrinth_projects_by_hash(std::slice::from_ref(&hash)).await.ok()?;
        let project_id = projects.remove(&hash)?;
        let project = get_project_details("modrinth".into(), project_id).await.ok()?;
        if let Ok(icon) = get_catalog_icon_impl(&project.icon_url).await {
            return Some(icon);
        }
        get_catalog_icon_impl(project.screenshots.first()?).await.ok()
    })
    .await
    .ok()
    .flatten();
    Ok(preview.unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mod_icon_metadata_supports_paths_and_size_maps() {
        assert_eq!(metadata_icon(&serde_json::json!({"icon": "assets/mod/icon.png"})), Some("assets/mod/icon.png".into()));
        assert_eq!(metadata_icon(&serde_json::json!({"icon": {"32": "small.png", "128": "large.png"}})), Some("large.png".into()));
        assert_eq!(metadata_icon(&serde_json::json!({"icon": null})), None);
        let item: InstanceContentItem = serde_json::from_value(serde_json::json!({
            "fileName": "mod.jar", "displayName": "Mod", "version": "1", "size": 1,
            "enabled": true, "modifiedAt": "", "directory": false,
            "iconDataUrl": "data:image/png;base64,test", "description": "", "modId": "mod"
        })).unwrap();
        assert_eq!(serde_json::to_value(item).unwrap()["iconDataURL"], "data:image/png;base64,test");
    }

    #[test]
    fn valid_instance_content_name_checks() {
        assert!(valid_instance_content_name("sodium-0.5.8.jar"));
        assert!(valid_instance_content_name("sphax.zip"));
        assert!(!valid_instance_content_name("../evil.jar"));
        assert!(!valid_instance_content_name(""));
        assert!(!valid_instance_content_name("trailing."));
        assert!(!valid_instance_content_name("colon:bad.jar"));
    }

    #[test]
    fn valid_content_kind_checks() {
        assert!(valid_content_kind("mods"));
        assert!(valid_content_kind("resourcepacks"));
        assert!(valid_content_kind("shaderpacks"));
        assert!(!valid_content_kind("saves"));
        assert!(!valid_content_kind("logs"));
    }

    #[test]
    fn read_archive_metadata_parses_forge_mods_toml_and_manifest_version() {
        use std::io::Write;
        use zip::write::SimpleFileOptions;
        use zip::ZipWriter;

        let path = std::env::temp_dir().join(format!("schema-forge-meta-{}.jar", std::process::id()));
        {
            let file = fs::File::create(&path).unwrap();
            let mut zw = ZipWriter::new(file);
            zw.start_file("META-INF/mods.toml", SimpleFileOptions::default()).unwrap();
            zw.write_all(
                br#"modLoader="javafml"
loaderVersion="[47,)"
logoFile="assets/create/logo.png"

[[mods]]
modId="create"
version="${file.jarVersion}"
displayName="Create"
description='''
A kinetic contraption mod.
'''
"#,
            )
            .unwrap();
            zw.start_file("META-INF/MANIFEST.MF", SimpleFileOptions::default()).unwrap();
            zw.write_all(b"Manifest-Version: 1.0\r\nImplementation-Version: 0.5.1.f\r\n").unwrap();
            let mut icon = std::io::Cursor::new(Vec::new());
            image::RgbImage::new(4, 4).write_to(&mut icon, image::ImageFormat::Png).unwrap();
            zw.start_file("assets/create/logo.png", SimpleFileOptions::default()).unwrap();
            zw.write_all(&icon.into_inner()).unwrap();
            zw.finish().unwrap();
        }

        let (name, ver, mod_id, desc, listing_icon) = read_archive_metadata(&path, "mods", "fallback.jar", false);
        let requested_icon = read_archive_metadata(&path, "mods", "fallback.jar", true).4;
        let _ = fs::remove_file(&path);
        assert_eq!(name, "Create");
        assert_eq!(ver, "0.5.1.f");
        assert_eq!(mod_id, "create");
        assert_eq!(desc, "A kinetic contraption mod.");
        assert!(listing_icon.is_empty());
        assert!(requested_icon.starts_with("data:image/png;base64,"));
    }
}
