use crate::network::{build_restricted_http_client, read_limited_body};
use semver::Version;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    io::{Cursor, Read},
    path::PathBuf,
    time::Duration,
};

const MAX_ZIP: usize = 64 * 1024 * 1024;
const MAX_EXE: u64 = 128 * 1024 * 1024;

fn repository() -> Result<String, String> {
    let repo = option_env!("SCHEMA_UPDATE_REPOSITORY")
        .map(str::to_owned)
        .or_else(|| std::env::var("SCHEMA_UPDATE_REPOSITORY").ok())
        .unwrap_or_default();
    let (owner, name) = repo.split_once('/').ok_or("updateUnconfigured")?;
    if ![owner, name].iter().all(|s| {
        !s.is_empty()
            && s.len() <= 100
            && !matches!(*s, "." | "..")
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    }) {
        return Err("updateUnconfigured".into());
    }
    Ok(repo)
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    id: u64,
    name: String,
    digest: Option<String>,
    size: usize,
}

fn select(release: Release, current: &Version) -> Result<Option<(Version, Asset)>, String> {
    if release.draft || release.prerelease {
        return Ok(None);
    }
    let version = Version::parse(release.tag_name.trim_start_matches('v'))
        .map_err(|_| "updatePackageError")?;
    if !version.pre.is_empty() || !version.cmp_precedence(current).is_gt() {
        return Ok(None);
    }
    let name = format!("Schema-Launcher-v{version}-windows-x64.zip");
    let asset = release
        .assets
        .into_iter()
        .find(|a| {
            a.name == name
                && a.id != 0
                && (1..=MAX_ZIP).contains(&a.size)
                && a.digest
                    .as_deref()
                    .and_then(|d| d.strip_prefix("sha256:"))
                    .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        })
        .ok_or("updatePackageError")?;
    Ok(Some((version, asset)))
}

fn client() -> reqwest::Client {
    build_restricted_http_client(Duration::from_secs(120), |url, hops| {
        if hops <= 5
            && url.scheme() == "https"
            && matches!(
                url.host_str(),
                Some(
                    "api.github.com"
                        | "github.com"
                        | "release-assets.githubusercontent.com"
                        | "objects.githubusercontent.com"
                )
            )
        {
            Ok(())
        } else {
            Err("updateNetworkError".into())
        }
    })
}

async fn latest(client: &reqwest::Client, repo: &str) -> Result<Option<(Version, Asset)>, String> {
    let response = client
        .get(format!(
            "https://api.github.com/repos/{repo}/releases/latest"
        ))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| "updateNetworkError")?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err("updateNoRelease".into());
    }
    let bytes = read_limited_body(
        response
            .error_for_status()
            .map_err(|_| "updateNetworkError")?,
        1024 * 1024,
    )
    .await
    .map_err(|_| "updateNetworkError")?;
    select(
        serde_json::from_slice(&bytes).map_err(|_| "updatePackageError")?,
        &Version::parse(env!("CARGO_PKG_VERSION")).unwrap(),
    )
}

fn unpack(bytes: &[u8], asset: &Asset) -> Result<Vec<u8>, String> {
    let sha = format!("sha256:{:x}", Sha256::digest(bytes));
    if asset.size != bytes.len()
        || !asset
            .digest
            .as_ref()
            .is_some_and(|s| s.eq_ignore_ascii_case(&sha))
    {
        return Err("updatePackageError".into());
    }
    let mut reader = Cursor::new(bytes);
    crate::zip_safety::preflight_zip_index(&mut reader, bytes.len() as u64, 8, 65536)
        .map_err(|_| "updatePackageError")?;
    let mut archive = zip::ZipArchive::new(reader).map_err(|_| "updatePackageError")?;
    let entry = archive
        .by_name("Schema Launcher.exe")
        .map_err(|_| "updatePackageError")?;
    let size = entry.size();
    if !(2..=MAX_EXE).contains(&size) || !entry.is_file() {
        return Err("updatePackageError".into());
    }
    let mut exe = Vec::new();
    entry
        .take(size + 1)
        .read_to_end(&mut exe)
        .map_err(|_| "updatePackageError")?;
    if exe.len() as u64 != size || !exe.starts_with(b"MZ") {
        return Err("updatePackageError".into());
    }
    Ok(exe)
}

#[cfg(windows)]
fn portable_path() -> Result<PathBuf, String> {
    use std::os::windows::fs::MetadataExt;
    let path = PathBuf::from(std::env::var_os("SCHEMA_PORTABLE_EXE").ok_or("updatePortableError")?);
    let stamp = std::env::var("SCHEMA_PORTABLE_TIME")
        .ok()
        .and_then(|s| s.parse::<u64>().ok());
    let meta = std::fs::symlink_metadata(&path).map_err(|_| "updatePortableError")?;
    if !path.is_absolute()
        || !meta.is_file()
        || meta.file_attributes() & 0x400 != 0
        || Some(meta.last_write_time()) != stamp
    {
        return Err("updatePortableError".into());
    }
    Ok(path)
}
#[cfg(not(windows))]
fn portable_path() -> Result<PathBuf, String> {
    Err("updatePortableError".into())
}

#[tauri::command]
pub async fn check_launcher_update(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("updateUnavailable".into());
    }
    Ok(latest(&client(), &repository()?)
        .await?
        .map(|(v, _)| v.to_string()))
}

#[tauri::command]
pub async fn install_launcher_update(
    window: tauri::WebviewWindow,
    version: String,
) -> Result<(), String> {
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    if window.label() != "main" {
        return Err("updateUnavailable".into());
    }
    let _guard = LOCK.lock().await;
    portable_path()?;
    let repo = repository()?;
    let client = client();
    let (latest, asset) = latest(&client, &repo)
        .await?
        .ok_or("updateReleaseChanged")?;
    if latest.to_string() != version {
        return Err("updateReleaseChanged".into());
    }
    let response = client
        .get(format!(
            "https://api.github.com/repos/{repo}/releases/assets/{}",
            asset.id
        ))
        .header("Accept", "application/octet-stream")
        .send()
        .await
        .map_err(|_| "updateNetworkError")?
        .error_for_status()
        .map_err(|_| "updateNetworkError")?;
    let bytes = read_limited_body(response, asset.size)
        .await
        .map_err(|_| "updatePackageError")?;
    tokio::task::spawn_blocking(move || {
        let exe = unpack(&bytes, &asset)?;
        crate::paths::atomic_write_bytes(&portable_path()?, &exe, false)
            .map_err(|_| "updatePortableError".to_owned())
    })
    .await
    .map_err(|_| "updatePackageError")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_newer_stable_version_and_matching_hashed_package() {
        let release = |tag: &str, digest: Option<String>| Release {
            tag_name: tag.into(),
            draft: false,
            prerelease: false,
            assets: vec![Asset {
                id: 1,
                name: "Schema-Launcher-v1.10.0-windows-x64.zip".into(),
                size: 123,
                digest,
            }],
        };
        let current = Version::parse("1.9.0").unwrap();
        assert!(select(release("v1.9.0", None), &current).unwrap().is_none());
        assert!(select(release("v2.0.0-beta.1", None), &current)
            .unwrap()
            .is_none());
        assert!(select(release("v1.10.0", None), &current).is_err());
        assert!(select(
            release("v1.10.0", Some(format!("sha256:{}", "a".repeat(64)))),
            &current
        )
        .unwrap()
        .is_some());
    }
    #[test]
    fn verifies_zip_before_returning_the_exact_portable_executable() {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file(
            "Schema Launcher.exe",
            zip::write::SimpleFileOptions::default(),
        )
        .unwrap();
        zip.write_all(b"MZfixture").unwrap();
        let mut bytes = zip.finish().unwrap().into_inner();
        let asset = Asset {
            id: 1,
            name: String::new(),
            size: bytes.len(),
            digest: Some(format!("sha256:{:x}", Sha256::digest(&bytes))),
        };
        assert_eq!(unpack(&bytes, &asset).unwrap(), b"MZfixture");
        bytes[0] ^= 1;
        assert!(unpack(&bytes, &asset).is_err());
    }
}
