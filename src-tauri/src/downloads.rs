use crate::error::coded_error;
use crate::network::verify_file;
use crate::paths::{create_unique_file, TempGuard};
use md5::{Digest as Md5Digest, Md5};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::Sha256;
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::watch;
use tokio::task::JoinSet;

pub const JAVA_RUNTIME_INSTALL_JOB: &str = "__schema_java_runtime__";
pub(crate) const MAX_GENERIC_DOWNLOAD_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadSpec {
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub sha1: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub md5: String,
    #[serde(default)]
    pub size: i64,
    #[serde(default)]
    pub path: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub id: String,
}

#[derive(Debug, Clone)]
pub struct DownloadTask {
    pub spec: DownloadSpec,
    pub path: PathBuf,
    pub sha256: String,
}

impl DownloadTask {
    pub fn new(spec: DownloadSpec, path: PathBuf) -> Self {
        Self {
            spec,
            path,
            sha256: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub instance_id: String,
    pub phase: String,
    pub downloaded_bytes: i64,
    pub total_bytes: i64,
    pub completed_files: usize,
    pub total_files: usize,
    pub percent: f64,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub file: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub error_code: String,
}

#[derive(Default)]
pub struct InstallJobs {
    jobs: Mutex<HashMap<String, watch::Sender<bool>>>,
}

impl InstallJobs {
    pub fn register(
        &self,
        job_id: &str,
        busy_code: &str,
        busy_message: &str,
    ) -> Result<watch::Receiver<bool>, String> {
        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| coded_error("install.lock", "install job lock poisoned", None))?;
        if guard.contains_key(job_id) {
            return Err(coded_error(busy_code, busy_message, None));
        }
        let (tx, rx) = watch::channel(false);
        guard.insert(job_id.to_string(), tx);
        Ok(rx)
    }

    pub fn is_busy(&self, job_id: &str) -> bool {
        self.jobs
            .lock()
            .map(|g| g.contains_key(job_id))
            .unwrap_or(false)
    }

    pub fn has_active_jobs(&self) -> bool {
        self.jobs.lock().map(|jobs| !jobs.is_empty()).unwrap_or(true)
    }

    pub fn cancel(&self, job_id: &str) {
        if let Ok(guard) = self.jobs.lock() {
            if let Some(tx) = guard.get(job_id) {
                let _ = tx.send(true);
            }
        }
    }

    pub fn cancel_all(&self) {
        if let Ok(guard) = self.jobs.lock() {
            for tx in guard.values() {
                let _ = tx.send(true);
            }
        }
    }

    pub fn finish(&self, job_id: &str) {
        if let Ok(mut guard) = self.jobs.lock() {
            guard.remove(job_id);
        }
    }
}

pub fn error_code(err: &str) -> &str {
    if let Some(rest) = err.strip_prefix('[') {
        if let Some(end) = rest.find(']') {
            if end > 0 {
                return &rest[..end];
            }
        }
    }
    "install.failed"
}

pub fn is_cancelled(cancel_rx: &watch::Receiver<bool>) -> bool {
    *cancel_rx.borrow()
}

pub struct ProgressReporter {
    app: Option<AppHandle>,
    event_name: String,
    inner: Mutex<ProgressState>,
}

struct ProgressState {
    event: DownloadProgress,
    last_emit: Option<Instant>,
    unknown_sizes: bool,
}

impl ProgressReporter {
    pub fn new(app: Option<AppHandle>, event_name: &str, instance_id: &str) -> Self {
        Self {
            app,
            event_name: if event_name.is_empty() {
                "minecraft:download".to_string()
            } else {
                event_name.to_string()
            },
            inner: Mutex::new(ProgressState {
                event: DownloadProgress {
                    instance_id: instance_id.to_string(),
                    phase: String::new(),
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    completed_files: 0,
                    total_files: 0,
                    percent: 0.0,
                    file: String::new(),
                    error_code: String::new(),
                },
                last_emit: None,
                unknown_sizes: false,
            }),
        }
    }

    fn emit_locked(&self, state: &mut ProgressState, force: bool) {
        let now = Instant::now();
        if !force {
            if let Some(last) = state.last_emit {
                if now.duration_since(last) < Duration::from_millis(100) {
                    return;
                }
            }
        }
        state.last_emit = Some(now);
        if state.event.total_bytes > 0 && !state.unknown_sizes {
            state.event.percent =
                100.0 * (state.event.downloaded_bytes as f64) / (state.event.total_bytes as f64);
        } else if state.event.total_files > 0 {
            state.event.percent =
                100.0 * (state.event.completed_files as f64) / (state.event.total_files as f64);
        }
        if state.event.percent > 100.0 {
            state.event.percent = 100.0;
        }
        if state.event.phase == "complete" {
            state.event.percent = 100.0;
        }
        if let Some(app) = &self.app {
            let _ = app.emit(&self.event_name, state.event.clone());
        }
    }

    pub fn phase(&self, phase: &str, file: &str, tasks: &[DownloadTask]) {
        if let Ok(mut state) = self.inner.lock() {
            state.event.phase = phase.to_string();
            state.event.file = file.to_string();
            state.event.downloaded_bytes = 0;
            state.event.total_bytes = 0;
            state.event.completed_files = 0;
            state.event.total_files = tasks.len();
            state.event.percent = 0.0;
            state.unknown_sizes = false;
            for task in tasks {
                state.event.total_bytes = state.event.total_bytes.saturating_add(task.spec.size);
                if task.spec.size <= 0 {
                    state.unknown_sizes = true;
                }
            }
            self.emit_locked(&mut state, true);
        }
    }

    pub fn add_bytes(&self, amount: i64, file: &str) {
        if let Ok(mut state) = self.inner.lock() {
            state.event.downloaded_bytes = state.event.downloaded_bytes.saturating_add(amount);
            if !file.is_empty() {
                state.event.file = file.to_string();
            }
            self.emit_locked(&mut state, false);
        }
    }

    pub fn finished(&self, file: &str) {
        if let Ok(mut state) = self.inner.lock() {
            state.event.completed_files += 1;
            if !file.is_empty() {
                state.event.file = file.to_string();
            }
            self.emit_locked(&mut state, false);
        }
    }

    pub fn fail(&self, err: &str, cancelled: bool) {
        if let Ok(mut state) = self.inner.lock() {
            let code = error_code(err);
            if cancelled || code == "install.cancelled" || code == "java.cancelled" {
                state.event.phase = "cancelled".to_string();
                state.event.error_code = if code == "java.cancelled" {
                    "java.cancelled".to_string()
                } else {
                    "install.cancelled".to_string()
                };
            } else {
                state.event.phase = "error".to_string();
                state.event.error_code = code.to_string();
            }
            self.emit_locked(&mut state, true);
        }
    }
}

pub async fn download_verified_file(
    client: &reqwest::Client,
    spec: &DownloadSpec,
    sha256_expected: &str,
    destination: &Path,
    size_limit: u64,
    cancel_rx: &watch::Receiver<bool>,
    progress: Option<(&ProgressReporter, &str)>,
    url_validator: Option<&(dyn Fn(&str) -> Result<(), String> + Sync)>,
) -> Result<(), String> {
    if is_cancelled(cancel_rx) {
        return Err(coded_error("install.cancelled", "download was cancelled", None));
    }
    if sha256_expected.is_empty() && verify_file(destination, spec.size, &spec.sha1, &spec.md5) {
        if let Some((reporter, label)) = progress {
            let amount = if spec.size > 0 {
                spec.size
            } else {
                fs::metadata(destination).map(|m| m.len() as i64).unwrap_or(0)
            };
            reporter.add_bytes(amount, label);
        }
        return Ok(());
    }
    if let Some(check) = url_validator {
        check(&spec.url)?;
    } else {
        crate::network::valid_download_url(&spec.url)?;
    }

    let max_bytes = if spec.size > 0 {
        spec.size as u64
    } else if size_limit > 0 {
        size_limit
    } else {
        MAX_GENERIC_DOWNLOAD_BYTES
    };
    if size_limit > 0 && max_bytes > size_limit {
        return Err(coded_error(
            "download.integrity",
            "download metadata exceeds expected file size limit",
            None,
        ));
    }

    let parent = destination
        .parent()
        .ok_or_else(|| coded_error("install.write", "missing destination directory", None))?;
    fs::create_dir_all(parent)
        .map_err(|e| coded_error("install.write", "could not create target directory", Some(&e)))?;

    let mut rx = cancel_rx.clone();
    let send_fut = client.get(&spec.url).send();
    let mut response = tokio::select! {
        res = send_fut => res.map_err(|e| coded_error("download.network", "file download failed", Some(&e)))?,
        _ = rx.changed() => {
            return Err(coded_error("install.cancelled", "download was cancelled", None));
        }
    };
    if response.status() != StatusCode::OK {
        return Err(coded_error(
            "download.http",
            &format!("download server returned HTTP {}", response.status().as_u16()),
            None,
        ));
    }
    if let Some(len) = response.content_length() {
        if len > max_bytes || (spec.size > 0 && len != spec.size as u64) {
            return Err(coded_error(
                "download.integrity",
                "download size does not match metadata",
                None,
            ));
        }
    }

    let (mut tmp_file, tmp_path) = create_unique_file(parent, ".schema-download-", ".part", true)
        .map_err(|e| {
            coded_error(
                "install.write",
                "could not create download temporary file",
                Some(&e),
            )
        })?;
    let mut guard = TempGuard {
        path: Some(tmp_path.clone()),
    };

    let mut sha1_hash = (!spec.sha1.is_empty()).then(Sha1::new);
    let mut md5_hash = (!spec.md5.is_empty()).then(Md5::new);
    let mut sha256_hash = (!sha256_expected.is_empty()).then(Sha256::new);
    let mut written: u64 = 0;

    loop {
        if is_cancelled(&rx) {
            return Err(coded_error("install.cancelled", "download was cancelled", None));
        }
        let chunk = tokio::select! {
            c = response.chunk() => c.map_err(|e| coded_error("download.network", "download was interrupted", Some(&e)))?,
            _ = rx.changed() => {
                return Err(coded_error("install.cancelled", "download was cancelled", None));
            }
        };
        let Some(bytes) = chunk else {
            break;
        };
        written = written.saturating_add(bytes.len() as u64);
        if written > max_bytes {
            return Err(coded_error(
                "download.integrity",
                "download exceeds expected file size limit",
                None,
            ));
        }
        tmp_file
            .write_all(&bytes)
            .map_err(|e| coded_error("install.write", "could not write downloaded file", Some(&e)))?;
        if let Some(h) = sha1_hash.as_mut() {
            h.update(&bytes);
        }
        if let Some(h) = md5_hash.as_mut() {
            h.update(&bytes);
        }
        if let Some(h) = sha256_hash.as_mut() {
            h.update(&bytes);
        }
        if let Some((reporter, label)) = progress {
            reporter.add_bytes(bytes.len() as i64, label);
        }
    }

    if spec.size > 0 && written != spec.size as u64 {
        return Err(coded_error(
            "download.integrity",
            "download size does not match metadata",
            None,
        ));
    }
    if spec.size == 0 && written == 0 {
        return Err(coded_error(
            "download.integrity",
            "downloaded file is empty",
            None,
        ));
    }
    if let Some(h) = sha1_hash {
        if !hex::encode(h.finalize()).eq_ignore_ascii_case(&spec.sha1) {
            return Err(coded_error(
                "download.integrity",
                "download hash does not match metadata",
                None,
            ));
        }
    }
    if let Some(h) = md5_hash {
        if !hex::encode(h.finalize()).eq_ignore_ascii_case(&spec.md5) {
            return Err(coded_error(
                "download.integrity",
                "download MD5 does not match metadata",
                None,
            ));
        }
    }
    if let Some(h) = sha256_hash {
        if !hex::encode(h.finalize()).eq_ignore_ascii_case(sha256_expected) {
            return Err(coded_error(
                "download.integrity",
                "download SHA-256 does not match metadata",
                None,
            ));
        }
    }

    tmp_file
        .sync_all()
        .map_err(|e| coded_error("install.write", "could not finish downloaded file", Some(&e)))?;
    drop(tmp_file);
    fs::rename(&tmp_path, destination)
        .map_err(|e| coded_error("install.write", "could not install downloaded file", Some(&e)))?;
    guard.path = None;
    Ok(())
}

pub async fn download_group(
    client: reqwest::Client,
    tasks: Vec<DownloadTask>,
    workers: usize,
    size_limit: u64,
    cancel_rx: watch::Receiver<bool>,
    reporter: Option<std::sync::Arc<ProgressReporter>>,
    url_validator: Option<std::sync::Arc<dyn Fn(&str) -> Result<(), String> + Send + Sync>>,
) -> Result<(), String> {
    if tasks.is_empty() {
        return Ok(());
    }
    let worker_count = workers.max(1);
    let (group_cancel_tx, group_cancel_rx) = watch::channel(false);
    // Forward parent cancellation into the group channel.
    let mut parent_rx = cancel_rx.clone();
    let tx_clone = group_cancel_tx.clone();
    let cancel_forwarder = tokio::spawn(async move {
        if *parent_rx.borrow() || parent_rx.changed().await.is_ok() {
            let _ = tx_clone.send(true);
        }
    });

    let queue = std::sync::Arc::new(Mutex::new(tasks.into_iter()));
    let mut set = JoinSet::new();
    for _ in 0..worker_count {
        let client = client.clone();
        let queue = queue.clone();
        let rx = group_cancel_rx.clone();
        let reporter = reporter.clone();
        let validator = url_validator.clone();
        set.spawn(async move {
            loop {
                if is_cancelled(&rx) {
                    return Err(coded_error("install.cancelled", "download was cancelled", None));
                }
                let next = queue.lock().ok().and_then(|mut iter| iter.next());
                let Some(task) = next else {
                    return Ok(());
                };
                let label = task
                    .path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let progress_pair = reporter.as_deref().map(|r| (r, label.as_str()));
                let val_ref = validator
                    .as_deref()
                    .map(|v| v as &(dyn Fn(&str) -> Result<(), String> + Sync));
                download_verified_file(
                    &client,
                    &task.spec,
                    &task.sha256,
                    &task.path,
                    size_limit,
                    &rx,
                    progress_pair,
                    val_ref,
                )
                .await?;
                if let Some(r) = &reporter {
                    r.finished(&label);
                }
            }
        });
    }

    let mut first_err: Option<String> = None;
    while let Some(joined) = set.join_next().await {
        match joined {
            Ok(Ok(())) => {}
            Ok(Err(err)) => {
                if first_err.is_none() {
                    first_err = Some(err);
                    let _ = group_cancel_tx.send(true);
                }
            }
            Err(join_err) => {
                if first_err.is_none() {
                    first_err = Some(coded_error(
                        "install.failed",
                        "download worker terminated",
                        Some(&join_err),
                    ));
                    let _ = group_cancel_tx.send(true);
                }
            }
        }
    }
    cancel_forwarder.abort();
    if is_cancelled(&cancel_rx) {
        return Err(coded_error("install.cancelled", "download was cancelled", None));
    }
    match first_err {
        Some(err) => Err(err),
        None => Ok(()),
    }
}
