use crate::downloads::{
    download_group, download_verified_file, is_cancelled, DownloadSpec, DownloadTask, InstallJobs,
    ProgressReporter, JAVA_RUNTIME_INSTALL_JOB,
};
use crate::error::coded_error;
use crate::network::{
    build_restricted_http_client, read_limited_body, url_hostname, valid_download_url,
    valid_hex_checksum, ReadLimitError, USER_AGENT,
};
use crate::paths::{clean_path, config_path, contained_path, installation_root, safe_name};
use crate::zip_safety::{java_runtime_entry_path, open_bounded_zip, zip_entry_is_supported_file};
use regex::Regex;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::watch;
use url::Url;

const JAVA_STATUS_CACHE_TTL: Duration = Duration::from_secs(30);
const JAVA_STATUS_CACHE_LIMIT: usize = 64;
const MAX_JAVA_ARCHIVE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_JAVA_FILE_BYTES: u64 = 256 * 1024 * 1024;
const MAX_JAVA_EXTRACT_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_JAVA_RUNTIME_FILES: usize = 30_000;
const INSTALL_RECORD_LIMIT: usize = 16 * 1024 * 1024;

static JAVA_STAGE_SEQ: AtomicU64 = AtomicU64::new(1);

pub fn platform_id() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
}

pub fn architecture_id() -> &'static str {
    // Existing install records use these architecture identifiers.
    match std::env::consts::ARCH {
        "x86_64" => "amd64",
        "x86" => "386",
        "aarch64" => "arm64",
        other => other,
    }
}

pub fn mojang_runtime_platform_for(os: &str, arch: &str) -> Option<(&'static str, &'static str)> {
    match (os, arch) {
        ("windows", "amd64") => Some(("windows-x64", "Windows x64")),
        ("windows", "386") => Some(("windows-x86", "Windows x86")),
        ("windows", "arm64") => Some(("windows-arm64", "Windows ARM64")),
        ("linux", "amd64") => Some(("linux", "Linux x64")),
        ("linux", "386") => Some(("linux-i386", "Linux x86")),
        ("darwin", "amd64") => Some(("mac-os", "macOS Intel")),
        ("darwin", "arm64") => Some(("mac-os-arm64", "macOS Apple Silicon")),
        _ => None,
    }
}

pub fn mojang_runtime_platform() -> Option<(&'static str, &'static str)> {
    mojang_runtime_platform_for(platform_id(), architecture_id())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledInstance {
    pub instance_id: String,
    pub version: String,
    pub loader: String,
    pub loader_version: String,
    pub directory: String,
    pub version_id: String,
    pub java_major: i32,
    pub installed_at: String,
    pub root_directory: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallMetaMainClass {
    #[serde(default)]
    pub main_class: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallJavaMetadata {
    #[serde(flatten)]
    pub instance: InstalledInstance,
    #[serde(default)]
    pub platform: String,
    #[serde(default)]
    pub arch: String,
    #[serde(default)]
    pub complete: bool,
    #[serde(default)]
    pub metadata: InstallMetaMainClass,
    #[serde(default)]
    pub class_path: Vec<String>,
}

pub fn read_install_record_data(
    instance_id: &str,
    directory: &str,
) -> Result<(Option<Vec<u8>>, PathBuf), String> {
    if !safe_name(instance_id) {
        return Err(coded_error(
            "install.invalid",
            "invalid instance identifier",
            None,
        ));
    }
    let root = installation_root(directory)?;
    let path = contained_path(&root, &format!("instances/{instance_id}/.schema-install.json"))?;
    let mut file = match File::open(&path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((None, root)),
        Err(e) => {
            return Err(coded_error(
                "install.read",
                "could not read installed instance record",
                Some(&e),
            ));
        }
    };
    let info = file.metadata().map_err(|e| {
        coded_error(
            "install.read",
            "could not inspect installed instance record",
            Some(&e),
        )
    })?;
    if info.len() > INSTALL_RECORD_LIMIT as u64 {
        return Ok((None, root));
    }
    let mut data = Vec::with_capacity(info.len() as usize);
    (&mut file)
        .take((INSTALL_RECORD_LIMIT + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|e| {
            coded_error(
                "install.read",
                "could not read installed instance record",
                Some(&e),
            )
        })?;
    if data.len() > INSTALL_RECORD_LIMIT {
        return Ok((None, root));
    }
    Ok((Some(data), root))
}

pub fn same_install_path(recorded: &str, expected: &Path) -> bool {
    let left = clean_path(Path::new(recorded));
    let right = clean_path(expected);
    if cfg!(windows) {
        left.to_string_lossy()
            .eq_ignore_ascii_case(&right.to_string_lossy())
    } else {
        left == right
    }
}

pub fn read_install_runtime_metadata(
    instance_id: &str,
    directory: &str,
) -> Result<Option<InstallJavaMetadata>, String> {
    let (Some(data), root) = read_install_record_data(instance_id, directory)? else {
        return Ok(None);
    };
    let Ok(record) = serde_json::from_slice::<InstallJavaMetadata>(&data) else {
        return Ok(None);
    };
    let expected_dir = root.join("instances").join(instance_id);
    if !record.complete
        || record.instance.instance_id != instance_id
        || !same_install_path(&record.instance.root_directory, &root)
        || !same_install_path(&record.instance.directory, &expected_dir)
        || record.platform != platform_id()
        || record.arch != architecture_id()
        || !safe_name(&record.instance.version_id)
        || record.metadata.main_class.is_empty()
        || record.class_path.is_empty()
    {
        return Ok(None);
    }
    Ok(Some(record))
}

pub fn read_install_java_metadata(
    instance_id: &str,
    directory: &str,
) -> Result<Option<InstallJavaMetadata>, String> {
    let Some(record) = read_install_runtime_metadata(instance_id, directory)? else {
        return Ok(None);
    };
    if record.instance.java_major < 0 || record.instance.java_major >= 100 {
        return Ok(None);
    }
    if !matches!(
        record.instance.loader.as_str(),
        "" | "Vanilla" | "Fabric" | "Forge" | "NeoForge" | "Quilt" | "LiteLoader"
    ) {
        return Ok(None);
    }
    Ok(Some(record))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntimeRequest {
    #[serde(default)]
    pub java_path: String,
    #[serde(default)]
    pub game_directory: String,
    #[serde(default)]
    pub instance_id: String,
    #[serde(default)]
    pub required_major: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntimeStatus {
    pub available: bool,
    pub path: String,
    pub major: i32,
    pub required_major: i32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntimeInstallRequest {
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub required_major: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntimeInstallResult {
    pub path: String,
    pub major: i32,
    pub provider: String,
}

pub fn managed_java_runtimes_directory() -> Result<PathBuf, String> {
    let cfg = config_path()?;
    let parent = cfg
        .parent()
        .ok_or_else(|| coded_error("java.path", "missing configuration directory", None))?;
    Ok(parent.join("java-runtimes"))
}

fn expand_env_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '$' && i + 1 < chars.len() {
            if chars[i + 1] == '{' {
                if let Some(end) = chars[i + 2..].iter().position(|&c| c == '}') {
                    let key: String = chars[i + 2..i + 2 + end].iter().collect();
                    if let Ok(val) = std::env::var(&key) {
                        out.push_str(&val);
                    }
                    i += end + 3;
                    continue;
                }
            } else if chars[i + 1].is_ascii_alphanumeric() || chars[i + 1] == '_' {
                let mut end = i + 1;
                while end < chars.len() && (chars[end].is_ascii_alphanumeric() || chars[end] == '_')
                {
                    end += 1;
                }
                let key: String = chars[i + 1..end].iter().collect();
                if let Ok(val) = std::env::var(&key) {
                    out.push_str(&val);
                }
                i = end;
                continue;
            }
        }
        #[cfg(windows)]
        if chars[i] == '%' && i + 1 < chars.len() {
            if let Some(end) = chars[i + 1..].iter().position(|&c| c == '%') {
                if end > 0 {
                    let key: String = chars[i + 1..i + 1 + end].iter().collect();
                    if let Ok(val) = std::env::var(&key) {
                        out.push_str(&val);
                        i += end + 2;
                        continue;
                    }
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

pub fn normalize_java_path(path: &str) -> String {
    let mut trimmed = path.trim();
    if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        trimmed = trimmed[1..trimmed.len() - 1].trim();
    }
    expand_env_vars(trimmed)
}

fn java_executable_name() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

fn is_regular_executable(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.is_file()).unwrap_or(false)
}

fn look_path(program: &str) -> Option<PathBuf> {
    let p = Path::new(program);
    let has_separator = program.contains('/') || program.contains('\\');
    if p.is_absolute() || has_separator {
        if is_regular_executable(p) {
            return Some(p.to_path_buf());
        }
        #[cfg(windows)]
        if p.extension().is_none() {
            let exe = p.with_extension("exe");
            if is_regular_executable(&exe) {
                return Some(exe);
            }
        }
        return None;
    }
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let cand = dir.join(program);
        if is_regular_executable(&cand) {
            return Some(cand);
        }
        #[cfg(windows)]
        if Path::new(program).extension().is_none() {
            let exe = dir.join(format!("{program}.exe"));
            if is_regular_executable(&exe) {
                return Some(exe);
            }
        }
    }
    None
}

pub fn resolve_java_executable(path: &str) -> Option<PathBuf> {
    let norm = normalize_java_path(path);
    if norm.is_empty() {
        return None;
    }
    let p = Path::new(&norm);
    if fs::metadata(p).map(|m| m.is_dir()).unwrap_or(false) {
        for cand in [
            p.join("bin").join(java_executable_name()),
            p.join(java_executable_name()),
        ] {
            if let Some(resolved) = resolve_java_executable(&cand.to_string_lossy()) {
                return Some(resolved);
            }
        }
        return None;
    }
    let found = look_path(&norm)?;
    let abs = if found.is_absolute() {
        clean_path(&found)
    } else {
        std::env::current_dir().ok().map(|c| clean_path(&c.join(&found)))?
    };
    if is_regular_executable(&abs) {
        Some(abs)
    } else {
        None
    }
}

pub fn java_version_executable(path: &Path) -> PathBuf {
    if cfg!(windows)
        && path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.eq_ignore_ascii_case("javaw.exe"))
            .unwrap_or(false)
    {
        if let Some(parent) = path.parent() {
            let sibling = parent.join("java.exe");
            if let Some(resolved) = resolve_java_executable(&sibling.to_string_lossy()) {
                return resolved;
            }
        }
    }
    path.to_path_buf()
}

pub fn java_explicit_selection(configured: &str) -> bool {
    let lower = normalize_java_path(configured).to_ascii_lowercase();
    !matches!(lower.as_str(), "" | "java" | "java.exe" | "javaw" | "javaw.exe")
}

#[cfg(windows)]
fn java_registry_homes() -> Vec<String> {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
        HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY, REG_EXPAND_SZ, REG_SZ,
        REG_VALUE_TYPE,
    };

    struct KeyGuard(HKEY);
    impl Drop for KeyGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = RegCloseKey(self.0);
            }
        }
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn read_reg_string(key: HKEY, name: &str) -> Option<String> {
        let name_w = to_wide(name);
        let mut kind = REG_VALUE_TYPE(0);
        let mut size: u32 = 0;
        let status = unsafe {
            RegQueryValueExW(
                key,
                PCWSTR(name_w.as_ptr()),
                None,
                Some(&mut kind),
                None,
                Some(&mut size),
            )
        };
        if status != ERROR_SUCCESS || size == 0 || size > 64 * 1024 {
            return None;
        }
        if kind != REG_SZ && kind != REG_EXPAND_SZ {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2)];
        let mut actual_size = (buf.len() * 2) as u32;
        let status = unsafe {
            RegQueryValueExW(
                key,
                PCWSTR(name_w.as_ptr()),
                None,
                Some(&mut kind),
                Some(buf.as_mut_ptr() as *mut u8),
                Some(&mut actual_size),
            )
        };
        if status != ERROR_SUCCESS {
            return None;
        }
        let len = (actual_size as usize) / 2;
        let slice = &buf[..len.min(buf.len())];
        let trimmed_end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
        let val = String::from_utf16_lossy(&slice[..trimmed_end]);
        (!val.is_empty()).then_some(val)
    }

    fn visit(
        root: HKEY,
        path: &str,
        view: u32,
        depth: usize,
        remaining: &mut usize,
        homes: &mut Vec<String>,
    ) {
        if *remaining == 0 || depth > 5 {
            return;
        }
        *remaining -= 1;
        let sub_w = to_wide(path);
        let mut hkey = HKEY::default();
        let status = unsafe {
            RegOpenKeyExW(
                root,
                PCWSTR(sub_w.as_ptr()),
                Some(0),
                KEY_READ | windows::Win32::System::Registry::REG_SAM_FLAGS(view),
                &mut hkey,
            )
        };
        if status != ERROR_SUCCESS {
            return;
        }
        let _guard = KeyGuard(hkey);
        for val_name in ["JavaHome", "InstallationPath", "Path"] {
            if let Some(v) = read_reg_string(hkey, val_name) {
                homes.push(v);
            }
        }
        let mut subkeys = Vec::new();
        let mut index = 0u32;
        let mut name_buf = [0u16; 256];
        loop {
            let mut len = name_buf.len() as u32;
            let s = unsafe {
                RegEnumKeyExW(
                    hkey,
                    index,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if s != ERROR_SUCCESS {
                break;
            }
            subkeys.push(String::from_utf16_lossy(&name_buf[..len as usize]));
            index += 1;
        }
        for sub in subkeys {
            visit(
                root,
                &format!(r"{path}\{sub}"),
                view,
                depth + 1,
                remaining,
                homes,
            );
        }
    }

    let mut homes = Vec::new();
    let mut remaining = 256usize;
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [KEY_WOW64_64KEY.0, KEY_WOW64_32KEY.0] {
            for base_path in [
                r"SOFTWARE\JavaSoft",
                r"SOFTWARE\Eclipse Adoptium",
                r"SOFTWARE\AdoptOpenJDK",
                r"SOFTWARE\Azul Systems",
                r"SOFTWARE\Microsoft\JDK",
            ] {
                visit(root, base_path, view, 0, &mut remaining, &mut homes);
            }
        }
    }
    homes
}

#[cfg(not(windows))]
fn java_registry_homes() -> Vec<String> {
    Vec::new()
}

fn expand_glob_pattern(pattern: &Path) -> Vec<PathBuf> {
    let parts: Vec<std::ffi::OsString> = pattern
        .components()
        .map(|c| c.as_os_str().to_os_string())
        .collect();
    if parts.is_empty() {
        return Vec::new();
    }
    let mut current = vec![PathBuf::from(&parts[0])];
    for comp in &parts[1..] {
        let s = comp.to_string_lossy();
        let mut next = Vec::new();
        if s.contains('*') {
            let prefix = s.split('*').next().unwrap_or("");
            let suffix = s.rsplit('*').next().unwrap_or("");
            for base in &current {
                if let Ok(rd) = fs::read_dir(base) {
                    for entry in rd.flatten() {
                        let name = entry.file_name();
                        let ns = name.to_string_lossy();
                        let matches = if s == "*" {
                            true
                        } else {
                            ns.starts_with(prefix)
                                && ns.ends_with(suffix)
                                && ns.len() >= prefix.len() + suffix.len()
                        };
                        if matches {
                            next.push(entry.path());
                        }
                    }
                }
            }
        } else {
            for base in &current {
                next.push(base.join(comp));
            }
        }
        current = next;
        if current.is_empty() {
            break;
        }
    }
    current
}

pub fn discover_java_candidates(configured: &str) -> Vec<PathBuf> {
    let mut sources: Vec<String> = vec![
        configured.to_string(),
        std::env::var("JAVA_HOME").unwrap_or_default(),
        std::env::var("JDK_HOME").unwrap_or_default(),
        "java".to_string(),
        "javaw".to_string(),
    ];
    let mut patterns: Vec<PathBuf> = Vec::new();

    if let Ok(managed) = managed_java_runtimes_directory() {
        if let Ok(entries) = fs::read_dir(&managed) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let ns = name.to_string_lossy();
                if ns.starts_with('.') || !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    continue;
                }
                let root = managed.join(name);
                patterns.push(root.join("bin").join(java_executable_name()));
                patterns.push(root.join("*").join("bin").join(java_executable_name()));
                patterns.push(
                    root.join("*")
                        .join("*")
                        .join("bin")
                        .join(java_executable_name()),
                );
                patterns.push(
                    root.join("*")
                        .join("*")
                        .join("*")
                        .join("bin")
                        .join(java_executable_name()),
                );
            }
        }
    }

    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"] {
            let base = std::env::var(var).unwrap_or_default();
            if base.is_empty() {
                continue;
            }
            let b = PathBuf::from(&base);
            for vendor in [
                "Java",
                "Eclipse Adoptium",
                "Eclipse Foundation",
                "AdoptOpenJDK",
                "Microsoft",
                "Zulu",
                "Azul Systems",
                "Amazon Corretto",
                "BellSoft",
            ] {
                patterns.push(b.join(vendor).join("*").join("bin").join("java.exe"));
                patterns.push(
                    b.join(vendor)
                        .join("*")
                        .join("*")
                        .join("bin")
                        .join("java.exe"),
                );
            }
            patterns.push(
                b.join("Minecraft Launcher")
                    .join("runtime")
                    .join("*")
                    .join("*")
                    .join("*")
                    .join("bin")
                    .join("java.exe"),
            );
        }
        if let Ok(base) = std::env::var("LOCALAPPDATA") {
            if !base.is_empty() {
                let b = PathBuf::from(&base);
                for vendor in [
                    "Eclipse Adoptium",
                    "AdoptOpenJDK",
                    "Microsoft",
                    "Zulu",
                    "Azul Systems",
                ] {
                    patterns.push(
                        b.join("Programs")
                            .join(vendor)
                            .join("*")
                            .join("bin")
                            .join("java.exe"),
                    );
                }
                patterns.push(
                    b.join("Packages")
                        .join("Microsoft.4297127D64EC6_*")
                        .join("LocalCache")
                        .join("Local")
                        .join("runtime")
                        .join("*")
                        .join("*")
                        .join("*")
                        .join("bin")
                        .join("java.exe"),
                );
            }
        }
        if let Ok(base) = std::env::var("APPDATA") {
            if !base.is_empty() {
                patterns.push(
                    PathBuf::from(base)
                        .join(".minecraft")
                        .join("runtime")
                        .join("*")
                        .join("*")
                        .join("*")
                        .join("bin")
                        .join("java.exe"),
                );
            }
        }
        sources.extend(java_registry_homes());
    } else {
        if cfg!(target_os = "macos") {
            patterns.push(PathBuf::from(
                "/Library/Java/JavaVirtualMachines/*/Contents/Home/bin/java",
            ));
            patterns.push(PathBuf::from(
                "/opt/homebrew/opt/openjdk*/libexec/openjdk.jdk/Contents/Home/bin/java",
            ));
            patterns.push(PathBuf::from(
                "/opt/homebrew/Cellar/openjdk*/*/libexec/openjdk.jdk/Contents/Home/bin/java",
            ));
            patterns.push(PathBuf::from(
                "/usr/local/opt/openjdk*/libexec/openjdk.jdk/Contents/Home/bin/java",
            ));
        } else {
            patterns.push(PathBuf::from("/usr/lib/jvm/*/bin/java"));
            patterns.push(PathBuf::from("/usr/lib64/jvm/*/bin/java"));
            patterns.push(PathBuf::from("/usr/java/*/bin/java"));
            patterns.push(PathBuf::from("/opt/java/*/bin/java"));
            patterns.push(PathBuf::from("/opt/jdk/*/bin/java"));
        }
        if let Ok(home) = std::env::var("HOME") {
            if !home.is_empty() {
                let h = PathBuf::from(home);
                patterns.push(
                    h.join(".sdkman")
                        .join("candidates")
                        .join("java")
                        .join("*")
                        .join("bin")
                        .join("java"),
                );
                patterns.push(h.join(".jdks").join("*").join("bin").join("java"));
                if cfg!(target_os = "macos") {
                    patterns.push(
                        h.join("Library")
                            .join("Java")
                            .join("JavaVirtualMachines")
                            .join("*")
                            .join("Contents")
                            .join("Home")
                            .join("bin")
                            .join("java"),
                    );
                    patterns.push(
                        h.join("Library")
                            .join("Application Support")
                            .join("minecraft")
                            .join("runtime")
                            .join("*")
                            .join("*")
                            .join("*")
                            .join("jre.bundle")
                            .join("Contents")
                            .join("Home")
                            .join("bin")
                            .join("java"),
                    );
                } else {
                    patterns.push(
                        h.join(".minecraft")
                            .join("runtime")
                            .join("*")
                            .join("*")
                            .join("*")
                            .join("bin")
                            .join("java"),
                    );
                    patterns.push(
                        h.join(".local")
                            .join("share")
                            .join("minecraft")
                            .join("runtime")
                            .join("*")
                            .join("*")
                            .join("*")
                            .join("bin")
                            .join("java"),
                    );
                }
            }
        }
    }

    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut push_cand = |raw: &str| {
        if out.len() >= 96 {
            return;
        }
        let Some(resolved) = resolve_java_executable(raw) else {
            return;
        };
        let key = if cfg!(windows) {
            resolved.to_string_lossy().to_ascii_lowercase()
        } else {
            resolved.to_string_lossy().into_owned()
        };
        if seen.insert(key) {
            out.push(resolved);
        }
    };

    for s in sources {
        push_cand(&s);
    }
    for pat in patterns {
        for match_path in expand_glob_pattern(&pat) {
            push_cand(&match_path.to_string_lossy());
        }
    }
    out
}

fn java_version_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?m)(?:version\s+"?|openjdk\s+)([0-9]+)(?:\.([0-9]+))?"#).unwrap()
    })
}

pub fn parse_java_major(output: &str) -> Result<i32, String> {
    let caps = java_version_regex()
        .captures(output)
        .ok_or_else(|| "Java version output was not recognized".to_string())?;
    let mut major: i32 = caps
        .get(1)
        .and_then(|m| m.as_str().parse().ok())
        .unwrap_or(0);
    if major == 1 {
        if let Some(minor) = caps.get(2).and_then(|m| m.as_str().parse::<i32>().ok()) {
            major = minor;
        }
    }
    if major < 1 {
        return Err("invalid Java version".to_string());
    }
    Ok(major)
}

async fn read_bounded_stream<R: tokio::io::AsyncRead + Unpin>(
    mut reader: R,
    limit: usize,
) -> Vec<u8> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    while let Ok(n) = reader.read(&mut chunk).await {
        if n == 0 {
            break;
        }
        if n >= limit {
            buf.clear();
            buf.extend_from_slice(&chunk[n - limit..]);
        } else {
            buf.extend_from_slice(&chunk[..n]);
            if buf.len() > limit {
                let drain = buf.len() - limit;
                buf.drain(..drain);
            }
        }
    }
    buf
}

pub async fn run_bounded_java_command(
    executable: &Path,
    args: &[&str],
    working_dir: Option<&Path>,
    timeout: Duration,
    output_limit: usize,
) -> Result<(bool, String), String> {
    let mut cmd = Command::new(executable);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(dir) = working_dir {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("failed to start Java process: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out_task = async {
        match stdout {
            Some(s) => read_bounded_stream(s, output_limit).await,
            None => Vec::new(),
        }
    };
    let err_task = async {
        match stderr {
            Some(s) => read_bounded_stream(s, output_limit).await,
            None => Vec::new(),
        }
    };
    let res = tokio::time::timeout(timeout, async {
        let (o, e, status) = tokio::join!(out_task, err_task, child.wait());
        (o, e, status)
    })
    .await;
    match res {
        Err(_) => {
            let _ = child.kill().await;
            Err("Java probe timed out".to_string())
        }
        Ok((o, e, status_res)) => {
            let mut combined = o;
            combined.extend_from_slice(&e);
            let text = String::from_utf8_lossy(&combined).into_owned();
            match status_res {
                Ok(status) => Ok((status.success(), text)),
                Err(err) => Err(format!("Java process error: {err}")),
            }
        }
    }
}

pub async fn probe_java_major(java: &Path) -> Result<i32, String> {
    #[cfg(test)]
    if let Ok(v) = std::env::var("SCHEMA_TEST_JAVA_VERSION") {
        if !v.is_empty() {
            return parse_java_major(&format!("openjdk version \"{v}\""));
        }
    }
    let exe = java_version_executable(java);
    let (success, output) =
        run_bounded_java_command(&exe, &["-version"], None, Duration::from_secs(3), 16 * 1024)
            .await?;
    if !success {
        return Err("Java exited with non-zero status during version probe".to_string());
    }
    parse_java_major(&output)
}

pub async fn detect_java_major(java: &Path) -> Result<i32, String> {
    probe_java_major(java)
        .await
        .map_err(|e| coded_error("launch.javaVersion", "could not determine Java version", Some(&e)))
}

async fn select_loader_java_runtime(
    configured: &str,
    candidates: &[PathBuf],
    required_input: i32,
    loader: &str,
) -> Result<JavaRuntimeStatus, String> {
    let exact_major = loader.eq_ignore_ascii_case("LiteLoader");
    let required = if exact_major { 8 } else { required_input.max(0) };
    let mut status = JavaRuntimeStatus {
        available: false,
        path: String::new(),
        major: 0,
        required_major: required,
    };

    if java_explicit_selection(configured) {
        if let Some(explicit) = resolve_java_executable(configured) {
            status.path = explicit.to_string_lossy().into_owned();
            let major = probe_java_major(&explicit).await.map_err(|e| {
                coded_error(
                    "launch.javaVersion",
                    "could not determine the selected Java version",
                    Some(&e),
                )
            })?;
            status.major = major;
            if exact_major && major != required {
                return Err(coded_error(
                    "launch.javaVersion",
                    &format!("LiteLoader requires Java {required}; selected Java is {major}"),
                    None,
                ));
            }
            if major < required {
                return Err(coded_error(
                    "launch.javaVersion",
                    &format!("this instance requires Java {required} or newer; selected Java is {major}"),
                    None,
                ));
            }
            status.available = true;
            return Ok(status);
        }
    }

    for cand in candidates {
        let Ok(major) = probe_java_major(cand).await else {
            continue;
        };
        if major < 1 || major < required || (exact_major && major != required) {
            continue;
        }
        if status.path.is_empty() || major < status.major {
            status.path = cand.to_string_lossy().into_owned();
            status.major = major;
            status.available = true;
        }
        if required == 0 || major == required {
            break;
        }
    }

    if status.available {
        return Ok(status);
    }
    Err(coded_error(
        "launch.javaNotFound",
        &format!(
            "Java executable was not found; install Java {} or choose a compatible runtime in Settings",
            required.max(8)
        ),
        None,
    ))
}

pub async fn resolve_loader_java_runtime(
    configured: &str,
    required: i32,
    loader: &str,
) -> Result<JavaRuntimeStatus, String> {
    if java_explicit_selection(configured) {
        if let Some(explicit) = resolve_java_executable(configured) {
            return select_loader_java_runtime(
                &explicit.to_string_lossy(),
                &[],
                required,
                loader,
            )
            .await;
        }
    }
    let candidates = discover_java_candidates(configured);
    select_loader_java_runtime(configured, &candidates, required, loader).await
}

pub async fn resolve_java_runtime(
    configured: &str,
    required: i32,
) -> Result<JavaRuntimeStatus, String> {
    resolve_loader_java_runtime(configured, required, "").await
}

#[derive(Hash, Eq, PartialEq, Clone)]
struct JavaStatusCacheKey {
    configured: String,
    loader: String,
    required: i32,
    sources: String,
}

#[derive(Clone)]
struct JavaFileIdentity {
    path: PathBuf,
    size: u64,
    modified: Option<SystemTime>,
    #[cfg(windows)]
    volume_serial: u32,
    #[cfg(windows)]
    file_index: u64,
}

fn read_file_identity(path: &Path) -> Option<JavaFileIdentity> {
    let file = File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.file_type().is_file() {
        return None;
    }
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        unsafe {
            GetFileInformationByHandle(HANDLE(file.as_raw_handle() as _), &mut info).ok()?;
        }
        let file_index =
            ((info.nFileIndexHigh as u64) << 32) | (info.nFileIndexLow as u64);
        Some(JavaFileIdentity {
            path: path.to_path_buf(),
            size: meta.len(),
            modified: meta.modified().ok(),
            volume_serial: info.dwVolumeSerialNumber,
            file_index,
        })
    }
    #[cfg(not(windows))]
    {
        Some(JavaFileIdentity {
            path: path.to_path_buf(),
            size: meta.len(),
            modified: meta.modified().ok(),
        })
    }
}

fn file_identity_matches(saved: &JavaFileIdentity) -> bool {
    let Some(cur) = read_file_identity(&saved.path) else {
        return false;
    };
    #[cfg(windows)]
    {
        cur.size == saved.size
            && cur.modified == saved.modified
            && cur.volume_serial == saved.volume_serial
            && cur.file_index == saved.file_index
    }
    #[cfg(not(windows))]
    {
        cur.size == saved.size && cur.modified == saved.modified
    }
}

struct JavaStatusCacheEntry {
    status: JavaRuntimeStatus,
    files: Vec<JavaFileIdentity>,
    expires: Instant,
}

#[derive(Default)]
pub struct JavaStatusCache {
    entries: Mutex<HashMap<JavaStatusCacheKey, JavaStatusCacheEntry>>,
}

fn make_java_status_cache_key(
    configured: &str,
    required: i32,
    loader: &str,
) -> JavaStatusCacheKey {
    let mut sources = vec![
        std::env::var("JAVA_TOOL_OPTIONS").unwrap_or_default(),
        std::env::var("JDK_JAVA_OPTIONS").unwrap_or_default(),
        std::env::var("_JAVA_OPTIONS").unwrap_or_default(),
    ];
    let mut explicit_available = false;
    if java_explicit_selection(configured) {
        if let Some(explicit) = resolve_java_executable(configured) {
            explicit_available = true;
            sources.push(explicit.to_string_lossy().into_owned());
        }
    }
    if !explicit_available {
        for var in [
            "JAVA_HOME",
            "JDK_HOME",
            "PATH",
            "HOME",
            "ProgramFiles",
            "ProgramFiles(x86)",
            "ProgramW6432",
            "LOCALAPPDATA",
            "APPDATA",
        ] {
            sources.push(std::env::var(var).unwrap_or_default());
        }
        if let Ok(managed) = managed_java_runtimes_directory() {
            sources.push(managed.to_string_lossy().into_owned());
            if let Ok(meta) = fs::metadata(&managed) {
                if let Ok(mtime) = meta.modified() {
                    let nanos = mtime
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_nanos())
                        .unwrap_or(0);
                    sources.push(nanos.to_string());
                }
            }
        }
    }
    JavaStatusCacheKey {
        configured: normalize_java_path(configured),
        loader: loader.to_ascii_lowercase(),
        required,
        sources: sources.join("\0"),
    }
}

impl JavaStatusCache {
    fn lookup(&self, key: &JavaStatusCacheKey, now: Instant) -> Option<JavaRuntimeStatus> {
        let mut guard = self.entries.lock().ok()?;
        let valid = match guard.get(key) {
            None => return None,
            Some(entry) => {
                now < entry.expires && entry.files.iter().all(file_identity_matches)
            }
        };
        if !valid {
            guard.remove(key);
            return None;
        }
        guard.get(key).map(|e| e.status.clone())
    }

    fn remember(&self, key: JavaStatusCacheKey, status: &JavaRuntimeStatus, now: Instant) {
        if !status.available || status.path.is_empty() || status.major < 1 {
            return;
        }
        let main_path = PathBuf::from(&status.path);
        let probe_path = java_version_executable(&main_path);
        let mut files = Vec::new();
        let Some(main_id) = read_file_identity(&main_path) else {
            return;
        };
        files.push(main_id);
        if clean_path(&probe_path) != clean_path(&main_path) {
            let Some(probe_id) = read_file_identity(&probe_path) else {
                return;
            };
            files.push(probe_id);
        }
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|_, entry| now < entry.expires);
        if !guard.contains_key(&key) && guard.len() >= JAVA_STATUS_CACHE_LIMIT {
            if let Some(oldest) = guard
                .iter()
                .min_by_key(|(_, e)| e.expires)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest);
            }
        }
        guard.insert(
            key,
            JavaStatusCacheEntry {
                status: status.clone(),
                files,
                expires: now + JAVA_STATUS_CACHE_TTL,
            },
        );
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_java_status(
    cache: tauri::State<'_, Arc<JavaStatusCache>>,
    request: JavaRuntimeRequest,
) -> Result<JavaRuntimeStatus, String> {
    let mut required = request.required_major.max(0);
    let mut loader = String::new();
    if !request.instance_id.is_empty() && !request.game_directory.is_empty() {
        if let Some(record) =
            read_install_java_metadata(&request.instance_id, &request.game_directory)?
        {
            required = record.instance.java_major;
            loader = record.instance.loader;
        }
    }
    let key = make_java_status_cache_key(&request.java_path, required, &loader);
    if let Some(hit) = cache.lookup(&key, Instant::now()) {
        return Ok(hit);
    }
    let status = tokio::time::timeout(
        Duration::from_secs(12),
        resolve_loader_java_runtime(&request.java_path, required, &loader),
    )
    .await
    .map(|res| {
        res.unwrap_or(JavaRuntimeStatus {
            available: false,
            path: String::new(),
            major: 0,
            required_major: required,
        })
    })
    .unwrap_or(JavaRuntimeStatus {
        available: false,
        path: String::new(),
        major: 0,
        required_major: required,
    });
    cache.remember(key, &status, Instant::now());
    Ok(status)
}

fn validate_java_runtime_url(provider: &str, address: &str) -> Result<(), String> {
    let u = valid_download_url(address).map_err(|_| {
        coded_error(
            "java.url",
            "Java metadata refers to an unsupported download host",
            None,
        )
    })?;
    let host = url_hostname(&u);
    if crate::network::is_loopback_host(&host) {
        return Ok(());
    }
    let allowed = match provider {
        "temurin" => {
            host == "api.adoptium.net"
                || host == "objects.githubusercontent.com"
                || host == "release-assets.githubusercontent.com"
                || (host == "github.com"
                    && u.path().starts_with("/adoptium/temurin")
                    && u.path().contains("-binaries/releases/download/"))
        }
        "zulu" => host == "api.azul.com" || host == "cdn.azul.com" || host == "static.azul.com",
        "mojang" => {
            host == "launchermeta.mojang.com"
                || host == "piston-meta.mojang.com"
                || host == "piston-data.mojang.com"
                || host == "launcher.mojang.com"
                || host == "resources.download.minecraft.net"
        }
        _ => false,
    };
    if !allowed {
        return Err(coded_error(
            "java.url",
            "Java metadata refers to an unsupported download host",
            None,
        ));
    }
    Ok(())
}

fn build_java_http_client(provider: &str) -> reqwest::Client {
    let prov = provider.to_string();
    build_restricted_http_client(Duration::from_secs(5 * 60), move |url, hops| {
        if hops >= 10 {
            return Err("too many Java download redirects".to_string());
        }
        validate_java_runtime_url(&prov, url.as_str())
    })
}

async fn fetch_java_metadata(
    client: &reqwest::Client,
    provider: &str,
    address: &str,
) -> Result<Vec<u8>, String> {
    validate_java_runtime_url(provider, address)?;
    let response = client
        .get(address)
        .header("User-Agent", USER_AGENT)
        .send()
        .await
        .map_err(|e| {
            coded_error(
                "download.network",
                "could not download Java runtime data",
                Some(&e.to_string()),
            )
        })?;
    if response.status() != StatusCode::OK {
        return Err(coded_error(
            "download.http",
            &format!("Java provider returned HTTP {}", response.status().as_u16()),
            None,
        ));
    }
    let data = read_limited_body(response, 8 * 1024 * 1024)
        .await
        .map_err(|err| match err {
            ReadLimitError::TooLarge => {
                coded_error("java.metadata", "Java provider returned invalid metadata", None)
            }
            ReadLimitError::Network(msg) => {
                coded_error("download.network", "could not read Java runtime metadata", Some(&msg))
            }
        })?;
    if serde_json::from_slice::<serde::de::IgnoredAny>(&data).is_err() {
        return Err(coded_error(
            "java.metadata",
            "Java provider returned invalid metadata",
            None,
        ));
    }
    Ok(data)
}

struct JavaRuntimeArtifact {
    url: String,
    sha256: String,
    name: String,
    size: i64,
}

fn validate_java_runtime_artifact(
    provider: &str,
    artifact: JavaRuntimeArtifact,
) -> Result<JavaRuntimeArtifact, String> {
    if validate_java_runtime_url(provider, &artifact.url).is_err()
        || !valid_hex_checksum(&artifact.sha256, 32)
        || artifact.size < 0
        || artifact.size as u64 > MAX_JAVA_ARCHIVE_BYTES
        || !artifact.name.to_ascii_lowercase().ends_with(".zip")
    {
        return Err(coded_error(
            "java.metadata",
            "Java provider did not publish a verified ZIP archive",
            None,
        ));
    }
    Ok(artifact)
}

async fn resolve_temurin(
    client: &reqwest::Client,
    temurin_api: &str,
    major: i32,
) -> Result<JavaRuntimeArtifact, String> {
    let mut url = Url::parse(&format!(
        "{}/{}/hotspot",
        temurin_api.trim_end_matches('/'),
        major
    ))
    .map_err(|_| coded_error("java.metadata", "invalid Temurin API URL", None))?;
    url.query_pairs_mut()
        .append_pair("architecture", "x64")
        .append_pair("image_type", "jre")
        .append_pair("os", "windows")
        .append_pair("vendor", "eclipse")
        .append_pair("heap_size", "normal");

    let data = fetch_java_metadata(client, "temurin", url.as_str()).await?;
    #[derive(Deserialize)]
    struct TemurinPkg {
        #[serde(default)]
        link: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        checksum: String,
        #[serde(default)]
        size: i64,
    }
    #[derive(Deserialize)]
    struct TemurinBin {
        #[serde(default)]
        architecture: String,
        #[serde(default)]
        os: String,
        #[serde(default)]
        image_type: String,
        #[serde(default)]
        package: Option<TemurinPkg>,
    }
    #[derive(Deserialize)]
    struct TemurinVer {
        #[serde(default)]
        major: i32,
    }
    #[derive(Deserialize)]
    struct TemurinAsset {
        binary: TemurinBin,
        version: TemurinVer,
    }

    let assets: Vec<TemurinAsset> = serde_json::from_slice(&data).map_err(|_| {
        coded_error(
            "java.metadata",
            "Eclipse Temurin returned invalid release metadata",
            None,
        )
    })?;
    for asset in assets {
        if asset.version.major != major
            || asset.binary.architecture != "x64"
            || asset.binary.os != "windows"
            || asset.binary.image_type != "jre"
        {
            continue;
        }
        let Some(pkg) = asset.binary.package else {
            continue;
        };
        return validate_java_runtime_artifact(
            "temurin",
            JavaRuntimeArtifact {
                url: pkg.link,
                sha256: pkg.checksum,
                name: pkg.name,
                size: pkg.size,
            },
        );
    }
    Err(coded_error(
        "java.unavailable",
        &format!("Eclipse Temurin does not publish Java {major} JRE for Windows x64"),
        None,
    ))
}

fn safe_zulu_package_uuid(value: &str) -> bool {
    let b = value.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
}

async fn resolve_zulu(
    client: &reqwest::Client,
    zulu_api: &str,
    major: i32,
) -> Result<JavaRuntimeArtifact, String> {
    let mut url = Url::parse(&format!("{}/", zulu_api.trim_end_matches('/')))
        .map_err(|_| coded_error("java.metadata", "invalid Azul Zulu API URL", None))?;
    let major_str = major.to_string();
    url.query_pairs_mut()
        .append_pair("java_version", &major_str)
        .append_pair("os", "windows")
        .append_pair("arch", "x64")
        .append_pair("archive_type", "zip")
        .append_pair("java_package_type", "jre")
        .append_pair("javafx_bundled", "false")
        .append_pair("crac_supported", "false")
        .append_pair("release_status", "ga")
        .append_pair("availability_types", "ca")
        .append_pair("latest", "true")
        .append_pair("include_fields", "sha256_hash")
        .append_pair("page_size", "10");

    let data = fetch_java_metadata(client, "zulu", url.as_str()).await?;
    #[derive(Deserialize)]
    struct ZuluPkg {
        #[serde(default, rename = "package_uuid")]
        uuid: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        download_url: String,
        #[serde(default, rename = "sha256_hash")]
        sha256: String,
        #[serde(default)]
        java_version: Vec<i32>,
        #[serde(default)]
        size: i64,
    }
    let packages: Vec<ZuluPkg> = serde_json::from_slice(&data).map_err(|_| {
        coded_error(
            "java.metadata",
            "Azul Zulu returned invalid release metadata",
            None,
        )
    })?;
    for mut file in packages {
        if file.java_version.first().copied() != Some(major)
            || !file.name.to_ascii_lowercase().ends_with("-win_x64.zip")
        {
            continue;
        }
        if file.sha256.is_empty() && safe_zulu_package_uuid(&file.uuid) {
            let detail_url = format!("{}/{}", zulu_api.trim_end_matches('/'), file.uuid);
            let detail = fetch_java_metadata(client, "zulu", &detail_url).await?;
            let full: ZuluPkg = serde_json::from_slice(&detail).map_err(|_| {
                coded_error(
                    "java.metadata",
                    "Azul Zulu package details do not match the selected release",
                    None,
                )
            })?;
            if full.name != file.name || full.java_version.first().copied() != Some(major) {
                return Err(coded_error(
                    "java.metadata",
                    "Azul Zulu package details do not match the selected release",
                    None,
                ));
            }
            file = full;
        }
        return validate_java_runtime_artifact(
            "zulu",
            JavaRuntimeArtifact {
                url: file.download_url,
                sha256: file.sha256,
                name: file.name,
                size: file.size,
            },
        );
    }
    Err(coded_error(
        "java.unavailable",
        &format!("Azul Zulu does not publish Java {major} JRE for Windows x64"),
        None,
    ))
}

fn java_runtime_version_major(name: &str) -> i32 {
    let trimmed = name.strip_prefix("1.").unwrap_or(name);
    let digits: String = trimmed.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().unwrap_or(0)
}

fn resolve_safe_mojang_link_target(link_rel_path: &str, target: &str) -> Option<String> {
    let trimmed = target.trim();
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.starts_with('\\') || trimmed.contains(':') {
        return None;
    }
    let normalized_link = link_rel_path.replace('\\', "/");
    let mut parts: Vec<&str> = normalized_link
        .trim_end_matches('/')
        .split('/')
        .collect();
    if parts.is_empty() {
        return None;
    }
    parts.pop(); // parent directory of the link entry
    let normalized_target = trimmed.replace('\\', "/");
    for seg in normalized_target.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn ensure_unix_executable(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::symlink_metadata(path) {
            if meta.is_file() {
                let mut perms = meta.permissions();
                perms.set_mode(perms.mode() | 0o755);
                let _ = fs::set_permissions(path, perms);
            }
        }
    }
    #[cfg(not(unix))]
    let _ = path;
}

async fn install_mojang_java(
    client: &reqwest::Client,
    mojang_index: &str,
    major: i32,
    content_dir: &Path,
    staging_dir: &Path,
    cancel_rx: &watch::Receiver<bool>,
    reporter: &Arc<ProgressReporter>,
) -> Result<String, String> {
    let Some((mojang_platform, platform_label)) = mojang_runtime_platform() else {
        return Err(coded_error(
            "java.platform",
            "Mojang does not publish an automatic Java runtime for this platform and architecture",
            None,
        ));
    };

    #[derive(Deserialize)]
    struct MojangTarget {
        manifest: DownloadSpec,
        version: MojangVersion,
        availability: MojangAvail,
    }
    #[derive(Deserialize)]
    struct MojangVersion {
        #[serde(default)]
        name: String,
        #[serde(default)]
        released: String,
    }
    #[derive(Deserialize)]
    struct MojangAvail {
        #[serde(default)]
        progress: i32,
    }
    #[derive(Default, Deserialize)]
    struct MojangRawDownload {
        #[serde(default)]
        raw: DownloadSpec,
    }
    #[derive(Deserialize)]
    struct MojangEntry {
        #[serde(default, rename = "type")]
        kind: String,
        #[serde(default)]
        downloads: MojangRawDownload,
        #[serde(default)]
        executable: bool,
        #[serde(default)]
        target: String,
    }

    let data = fetch_java_metadata(client, "mojang", mojang_index).await?;
    let index: HashMap<String, HashMap<String, Vec<MojangTarget>>> =
        serde_json::from_slice(&data).map_err(|_| {
            coded_error("java.metadata", "Mojang runtime index is invalid", None)
        })?;
    let Some(platform_map) = index.get(mojang_platform) else {
        return Err(coded_error(
            "java.unavailable",
            &format!("Mojang does not publish Java {major} for {platform_label}; select an installed Java executable"),
            None,
        ));
    };
    let mut components: Vec<&String> = platform_map
        .keys()
        .filter(|c| {
            c.as_str() == "jre-legacy"
                || (c.starts_with("java-runtime-") && !c.contains("snapshot"))
        })
        .collect();
    components.sort();
    let mut targets: Vec<&MojangTarget> = Vec::new();
    for comp in components {
        if let Some(list) = platform_map.get(comp) {
            for t in list {
                if java_runtime_version_major(&t.version.name) == major
                    && t.availability.progress >= 100
                {
                    targets.push(t);
                }
            }
        }
    }
    if targets.is_empty() {
        return Err(coded_error(
            "java.unavailable",
            &format!("Mojang does not publish Java {major} for {platform_label}; select an installed Java executable"),
            None,
        ));
    }
    targets.sort_by(|a, b| b.version.released.cmp(&a.version.released));
    let manifest = &targets[0].manifest;
    if manifest.size <= 0
        || manifest.size > 8 * 1024 * 1024
        || !valid_hex_checksum(&manifest.sha1, 20)
    {
        return Err(coded_error(
            "java.metadata",
            "Mojang runtime manifest has invalid size or checksum",
            None,
        ));
    }
    let manifest_path = staging_dir.join("mojang-manifest.json");
    let validator = |u: &str| validate_java_runtime_url("mojang", u);
    download_verified_file(
        client,
        manifest,
        "",
        &manifest_path,
        8 * 1024 * 1024,
        cancel_rx,
        None,
        Some(&validator),
    )
    .await?;

    let m_bytes = fs::read(&manifest_path).map_err(|e| e.to_string())?;
    let parsed: HashMap<String, Value> = serde_json::from_slice(&m_bytes)
        .map_err(|_| coded_error("java.metadata", "Mojang runtime manifest has invalid files", None))?;
    let Some(files_val) = parsed.get("files") else {
        return Err(coded_error(
            "java.metadata",
            "Mojang runtime manifest has invalid files",
            None,
        ));
    };
    let files_map: HashMap<String, MojangEntry> = serde_json::from_value(files_val.clone())
        .map_err(|_| coded_error("java.metadata", "Mojang runtime manifest has invalid files", None))?;
    if files_map.is_empty() || files_map.len() > MAX_JAVA_RUNTIME_FILES {
        return Err(coded_error(
            "java.metadata",
            "Mojang runtime manifest has invalid files",
            None,
        ));
    }

    let mut tasks = Vec::new();
    let mut dirs = Vec::new();
    let mut exec_paths = Vec::new();
    let mut safe_links: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut total: u64 = 0;
    let mut seen_paths = HashSet::new();

    for (name, entry) in files_map {
        let path = java_runtime_entry_path(content_dir, &name)?;
        let key = path.to_string_lossy().to_ascii_lowercase();
        if !seen_paths.insert(key) {
            return Err(coded_error(
                "java.metadata",
                "Mojang runtime contains duplicate paths",
                None,
            ));
        }
        match entry.kind.as_str() {
            "directory" => dirs.push(path),
            "file" => {
                let spec = entry.downloads.raw;
                if spec.size < 0
                    || spec.size as u64 > MAX_JAVA_FILE_BYTES
                    || !valid_hex_checksum(&spec.sha1, 20)
                    || validate_java_runtime_url("mojang", &spec.url).is_err()
                {
                    return Err(coded_error(
                        "java.metadata",
                        "Mojang runtime file has invalid download metadata",
                        None,
                    ));
                }
                total = total.saturating_add(spec.size as u64);
                if total > MAX_JAVA_EXTRACT_BYTES {
                    return Err(coded_error(
                        "java.metadata",
                        "Mojang runtime exceeds installation size limit",
                        None,
                    ));
                }
                if entry.executable {
                    exec_paths.push(path.clone());
                }
                tasks.push(DownloadTask::new(spec, path));
            }
            "link" => {
                let is_java_bin_link = {
                    let norm = name.replace('\\', "/");
                    let parts: Vec<&str> = norm.trim_end_matches('/').split('/').collect();
                    parts.len() >= 2
                        && parts[parts.len() - 2].eq_ignore_ascii_case("bin")
                        && (parts[parts.len() - 1].eq_ignore_ascii_case("java")
                            || parts[parts.len() - 1].eq_ignore_ascii_case("java.exe"))
                };
                if !is_java_bin_link {
                    if let Some(target_rel) = resolve_safe_mojang_link_target(&name, &entry.target) {
                        if let Ok(target_path) = java_runtime_entry_path(content_dir, &target_rel) {
                            safe_links.push((path, target_path));
                        }
                    }
                }
            }
            _ => {
                return Err(coded_error(
                    "java.metadata",
                    "Mojang runtime contains an unsupported entry",
                    None,
                ));
            }
        }
    }
    for dir in dirs {
        fs::create_dir_all(dir)
            .map_err(|e| coded_error("java.write", "could not create Java runtime directory", Some(&e)))?;
    }
    tasks.sort_by(|a, b| a.path.cmp(&b.path));
    reporter.phase("download", "Mojang Java", &tasks);

    let url_check: Arc<dyn Fn(&str) -> Result<(), String> + Send + Sync> =
        Arc::new(|u: &str| validate_java_runtime_url("mojang", u));
    download_group(
        client.clone(),
        tasks,
        6,
        MAX_JAVA_FILE_BYTES,
        cancel_rx.clone(),
        Some(reporter.clone()),
        Some(url_check),
    )
    .await?;

    for exec_path in exec_paths {
        ensure_unix_executable(&exec_path);
    }
    // Materialize intra-bundle links as regular file copies so runtime inspection never permits symlinks.
    for (dest, target) in safe_links {
        if let Ok(meta) = fs::symlink_metadata(&target) {
            if meta.is_file() && !dest.exists() {
                if let Some(parent) = dest.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let _ = fs::copy(&target, &dest);
                let _ = fs::set_permissions(&dest, meta.permissions());
            }
        }
    }

    Ok(manifest.sha1.clone())
}

pub fn extract_java_archive(
    archive_path: &Path,
    content_dir: &Path,
    cancel_rx: Option<&watch::Receiver<bool>>,
) -> Result<(), String> {
    let mut archive = open_bounded_zip(archive_path, MAX_JAVA_RUNTIME_FILES).map_err(|e| {
        coded_error(
            "java.archive",
            "could not open Java runtime archive",
            Some(&e),
        )
    })?;
    if archive.is_empty() || archive.len() > MAX_JAVA_RUNTIME_FILES {
        return Err(coded_error(
            "java.archive",
            "Java runtime archive has an invalid number of files",
            None,
        ));
    }
    let mut total: u64 = 0;
    let mut seen_paths = HashSet::new();

    for i in 0..archive.len() {
        if let Some(rx) = cancel_rx {
            if is_cancelled(rx) {
                return Err(coded_error("install.cancelled", "download was cancelled", None));
            }
        }
        let mut entry = archive.by_index(i).map_err(|e| {
            coded_error("java.archive", "could not read Java runtime archive", Some(&e))
        })?;
        let dest = java_runtime_entry_path(content_dir, entry.name())?;
        let key = dest.to_string_lossy().to_ascii_lowercase();
        if !seen_paths.insert(key) {
            return Err(coded_error(
                "java.archive",
                "Java runtime archive contains duplicate paths",
                None,
            ));
        }
        if !zip_entry_is_supported_file(&entry) {
            return Err(coded_error(
                "java.archive",
                "Java runtime archive contains an unsupported link or special file",
                None,
            ));
        }
        if entry.is_dir() {
            fs::create_dir_all(&dest)
                .map_err(|e| coded_error("java.write", "could not create runtime directory", Some(&e)))?;
            continue;
        }
        let declared_size = entry.size();
        total = total.saturating_add(declared_size);
        if declared_size > MAX_JAVA_FILE_BYTES || total > MAX_JAVA_EXTRACT_BYTES {
            return Err(coded_error(
                "java.archive",
                "Java runtime archive exceeds extraction limits",
                None,
            ));
        }
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                coded_error("java.write", "could not create runtime directory", Some(&e))
            })?;
        }
        let mut out = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dest)
            .map_err(|e| coded_error("java.write", "could not create Java runtime file", Some(&e)))?;
        let written = std::io::copy(&mut (&mut entry).take(declared_size + 1), &mut out)
            .map_err(|e| coded_error("java.archive", "could not extract Java runtime file", Some(&e)))?;
        if written != declared_size {
            return Err(coded_error(
                "java.archive",
                "Java archive entry size does not match metadata",
                None,
            ));
        }
    }
    Ok(())
}

pub fn find_java_runtime_executable(root: &Path) -> Result<PathBuf, String> {
    let mut stack = vec![root.to_path_buf()];
    let mut candidates = Vec::new();
    let mut count = 0usize;

    while let Some(dir) = stack.pop() {
        let entries = fs::read_dir(&dir)
            .map_err(|e| coded_error("java.archive", "could not scan Java runtime", Some(&e)))?;
        for entry_res in entries {
            let entry = entry_res.map_err(|e| {
                coded_error("java.archive", "could not inspect Java runtime entry", Some(&e))
            })?;
            count += 1;
            if count > MAX_JAVA_RUNTIME_FILES {
                return Err(coded_error(
                    "java.archive",
                    "Java runtime contains too many files",
                    None,
                ));
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path)
                .map_err(|e| coded_error("java.archive", "could not inspect file", Some(&e)))?;
            if meta.file_type().is_symlink() {
                return Err(coded_error(
                    "java.path",
                    "Java runtime contains a symbolic link",
                    None,
                ));
            }
            if meta.is_dir() {
                stack.push(path);
            } else if meta.is_file() {
                let exec_name = java_executable_name();
                let is_java = entry.file_name().to_string_lossy().eq_ignore_ascii_case(exec_name);
                let in_bin = dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.eq_ignore_ascii_case("bin"))
                    .unwrap_or(false);
                if is_java && in_bin {
                    candidates.push(path);
                }
            }
        }
    }
    if candidates.len() != 1 {
        return Err(coded_error(
            "java.archive",
            &format!("Java runtime must contain exactly one bin/{}", java_executable_name()),
            None,
        ));
    }
    Ok(candidates.remove(0))
}

struct StagingDirGuard(Option<PathBuf>);
impl Drop for StagingDirGuard {
    fn drop(&mut self) {
        if let Some(p) = self.0.take() {
            let _ = fs::remove_dir_all(p);
        }
    }
}

pub fn validate_java_install_request(
    mut request: JavaRuntimeInstallRequest,
) -> Result<JavaRuntimeInstallRequest, String> {
    request.provider = request.provider.trim().to_ascii_lowercase();
    if !matches!(request.provider.as_str(), "temurin" | "zulu" | "mojang") {
        return Err(coded_error(
            "java.provider",
            "choose Eclipse Temurin, Azul Zulu or Mojang",
            None,
        ));
    }
    if request.required_major == 0 {
        request.required_major = 21;
    }
    if !matches!(request.required_major, 8 | 17 | 21 | 25) {
        return Err(coded_error(
            "java.version",
            "runtime downloads support Java 8, 17, 21 and 25",
            None,
        ));
    }
    if request.provider == "mojang" {
        if mojang_runtime_platform().is_none() {
            return Err(coded_error(
                "java.platform",
                "Mojang does not publish an automatic Java runtime for this platform and architecture; select an installed Java executable",
                None,
            ));
        }
    } else if platform_id() != "windows" || architecture_id() != "amd64" {
        return Err(coded_error(
            "java.platform",
            "Eclipse Temurin and Azul Zulu automatic ZIP downloads currently support Windows x64; use Mojang or select an installed Java executable",
            None,
        ));
    }
    Ok(request)
}

pub struct JavaInstallServices {
    pub temurin_api: String,
    pub zulu_api: String,
    pub mojang_index: String,
}

impl Default for JavaInstallServices {
    fn default() -> Self {
        Self {
            temurin_api: "https://api.adoptium.net/v3/assets/latest".into(),
            zulu_api: "https://api.azul.com/metadata/v1/zulu/packages".into(),
            mojang_index: "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json".into(),
        }
    }
}

pub async fn install_java_runtime_with_services(
    app: Option<AppHandle>,
    jobs: &InstallJobs,
    request: JavaRuntimeInstallRequest,
    services: JavaInstallServices,
) -> Result<JavaRuntimeInstallResult, String> {
    let request = validate_java_install_request(request)?;
    let root = managed_java_runtimes_directory()?;
    let cancel_rx = jobs.register(
        JAVA_RUNTIME_INSTALL_JOB,
        "java.busy",
        "a Java runtime is already downloading",
    )?;
    struct JobFinish<'a>(&'a InstallJobs);
    impl<'a> Drop for JobFinish<'a> {
        fn drop(&mut self) {
            self.0.finish(JAVA_RUNTIME_INSTALL_JOB);
        }
    }
    let _job_guard = JobFinish(jobs);

    let reporter = Arc::new(ProgressReporter::new(
        app,
        "java:download",
        JAVA_RUNTIME_INSTALL_JOB,
    ));
    reporter.phase("metadata", &request.provider, &[]);

    let res = run_java_install_inner(&request, &root, &cancel_rx, &reporter, &services).await;
    match &res {
        Ok(result) => reporter.phase("complete", &result.path, &[]),
        Err(err) => reporter.fail(err, is_cancelled(&cancel_rx)),
    }
    res
}

async fn run_java_install_inner(
    request: &JavaRuntimeInstallRequest,
    root: &Path,
    cancel_rx: &watch::Receiver<bool>,
    reporter: &Arc<ProgressReporter>,
    services: &JavaInstallServices,
) -> Result<JavaRuntimeInstallResult, String> {
    fs::create_dir_all(root).map_err(|e| {
        coded_error(
            "java.write",
            "could not create the Java runtimes directory",
            Some(&e),
        )
    })?;
    let root_meta = fs::symlink_metadata(root).map_err(|e| {
        coded_error(
            "java.path",
            "Java runtimes directory must be a regular directory",
            Some(&e),
        )
    })?;
    if !root_meta.is_dir() || root_meta.file_type().is_symlink() {
        return Err(coded_error(
            "java.path",
            "Java runtimes directory must be a regular directory",
            None,
        ));
    }

    let seq = JAVA_STAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let staging = root.join(format!(".java-install-{}-{seq}", std::process::id()));
    fs::create_dir(&staging).map_err(|e| {
        coded_error(
            "java.write",
            "could not create Java installation staging directory",
            Some(&e),
        )
    })?;
    let _staging_guard = StagingDirGuard(Some(staging.clone()));
    let content = staging.join("runtime");
    fs::create_dir(&content).map_err(|e| {
        coded_error(
            "java.write",
            "could not create Java installation content directory",
            Some(&e),
        )
    })?;

    let client = build_java_http_client(&request.provider);
    let identity = if request.provider == "mojang" {
        install_mojang_java(
            &client,
            &services.mojang_index,
            request.required_major,
            &content,
            &staging,
            cancel_rx,
            reporter,
        )
        .await?
    } else {
        let artifact = if request.provider == "temurin" {
            resolve_temurin(&client, &services.temurin_api, request.required_major).await?
        } else {
            resolve_zulu(&client, &services.zulu_api, request.required_major).await?
        };
        let archive = staging.join("runtime.zip");
        let spec = DownloadSpec {
            url: artifact.url.clone(),
            sha1: String::new(),
            md5: String::new(),
            size: artifact.size,
            path: String::new(),
            id: String::new(),
        };
        let tasks = vec![DownloadTask::new(spec.clone(), archive.clone())];
        reporter.phase("download", &artifact.name, &tasks);
        let prov = request.provider.clone();
        let validator = move |u: &str| validate_java_runtime_url(&prov, u);
        download_verified_file(
            &client,
            &spec,
            &artifact.sha256,
            &archive,
            MAX_JAVA_ARCHIVE_BYTES,
            cancel_rx,
            Some((reporter.as_ref(), &artifact.name)),
            Some(&validator),
        )
        .await?;
        reporter.finished(&artifact.name);
        reporter.phase("extract", &artifact.name, &[]);
        let archive_clone = archive.clone();
        let content_clone = content.clone();
        let rx_clone = cancel_rx.clone();
        tokio::task::spawn_blocking(move || {
            extract_java_archive(&archive_clone, &content_clone, Some(&rx_clone))
        })
        .await
        .map_err(|e| coded_error("java.archive", "extract worker failed", Some(&e)))??;
        artifact.sha256
    };

    if is_cancelled(cancel_rx) {
        return Err(coded_error("install.cancelled", "download was cancelled", None));
    }

    reporter.phase("verify", java_executable_name(), &[]);
    let executable = find_java_runtime_executable(&content)?;
    ensure_unix_executable(&executable);
    let major = detect_java_major(&executable).await.map_err(|e| {
        coded_error(
            "java.integrity",
            "downloaded Java does not match the required version",
            Some(&e),
        )
    })?;
    if major != request.required_major {
        return Err(coded_error(
            "java.integrity",
            "downloaded Java does not match the required version",
            None,
        ));
    }
    if is_cancelled(cancel_rx) {
        return Err(coded_error("install.cancelled", "download was cancelled", None));
    }

    let relative_exec = executable
        .strip_prefix(&content)
        .map_err(|e| coded_error("java.path", "invalid Java executable path", Some(&e)))?
        .to_path_buf();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let prefix: String = identity.chars().take(12).collect();
    let dir_name = format!("{}-{major}-{prefix}-{nanos}", request.provider);
    let final_dir = contained_path(root, &dir_name)?;
    fs::rename(&content, &final_dir).map_err(|e| {
        coded_error(
            "java.write",
            "could not finish Java runtime installation",
            Some(&e),
        )
    })?;
    Ok(JavaRuntimeInstallResult {
        path: final_dir.join(relative_exec).to_string_lossy().into_owned(),
        major,
        provider: request.provider.clone(),
    })
}

#[tauri::command(rename_all = "camelCase")]
pub async fn install_java_runtime(
    app: AppHandle,
    jobs: tauri::State<'_, Arc<InstallJobs>>,
    request: JavaRuntimeInstallRequest,
) -> Result<JavaRuntimeInstallResult, String> {
    install_java_runtime_with_services(
        Some(app),
        &jobs,
        request,
        JavaInstallServices::default(),
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
pub fn cancel_java_runtime_install(jobs: tauri::State<'_, Arc<InstallJobs>>) -> Result<(), String> {
    jobs.cancel(JAVA_RUNTIME_INSTALL_JOB);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    #[test]
    fn parses_legacy_and_modern_java_versions() {
        assert_eq!(parse_java_major(r#"java version "1.8.0_402""#).unwrap(), 8);
        assert_eq!(parse_java_major(r#"openjdk version "17.0.11" 2024-04-16"#).unwrap(), 17);
        assert_eq!(parse_java_major(r#"openjdk version "21.0.5""#).unwrap(), 21);
        assert_eq!(parse_java_major(r#"openjdk 25"#).unwrap(), 25);
        assert!(parse_java_major("no version here").is_err());
    }

    #[test]
    fn extract_java_archive_rejects_reserved_windows_names() {
        let tmp = std::env::temp_dir().join(format!("schema-jzip-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let archive_path = tmp.join("bad.zip");
        {
            let file = File::create(&archive_path).unwrap();
            let mut zw = ZipWriter::new(file);
            zw.start_file("jre/COM1/bad.dll", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(b"x").unwrap();
            zw.finish().unwrap();
        }
        let dest = tmp.join("out");
        fs::create_dir_all(&dest).unwrap();
        let err = extract_java_archive(&archive_path, &dest, None).unwrap_err();
        assert!(err.starts_with("[java.path]"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn status_cache_invalidates_when_file_changes() {
        let tmp = std::env::temp_dir().join(format!("schema-jcache-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let exe = tmp.join("java.exe");
        fs::write(&exe, b"binary-v1").unwrap();

        let cache = JavaStatusCache::default();
        let key = JavaStatusCacheKey {
            configured: exe.to_string_lossy().into_owned(),
            loader: String::new(),
            required: 21,
            sources: String::new(),
        };
        let status = JavaRuntimeStatus {
            available: true,
            path: exe.to_string_lossy().into_owned(),
            major: 21,
            required_major: 21,
        };
        let now = Instant::now();
        cache.remember(key.clone(), &status, now);
        assert!(cache.lookup(&key, now + Duration::from_secs(5)).is_some());

        // Replace binary content with different size -> cache must invalidate immediately
        fs::write(&exe, b"binary-v2-updated").unwrap();
        assert!(cache.lookup(&key, now + Duration::from_secs(6)).is_none());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn mojang_runtime_platform_maps_all_desktop_targets() {
        assert_eq!(
            mojang_runtime_platform_for("windows", "amd64"),
            Some(("windows-x64", "Windows x64"))
        );
        assert_eq!(
            mojang_runtime_platform_for("windows", "arm64"),
            Some(("windows-arm64", "Windows ARM64"))
        );
        assert_eq!(
            mojang_runtime_platform_for("linux", "amd64"),
            Some(("linux", "Linux x64"))
        );
        assert_eq!(
            mojang_runtime_platform_for("linux", "386"),
            Some(("linux-i386", "Linux x86"))
        );
        assert_eq!(
            mojang_runtime_platform_for("darwin", "amd64"),
            Some(("mac-os", "macOS Intel"))
        );
        assert_eq!(
            mojang_runtime_platform_for("darwin", "arm64"),
            Some(("mac-os-arm64", "macOS Apple Silicon"))
        );
        assert_eq!(mojang_runtime_platform_for("linux", "arm64"), None);
    }

    #[test]
    fn resolves_only_contained_relative_mojang_links() {
        assert_eq!(
            resolve_safe_mojang_link_target(
                "jre.bundle/Contents/MacOS/libjli.dylib",
                "../Home/lib/libjli.dylib"
            )
            .as_deref(),
            Some("jre.bundle/Contents/Home/lib/libjli.dylib")
        );
        assert_eq!(
            resolve_safe_mojang_link_target("lib/cacerts", "/etc/ssl/certs/java/cacerts"),
            None
        );
        assert_eq!(
            resolve_safe_mojang_link_target("lib/escape", "../../../etc/passwd"),
            None
        );
    }

    #[test]
    fn find_java_runtime_executable_matches_host_binary() {
        let tmp = std::env::temp_dir().join(format!("schema-jexec-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let bin = tmp.join("jdk").join("bin");
        fs::create_dir_all(&bin).unwrap();
        let exe = bin.join(java_executable_name());
        fs::write(&exe, b"stub").unwrap();
        assert_eq!(find_java_runtime_executable(&tmp).unwrap(), exe);
        let _ = fs::remove_dir_all(&tmp);
    }
}
