use crate::error::coded_error;
use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_COUNTER: AtomicU64 = AtomicU64::new(1);

pub fn clean_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Prefix(p) => out.push(p.as_os_str()),
            Component::RootDir => out.push(comp.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                if !matches!(
                    out.components().next_back(),
                    Some(Component::RootDir | Component::Prefix(_)) | None
                ) {
                    out.pop();
                }
            }
            Component::Normal(c) => out.push(c),
        }
    }
    out
}

pub fn abs_clean(path: &Path) -> Result<PathBuf, io::Error> {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()?.join(path)
    };
    Ok(clean_path(&joined))
}

pub fn config_path() -> Result<PathBuf, String> {
    let custom = std::env::var("SCHEMA_CONFIG_DIR").unwrap_or_default();
    let dir = custom.trim();
    let base = if !dir.is_empty() {
        PathBuf::from(dir)
    } else {
        let cfg = dirs::config_dir()
            .ok_or_else(|| coded_error("config.path", "could not find the user configuration directory", None))?;
        cfg.join("SchemaLauncher")
    };
    let abs = abs_clean(&base)
        .map_err(|e| coded_error("config.path", "invalid configuration directory", Some(&e)))?;
    Ok(abs.join("schema.json"))
}

pub fn config_dir() -> Result<PathBuf, String> {
    let p = config_path()?;
    Ok(p.parent().unwrap_or(&p).to_path_buf())
}

pub fn atomic_save_file(path: &Path, data: &[u8]) -> Result<(), String> {
    atomic_write_bytes(path, data, false).map_err(|e| e.to_string())
}

pub fn safe_name(value: &str) -> bool {
    if value.is_empty()
        || value.len() > 181
        || value.trim() != value
        || value.ends_with('.')
    {
        return false;
    }
    let mut chars = value.bytes();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphanumeric() {
        return false;
    }
    chars.all(|b| b.is_ascii_alphanumeric() || matches!(b, b' ' | b'.' | b'_' | b'+' | b'-'))
}

pub fn installation_root(directory: &str) -> Result<PathBuf, String> {
    let trimmed = directory.trim();
    let raw = if trimmed.is_empty() {
        let cfg = config_path()?;
        cfg.parent()
            .ok_or_else(|| coded_error("config.path", "invalid configuration directory", None))?
            .join("minecraft")
    } else {
        PathBuf::from(trimmed)
    };
    abs_clean(&raw)
        .map_err(|e| coded_error("install.directory", "invalid installation directory", Some(&e)))
}

pub fn existing_directory(path: &str) -> Result<PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(coded_error(
            "directory.missing",
            "choose a Minecraft game directory in Settings",
            None,
        ));
    }
    let dir = abs_clean(Path::new(trimmed))
        .map_err(|e| coded_error("directory.invalid", "invalid game directory", Some(&e)))?;
    match fs::metadata(&dir) {
        Ok(meta) if meta.is_dir() => Ok(dir),
        _ => Err(coded_error(
            "directory.notFound",
            &format!("game directory does not exist: {}", dir.display()),
            None,
        )),
    }
}

pub fn prepare_launcher_directory(path: &str) -> Result<PathBuf, String> {
    let dir = installation_root(path)?;
    fs::create_dir_all(&dir)
        .map_err(|e| coded_error("directory.openFailed", "could not create game directory", Some(&e)))?;
    existing_directory(&dir.to_string_lossy())
}

fn path_within_root(path: &Path, clean_root: &Path) -> bool {
    if path.strip_prefix(clean_root).is_ok() {
        return true;
    }
    #[cfg(windows)]
    {
        let p = path.to_string_lossy().to_ascii_lowercase();
        let r = clean_root.to_string_lossy().to_ascii_lowercase();
        Path::new(&p).strip_prefix(Path::new(&r)).is_ok()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn contained_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let normalized = relative.replace('\\', "/");
    if normalized.is_empty() || normalized.starts_with('/') || normalized.contains(':') {
        return Err(coded_error("install.path", "unsafe installation path", None));
    }
    let clean_root = clean_path(root);
    let mut joined = clean_root.clone();
    for piece in normalized.split('/') {
        if piece == ".." {
            return Err(coded_error("install.path", "unsafe installation path", None));
        }
        if !piece.is_empty() && piece != "." {
            joined.push(piece);
        }
    }
    let cleaned = clean_path(&joined);
    if !path_within_root(&cleaned, &clean_root) {
        return Err(coded_error(
            "install.path",
            "path escapes installation directory",
            None,
        ));
    }
    // Reject symlinks on any path segment between root and destination.
    let mut cursor = cleaned.clone();
    while cursor != clean_root && path_within_root(&cursor, &clean_root) {
        if let Ok(meta) = fs::symlink_metadata(&cursor) {
            if meta.file_type().is_symlink() {
                return Err(coded_error(
                    "install.path",
                    "symbolic links are not supported in managed installation paths",
                    None,
                ));
            }
        }
        if !cursor.pop() {
            break;
        }
    }
    Ok(cleaned)
}

pub fn settings_data_path(relative: &str) -> Result<PathBuf, String> {
    let cfg = config_path()?;
    let root = cfg
        .parent()
        .ok_or_else(|| coded_error("maintenance.path", "invalid configuration root", None))?;
    match fs::symlink_metadata(root) {
        Ok(meta) if !meta.is_dir() || meta.file_type().is_symlink() => {
            return Err(coded_error(
                "maintenance.path",
                "unsafe configuration directory",
                None,
            ));
        }
        Ok(_) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    contained_path(root, relative)
}

pub struct TempGuard {
    pub path: Option<PathBuf>,
}

impl TempGuard {
    pub fn new(path: PathBuf) -> Self {
        Self { path: Some(path) }
    }
}

impl Drop for TempGuard {
    fn drop(&mut self) {
        if let Some(p) = self.path.take() {
            let _ = fs::remove_file(p);
        }
    }
}

pub struct TempDirGuard {
    pub path: Option<PathBuf>,
}

impl TempDirGuard {
    pub fn new(path: PathBuf) -> Self {
        Self { path: Some(path) }
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        if let Some(p) = self.path.take() {
            let _ = fs::remove_dir_all(p);
        }
    }
}

pub fn create_unique_file(dir: &Path, prefix: &str, suffix: &str, private: bool) -> io::Result<(File, PathBuf)> {
    fs::create_dir_all(dir)?;
    let pid = std::process::id();
    for _ in 0..64 {
        let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = dir.join(format!("{prefix}{pid}-{seq}{suffix}"));
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        if private {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        #[cfg(not(unix))]
        let _ = private;
        match opts.open(&candidate) {
            Ok(file) => return Ok((file, candidate)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "could not allocate unique temporary file",
    ))
}

pub fn atomic_write_bytes(path: &Path, data: &[u8], private: bool) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "missing parent directory"))?;
    fs::create_dir_all(parent)?;
    let (mut file, tmp_path) = create_unique_file(parent, ".schema-", ".tmp", private)?;
    let mut guard = TempGuard {
        path: Some(tmp_path.clone()),
    };
    use std::io::Write;
    file.write_all(data)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&tmp_path, path)?;
    guard.path = None;
    Ok(())
}

#[cfg(test)]
pub static TEST_ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contained_path_blocks_traversal_and_drive_colons() {
        let root = clean_path(&std::env::temp_dir().join("schema-contained-test"));
        assert!(contained_path(&root, "").is_err());
        assert!(contained_path(&root, "/abs").is_err());
        assert!(contained_path(&root, "C:evil").is_err());
        assert!(contained_path(&root, "../escape").is_err());
        assert!(contained_path(&root, "a\\../../escape").is_err());
        let ok = contained_path(&root, "mods/example.jar").unwrap();
        assert_eq!(ok, root.join("mods").join("example.jar"));
        let uncleaned_root = root.join(".");
        assert_eq!(
            contained_path(&uncleaned_root, "mods/example.jar").unwrap(),
            root.join("mods").join("example.jar")
        );
        let sibling = clean_path(&std::env::temp_dir().join("schema-contained-test-sibling").join("file.jar"));
        assert!(!path_within_root(&sibling, &root));
    }

    #[test]
    fn safe_name_enforces_identifier_contract() {
        assert!(safe_name("vanilla-1.21.4"));
        assert!(safe_name("My Instance + 1"));
        assert!(!safe_name(""));
        assert!(!safe_name("../outside"));
        assert!(!safe_name("a/b"));
        assert!(!safe_name("trailing."));
        assert!(!safe_name(" leading"));
    }
}
