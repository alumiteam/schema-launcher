use crate::catalog::{
    curseforge_files_by_fingerprint, get_project_versions, load_catalog_registry,
    modrinth_projects_by_hash, normalize_catalog_loader, save_catalog_registry, CatalogModRecord,
    CatalogProjectVersion, CatalogRegistry,
};
use crate::console::ConsoleManager;
use crate::downloads::{DownloadSpec, DownloadTask, InstallJobs};
use crate::error::coded_error;
use crate::instance_content::{resolve_content_directory, valid_instance_content_name};
use crate::java::InstalledInstance;
use crate::minecraft::{
    get_loader_versions, install_instance_with_downloads, CatalogLock, InstallRequest,
};
use crate::mod_conflicts::compute_sha512;
use crate::network::{valid_download_url, verify_file};
use crate::paths::{contained_path, installation_root, safe_name, TempDirGuard};
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct TransferState(Mutex<VecDeque<TransferPlan>>);

struct TransferPlan {
    token: String,
    request: InstallRequest,
    rows: Vec<TransferRow>,
}

#[derive(Clone)]
struct TransferRow {
    file: String,
    disabled: bool,
    status: &'static str,
    reason: String,
    target: Option<(CatalogProjectVersion, CatalogModRecord)>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferReport {
    token: String,
    mods: Vec<TransferMod>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferMod {
    file: String,
    disabled: bool,
    status: &'static str,
    reason: String,
    version: Option<String>,
    target_file: Option<String>,
}

impl From<&TransferRow> for TransferMod {
    fn from(row: &TransferRow) -> Self {
        Self {
            file: row.file.clone(),
            disabled: row.disabled,
            status: row.status,
            reason: row.reason.clone(),
            version: row
                .target
                .as_ref()
                .map(|(version, _)| version.version_number.clone()),
            target_file: row
                .target
                .as_ref()
                .map(|(_, record)| record.file.name.clone()),
        }
    }
}

fn jar_name(name: &str) -> bool {
    valid_instance_content_name(name)
        && name.to_ascii_lowercase().ends_with(".jar")
        && !name.chars().any(char::is_control)
}

fn valid_sha1(hash: &str) -> bool {
    hash.len() == 40 && hash.bytes().all(|c| c.is_ascii_hexdigit())
}

fn channel_rank(channel: &str) -> u8 {
    match channel {
        "release" => 3,
        "beta" => 2,
        "alpha" => 1,
        _ => 0,
    }
}

fn pick_version(
    versions: Vec<CatalogProjectVersion>,
    project: &str,
    request: &InstallRequest,
) -> Result<(CatalogProjectVersion, CatalogModRecord), &'static str> {
    let loader = normalize_catalog_loader(&request.loader);
    let mut matched = false;
    let candidate = versions
        .into_iter()
        .filter_map(|version| {
            if version.project_id != project
                || version.id.is_empty()
                || !version.game_versions.contains(&request.version)
                || loader.is_empty()
                || !version
                    .loaders
                    .iter()
                    .any(|tag| normalize_catalog_loader(tag) == loader)
            {
                return None;
            }
            matched = true;
            let file = version
                .files
                .iter()
                .find(|file| file.primary)
                .or_else(|| version.files.first())?;
            if !jar_name(&file.name)
                || file.size <= 0
                || !valid_sha1(&file.sha1)
                || !valid_download_url(&file.url).is_ok_and(|url| url.scheme() == "https")
            {
                return None;
            }
            let record = CatalogModRecord {
                source: version.source.clone(),
                project_id: version.project_id.clone(),
                version_id: version.id.clone(),
                file: file.clone(),
                game_versions: version.game_versions.clone(),
                loaders: version.loaders.clone(),
                dependencies: version.dependencies.clone(),
            };
            Some((version, record))
        })
        .max_by(|(a, _), (b, _)| {
            channel_rank(&a.release_channel)
                .cmp(&channel_rank(&b.release_channel))
                .then_with(|| a.published.cmp(&b.published))
        });
    candidate.ok_or(if matched { "noDownload" } else { "noVersion" })
}

fn skip(row: &mut TransferRow, status: &'static str, reason: String) {
    row.status = status;
    row.reason = reason;
    row.target = None;
}

fn resolve_conflicts(rows: &mut [TransferRow]) {
    let mut files = HashSet::new();
    let mut projects = HashSet::new();
    // Favor an enabled copy if both the enabled and disabled JAR were present.
    rows.sort_by_key(|row| row.disabled);
    for row in rows.iter_mut() {
        let Some((_, record)) = &row.target else {
            continue;
        };
        let filename = record.file.name.to_lowercase();
        let project = (record.source.clone(), record.project_id.clone());
        if files.contains(&filename) || projects.contains(&project) {
            skip(row, "duplicate", String::new());
        } else {
            files.insert(filename);
            projects.insert(project);
        }
    }
    loop {
        let enabled: HashSet<_> = rows
            .iter()
            .filter(|row| !row.disabled)
            .filter_map(|row| row.target.as_ref())
            .map(|(_, record)| {
                (
                    record.source.clone(),
                    record.project_id.clone(),
                    record.version_id.clone(),
                )
            })
            .collect();
        let mut removed = false;
        for row in rows.iter_mut().filter(|row| !row.disabled) {
            let Some((_, record)) = &row.target else {
                continue;
            };
            let issue = record.dependencies.iter().find_map(|dep| {
                let present = enabled.iter().any(|(source, project, version)| {
                    *source == record.source
                        && (dep.project_id.is_empty() || *project == dep.project_id)
                        && (dep.version_id.is_empty() || *version == dep.version_id)
                        && !(dep.project_id.is_empty() && dep.version_id.is_empty())
                });
                let status = match (dep.kind.as_str(), present) {
                    ("required", false) => "dependency",
                    ("incompatible", true) => "incompatible",
                    _ => return None,
                };
                Some((
                    status,
                    if dep.project_id.is_empty() {
                        dep.version_id.clone()
                    } else {
                        dep.project_id.clone()
                    },
                ))
            });
            if let Some((status, reason)) = issue {
                skip(row, status, reason);
                removed = true;
            }
        }
        if !removed {
            break;
        }
    }
    rows.sort_by(|a, b| a.file.to_lowercase().cmp(&b.file.to_lowercase()));
}

#[tauri::command(rename_all = "camelCase")]
pub async fn preview_modpack_transfer(
    state: tauri::State<'_, TransferState>,
    catalog: tauri::State<'_, Arc<CatalogLock>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    jobs: tauri::State<'_, Arc<InstallJobs>>,
    source_id: String,
    mut request: InstallRequest,
) -> Result<TransferReport, String> {
    if source_id == request.instance_id
        || !safe_name(&request.instance_id)
        || !safe_name(&request.version)
        || !matches!(
            request.loader.as_str(),
            "Vanilla" | "Fabric" | "Forge" | "NeoForge" | "Quilt" | "LiteLoader"
        )
    {
        return Err("Invalid migration target".into());
    }
    let loader = async {
        if request.loader == "Vanilla" || !request.loader_version.is_empty() {
            return Ok(request.loader_version.clone());
        }
        let builds = get_loader_versions(request.version.clone(), request.loader.clone()).await?;
        builds
            .iter()
            .find(|build| build.stable)
            .or_else(|| builds.first())
            .map(|build| build.version.clone())
            .ok_or_else(|| {
                coded_error(
                    "transfer.noLoader",
                    "no loader builds for this Minecraft version",
                    None,
                )
            })
    };
    let (rows, loader_version) = tokio::try_join!(
        collect_transfer_rows(&console, &catalog, &jobs, source_id, &request),
        loader,
    )?;
    request.loader_version = loader_version;
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    let token = hex::encode(random);
    let report = TransferReport {
        token: token.clone(),
        mods: rows.iter().map(TransferMod::from).collect(),
    };
    let mut plans = state.0.lock().map_err(|error| error.to_string())?;
    if plans.len() == 8 {
        plans.pop_front();
    }
    plans.push_back(TransferPlan {
        token,
        request,
        rows,
    });
    Ok(report)
}

async fn collect_transfer_rows(
    console: &ConsoleManager,
    catalog: &CatalogLock,
    jobs: &InstallJobs,
    source_id: String,
    request: &InstallRequest,
) -> Result<Vec<TransferRow>, String> {
    let files = {
        let _lock = catalog.0.lock().await;
        let (source, mods) =
            resolve_content_directory(&source_id, &request.game_directory, "mods")?;
        if console.instance_directory_running(&source) || jobs.is_busy(&source_id) {
            return Err("Stop the source instance and wait for its downloads to finish".into());
        }
        let identify = request.loader != "Vanilla";
        tauri::async_runtime::spawn_blocking(move || {
            let registry = if identify {
                load_catalog_registry(&source)?
            } else {
                CatalogRegistry::default()
            };
            scan_mods(&mods, registry, identify)
        })
        .await
        .map_err(|error| error.to_string())??
    };
    let mut hashes: Vec<_> = files
        .iter()
        .filter_map(|(_, identity, hash, _)| {
            if identity.is_none() {
                hash.clone()
            } else {
                None
            }
        })
        .collect();
    hashes.sort_unstable();
    hashes.dedup();
    let mut identified = HashMap::new();
    let mut lookup_failed = HashSet::new();
    if request.loader != "Vanilla" {
        for batch in hashes.chunks(64) {
            match modrinth_projects_by_hash(batch).await {
                Ok(results) => identified.extend(results),
                Err(_) => lookup_failed.extend(batch.iter().cloned()),
            }
        }
    }

    let mut curseforge = HashMap::new();
    let mut curseforge_failed = HashSet::new();
    if request.loader != "Vanilla" && crate::catalog::curseforge_base().is_ok() {
        let paths: Vec<_> = files
            .iter()
            .filter_map(|(_, identity, hash, path)| {
                let hash = hash.as_ref()?;
                (identity.is_none() && !identified.contains_key(hash))
                    .then(|| (hash.clone(), path.clone()))
            })
            .collect();
        let (matches, failed) = identify_curseforge(paths).await?;
        curseforge = matches;
        curseforge_failed = failed;
    }
    let mut pending = VecDeque::new();
    let mut rows = Vec::with_capacity(files.len());
    for (mut row, identity, hash, _) in files {
        let project = identity
            .or_else(|| {
                identified
                    .get(hash.as_deref()?)
                    .map(|id| ("modrinth".into(), id.clone()))
            })
            .or_else(|| {
                curseforge
                    .get(hash.as_deref()?)
                    .map(|id| ("curseforge".into(), id.clone()))
            });
        if request.loader == "Vanilla" && row.status == "unidentified" {
            row.status = "noVersion";
        } else if let Some(project) = project {
            pending.push_back((row, project));
            continue;
        } else if hash
            .as_ref()
            .is_some_and(|hash| lookup_failed.contains(hash) || curseforge_failed.contains(hash))
        {
            row.status = "lookupError";
        }
        rows.push(row);
    }
    // Resolve distinct projects with bounded concurrency to avoid spiking memory and API usage.
    let mut candidates = HashMap::new();
    let mut tasks = tokio::task::JoinSet::new();
    let mut projects: VecDeque<_> = pending
        .iter()
        .map(|(_, key)| key.clone())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    while !projects.is_empty() || !tasks.is_empty() {
        while tasks.len() < 6 {
            let Some((source, project)) = projects.pop_front() else {
                break;
            };
            let target = request.clone();
            tasks.spawn(async move {
                let result = match get_project_versions(
                    source.clone(),
                    project.clone(),
                    target.version.clone(),
                    target.loader.clone(),
                )
                .await
                {
                    Ok(versions) => pick_version(versions, &project, &target),
                    Err(_) => Err("lookupError"),
                };
                ((source, project), result)
            });
        }
        if let Some(result) = tasks.join_next().await {
            let (key, candidate) = result.map_err(|error| error.to_string())?;
            candidates.insert(key, candidate);
        }
    }
    for (mut row, key) in pending {
        match candidates.get(&key) {
            Some(Ok(target)) => {
                row.status = match target.0.release_channel.as_str() {
                    "release" => "ready",
                    "beta" => "beta",
                    "alpha" => "alpha",
                    _ => "unknownChannel",
                };
                row.target = Some(target.clone());
            }
            Some(Err(status)) => row.status = status,
            None => row.status = "lookupError",
        }
        rows.push(row);
    }
    resolve_conflicts(&mut rows);
    Ok(rows)
}

type ScannedMod = (
    TransferRow,
    Option<(String, String)>,
    Option<String>,
    PathBuf,
);

fn scan_mods(
    mods: &Path,
    registry: CatalogRegistry,
    identify: bool,
) -> Result<Vec<ScannedMod>, String> {
    let entries = match fs::read_dir(mods) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let mut result = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let disabled = name.ends_with(".disabled");
        let base = name.strip_suffix(".disabled").unwrap_or(&name);
        if !base.to_ascii_lowercase().ends_with(".jar") {
            continue;
        }
        if result.len() == 2000 {
            return Err("This transfer supports up to 2000 mod files".into());
        }
        let mut row = TransferRow {
            file: name.clone(),
            disabled,
            status: "unidentified",
            reason: String::new(),
            target: None,
        };
        let meta = fs::symlink_metadata(entry.path()).map_err(|error| error.to_string())?;
        if !jar_name(base)
            || !meta.is_file()
            || meta.len() > crate::downloads::MAX_GENERIC_DOWNLOAD_BYTES
        {
            row.status = "unreadable";
            result.push((row, None, None, entry.path()));
            continue;
        }
        if !identify {
            result.push((row, None, None, entry.path()));
            continue;
        }
        let identity = registry
            .mods
            .iter()
            .find(|item| {
                item.file.name == base
                    && matches!(item.source.as_str(), "modrinth" | "curseforge")
                    && valid_sha1(&item.file.sha1)
                    && item.file.size > 0
                    && verify_file(&entry.path(), item.file.size, &item.file.sha1, "")
            })
            .map(|item| (item.source.clone(), item.project_id.clone()));
        let hash = if identity.is_none() {
            match compute_sha512(&entry.path()) {
                Ok(hash) => Some(hash),
                Err(_) => {
                    row.status = "unreadable";
                    None
                }
            }
        } else {
            None
        };
        result.push((row, identity, hash, entry.path()));
    }
    Ok(result)
}

fn curseforge_fingerprint(path: &Path) -> std::io::Result<u32> {
    const MIX: u32 = 0x5bd1e995;
    let mut file = fs::File::open(path)?;
    let mut buffer = [0; 32 * 1024];
    let meaningful = |byte: &u8| !matches!(*byte, 9 | 10 | 13 | 32);
    let mut len = 0u32;
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        len += buffer[..count]
            .iter()
            .filter(|byte| meaningful(byte))
            .count() as u32;
    }
    file.rewind()?;
    let mut hash = 1 ^ len;
    let mut word = 0u32;
    let mut shift = 0;
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        for &byte in buffer[..count].iter().filter(|byte| meaningful(byte)) {
            word |= u32::from(byte) << shift;
            shift += 8;
            if shift == 32 {
                word = word.wrapping_mul(MIX);
                word ^= word >> 24;
                hash = hash.wrapping_mul(MIX) ^ word.wrapping_mul(MIX);
                word = 0;
                shift = 0;
            }
        }
    }
    if shift != 0 {
        hash = (hash ^ word).wrapping_mul(MIX);
    }
    hash ^= hash >> 13;
    hash = hash.wrapping_mul(MIX);
    Ok(hash ^ (hash >> 15))
}

async fn identify_curseforge(
    paths: Vec<(String, PathBuf)>,
) -> Result<(HashMap<String, String>, HashSet<String>), String> {
    let paths = tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .filter_map(|(hash, path)| Some((curseforge_fingerprint(&path).ok()?, hash, path)))
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|error| error.to_string())?;
    let mut matches = HashMap::new();
    let mut failed = HashSet::new();
    for batch in paths.chunks(64) {
        let ids: Vec<_> = batch
            .iter()
            .map(|(fingerprint, _, _)| *fingerprint)
            .collect();
        match curseforge_files_by_fingerprint(&ids).await {
            Ok(files) => {
                for (fingerprint, hash, path) in batch {
                    if let Some((_, project, _, _)) = files.iter().find(|(id, _, sha1, size)| {
                        id == fingerprint
                            && valid_sha1(sha1)
                            && *size > 0
                            && verify_file(path, *size, sha1, "")
                    }) {
                        matches.insert(hash.clone(), project.clone());
                    }
                }
            }
            Err(_) => failed.extend(batch.iter().map(|(_, hash, _)| hash.clone())),
        }
    }
    Ok((matches, failed))
}

#[tauri::command]
pub async fn apply_modpack_transfer(
    app: tauri::AppHandle,
    state: tauri::State<'_, TransferState>,
    catalog: tauri::State<'_, Arc<CatalogLock>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    jobs: tauri::State<'_, Arc<InstallJobs>>,
    token: String,
) -> Result<InstalledInstance, String> {
    let (request, mods) = {
        let plan = state.0.lock().map_err(|error| error.to_string())?;
        let plan = plan
            .iter()
            .find(|plan| plan.token == token)
            .ok_or("This preview has expired. Check the target version again.")?;
        (
            plan.request.clone(),
            plan.rows
                .iter()
                .filter_map(|row| {
                    row.target
                        .as_ref()
                        .map(|(_, record)| (record.clone(), row.disabled))
                })
                .collect::<Vec<_>>(),
        )
    };
    let root = installation_root(&request.game_directory)?;
    let instances = contained_path(&root, "instances")?;
    let dest = contained_path(&instances, &request.instance_id)?;
    fs::create_dir_all(&instances).map_err(|error| error.to_string())?;
    // Claim a brand-new directory atomically before any writes. The guard only owns that directory.
    fs::create_dir(&dest)
        .map_err(|error| format!("Could not create a new instance directory: {error}"))?;
    let mut cleanup = TempDirGuard::new(dest.clone());

    let mut tasks = Vec::new();
    if !mods.is_empty() {
        let mods_dir = contained_path(&dest, "mods")?;
        fs::create_dir(&mods_dir).map_err(|error| error.to_string())?;
        tasks = mods
            .iter()
            .map(|(record, disabled)| {
                let name = if *disabled {
                    format!("{}.disabled", record.file.name)
                } else {
                    record.file.name.clone()
                };
                Ok(DownloadTask::new(
                    DownloadSpec {
                        url: record.file.url.clone(),
                        sha1: record.file.sha1.clone(),
                        size: record.file.size,
                        ..Default::default()
                    },
                    contained_path(&mods_dir, &name)?,
                ))
            })
            .collect::<Result<Vec<_>, String>>()?;
        save_catalog_registry(
            &dest,
            &CatalogRegistry {
                mods: mods.into_iter().map(|(record, _)| record).collect(),
            },
        )?;
    }
    let result =
        install_instance_with_downloads(Some(app), &jobs, &catalog, &console, request, tasks)
            .await?;
    cleanup.path = None;
    if let Ok(mut plans) = state.0.lock() {
        plans.retain(|plan| plan.token != token);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{CatalogDependency, CatalogProjectFile};

    fn version(id: &str, channel: &str, loader: &str) -> CatalogProjectVersion {
        CatalogProjectVersion {
            id: id.into(),
            project_id: "project".into(),
            source: "modrinth".into(),
            game_versions: vec!["1.21.1".into()],
            loaders: vec![loader.into()],
            release_channel: channel.into(),
            files: vec![CatalogProjectFile {
                primary: true,
                name: format!("{id}.jar"),
                url: "https://cdn.modrinth.com/mod.jar".into(),
                sha1: "a".repeat(40),
                size: 32,
                ..Default::default()
            }],
            ..Default::default()
        }
    }

    #[test]
    fn chooses_stable_for_exact_minecraft_and_loader() {
        let request = InstallRequest {
            instance_id: "copy".into(),
            version: "1.21.1".into(),
            loader: "Fabric".into(),
            loader_version: String::new(),
            game_directory: String::new(),
            java_path: String::new(),
        };
        let mut wrong_patch = version("wrong", "release", "fabric");
        wrong_patch.game_versions = vec!["1.21".into()];
        let versions = vec![
            wrong_patch,
            version("forge", "release", "forge"),
            version("beta", "beta", "fabric"),
            version("stable", "release", "fabric"),
        ];
        let (selected, _) = pick_version(versions, "project", &request).unwrap();
        assert_eq!(selected.id, "stable");
        assert_eq!(
            pick_version(
                vec![version("forge", "release", "forge")],
                "project",
                &request
            )
            .unwrap_err(),
            "noVersion"
        );
        assert_eq!(
            pick_version(vec![version("beta", "beta", "fabric")], "project", &request)
                .unwrap()
                .0
                .release_channel,
            "beta"
        );
    }

    #[test]
    fn missing_dependency_cascades_and_disabled_mods_stay_disabled() {
        let row = |project: &str, required: &str, disabled| TransferRow {
            file: format!("{project}.jar"),
            disabled,
            status: "ready",
            reason: String::new(),
            target: Some((
                version(project, "release", "fabric"),
                CatalogModRecord {
                    source: "modrinth".into(),
                    project_id: project.into(),
                    file: CatalogProjectFile {
                        name: format!("{project}.jar"),
                        ..Default::default()
                    },
                    dependencies: vec![CatalogDependency {
                        project_id: required.into(),
                        version_id: String::new(),
                        kind: "required".into(),
                    }],
                    ..Default::default()
                },
            )),
        };
        let mut rows = vec![
            row("addon", "core", false),
            row("core", "library", false),
            row("library", "", true),
        ];
        resolve_conflicts(&mut rows);
        assert_eq!(rows[0].reason, "core");
        assert_eq!(rows[1].reason, "library");
        assert!(rows[0].target.is_none() && rows[1].target.is_none() && rows[2].target.is_some());
    }
}
