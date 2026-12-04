use crate::catalog::catalog_icon_data_url;
use crate::console::ConsoleManager;
use crate::dialogs::open_directory_in_shell;
use crate::downloads::InstallJobs;
use crate::error::coded_error;
use crate::instance_content::valid_instance_content_name;
use crate::minecraft::CatalogLock;
use crate::paths::{contained_path, installation_root, safe_name, TempDirGuard, TempGuard};
use crate::zip_safety::{open_bounded_zip, preflight_zip_index};
use chrono::{DateTime, Utc};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::AppHandle;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

pub const MAX_INSTANCE_WORLDS: usize = 500;
pub const MAX_WORLD_IMPORT_FILES: usize = 100_000;
pub const MAX_WORLD_IMPORT_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GB
pub const MAX_WORLD_NBT_BYTES: usize = 8 * 1024 * 1024; // 8 MB
pub const WORLD_BACKUP_COMMENT_PREFIX: &str = "schema-world-backup-v1:";
pub const MAX_WORLD_BACKUPS: usize = 500;
pub const MAX_WORLD_BACKUP_BATCH_ITEMS: usize = 1000;
pub const MAX_WORLD_BACKUP_FILES: usize = 60_000;
pub const MAX_WORLD_BACKUP_INDEX_BYTES: u64 = 40 * 1024 * 1024;
pub const RETAINED_LAUNCH_WORLD_BACKUPS: usize = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceWorldItem {
    pub folder_name: String,
    pub name: String,
    #[serde(rename = "iconDataURL")]
    pub icon_data_url: String,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorldBackupItem {
    pub id: String,
    pub world_folder: String,
    pub world_name: String,
    pub created_at: String,
    pub size_bytes: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorldBackupManifest {
    pub version: i32,
    pub instance_id: String,
    pub world_size_bytes: i64,
    pub backup: WorldBackupItem,
}

pub fn is_valid_world_backup_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    if bytes.len() != 46 || !id.starts_with("world-") {
        return false;
    }
    // Format: world-YYYYMMDD-HHMMSS-<24 hex chars>
    // indices:
    // 0..6: "world-"
    // 6..14: YYYYMMDD (8 digits)
    // 14: '-'
    // 15..21: HHMMSS (6 digits)
    // 21: '-'
    // 22..46: 24 hex characters
    if bytes[14] != b'-' || bytes[21] != b'-' {
        return false;
    }
    for &b in &bytes[6..14] {
        if !b.is_ascii_digit() {
            return false;
        }
    }
    for &b in &bytes[15..21] {
        if !b.is_ascii_digit() {
            return false;
        }
    }
    for &b in &bytes[22..46] {
        if !b.is_ascii_hexdigit() || b.is_ascii_uppercase() {
            return false;
        }
    }
    true
}

fn instance_worlds_directory(
    instance_id: &str,
    game_directory: &str,
) -> Result<(PathBuf, PathBuf), String> {
    if !safe_name(instance_id) {
        return Err(coded_error("worlds.path", "unsafe instance id", None));
    }
    let root = installation_root(game_directory)?;
    let inst = contained_path(&root, &format!("instances/{instance_id}"))?;
    let saves = contained_path(&inst, "saves")?;
    Ok((inst, saves))
}

fn instance_world_target(directory: &Path, name: &str) -> Result<PathBuf, String> {
    if !valid_instance_content_name(name) {
        return Err(coded_error(
            "worlds.path",
            "invalid world folder name",
            None,
        ));
    }
    let target = contained_path(directory, name)?;
    let meta = fs::symlink_metadata(&target)
        .map_err(|e| coded_error("worlds.path", "world is missing or is not a regular directory", Some(&e)))?;
    if !meta.is_dir() {
        return Err(coded_error(
            "worlds.path",
            "world is missing or is not a regular directory",
            None,
        ));
    }
    let level = contained_path(&target, "level.dat")?;
    let level_meta = fs::symlink_metadata(&level)
        .map_err(|e| coded_error("worlds.path", "world has no regular level.dat", Some(&e)))?;
    if !level_meta.is_file() {
        return Err(coded_error(
            "worlds.path",
            "world has no regular level.dat",
            None,
        ));
    }
    Ok(target)
}

#[cfg(windows)]
fn is_world_session_locked(path: &Path) -> bool {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        LockFileEx, UnlockFileEx, LOCKFILE_EXCLUSIVE_LOCK, LOCKFILE_FAIL_IMMEDIATELY,
    };
    use windows::Win32::System::IO::OVERLAPPED;

    let Ok(file) = File::open(path) else {
        return false;
    };
    let handle = HANDLE(file.as_raw_handle() as *mut _);
    let mut overlapped = OVERLAPPED::default();
    unsafe {
        let res = LockFileEx(
            handle,
            LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
            Some(0),
            1,
            0,
            &mut overlapped,
        );
        if let Err(e) = res {
            // ERROR_LOCK_VIOLATION is 33 -> 0x80070021
            if e.code().0 as u32 == 0x80070021 || e.code().0 as u32 == 33 {
                return true;
            }
            return false;
        }
        let _ = UnlockFileEx(handle, Some(0), 1, 0, &mut overlapped);
        false
    }
}

#[cfg(not(windows))]
fn is_world_session_locked(_path: &Path) -> bool {
    false
}

fn instance_worlds_locked(directory: &Path) -> Result<bool, String> {
    let Ok(entries) = fs::read_dir(directory) else {
        return Ok(false);
    };
    let mut scanned = 0;
    for entry in entries.flatten() {
        scanned += 1;
        if scanned > 10_000 {
            return Err(coded_error(
                "worlds.limit",
                "world directory exceeds scan limit",
                None,
            ));
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let session_lock = entry.path().join("session.lock");
        if session_lock.exists() && is_world_session_locked(&session_lock) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn check_world_mutation_directory(
    console: &ConsoleManager,
    instance_id: &str,
    game_directory: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let (inst, saves) = instance_worlds_directory(instance_id, game_directory)?;
    if console.instance_directory_running(&inst) {
        return Err(coded_error(
            "worlds.running",
            "stop this Minecraft instance before changing worlds",
            None,
        ));
    }
    if instance_worlds_locked(&saves)? {
        return Err(coded_error(
            "worlds.running",
            "stop this Minecraft instance before changing worlds",
            None,
        ));
    }
    Ok((inst, saves))
}

// ---------------- NBT Parsing ----------------

struct NbtReader<'a> {
    data: &'a [u8],
    pos: usize,
    tags: usize,
    name: String,
    last_played: i64,
}

impl<'a> NbtReader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self {
            data,
            pos: 0,
            tags: 0,
            name: String::new(),
            last_played: 0,
        }
    }

    fn read_byte(&mut self) -> Result<u8, String> {
        if self.pos >= self.data.len() {
            return Err("unexpected EOF in NBT".to_string());
        }
        let b = self.data[self.pos];
        self.pos += 1;
        Ok(b)
    }

    fn read_u16(&mut self) -> Result<u16, String> {
        if self.pos + 2 > self.data.len() {
            return Err("unexpected EOF in NBT".to_string());
        }
        let val = u16::from_be_bytes([self.data[self.pos], self.data[self.pos + 1]]);
        self.pos += 2;
        Ok(val)
    }

    fn read_i32(&mut self) -> Result<i32, String> {
        if self.pos + 4 > self.data.len() {
            return Err("unexpected EOF in NBT".to_string());
        }
        let val = i32::from_be_bytes([
            self.data[self.pos],
            self.data[self.pos + 1],
            self.data[self.pos + 2],
            self.data[self.pos + 3],
        ]);
        self.pos += 4;
        Ok(val)
    }

    fn read_i64(&mut self) -> Result<i64, String> {
        if self.pos + 8 > self.data.len() {
            return Err("unexpected EOF in NBT".to_string());
        }
        let val = i64::from_be_bytes([
            self.data[self.pos],
            self.data[self.pos + 1],
            self.data[self.pos + 2],
            self.data[self.pos + 3],
            self.data[self.pos + 4],
            self.data[self.pos + 5],
            self.data[self.pos + 6],
            self.data[self.pos + 7],
        ]);
        self.pos += 8;
        Ok(val)
    }

    fn skip(&mut self, n: usize) -> Result<(), String> {
        if self.pos + n > self.data.len() {
            return Err("unexpected EOF in NBT skip".to_string());
        }
        self.pos += n;
        Ok(())
    }

    fn read_string(&mut self) -> Result<String, String> {
        let len = self.read_u16()? as usize;
        if self.pos + len > self.data.len() {
            return Err("unexpected EOF in NBT string".to_string());
        }
        let s = String::from_utf8_lossy(&self.data[self.pos..self.pos + len]).into_owned();
        self.pos += len;
        Ok(s)
    }

    fn payload(&mut self, kind: u8, key: &str, depth: usize) -> Result<(), String> {
        self.tags += 1;
        if depth > 32 || self.tags > 100_000 {
            return Err("NBT nesting or tag count exceeds limit".to_string());
        }
        match kind {
            1 => self.skip(1),
            2 => self.skip(2),
            3 | 5 => self.skip(4),
            4 => {
                let val = self.read_i64()?;
                if key == "Data.LastPlayed" {
                    self.last_played = val;
                }
                Ok(())
            }
            6 => self.skip(8),
            7 => {
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("negative NBT array length".to_string());
                }
                self.skip(len as usize)
            }
            8 => {
                let val = self.read_string()?;
                if key == "Data.LevelName" {
                    self.name = val;
                }
                Ok(())
            }
            9 => {
                let child = self.read_byte()?;
                let len = self.read_i32()?;
                if len < 0 || len > 100_000 || (child == 0 && len > 0) {
                    return Err("invalid or oversized NBT list".to_string());
                }
                for _ in 0..len {
                    self.payload(child, "", depth + 1)?;
                }
                Ok(())
            }
            10 => {
                loop {
                    let child = self.read_byte()?;
                    if child == 0 {
                        return Ok(());
                    }
                    let tag_name = self.read_string()?;
                    let next_key = if key.is_empty() {
                        tag_name
                    } else {
                        format!("{key}.{tag_name}")
                    };
                    self.payload(child, &next_key, depth + 1)?;
                }
            }
            11 => {
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("negative NBT array length".to_string());
                }
                self.skip(len as usize * 4)
            }
            12 => {
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("negative NBT array length".to_string());
                }
                self.skip(len as usize * 8)
            }
            _ => Err("unsupported NBT tag".to_string()),
        }
    }
}

pub fn world_level_metadata(data: &[u8]) -> Result<(String, i64), String> {
    if data.len() > 2 * 1024 * 1024 {
        return Err("compressed metadata exceeds limit".to_string());
    }
    let uncompressed = if data.len() > 2 && data[0] == 0x1f && data[1] == 0x8b {
        let decoder = GzDecoder::new(data);
        let mut buf = Vec::new();
        decoder
            .take((MAX_WORLD_NBT_BYTES + 1) as u64)
            .read_to_end(&mut buf)
            .map_err(|e| e.to_string())?;
        buf
    } else {
        data.to_vec()
    };

    if uncompressed.len() > MAX_WORLD_NBT_BYTES {
        return Err("metadata exceeds decompression limit".to_string());
    }

    let mut reader = NbtReader::new(&uncompressed);
    let root_kind = reader.read_byte()?;
    if root_kind != 10 {
        return Err("invalid NBT root".to_string());
    }
    let _ = reader.read_string()?; // skip root name
    reader.payload(root_kind, "", 0)?;

    let mut name = reader.name.trim().to_string();
    if name.len() > 240 {
        name.truncate(240);
    }
    Ok((name, reader.last_played))
}

fn read_world_metadata(world_dir: &Path, fallback_name: &str) -> (String, String, Option<i64>) {
    let mut name = fallback_name.to_string();
    let mut last_played = None;
    let level_dat = world_dir.join("level.dat");
    if let Ok(data) = fs::read(&level_dat) {
        if let Ok((parsed_name, parsed_lp)) = world_level_metadata(&data) {
            if !parsed_name.is_empty() {
                name = parsed_name;
            }
            if parsed_lp > 0 {
                last_played = Some(parsed_lp);
            }
        }
    }

    let mut icon_data_url = String::new();
    for icon_name in &["icon.png", "pack.png"] {
        let icon_path = world_dir.join(icon_name);
        if let Ok(data) = fs::read(&icon_path) {
            if let Some(url) = catalog_icon_data_url(&data) {
                icon_data_url = url;
                break;
            }
        }
    }

    (name, icon_data_url, last_played)
}

// ---------------- World Commands ----------------

#[tauri::command(rename_all = "camelCase")]
pub async fn list_instance_worlds(
    instance_id: String,
    game_directory: String,
) -> Result<Vec<InstanceWorldItem>, String> {
    let (_, directory) = instance_worlds_directory(&instance_id, &game_directory)?;
    let Ok(entries) = fs::read_dir(&directory) else {
        return Ok(Vec::new());
    };

    let mut items = Vec::new();
    let mut scanned = 0;
    for entry in entries.flatten() {
        scanned += 1;
        if scanned > 10_000 {
            return Err(coded_error(
                "worlds.limit",
                "world directory exceeds scan limit",
                None,
            ));
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let folder_name = entry.file_name().to_string_lossy().into_owned();
        let Ok(world_path) = instance_world_target(&directory, &folder_name) else {
            continue;
        };

        if items.len() >= MAX_INSTANCE_WORLDS {
            return Err(coded_error(
                "worlds.limit",
                "more than 500 worlds; manage extras in the folder",
                None,
            ));
        }

        let level_dat = world_path.join("level.dat");
        let modified_time = fs::metadata(&level_dat)
            .ok()
            .and_then(|m| m.modified().ok())
            .map(|t| {
                let dt: DateTime<Utc> = t.into();
                dt.to_rfc3339()
            })
            .unwrap_or_default();

        let (name, icon_data_url, last_played) = read_world_metadata(&world_path, &folder_name);
        let mut final_modified = modified_time;
        if let Some(lp) = last_played {
            let max_future = Utc::now().timestamp_millis() + 24 * 3600 * 1000;
            if lp > 0 && lp < max_future {
                if let Some(dt) = DateTime::from_timestamp_millis(lp) {
                    final_modified = dt.to_rfc3339();
                }
            }
        }

        items.push(InstanceWorldItem {
            folder_name,
            name,
            icon_data_url,
            modified_at: final_modified,
        });
    }

    items.sort_by(|a, b| {
        if a.modified_at == b.modified_at {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        } else {
            b.modified_at.cmp(&a.modified_at)
        }
    });

    Ok(items)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn open_instance_world_directory(
    instance_id: String,
    game_directory: String,
    folder_name: String,
) -> Result<(), String> {
    let (_, directory) = instance_worlds_directory(&instance_id, &game_directory)?;
    let target = if !folder_name.is_empty() {
        instance_world_target(&directory, &folder_name)?
    } else {
        fs::create_dir_all(&directory)
            .map_err(|e| coded_error("worlds.write", "could not create worlds directory", Some(&e)))?;
        directory
    };
    open_directory_in_shell(&target)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn remove_instance_world(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
    folder_name: String,
) -> Result<(), String> {
    let _guard = catalog_lock.0.lock().await;
    if install_jobs.is_busy(&instance_id) {
        return Err(coded_error(
            "worlds.busy",
            "wait for this instance's installation to finish",
            None,
        ));
    }
    let (inst, directory) = check_world_mutation_directory(&console, &instance_id, &game_directory)?;
    let world_target = instance_world_target(&directory, &folder_name)?;

    let trash = contained_path(&inst, ".schema-world-trash")?;
    fs::create_dir_all(&trash)
        .map_err(|e| coded_error("worlds.write", "could not create world trash", Some(&e)))?;

    let batch_name = format!("world-{}", Utc::now().format("%Y%m%d-%H%M%S"));
    let batch_dir = contained_path(&trash, &batch_name)?;
    fs::create_dir_all(&batch_dir)
        .map_err(|e| coded_error("worlds.write", "could not create world trash entry", Some(&e)))?;

    let target_in_trash = contained_path(&batch_dir, &folder_name)?;
    fs::rename(world_target, target_in_trash)
        .map_err(|e| coded_error("worlds.write", "could not move world to trash", Some(&e)))?;

    Ok(())
}

fn safe_world_import_path(name: &str) -> bool {
    let trimmed = name.trim_end_matches('/');
    if trimmed.is_empty() || trimmed.contains('\\') || trimmed.contains('\0') {
        return false;
    }
    let parts: Vec<&str> = trimmed.split('/').collect();
    if parts.len() > 32 {
        return false;
    }
    for part in parts {
        if !valid_instance_content_name(part) {
            return false;
        }
    }
    true
}

fn copy_world_folder(source: &Path, destination: &Path) -> Result<(), String> {
    let mut files = 0;
    let mut total_bytes: u64 = 0;

    fn walk_dir(
        src: &Path,
        dest: &Path,
        source_root: &Path,
        files: &mut usize,
        total: &mut u64,
    ) -> Result<(), String> {
        let entries = fs::read_dir(src).map_err(|e| e.to_string())?;
        for entry in entries.flatten() {
            let meta = entry.metadata().map_err(|e| e.to_string())?;
            let path = entry.path();
            let rel = path
                .strip_prefix(source_root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            if !safe_world_import_path(&rel) || meta.file_type().is_symlink() {
                return Err(coded_error(
                    "worlds.path",
                    "world contains an unsafe path or symbolic link",
                    None,
                ));
            }

            *files += 1;
            if *files > MAX_WORLD_IMPORT_FILES {
                return Err(coded_error(
                    "worlds.import",
                    "world exceeds file count limit",
                    None,
                ));
            }

            let dest_path = contained_path(dest, &rel)?;
            if meta.is_dir() {
                fs::create_dir_all(&dest_path).map_err(|e| e.to_string())?;
                walk_dir(&path, dest, source_root, files, total)?;
            } else {
                let size = meta.len();
                *total += size;
                if *total > MAX_WORLD_IMPORT_BYTES {
                    return Err(coded_error(
                        "worlds.import",
                        "world exceeds 2 GB import limit",
                        None,
                    ));
                }
                if let Some(parent) = dest_path.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                fs::copy(&path, &dest_path).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    walk_dir(source, destination, source, &mut files, &mut total_bytes)
}

fn extract_world_zip(source: &Path, destination: &Path, root_only: bool) -> Result<(), String> {
    let file = File::open(source)
        .map_err(|e| coded_error("worlds.read", "could not read world ZIP", Some(&e)))?;
    let size = file
        .metadata()
        .map_err(|e| coded_error("worlds.read", "could not stat world ZIP", Some(&e)))?
        .len();
    if size < 22 || size > MAX_WORLD_IMPORT_BYTES {
        return Err(coded_error(
            "worlds.type",
            "world ZIP must be a regular file no larger than 2 GB",
            None,
        ));
    }

    let mut archive = open_bounded_zip(source, MAX_WORLD_IMPORT_FILES)
        .map_err(|e| coded_error("worlds.type", "invalid or oversized world ZIP", Some(&e)))?;

    let mut world_root = String::new();
    let mut found = false;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().replace('\\', "/");
        if name == "level.dat"
            || (!root_only && name.matches('/').count() == 1 && name.ends_with("/level.dat"))
        {
            if found {
                return Err(coded_error(
                    "worlds.type",
                    "ZIP contains multiple world roots",
                    None,
                ));
            }
            found = true;
            world_root = name.strip_suffix("level.dat").unwrap_or("").to_string();
        }
    }

    if !found {
        return Err(coded_error(
            "worlds.type",
            "ZIP must contain level.dat at its root or inside one world folder",
            None,
        ));
    }

    let mut total_uncompressed: u64 = 0;
    let mut seen = HashSet::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().replace('\\', "/");
        if !name.starts_with(&world_root) {
            continue;
        }
        let rel = name.strip_prefix(&world_root).unwrap_or("");
        if rel.is_empty() {
            continue;
        }
        let rel_trimmed = rel.trim_end_matches('/');
        if !safe_world_import_path(rel_trimmed) {
            return Err(coded_error("worlds.path", "unsafe world ZIP path", None));
        }
        let key = rel_trimmed.to_lowercase();
        if seen.contains(&key) {
            return Err(coded_error(
                "worlds.path",
                "ZIP contains duplicate world paths",
                None,
            ));
        }
        seen.insert(key);

        let target = contained_path(destination, rel_trimmed)?;
        if entry.is_dir() {
            fs::create_dir_all(&target)
                .map_err(|e| coded_error("worlds.write", "could not create world directory", Some(&e)))?;
            continue;
        }

        let entry_size = entry.size();
        if entry_size > MAX_WORLD_IMPORT_BYTES - total_uncompressed {
            return Err(coded_error(
                "worlds.limit",
                "world exceeds bounded import limits",
                None,
            ));
        }

        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| coded_error("worlds.write", "could not create world directory", Some(&e)))?;
        }

        let mut out_file = File::create(&target)
            .map_err(|e| coded_error("worlds.write", "could not write world file", Some(&e)))?;
        let written = io::copy(&mut (&mut entry).take(entry_size), &mut out_file)
            .map_err(|e| coded_error("worlds.import", "world ZIP entry could not be extracted", Some(&e)))?;
        // Check for excess data and let the ZIP reader verify the CRC at EOF.
        let extra = entry.read(&mut [0]).map_err(|e| {
            coded_error("worlds.import", "world ZIP entry could not be verified", Some(&e))
        })?;
        if written != entry_size || extra != 0 {
            return Err(coded_error("worlds.import", "world ZIP entry size does not match metadata", None));
        }
        total_uncompressed += written;
    }

    Ok(())
}

fn copy_instance_world(
    source: &Path,
    kind: &str,
    instance: &Path,
    saves_dir: &Path,
) -> Result<(), String> {
    if kind != "folder" && kind != "zip" {
        return Err(coded_error(
            "worlds.kind",
            "choose a world folder or ZIP",
            None,
        ));
    }
    let abs_source = source
        .canonicalize()
        .map_err(|e| coded_error("worlds.path", "invalid world source path", Some(&e)))?;

    // Symlink checks
    for ancestor in abs_source.ancestors() {
        if let Ok(meta) = fs::symlink_metadata(ancestor) {
            if meta.file_type().is_symlink() {
                return Err(coded_error(
                    "worlds.path",
                    "symbolic world sources are not supported",
                    None,
                ));
            }
        }
    }

    if kind == "folder" && instance.starts_with(&abs_source) {
        return Err(coded_error(
            "worlds.path",
            "world source cannot contain the destination instance",
            None,
        ));
    }

    let file_name = abs_source
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let world_name = if kind == "zip" {
        file_name
            .strip_suffix(".zip")
            .unwrap_or(&file_name)
            .to_string()
    } else {
        file_name
    };

    if !valid_instance_content_name(&world_name) {
        return Err(coded_error(
            "worlds.path",
            "unsupported world filename",
            None,
        ));
    }

    let staging_name = format!(".schema-world-import-{}", std::process::id());
    let staging_path = contained_path(instance, &staging_name)?;
    let _ = fs::remove_dir_all(&staging_path);
    fs::create_dir_all(&staging_path)
        .map_err(|e| coded_error("worlds.write", "could not stage world import", Some(&e)))?;
    let _guard = TempDirGuard::new(staging_path.clone());

    if kind == "folder" {
        copy_world_folder(&abs_source, &staging_path)?;
    } else {
        extract_world_zip(&abs_source, &staging_path, false)?;
    }

    // Verify staged folder has valid level.dat
    let _ = instance_world_target(instance, &staging_name)?;

    fs::create_dir_all(saves_dir)
        .map_err(|e| coded_error("worlds.write", "could not create worlds directory", Some(&e)))?;

    let target = contained_path(saves_dir, &world_name)?;
    if target.exists() {
        return Err(coded_error(
            "worlds.collision",
            "a world with this folder name already exists",
            None,
        ));
    }

    fs::rename(&staging_path, &target)
        .map_err(|e| coded_error("worlds.write", "could not publish world import", Some(&e)))?;

    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn import_instance_world(
    _app: AppHandle,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
    source_kind: String,
) -> Result<Vec<InstanceWorldItem>, String> {
    if source_kind != "folder" && source_kind != "zip" {
        return Err(coded_error(
            "worlds.kind",
            "choose a world folder or ZIP",
            None,
        ));
    }
    let _ = check_world_mutation_directory(&console, &instance_id, &game_directory)?;

    let selected_path = if source_kind == "folder" {
        rfd::AsyncFileDialog::new()
            .set_title("Schema — Выберите папку мира")
            .pick_folder()
            .await
    } else {
        rfd::AsyncFileDialog::new()
            .set_title("Schema — Выберите ZIP-архив мира")
            .add_filter("World ZIP", &["zip"])
            .pick_file()
            .await
    };

    let Some(handle) = selected_path else {
        return Ok(Vec::new());
    };
    let source_path = handle.path();

    let _guard = catalog_lock.0.lock().await;
    if install_jobs.is_busy(&instance_id) {
        return Err(coded_error(
            "worlds.busy",
            "wait for this instance's installation to finish",
            None,
        ));
    }
    // Re-verify mutation directory under lock
    let (inst, saves) = check_world_mutation_directory(&console, &instance_id, &game_directory)?;

    copy_instance_world(source_path, &source_kind, &inst, &saves)?;

    list_instance_worlds(instance_id, game_directory).await
}

// ---------------- World Backups ----------------

fn world_backups_directory(
    instance_id: &str,
    game_directory: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let (inst, _) = instance_worlds_directory(instance_id, game_directory)?;
    let backups = contained_path(&inst, ".schema-world-backups")?;
    Ok((inst, backups))
}

fn world_backup_target(directory: &Path, id: &str) -> Result<PathBuf, String> {
    if !is_valid_world_backup_id(id) {
        return Err(coded_error(
            "worldBackups.path",
            "invalid world backup identifier",
            None,
        ));
    }
    contained_path(directory, &format!("{id}.zip"))
}

fn read_zip_comment<R: Read + Seek>(input: &mut R, size: u64) -> io::Result<String> {
    if size < 22 {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "file too small for ZIP"));
    }
    let tail_size = size.min(65535 + 22) as usize;
    let mut tail = vec![0u8; tail_size];
    let tail_start = size - tail_size as u64;
    input.seek(SeekFrom::Start(tail_start))?;
    input.read_exact(&mut tail)?;

    for offset in (0..=tail.len() - 22).rev() {
        let sig = u32::from_le_bytes([
            tail[offset],
            tail[offset + 1],
            tail[offset + 2],
            tail[offset + 3],
        ]);
        if sig == 0x06054b50 {
            let comment_len = u16::from_le_bytes([tail[offset + 20], tail[offset + 21]]) as usize;
            if offset + 22 + comment_len == tail.len() {
                let comment_bytes = &tail[offset + 22..offset + 22 + comment_len];
                return String::from_utf8(comment_bytes.to_vec())
                    .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e));
            }
        }
    }
    Err(io::Error::new(io::ErrorKind::InvalidData, "EOCD signature not found"))
}

fn read_world_backup_header(
    source: &Path,
    id: &str,
    instance_id: &str,
) -> Result<(WorldBackupManifest, u64), String> {
    let meta = fs::symlink_metadata(source)
        .map_err(|e| coded_error("worldBackups.type", "could not read backup metadata", Some(&e)))?;
    let size = meta.len();
    if !meta.is_file() || size < 22 || size > MAX_WORLD_IMPORT_BYTES {
        return Err(coded_error(
            "worldBackups.type",
            "backup must be a regular ZIP no larger than 2 GB",
            None,
        ));
    }

    let mut file = File::open(source)
        .map_err(|e| coded_error("worldBackups.read", "could not read world backup", Some(&e)))?;
    let comment = read_zip_comment(&mut file, size)
        .map_err(|e| coded_error("worldBackups.type", "invalid world backup archive or metadata", Some(&e)))?;

    if !comment.starts_with(WORLD_BACKUP_COMMENT_PREFIX) || comment.len() > 8192 {
        return Err(coded_error(
            "worldBackups.type",
            "invalid world backup archive or metadata",
            None,
        ));
    }

    let json_text = &comment[WORLD_BACKUP_COMMENT_PREFIX.len()..];
    let manifest: WorldBackupManifest = serde_json::from_str(json_text)
        .map_err(|e| coded_error("worldBackups.type", "invalid world backup metadata", Some(&e)))?;

    if manifest.version != 1
        || manifest.instance_id != instance_id
        || manifest.backup.id != id
        || !is_valid_world_backup_id(&manifest.backup.id)
        || !valid_instance_content_name(&manifest.backup.world_folder)
        || manifest.backup.world_name.is_empty()
        || manifest.backup.size_bytes != 0
        || manifest.world_size_bytes < 0
        || manifest.world_size_bytes > MAX_WORLD_IMPORT_BYTES as i64
    {
        return Err(coded_error(
            "worldBackups.type",
            "backup metadata does not match this instance",
            None,
        ));
    }

    let mut item = manifest.clone();
    item.backup.size_bytes = size as i64;
    Ok((item, size))
}

fn validate_world_backup_archive(
    source: &Path,
    manifest: &WorldBackupManifest,
) -> Result<(), String> {
    let mut file = File::open(source)
        .map_err(|e| coded_error("worldBackups.read", "could not read world backup", Some(&e)))?;
    let size = file
        .metadata()
        .map_err(|e| coded_error("worldBackups.read", "could not stat world backup", Some(&e)))?
        .len();

    preflight_zip_index(
        &mut file,
        size,
        MAX_WORLD_BACKUP_FILES,
        MAX_WORLD_BACKUP_INDEX_BYTES,
    )
    .map_err(|e| coded_error("worldBackups.type", "invalid or oversized world backup index", Some(&e)))?;

    file.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| coded_error("worldBackups.type", "invalid world backup ZIP", Some(&e)))?;

    if archive.len() > MAX_WORLD_BACKUP_FILES {
        return Err(coded_error(
            "worldBackups.type",
            "invalid world backup ZIP",
            None,
        ));
    }

    let mut total_uncompressed: u64 = 0;
    let mut has_level_dat = false;
    let mut seen = HashSet::new();

    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().replace('\\', "/");
        let name_trimmed = name.trim_end_matches('/');
        let key = name_trimmed.to_lowercase();

        if !safe_world_import_path(name_trimmed) || seen.contains(&key) {
            return Err(coded_error(
                "worldBackups.path",
                "backup contains an unsafe path or duplicate filename",
                None,
            ));
        }
        seen.insert(key);

        if name_trimmed == "level.dat" && !entry.is_dir() {
            has_level_dat = true;
        }

        total_uncompressed = total_uncompressed.saturating_add(entry.size());
    }

    if !has_level_dat || total_uncompressed != manifest.world_size_bytes as u64 {
        return Err(coded_error(
            "worldBackups.type",
            "backup contents do not match the snapshot metadata",
            None,
        ));
    }

    Ok(())
}

fn write_world_backup_archive(world_dir: &Path, writer: &mut ZipWriter<File>) -> Result<i64, String> {
    let mut total_bytes: i64 = 0;
    let mut files_count: usize = 0;
    let mut seen = HashSet::new();

    fn walk_backup(
        current_dir: &Path,
        world_root: &Path,
        writer: &mut ZipWriter<File>,
        files_count: &mut usize,
        total_bytes: &mut i64,
        seen: &mut HashSet<String>,
    ) -> Result<(), String> {
        let entries = fs::read_dir(current_dir).map_err(|e| e.to_string())?;
        for entry in entries.flatten() {
            let meta = entry.metadata().map_err(|e| e.to_string())?;
            let path = entry.path();
            let rel = path
                .strip_prefix(world_root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let key = rel.to_lowercase();

            if !safe_world_import_path(&rel) || meta.file_type().is_symlink() || seen.contains(&key) {
                return Err(coded_error(
                    "worldBackups.path",
                    "world contains an unsafe path, symbolic link, or duplicate filename",
                    None,
                ));
            }
            seen.insert(key);

            *files_count += 1;
            if *files_count > MAX_WORLD_BACKUP_FILES {
                return Err(coded_error(
                    "worldBackups.limit",
                    "world exceeds 60000 backup entries",
                    None,
                ));
            }

            let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

            if meta.is_dir() {
                writer
                    .add_directory(&rel, SimpleFileOptions::default())
                    .map_err(|e| e.to_string())?;
                walk_backup(&path, world_root, writer, files_count, total_bytes, seen)?;
            } else {
                let size = meta.len() as i64;
                *total_bytes += size;
                if *total_bytes > MAX_WORLD_IMPORT_BYTES as i64 {
                    return Err(coded_error(
                        "worldBackups.limit",
                        "world exceeds 2 GB limit",
                        None,
                    ));
                }
                writer
                    .start_file(&rel, options)
                    .map_err(|e| e.to_string())?;
                let mut f = File::open(&path).map_err(|e| e.to_string())?;
                io::copy(&mut f, writer).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    walk_backup(
        world_dir,
        world_dir,
        writer,
        &mut files_count,
        &mut total_bytes,
        &mut seen,
    )?;
    Ok(total_bytes)
}

fn create_world_backup_locked(
    console: &ConsoleManager,
    instance_id: &str,
    game_directory: &str,
    folder_name: &str,
    auto: bool,
) -> Result<WorldBackupItem, String> {
    let (_, saves) = check_world_mutation_directory(console, instance_id, game_directory)?;
    let world_target = instance_world_target(&saves, folder_name)?;
    let (_, directory) = world_backups_directory(instance_id, game_directory)?;

    let existing = list_world_backups_internal(instance_id, game_directory)?;
    let limit = if auto {
        MAX_WORLD_BACKUP_BATCH_ITEMS
    } else {
        MAX_WORLD_BACKUPS
    };
    if existing.len() >= limit {
        return Err(coded_error(
            "worldBackups.limit",
            "backup limit reached; manage extras in the backup folder",
            None,
        ));
    }

    let mut random_bytes = [0u8; 12];
    getrandom::fill(&mut random_bytes).map_err(|e| {
        coded_error(
            "worldBackups.create",
            "could not generate world backup identifier",
            Some(&e),
        )
    })?;
    let random_hex = hex::encode(random_bytes);
    let now = Utc::now();
    let id = format!("world-{}-{}", now.format("%Y%m%d-%H%M%S"), random_hex);

    let (world_name, _, _) = read_world_metadata(&world_target, folder_name);
    let created_at = if auto {
        now.to_rfc3339()
    } else {
        now.format("%Y-%m-%dT%H:%M:%SZ").to_string()
    };

    let item = WorldBackupItem {
        id: id.clone(),
        world_folder: folder_name.to_string(),
        world_name,
        created_at,
        size_bytes: 0,
        auto: if auto { Some(true) } else { None },
    };

    fs::create_dir_all(&directory)
        .map_err(|e| coded_error("worldBackups.write", "could not create world backup directory", Some(&e)))?;

    let part_path = directory.join(format!(".schema-world-backup-{id}.part"));
    let _guard = TempGuard::new(part_path.clone());

    let file = File::create(&part_path)
        .map_err(|e| coded_error("worldBackups.write", "could not stage world backup", Some(&e)))?;
    let mut writer = ZipWriter::new(file);

    let total_size = write_world_backup_archive(&world_target, &mut writer)?;

    let manifest = WorldBackupManifest {
        version: 1,
        instance_id: instance_id.to_string(),
        world_size_bytes: total_size,
        backup: item.clone(),
    };
    let json_comment = serde_json::to_string(&manifest).map_err(|e| e.to_string())?;
    let full_comment = format!("{WORLD_BACKUP_COMMENT_PREFIX}{json_comment}");
    writer.set_raw_comment(full_comment.into_bytes().into_boxed_slice());

    writer
        .finish()
        .map_err(|e| coded_error("worldBackups.create", "could not finish world backup archive", Some(&e)))?;

    let (verified, _) = read_world_backup_header(&part_path, &id, instance_id)?;
    validate_world_backup_archive(&part_path, &verified)?;

    let target_path = world_backup_target(&directory, &id)?;
    fs::rename(&part_path, &target_path)
        .map_err(|e| coded_error("worldBackups.write", "could not publish world backup", Some(&e)))?;

    Ok(verified.backup)
}

fn list_world_backups_internal(
    instance_id: &str,
    game_directory: &str,
) -> Result<Vec<WorldBackupItem>, String> {
    let (_, directory) = world_backups_directory(instance_id, game_directory)?;
    let Ok(entries) = fs::read_dir(&directory) else {
        return Ok(Vec::new());
    };

    let mut items = Vec::new();
    let mut scanned = 0;
    for entry in entries.flatten() {
        scanned += 1;
        if scanned > 10_000 {
            return Err(coded_error(
                "worldBackups.limit",
                "backup directory exceeds scan limit",
                None,
            ));
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if !file_name.ends_with(".zip") {
            continue;
        }
        let id = file_name.strip_suffix(".zip").unwrap_or(&file_name);
        if !is_valid_world_backup_id(id) {
            continue;
        }
        let target = entry.path();
        let Ok((manifest, _)) = read_world_backup_header(&target, id, instance_id) else {
            continue;
        };

        if items.len() >= MAX_WORLD_BACKUP_BATCH_ITEMS {
            return Err(coded_error(
                "worldBackups.limit",
                "backup folder exceeds the batch limit; manage extras in the backup folder",
                None,
            ));
        }
        items.push(manifest.backup);
    }

    items.sort_by(|a, b| {
        let left = DateTime::parse_from_rfc3339(&a.created_at).ok();
        let right = DateTime::parse_from_rfc3339(&b.created_at).ok();
        match (left, right) {
            (Some(l), Some(r)) => {
                if l == r {
                    b.id.cmp(&a.id)
                } else {
                    r.cmp(&l)
                }
            }
            _ => b.id.cmp(&a.id),
        }
    });

    Ok(items)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn list_world_backups(
    instance_id: String,
    game_directory: String,
) -> Result<Vec<WorldBackupItem>, String> {
    list_world_backups_internal(&instance_id, &game_directory)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn create_world_backup(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
    folder_name: String,
) -> Result<WorldBackupItem, String> {
    let _guard = catalog_lock.0.lock().await;
    if install_jobs.is_busy(&instance_id) {
        return Err(coded_error(
            "worlds.busy",
            "wait for this instance's installation to finish",
            None,
        ));
    }
    create_world_backup_locked(
        &console,
        &instance_id,
        &game_directory,
        &folder_name,
        false,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn create_launch_world_backups(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
) -> Result<Vec<WorldBackupItem>, String> {
    let _guard = catalog_lock.0.lock().await;
    if install_jobs.is_busy(&instance_id) {
        return Err(coded_error(
            "worlds.busy",
            "wait for this instance's installation to finish",
            None,
        ));
    }
    let (_, _) = check_world_mutation_directory(&console, &instance_id, &game_directory)?;
    let worlds = list_instance_worlds(instance_id.clone(), game_directory.clone()).await?;
    if worlds.is_empty() {
        return Ok(Vec::new());
    }

    let existing = list_world_backups_internal(&instance_id, &game_directory)?;
    let mut automatic_counts: HashMap<String, usize> = HashMap::new();
    for item in &existing {
        if item.auto == Some(true) {
            *automatic_counts.entry(item.world_folder.clone()).or_insert(0) += 1;
        }
    }

    let mut retained = existing.len() + worlds.len();
    for world in &worlds {
        let count = automatic_counts.get(&world.folder_name).copied().unwrap_or(0);
        if count + 1 > RETAINED_LAUNCH_WORLD_BACKUPS {
            retained -= (count + 1) - RETAINED_LAUNCH_WORLD_BACKUPS;
        }
    }
    if retained > MAX_WORLD_BACKUPS {
        return Err(coded_error(
            "worldBackups.limit",
            "retained backups exceed 500; manage extras in the backup folder",
            None,
        ));
    }

    let mut created = Vec::new();
    for world in &worlds {
        let item = create_world_backup_locked(
            &console,
            &instance_id,
            &game_directory,
            &world.folder_name,
            true,
        )?;
        created.push(item);
    }

    // Prune old automatic backups for each newly backed up world
    prune_launch_world_backups_locked(&instance_id, &game_directory, &created)?;

    Ok(created)
}

fn prune_launch_world_backups_locked(
    instance_id: &str,
    game_directory: &str,
    created: &[WorldBackupItem],
) -> Result<(), String> {
    let (_, directory) = world_backups_directory(instance_id, game_directory)?;
    let items = list_world_backups_internal(instance_id, game_directory)?;

    let mut to_remove = Vec::new();

    for fresh in created {
        let mut auto_items: Vec<WorldBackupItem> = items
            .iter()
            .filter(|it| it.auto == Some(true) && it.world_folder == fresh.world_folder)
            .cloned()
            .collect();

        auto_items.sort_by(|a, b| {
            if a.id == fresh.id {
                return std::cmp::Ordering::Less;
            }
            if b.id == fresh.id {
                return std::cmp::Ordering::Greater;
            }
            let left = DateTime::parse_from_rfc3339(&a.created_at).ok();
            let right = DateTime::parse_from_rfc3339(&b.created_at).ok();
            match (left, right) {
                (Some(l), Some(r)) => {
                    if l == r {
                        b.id.cmp(&a.id)
                    } else {
                        r.cmp(&l)
                    }
                }
                _ => b.id.cmp(&a.id),
            }
        });

        if auto_items.len() <= RETAINED_LAUNCH_WORLD_BACKUPS {
            continue;
        }

        for excess in &auto_items[RETAINED_LAUNCH_WORLD_BACKUPS..] {
            let path = world_backup_target(&directory, &excess.id)?;
            let (manifest, _) = read_world_backup_header(&path, &excess.id, instance_id)?;
            if manifest.backup.auto != Some(true) {
                return Err(coded_error(
                    "worldBackups.prune",
                    "automatic world backup changed before retention",
                    None,
                ));
            }
            validate_world_backup_archive(&path, &manifest)?;
            to_remove.push(path);
        }
    }

    for path in to_remove {
        let _ = fs::remove_file(path);
    }

    Ok(())
}

fn restored_world_backup_name(folder: &str, attempt: usize) -> String {
    let suffix = if attempt > 1 {
        format!(" (restored {attempt})")
    } else {
        " (restored)".to_string()
    };
    let mut base = folder.trim_end_matches([' ', '.']).to_string();
    while base.len() + suffix.len() > 240 {
        base.pop();
    }
    format!("{}{}", base.trim_end_matches([' ', '.']), suffix)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn restore_world_backup(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
    backup_id: String,
) -> Result<String, String> {
    let _guard = catalog_lock.0.lock().await;
    if install_jobs.is_busy(&instance_id) {
        return Err(coded_error(
            "worlds.busy",
            "wait for this instance's installation to finish",
            None,
        ));
    }
    let (inst, saves) = check_world_mutation_directory(&console, &instance_id, &game_directory)?;
    let (_, directory) = world_backups_directory(&instance_id, &game_directory)?;

    let source = world_backup_target(&directory, &backup_id)?;
    let (manifest, _) = read_world_backup_header(&source, &backup_id, &instance_id)?;
    validate_world_backup_archive(&source, &manifest)?;

    let staging_name = format!(".schema-world-restore-{}", std::process::id());
    let staging = contained_path(&inst, &staging_name)?;
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging)
        .map_err(|e| coded_error("worldBackups.write", "could not stage world restoration", Some(&e)))?;
    let _guard = TempDirGuard::new(staging.clone());

    extract_world_zip(&source, &staging, true)?;

    let _ = instance_world_target(&inst, &staging_name)?;

    fs::create_dir_all(&saves)
        .map_err(|e| coded_error("worldBackups.write", "could not create worlds directory", Some(&e)))?;

    for attempt in 1..=1000 {
        let name = restored_world_backup_name(&manifest.backup.world_folder, attempt);
        let target = contained_path(&saves, &name)?;
        if target.exists() {
            continue;
        }
        if fs::rename(&staging, &target).is_ok() {
            return Ok(name);
        }
    }

    Err(coded_error(
        "worldBackups.collision",
        "could not find a free restored world folder name",
        None,
    ))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn open_world_backups_directory(
    instance_id: String,
    game_directory: String,
) -> Result<(), String> {
    let (_, directory) = world_backups_directory(&instance_id, &game_directory)?;
    fs::create_dir_all(&directory)
        .map_err(|e| coded_error("worldBackups.write", "could not create world backup directory", Some(&e)))?;
    open_directory_in_shell(&directory)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};

    #[test]
    fn world_zip_rejects_an_entry_that_expands_past_its_declared_size() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        zip.start_file("level.dat", options).unwrap();
        let payload = [b'X'; 1024];
        zip.write_all(&payload).unwrap();
        let mut bytes = zip.finish().unwrap().into_inner();

        let (file, source) =
            crate::paths::create_unique_file(&std::env::temp_dir(), "schema-world-test-", ".zip", true)
                .unwrap();
        let _source_guard = TempGuard { path: Some(source.clone()) };
        drop(file);
        let destination = source.with_extension("world");
        fs::create_dir(&destination).unwrap();
        let _destination_guard = TempDirGuard::new(destination.clone());
        let level = destination.join("level.dat");

        fs::write(&source, &bytes).unwrap();
        extract_world_zip(&source, &destination, false).unwrap();
        assert_eq!(fs::read(&level).unwrap(), payload);

        // Change both size fields without changing the compressed data or CRC.
        let central = bytes.windows(4).position(|p| p == b"PK\x01\x02").unwrap();
        bytes[22..26].copy_from_slice(&1u32.to_le_bytes());
        bytes[central + 24..central + 28].copy_from_slice(&1u32.to_le_bytes());
        fs::write(&source, &bytes).unwrap();

        let error = extract_world_zip(&source, &destination, false).unwrap_err();
        assert!(error.starts_with("[worlds.import]"), "{error}");
        assert_eq!(fs::metadata(level).unwrap().len(), 1);
    }

    #[test]
    fn test_valid_world_backup_id() {
        assert!(is_valid_world_backup_id(
            "world-20261108-120000-0123456789abcdef01234567"
        ));
        assert!(!is_valid_world_backup_id("world-bad"));
        assert!(!is_valid_world_backup_id(
            "world-20261108-120000-0123456789ABCDEF01234567"
        )); // uppercase rejected
        assert!(!is_valid_world_backup_id(
            "world-20261108-12000-0123456789abcdef01234567"
        )); // wrong length
    }

    #[test]
    fn test_restored_world_backup_name() {
        assert_eq!(restored_world_backup_name("Survival", 1), "Survival (restored)");
        assert_eq!(restored_world_backup_name("Survival", 2), "Survival (restored 2)");
        assert_eq!(restored_world_backup_name("Survival... ", 1), "Survival (restored)");
    }
}
