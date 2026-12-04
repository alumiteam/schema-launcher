use crate::appearance::{native_dialog_text, AppearanceState};
use crate::clipboard::set_clipboard_text;
use crate::error::coded_error;
use crate::paths::{clean_path, contained_path, create_unique_file, TempGuard};
use chrono::{DateTime, Utc};
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;
use tokio::sync::{mpsc, oneshot};

pub const CONSOLE_MAX_SESSIONS: usize = 4;
pub const CONSOLE_MAX_ENTRIES: usize = 2000;
pub const CONSOLE_MAX_BYTES: usize = 2 * 1024 * 1024;
pub const CONSOLE_MAX_LINE_BYTES: usize = 16 * 1024;
pub const CONSOLE_BATCH_SIZE: usize = 256;
const CONSOLE_MAX_TAG_BYTES: usize = 4096;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameConsoleEntry {
    pub sequence: u64,
    pub time: String,
    pub stream: String,
    pub level: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameConsoleSnapshot {
    pub session_id: String,
    pub pid: u32,
    pub running: bool,
    pub stopped_by_user: bool,
    pub exit_code: Option<i32>,
    pub entries: Vec<GameConsoleEntry>,
    pub truncated: bool,
    pub last_sequence: u64,
    pub latest_sequence: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<i64>,
    pub duration_seconds: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub session_id: String,
    pub pid: u32,
    pub log_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<i64>,
    pub duration_seconds: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchExit {
    pub session_id: String,
    pub pid: u32,
    pub exit_code: i32,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub stopped_by_user: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub log_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<i64>,
    pub duration_seconds: i64,
}

#[derive(Debug, Clone)]
pub struct ConsoleNormalizedLine {
    pub text: String,
    pub time: String,
    pub level: String,
}

#[derive(Debug, Clone, Default)]
struct ConsoleXmlMetadata {
    time: String,
    level: String,
    raw_level: String,
    logger: String,
    thread: String,
}

pub type StopSignalTx = mpsc::UnboundedSender<oneshot::Sender<Result<(), String>>>;

struct GameConsoleSession {
    id: String,
    directory: PathBuf,
    log_path: String,
    pid: u32,
    started: bool,
    running: bool,
    stopped_by_user: bool,
    detached: bool,
    stop_tx: Option<StopSignalTx>,
    redact: Arc<dyn Fn(&str) -> String + Send + Sync>,
    exit_code: Option<i32>,
    ring: VecDeque<GameConsoleEntry>,
    text_bytes: usize,
    sequence: u64,
    started_at_wall: Option<SystemTime>,
    ended_at_wall: Option<SystemTime>,
    started_at_mono: Option<Instant>,
    ended_at_mono: Option<Instant>,
    duration_seconds: i64,
}

#[derive(Default)]
struct ConsoleStore {
    sessions: HashMap<String, GameConsoleSession>,
    order: Vec<String>,
}

#[derive(Default)]
pub struct ConsoleManager {
    inner: Mutex<ConsoleStore>,
}

pub struct CrashSessionContext {
    pub session_id: String,
    pub exit_code: Option<i32>,
    pub stopped_by_user: bool,
    pub running: bool,
    pub lines: Vec<String>,
    pub truncated: bool,
    pub directory: PathBuf,
    pub pid: u32,
    pub started_at: Option<SystemTime>,
    pub ended_at: Option<SystemTime>,
    pub redact: Arc<dyn Fn(&str) -> String + Send + Sync>,
}

pub fn canonical_console_directory(directory: &Path) -> PathBuf {
    let abs = if directory.is_absolute() {
        clean_path(directory)
    } else if let Ok(cwd) = std::env::current_dir() {
        clean_path(&cwd.join(directory))
    } else {
        clean_path(directory)
    };
    fs::canonicalize(&abs).map(|p| clean_path(&p)).unwrap_or(abs)
}

pub fn same_console_directory(left: &Path, right: &Path) -> bool {
    if cfg!(windows) {
        clean_path(left)
            .to_string_lossy()
            .eq_ignore_ascii_case(&clean_path(right).to_string_lossy())
    } else {
        clean_path(left) == clean_path(right)
    }
}

#[derive(Serialize, Deserialize)]
struct InstanceProcess {
    pid: u32,
    created: u64,
    executable: String,
    directory: String,
}

#[cfg(windows)]
fn filetime_ticks(ft: windows::Win32::Foundation::FILETIME) -> u64 {
    ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
}

#[cfg(windows)]
pub fn launched_process_identity(pid: u32, expected_creation: u64) -> Result<(u64, String), String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, ERROR_INVALID_PARAMETER, FILETIME, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject,
        PROCESS_ACCESS_RIGHTS, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    if pid == 0 {
        return Ok((0, String::new()));
    }
    let access = PROCESS_ACCESS_RIGHTS(PROCESS_QUERY_LIMITED_INFORMATION.0 | 0x0010_0000);
    let handle = match unsafe { OpenProcess(access, false, pid) }
    {
        Ok(h) => h,
        Err(e) if e.code() == ERROR_INVALID_PARAMETER.to_hresult() => {
            return Ok((0, String::new()));
        }
        Err(e) => return Err(e.to_string()),
    };
    struct HandleGuard(windows::Win32::Foundation::HANDLE);
    impl Drop for HandleGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
    let _guard = HandleGuard(handle);

    let wait = unsafe { WaitForSingleObject(handle, 0) };
    if wait == WAIT_OBJECT_0 || wait.0 != 0x0000_0102 {
        // WAIT_TIMEOUT (0x102) means process is still alive; anything else means exited or wait error.
        return Ok((0, String::new()));
    }
    let mut creation = FILETIME::default();
    let mut exit = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    unsafe { GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user) }
        .map_err(|e| e.to_string())?;
    let created = filetime_ticks(creation);
    if expected_creation != 0 && created != expected_creation {
        return Ok((0, String::new()));
    }
    let mut buf = vec![0u16; 32768];
    let mut size = buf.len() as u32;
    unsafe {
        QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size)
    }
    .map_err(|e| e.to_string())?;
    Ok((created, String::from_utf16_lossy(&buf[..size as usize])))
}

#[cfg(not(windows))]
pub fn launched_process_identity(_pid: u32, _expected_creation: u64) -> Result<(u64, String), String> {
    Ok((0, String::new()))
}

pub fn remember_instance_process(directory: &Path, pid: u32) -> Result<(), String> {
    let (created, executable) = launched_process_identity(pid, 0)?;
    if created == 0 {
        return Ok(());
    }
    let dir_canon = canonical_console_directory(directory);
    let path = contained_path(&dir_canon, ".schema-process.json")?;
    let data = serde_json::to_vec(&InstanceProcess {
        pid,
        created,
        executable,
        directory: dir_canon.to_string_lossy().into_owned(),
    })
    .map_err(|e| e.to_string())?;
    crate::paths::atomic_write_bytes(&path, &data, false).map_err(|e| e.to_string())
}

pub fn persisted_instance_running(directory: &Path) -> bool {
    let dir_canon = canonical_console_directory(directory);
    let Ok(path) = contained_path(&dir_canon, ".schema-process.json") else {
        return false;
    };
    let Ok(file) = File::open(&path) else {
        return false;
    };
    let mut data = Vec::new();
    if file.take(128 * 1024 + 1).read_to_end(&mut data).is_err() || data.len() > 128 * 1024 {
        return false;
    }
    let Ok(proc_info) = serde_json::from_slice::<InstanceProcess>(&data) else {
        return false;
    };
    if proc_info.pid == 0
        || proc_info.created == 0
        || !Path::new(&proc_info.executable).is_absolute()
        || !same_console_directory(Path::new(&proc_info.directory), &dir_canon)
    {
        return false;
    }
    let Ok((created, executable)) = launched_process_identity(proc_info.pid, proc_info.created) else {
        return false;
    };
    created == proc_info.created
        && same_console_directory(Path::new(&executable), Path::new(&proc_info.executable))
}

fn timestamp_millis(stamp: Option<SystemTime>) -> Option<i64> {
    stamp.and_then(|t| {
        t.duration_since(UNIX_EPOCH)
            .ok()
            .map(|d| d.as_millis() as i64)
            .filter(|&ms| ms > 0)
    })
}

fn duration_seconds_locked(session: &GameConsoleSession) -> i64 {
    let Some(start) = session.started_at_mono else {
        return 0;
    };
    if !session.running {
        return session.duration_seconds;
    }
    let end = session.ended_at_mono.unwrap_or_else(Instant::now);
    end.saturating_duration_since(start).as_secs() as i64
}

pub fn ansi_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\x1b\[[0-?]*[ -/]*[@-~]").unwrap())
}

fn credentials_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r#"(?i)(--?(?:access[-_]?token|refresh[-_]?token|session)\s*[=:]?\s*|["']?(?:access[-_]?token|refresh[-_]?token|authorization)["']?\s*[:=]\s*["']?)([^\s,"']+)"#,
        )
        .unwrap()
    })
}

fn bearer_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+").unwrap())
}

pub fn new_console_redactor(arguments: &[String]) -> Arc<dyn Fn(&str) -> String + Send + Sync> {
    let mut secrets: Vec<String> = Vec::with_capacity(4);
    for (index, argument) in arguments.iter().enumerate() {
        let mut pair = argument.splitn(2, '=');
        let flag = pair.next().unwrap_or("").to_ascii_lowercase();
        if !matches!(
            flag.as_str(),
            "--accesstoken" | "--access-token" | "--refreshtoken" | "--session"
        ) {
            continue;
        }
        let value = match pair.next() {
            Some(v) => v,
            None => arguments.get(index + 1).map(String::as_str).unwrap_or(""),
        };
        if !value.is_empty() && value != "0" && value.len() <= CONSOLE_MAX_LINE_BYTES {
            secrets.push(value.to_string());
            if flag == "--session" {
                if let Some(payload) = value.strip_prefix("token:") {
                    if let Some(sep) = payload.rfind(':') {
                        let tok = &payload[..sep];
                        if !tok.is_empty() && tok != "0" {
                            secrets.push(tok.to_string());
                        }
                    }
                }
            }
        }
    }
    Arc::new(move |line: &str| {
        let mut out = line.to_string();
        for secret in &secrets {
            out = out.replace(secret, "[redacted]");
        }
        let out = bearer_regex().replace_all(&out, "Bearer [redacted]");
        credentials_regex()
            .replace_all(&out, "${1}[redacted]")
            .into_owned()
    })
}

pub fn sanitize_console_text(
    text: &str,
    redact: Option<&(dyn Fn(&str) -> String + Send + Sync)>,
) -> String {
    let trimmed = text.strip_suffix('\r').unwrap_or(text);
    let cleaned_ansi = ansi_regex().replace_all(trimmed, "");
    let filtered: String = cleaned_ansi
        .chars()
        .filter(|&c| c as u32 >= 32 || c == '\t')
        .collect();
    match redact {
        Some(r) => r(&filtered),
        None => filtered,
    }
}

pub fn console_line_level(text: &str) -> &'static str {
    let upper = text.to_ascii_uppercase();
    if upper.contains("ERROR") || upper.contains("FATAL") || upper.contains("EXCEPTION") {
        "error"
    } else if upper.contains("WARN") {
        "warn"
    } else {
        "info"
    }
}

impl ConsoleManager {
    pub fn reserve_game_console(
        &self,
        directory: &Path,
        log_path: &str,
        args: &[String],
    ) -> Result<String, String> {
        let dir_canon = canonical_console_directory(directory);
        if persisted_instance_running(&dir_canon) {
            return Err(coded_error(
                "launch.alreadyRunning",
                "this Minecraft instance is already running",
                None,
            ));
        }
        let mut random = [0u8; 16];
        getrandom::fill(&mut random)
            .map_err(|_| coded_error("console.unavailable", "could not create game console", None))?;
        let id = hex::encode(random);

        let mut store = self
            .inner
            .lock()
            .map_err(|_| coded_error("console.lock", "console lock poisoned", None))?;
        for s in store.sessions.values() {
            if s.running && same_console_directory(&s.directory, &dir_canon) {
                return Err(coded_error(
                    "launch.alreadyRunning",
                    "this Minecraft instance is already running",
                    None,
                ));
            }
        }
        if store.sessions.len() >= CONSOLE_MAX_SESSIONS {
            let evict_id = store
                .order
                .iter()
                .find(|cid| store.sessions.get(*cid).map(|s| !s.running).unwrap_or(false))
                .cloned();
            if let Some(eid) = evict_id {
                store.sessions.remove(&eid);
                store.order.retain(|x| x != &eid);
            } else {
                return Err(coded_error(
                    "console.sessionsBusy",
                    "too many Minecraft processes are running",
                    None,
                ));
            }
        }

        let session = GameConsoleSession {
            id: id.clone(),
            directory: dir_canon,
            log_path: log_path.to_string(),
            pid: 0,
            started: false,
            running: true,
            stopped_by_user: false,
            detached: false,
            stop_tx: None,
            redact: new_console_redactor(args),
            exit_code: None,
            ring: VecDeque::with_capacity(256),
            text_bytes: 0,
            sequence: 0,
            started_at_wall: None,
            ended_at_wall: None,
            started_at_mono: None,
            ended_at_mono: None,
            duration_seconds: 0,
        };
        store.sessions.insert(id.clone(), session);
        store.order.push(id.clone());
        Ok(id)
    }

    pub fn mark_detached(&self, session_id: &str) {
        if let Ok(mut store) = self.inner.lock() {
            if let Some(s) = store.sessions.get_mut(session_id) {
                s.detached = true;
            }
        }
    }

    pub fn activate_game_console(
        &self,
        session_id: &str,
        pid: u32,
        started_wall: SystemTime,
        started_mono: Instant,
        stop_tx: StopSignalTx,
    ) {
        if let Ok(mut store) = self.inner.lock() {
            if let Some(s) = store.sessions.get_mut(session_id) {
                s.pid = pid;
                s.started = true;
                s.started_at_wall = Some(started_wall);
                s.started_at_mono = Some(started_mono);
                s.stop_tx = Some(stop_tx);
            }
        }
    }

    pub fn discard_game_console(&self, session_id: &str) {
        if let Ok(mut store) = self.inner.lock() {
            store.sessions.remove(session_id);
            store.order.retain(|x| x != session_id);
        }
    }

    pub fn instance_directory_running(&self, directory: &Path) -> bool {
        let dir_canon = canonical_console_directory(directory);
        if let Ok(store) = self.inner.lock() {
            for s in store.sessions.values() {
                if s.running && same_console_directory(&s.directory, &dir_canon) {
                    return true;
                }
            }
        }
        persisted_instance_running(&dir_canon)
    }

    pub fn redactor_for_session(
        &self,
        session_id: &str,
    ) -> Option<Arc<dyn Fn(&str) -> String + Send + Sync>> {
        self.inner
            .lock()
            .ok()
            .and_then(|s| s.sessions.get(session_id).map(|sess| sess.redact.clone()))
    }

    pub fn append_normalized_line(
        &self,
        session_id: &str,
        stream: &str,
        mut line: ConsoleNormalizedLine,
    ) {
        if line.text.len() > CONSOLE_MAX_LINE_BYTES {
            line.text = "[Oversized log line omitted]".to_string();
        }
        let Ok(mut store) = self.inner.lock() else {
            return;
        };
        let Some(session) = store.sessions.get_mut(session_id) else {
            return;
        };
        while !session.ring.is_empty()
            && (session.ring.len() >= CONSOLE_MAX_ENTRIES
                || session.text_bytes + line.text.len() > CONSOLE_MAX_BYTES)
        {
            if let Some(front) = session.ring.pop_front() {
                session.text_bytes = session.text_bytes.saturating_sub(front.text.len());
            }
        }
        session.sequence += 1;
        if line.time.is_empty() {
            line.time = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos, true);
        }
        if line.level.is_empty() {
            line.level = console_line_level(&line.text).to_string();
        }
        session.text_bytes += line.text.len();
        session.ring.push_back(GameConsoleEntry {
            sequence: session.sequence,
            time: line.time,
            stream: stream.to_string(),
            level: line.level,
            text: line.text,
        });
    }

    pub fn mark_stopped_by_user(&self, session_id: &str) {
        if let Ok(mut store) = self.inner.lock() {
            if let Some(s) = store.sessions.get_mut(session_id) {
                s.stopped_by_user = true;
            }
        }
    }

    pub fn finish_game_console(&self, session_id: &str, code: i32) -> LaunchExit {
        let mut exit = LaunchExit {
            session_id: session_id.to_string(),
            pid: 0,
            exit_code: code,
            stopped_by_user: false,
            error: None,
            log_path: String::new(),
            started_at: None,
            ended_at: None,
            duration_seconds: 0,
        };
        if let Ok(mut store) = self.inner.lock() {
            if let Some(session) = store.sessions.get_mut(session_id) {
                if session.running {
                    let ended_wall = SystemTime::now();
                    let ended_mono = Instant::now();
                    session.ended_at_wall = Some(ended_wall);
                    session.ended_at_mono = Some(ended_mono);
                    session.duration_seconds = duration_seconds_locked(session);
                    session.running = false;
                    session.exit_code = Some(code);
                    session.stop_tx = None;
                }
                exit.pid = session.pid;
                exit.log_path = session.log_path.clone();
                exit.stopped_by_user = session.stopped_by_user;
                exit.started_at = timestamp_millis(session.started_at_wall);
                exit.ended_at = timestamp_millis(session.ended_at_wall);
                exit.duration_seconds = session.duration_seconds;
                if let Some(c) = session.exit_code {
                    exit.exit_code = c;
                }
            }
        }
        exit
    }

    pub fn get_snapshot(
        &self,
        session_id: &str,
        after_sequence: u64,
    ) -> Result<GameConsoleSnapshot, String> {
        let store = self
            .inner
            .lock()
            .map_err(|_| coded_error("console.lock", "console lock poisoned", None))?;
        let Some(session) = store.sessions.get(session_id) else {
            return Err(coded_error(
                "console.sessionMissing",
                "game console session is no longer available",
                None,
            ));
        };
        let mut last_seq = after_sequence;
        if last_seq > session.sequence {
            last_seq = session.sequence;
        }
        let mut snapshot = GameConsoleSnapshot {
            session_id: session.id.clone(),
            pid: session.pid,
            running: session.running,
            stopped_by_user: session.stopped_by_user,
            exit_code: session.exit_code,
            entries: Vec::new(),
            truncated: false,
            last_sequence: last_seq,
            latest_sequence: session.sequence,
            started_at: timestamp_millis(session.started_at_wall),
            ended_at: timestamp_millis(session.ended_at_wall),
            duration_seconds: duration_seconds_locked(session),
        };
        if after_sequence >= session.sequence || session.ring.is_empty() {
            return Ok(snapshot);
        }
        let first_seq = session.ring.front().map(|e| e.sequence).unwrap_or(1);
        snapshot.truncated = after_sequence < first_seq.saturating_sub(1);
        let offset = if after_sequence >= first_seq {
            (after_sequence - first_seq + 1) as usize
        } else {
            0
        };
        for entry in session.ring.iter().skip(offset).take(CONSOLE_BATCH_SIZE) {
            snapshot.entries.push(entry.clone());
            snapshot.last_sequence = entry.sequence;
        }
        Ok(snapshot)
    }

    pub fn console_text(&self, session_id: &str) -> Result<String, String> {
        let store = self
            .inner
            .lock()
            .map_err(|_| coded_error("console.lock", "console lock poisoned", None))?;
        let Some(session) = store.sessions.get(session_id) else {
            return Err(coded_error(
                "console.sessionMissing",
                "game console session is no longer available",
                None,
            ));
        };
        let mut output = String::new();
        for entry in &session.ring {
            output.push_str(&format!(
                "{} [{}/{}] {}\n",
                entry.time, entry.stream, entry.level, entry.text
            ));
        }
        Ok(output)
    }

    pub fn can_close_after_launch(&self, session_id: &str) -> Result<(), String> {
        let store = self
            .inner
            .lock()
            .map_err(|_| coded_error("console.lock", "console lock poisoned", None))?;
        let Some(session) = store.sessions.get(session_id) else {
            return Err(coded_error(
                "console.sessionMissing",
                "game console session is no longer available",
                None,
            ));
        };
        if !session.running || !session.started || session.pid == 0 || session.stopped_by_user {
            return Err(coded_error(
                "console.notStarted",
                "Minecraft is not running",
                None,
            ));
        }
        if !session.detached {
            return Err(coded_error(
                "launch.closeUnavailable",
                "Minecraft was not prepared for launcher auto-close",
                None,
            ));
        }
        Ok(())
    }

    pub fn crash_context(&self, session_id: &str) -> Result<CrashSessionContext, String> {
        let store = self
            .inner
            .lock()
            .map_err(|_| coded_error("console.lock", "console lock poisoned", None))?;
        let Some(session) = store.sessions.get(session_id) else {
            return Err(coded_error(
                "console.sessionMissing",
                "game console session is no longer available",
                None,
            ));
        };
        let truncated = session
            .ring
            .front()
            .map(|e| e.sequence > 1)
            .unwrap_or(false);
        let lines = session.ring.iter().map(|e| e.text.clone()).collect();
        Ok(CrashSessionContext {
            session_id: session.id.clone(),
            exit_code: session.exit_code,
            stopped_by_user: session.stopped_by_user,
            running: session.running,
            lines,
            truncated,
            directory: session.directory.clone(),
            pid: session.pid,
            started_at: session.started_at_wall,
            ended_at: session.ended_at_wall,
            redact: session.redact.clone(),
        })
    }

    pub fn session_count(&self) -> usize {
        self.inner
            .lock()
            .map(|s| s.sessions.len())
            .unwrap_or(0)
    }

    pub fn is_session_detached(&self, session_id: &str) -> bool {
        self.inner
            .lock()
            .ok()
            .and_then(|s| s.sessions.get(session_id).map(|sess| sess.detached))
            .unwrap_or(false)
    }

    pub fn take_stop_sender(&self, session_id: &str) -> Result<Option<StopSignalTx>, String> {
        let store = self
            .inner
            .lock()
            .map_err(|_| coded_error("console.lock", "console lock poisoned", None))?;
        let Some(session) = store.sessions.get(session_id) else {
            return Err(coded_error(
                "console.sessionMissing",
                "game console session is no longer available",
                None,
            ));
        };
        if !session.running {
            return Ok(None);
        }
        let Some(tx) = session.stop_tx.clone() else {
            return Err(coded_error(
                "console.notStarted",
                "Minecraft has not started yet",
                None,
            ));
        };
        if session.pid == 0 {
            return Err(coded_error(
                "console.notStarted",
                "Minecraft has not started yet",
                None,
            ));
        }
        Ok(Some(tx))
    }
}

pub struct GameConsoleSink {
    pub manager: Arc<ConsoleManager>,
    pub session_id: String,
    pub file: Mutex<Option<File>>,
    pub redact: Arc<dyn Fn(&str) -> String + Send + Sync>,
}

impl GameConsoleSink {
    pub fn sanitize(&self, text: &str) -> String {
        sanitize_console_text(text, Some(self.redact.as_ref()))
    }

    pub fn emit(&self, stream: &str, line: &str) {
        self.emit_normalized(
            stream,
            ConsoleNormalizedLine {
                text: line.to_string(),
                time: String::new(),
                level: String::new(),
            },
        );
    }

    pub fn emit_normalized(&self, stream: &str, mut record: ConsoleNormalizedLine) {
        use std::io::Write;
        let line = self.sanitize(&record.text);
        if let Ok(mut guard) = self.file.lock() {
            if let Some(f) = guard.as_mut() {
                let _ = writeln!(f, "{line}");
            }
        }
        record.text = line;
        self.manager
            .append_normalized_line(&self.session_id, stream, record);
    }

    pub fn close_log_file(&self) {
        if let Ok(mut guard) = self.file.lock() {
            *guard = None;
        }
    }
}

pub struct ConsoleLogNormalizer {
    emit: Box<dyn FnMut(ConsoleNormalizedLine) + Send>,
    sanitize: Arc<dyn Fn(&str) -> String + Send + Sync>,
    mode: u8, // 0 text, 1 tag, 2 CDATA, 3 comment
    tag: Vec<u8>,
    quote: u8,
    discard_tag: bool,
    cdata_tail: usize,
    comment_tail: usize,
    line: Vec<u8>,
    entity: Vec<u8>,
    oversized: bool,
    markup_line: bool,
    document: bool,
    event: bool,
    body_depth: usize,
    metadata: ConsoleXmlMetadata,
    line_metadata: ConsoleXmlMetadata,
    last_level: String,
}

impl ConsoleLogNormalizer {
    pub fn new<F>(sanitize: Arc<dyn Fn(&str) -> String + Send + Sync>, emit: F) -> Self
    where
        F: FnMut(ConsoleNormalizedLine) + Send + 'static,
    {
        Self {
            emit: Box::new(emit),
            sanitize,
            mode: 0,
            tag: Vec::new(),
            quote: 0,
            discard_tag: false,
            cdata_tail: 0,
            comment_tail: 0,
            line: Vec::new(),
            entity: Vec::new(),
            oversized: false,
            markup_line: false,
            document: false,
            event: false,
            body_depth: 0,
            metadata: ConsoleXmlMetadata::default(),
            line_metadata: ConsoleXmlMetadata::default(),
            last_level: String::new(),
        }
    }

    pub fn write(&mut self, data: &[u8]) {
        for &value in data {
            match self.mode {
                1 => self.tag_byte(value),
                2 => self.cdata_byte(value),
                3 => {
                    if value == b'-' {
                        if self.comment_tail < 2 {
                            self.comment_tail += 1;
                        }
                    } else {
                        if value == b'>' && self.comment_tail == 2 {
                            self.mode = 0;
                        }
                        self.comment_tail = 0;
                    }
                }
                _ => {
                    if value == b'<' {
                        self.flush_entity();
                        self.mode = 1;
                        self.tag.clear();
                        self.tag.push(value);
                        self.quote = 0;
                    } else {
                        self.text_byte(value, false);
                    }
                }
            }
        }
    }

    fn xml_tag_start(value: u8) -> bool {
        value.is_ascii_alphabetic() || matches!(value, b'/' | b'!' | b'?' | b'_')
    }

    fn tag_byte(&mut self, value: u8) {
        if !self.discard_tag {
            self.tag.push(value);
        }
        if self.tag.len() == 2 && !Self::xml_tag_start(value) {
            let saved = std::mem::take(&mut self.tag);
            for part in saved {
                self.text_byte(part, false);
            }
            self.mode = 0;
            return;
        }
        if self.tag.as_slice() == b"<![CDATA[" {
            self.tag.clear();
            self.mode = 2;
            self.cdata_tail = 0;
            self.markup_line = true;
            return;
        }
        if self.tag.as_slice() == b"<!--" {
            self.tag.clear();
            self.mode = 3;
            self.comment_tail = 0;
            self.markup_line = true;
            return;
        }
        if value == b'\'' || value == b'"' {
            if self.quote == value {
                self.quote = 0;
            } else if self.quote == 0 {
                self.quote = value;
            }
        }
        if self.tag.len() > CONSOLE_MAX_TAG_BYTES {
            let tag_str = String::from_utf8_lossy(&self.tag).into_owned();
            if self.known_fragment(&tag_str) {
                self.discard_tag = true;
                self.markup_line = true;
                let lower = tag_str.to_ascii_lowercase();
                if lower.starts_with("<log4j:event") || tag_str.starts_with("<Event ") {
                    self.flush_entity();
                    self.emit_line(false);
                    self.event = true;
                    self.body_depth = 0;
                    self.metadata = ConsoleXmlMetadata::default();
                }
                self.tag.clear();
            } else {
                let saved = std::mem::take(&mut self.tag);
                for part in saved {
                    self.text_byte(part, false);
                }
                self.mode = 0;
                return;
            }
        }
        if value == b'>' && self.quote == 0 {
            if !self.discard_tag {
                let tag_str = String::from_utf8_lossy(&self.tag).into_owned();
                self.handle_tag(&tag_str);
            }
            self.tag.clear();
            self.mode = 0;
            self.discard_tag = false;
        }
    }

    fn known_console_xml_fragment(tag: &str) -> bool {
        let lower = tag.trim().to_ascii_lowercase();
        lower.starts_with("<log4j:")
            || lower.starts_with("</log4j:")
            || lower.starts_with("<![cdata[")
            || lower.starts_with("<?xml")
            || lower.starts_with("<event ")
            || lower.starts_with("<events")
    }

    fn known_fragment(&self, tag: &str) -> bool {
        if Self::known_console_xml_fragment(tag) {
            return true;
        }
        if !self.event && self.body_depth == 0 {
            return false;
        }
        let trimmed = tag.trim().to_ascii_lowercase();
        let mut name = trimmed.trim_start_matches(['<', '/']);
        if let Some(idx) = name.find([' ', '\t', '\r', '\n', '>']) {
            name = &name[..idx];
        }
        if let Some(idx) = name.rfind(':') {
            name = &name[idx + 1..];
        }
        if name.len() < 3 {
            return false;
        }
        [
            "event",
            "message",
            "throwable",
            "thrown",
            "cause",
            "suppressed",
            "instant",
            "extendedstacktraceitem",
            "stacktraceelement",
        ]
        .iter()
        .any(|known| known.starts_with(name))
    }

    fn handle_tag(&mut self, tag: &str) {
        let mut reader = Reader::from_str(tag);
        reader.config_mut().check_end_names = false;
        let event = match reader.read_event() {
            Ok(ev) => ev.into_owned(),
            Err(_) => {
                if !self.known_fragment(tag) {
                    for b in tag.as_bytes() {
                        self.text_byte(*b, false);
                    }
                } else {
                    self.markup_line = true;
                }
                return;
            }
        };

        let (qname_str, closing, self_closing, attrs) = match event {
            Event::Start(e) => (
                e.name().as_ref().to_string(),
                false,
                false,
                collect_xml_attrs(&e),
            ),
            Event::Empty(e) => (
                e.name().as_ref().to_string(),
                false,
                true,
                collect_xml_attrs(&e),
            ),
            Event::End(e) => (e.name().as_ref().to_string(), true, false, HashMap::new()),
            Event::Decl(_) | Event::PI(_) | Event::DocType(_) => {
                self.markup_line = true;
                return;
            }
            _ => return,
        };

        let (ns_prefix, local_raw) = match qname_str.rsplit_once(':') {
            Some((p, l)) => (p, l),
            None => ("", qname_str.as_str()),
        };
        let local = local_raw.to_ascii_lowercase();

        let attr_get = |k: &str| -> &str { attrs.get(k).map(String::as_str).unwrap_or("") };
        let structured = ns_prefix.eq_ignore_ascii_case("log4j")
            || self.event
            || self.body_depth > 0
            || (local == "event"
                && (!attr_get("level").is_empty()
                    || !attr_get("logger").is_empty()
                    || !attr_get("timestamp").is_empty()
                    || !attr_get("timemillis").is_empty()
                    || attr_get("xmlns").contains("logging")))
            || local == "events"
            || local == "eventset";

        if !structured {
            for b in tag.as_bytes() {
                self.text_byte(*b, false);
            }
            return;
        }
        self.markup_line = true;
        if closing {
            match local.as_str() {
                "events" | "eventset" => {
                    self.flush_entity();
                    self.emit_line(false);
                    self.document = false;
                }
                "event" => {
                    self.flush_entity();
                    self.emit_line(false);
                    self.event = false;
                    self.body_depth = 0;
                    self.metadata = ConsoleXmlMetadata::default();
                }
                "message" | "throwable" | "ndc" => {
                    self.flush_entity();
                    self.emit_line(false);
                    self.body_depth = self.body_depth.saturating_sub(1);
                }
                _ => {}
            }
            return;
        }

        match local.as_str() {
            "events" | "eventset" => {
                self.document = !self_closing;
            }
            "event" => {
                self.flush_entity();
                self.emit_line(false);
                self.event = true;
                self.body_depth = 0;
                let mut logger = attr_get("logger");
                if logger.is_empty() {
                    logger = attr_get("loggername");
                }
                let mut thread = attr_get("thread");
                if thread.is_empty() {
                    thread = attr_get("threadname");
                }
                let raw_lvl = attr_get("level").to_ascii_uppercase();
                let mut time = console_xml_time(attr_get("timestamp"));
                if time.is_empty() {
                    time = console_xml_time(attr_get("timemillis"));
                }
                self.metadata = ConsoleXmlMetadata {
                    level: console_xml_level(&raw_lvl).to_string(),
                    raw_level: raw_lvl,
                    logger: self.metadata_text(logger),
                    thread: self.metadata_text(thread),
                    time,
                };
            }
            "message" | "throwable" | "ndc" => {
                self.flush_entity();
                self.emit_line(false);
                if !self_closing && self.body_depth < 64 {
                    self.body_depth += 1;
                }
            }
            "instant" => {
                if let (Ok(seconds), Ok(nanos)) = (
                    attr_get("epochsecond").parse::<i64>(),
                    attr_get("nanoofsecond").parse::<u32>(),
                ) {
                    if (0..=253_402_300_799).contains(&seconds) && nanos < 1_000_000_000 {
                        if let Some(dt) = DateTime::<Utc>::from_timestamp(seconds, nanos) {
                            self.metadata.time =
                                dt.to_rfc3339_opts(chrono::SecondsFormat::Nanos, true);
                        }
                    }
                }
            }
            "thrown" | "cause" | "suppressed" => {
                let mut message = attr_get("name").to_string();
                let msg_attr = attr_get("message");
                if !msg_attr.is_empty() {
                    message.push_str(": ");
                    message.push_str(msg_attr);
                }
                if local == "cause" {
                    message = format!("Caused by: {message}");
                } else if local == "suppressed" {
                    message = format!("Suppressed: {message}");
                }
                if !message.is_empty() {
                    self.emit_structured_text(&message);
                }
            }
            "extendedstacktraceitem" | "stacktraceelement" => {
                let file_attr = attr_get("file");
                let line_attr = attr_get("line");
                let location = if file_attr.is_empty() {
                    "Unknown Source".to_string()
                } else if !line_attr.is_empty() {
                    format!("{file_attr}:{line_attr}")
                } else {
                    file_attr.to_string()
                };
                let cls = attr_get("class");
                let meth = attr_get("method");
                if !cls.is_empty() || !meth.is_empty() {
                    self.emit_structured_text(&format!("\tat {cls}.{meth}({location})"));
                }
            }
            _ => {}
        }
    }

    fn metadata_text(&self, value: &str) -> String {
        let sanitized = (self.sanitize)(value);
        console_metadata_text(&sanitized)
    }

    fn cdata_byte(&mut self, value: u8) {
        if value == b']' {
            if self.cdata_tail == 2 {
                self.text_byte(b']', true);
            } else {
                self.cdata_tail += 1;
            }
            return;
        }
        if value == b'>' && self.cdata_tail == 2 {
            self.cdata_tail = 0;
            self.mode = 0;
            return;
        }
        while self.cdata_tail > 0 {
            self.text_byte(b']', true);
            self.cdata_tail -= 1;
        }
        self.text_byte(value, true);
    }

    fn text_byte(&mut self, value: u8, literal: bool) {
        if !self.entity.is_empty() {
            if value == b';' {
                self.entity.push(value);
                let ent = String::from_utf8_lossy(&self.entity).into_owned();
                let decoded = unescape_xml_entity(&ent);
                self.entity.clear();
                for b in decoded.as_bytes() {
                    self.text_byte(*b, true);
                }
                return;
            }
            if matches!(value, b'\n' | b'\r' | b' ' | b'\t') || self.entity.len() >= 64 {
                self.flush_entity();
            } else {
                self.entity.push(value);
                return;
            }
        }
        if value == b'&' && !literal && (self.event || self.body_depth > 0) {
            self.entity.clear();
            self.entity.push(value);
            return;
        }
        if value == b'\n' {
            if (self.event || self.document || self.markup_line)
                && self.body_depth == 0
                && self.line.is_empty()
                && !self.oversized
            {
                self.markup_line = false;
                return;
            }
            self.emit_line(true);
            self.markup_line = false;
            return;
        }
        if (self.event || self.document)
            && self.body_depth == 0
            && self.line.is_empty()
            && matches!(value, b' ' | b'\t' | b'\r')
        {
            return;
        }
        self.line_byte(value);
    }

    fn line_byte(&mut self, value: u8) {
        if self.oversized {
            return;
        }
        if self.line.is_empty() {
            self.line_metadata = self.metadata.clone();
        }
        let mut budget = CONSOLE_MAX_LINE_BYTES;
        if !self.line_metadata.logger.is_empty()
            || !self.line_metadata.thread.is_empty()
            || !self.line_metadata.raw_level.is_empty()
        {
            budget -= 512;
        }
        if self.line.len() >= budget {
            self.line.clear();
            self.oversized = true;
            return;
        }
        self.line.push(value);
    }

    fn flush_entity(&mut self) {
        let ent = std::mem::take(&mut self.entity);
        for b in ent {
            self.line_byte(b);
        }
    }

    fn emit_structured_text(&mut self, text: &str) {
        self.flush_entity();
        self.emit_line(false);
        for &b in text.as_bytes() {
            self.line_byte(b);
        }
        self.emit_line(false);
    }

    fn emit_line(&mut self, force: bool) {
        if !force && self.line.is_empty() && !self.oversized {
            return;
        }
        let mut text = if self.oversized {
            "[Oversized log line omitted]".to_string()
        } else {
            let s = String::from_utf8_lossy(&self.line).into_owned();
            s.strip_suffix('\r').unwrap_or(&s).to_string()
        };
        let metadata = if self.line.is_empty() && self.body_depth > 0 {
            self.metadata.clone()
        } else {
            self.line_metadata.clone()
        };
        let level = if !metadata.level.is_empty() {
            metadata.level
        } else {
            let trimmed = text.trim();
            let continuation = trimmed.starts_with("at ")
                || trimmed.starts_with("Caused by:")
                || trimmed.starts_with("Suppressed:")
                || (trimmed.starts_with("... ") && trimmed.ends_with(" more"));
            if continuation && !self.last_level.is_empty() {
                self.last_level.clone()
            } else {
                console_line_level(&text).to_string()
            }
        };
        let mut prefix = metadata.thread;
        if !metadata.logger.is_empty() {
            if !prefix.is_empty() {
                prefix.push('/');
            }
            prefix.push_str(&metadata.logger);
        }
        if matches!(metadata.raw_level.as_str(), "DEBUG" | "TRACE" | "FATAL") {
            if !prefix.is_empty() {
                prefix = format!("{} {prefix}", metadata.raw_level);
            } else {
                prefix = metadata.raw_level;
            }
        }
        if !prefix.is_empty() {
            text = format!("[{prefix}] {text}");
        }
        (self.emit)(ConsoleNormalizedLine {
            text,
            time: metadata.time,
            level: level.clone(),
        });
        self.last_level = level;
        self.line.clear();
        self.line_metadata = ConsoleXmlMetadata::default();
        self.oversized = false;
    }

    pub fn flush(&mut self) {
        if self.mode == 2 {
            while self.cdata_tail > 0 {
                self.text_byte(b']', true);
                self.cdata_tail -= 1;
            }
        }
        if self.mode == 1 && !self.discard_tag {
            let tag_str = String::from_utf8_lossy(&self.tag).into_owned();
            if !self.known_fragment(&tag_str) {
                let saved = std::mem::take(&mut self.tag);
                for b in saved {
                    self.text_byte(b, false);
                }
            }
        }
        self.flush_entity();
        self.emit_line(false);
        self.tag.clear();
        self.line.clear();
        self.entity.clear();
        self.mode = 0;
        self.event = false;
        self.document = false;
        self.body_depth = 0;
        self.metadata = ConsoleXmlMetadata::default();
        self.last_level.clear();
        self.discard_tag = false;
        self.quote = 0;
        self.cdata_tail = 0;
        self.comment_tail = 0;
        self.markup_line = false;
    }
}

fn collect_xml_attrs(e: &quick_xml::events::BytesStart<'_>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for attr in e.attributes().flatten() {
        let key = attr.key.local_name().as_ref().to_ascii_lowercase();
        let val = attr
            .normalized_value(quick_xml::XmlVersion::default())
            .map(|s| s.into_owned())
            .unwrap_or_else(|_| attr.value.clone().into_owned());
        map.insert(key, val);
    }
    map
}

fn console_xml_level(level: &str) -> &'static str {
    match level.to_ascii_uppercase().as_str() {
        "ERROR" | "FATAL" | "SEVERE" => "error",
        "WARN" | "WARNING" => "warn",
        "INFO" | "DEBUG" | "TRACE" | "ALL" => "info",
        _ => "",
    }
}

fn console_xml_time(value: &str) -> String {
    if let Ok(millis) = value.parse::<i64>() {
        if (0..=253_402_300_799_999).contains(&millis) {
            if let Some(dt) = DateTime::<Utc>::from_timestamp_millis(millis) {
                return dt.to_rfc3339_opts(chrono::SecondsFormat::Nanos, true);
            }
        }
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(value) {
        return dt
            .with_timezone(&Utc)
            .to_rfc3339_opts(chrono::SecondsFormat::Nanos, true);
    }
    String::new()
}

fn console_metadata_text(mut value: &str) -> String {
    if value.len() > 128 {
        let mut end = 128;
        while end > 0 && !value.is_char_boundary(end) {
            end -= 1;
        }
        value = &value[..end];
    }
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn unescape_xml_entity(entity: &str) -> String {
    match entity {
        "&amp;" => return "&".into(),
        "&lt;" => return "<".into(),
        "&gt;" => return ">".into(),
        "&quot;" => return "\"".into(),
        "&apos;" | "&#39;" => return "'".into(),
        "&nbsp;" => return "\u{00A0}".into(),
        _ => {}
    }
    if let Some(inner) = entity.strip_prefix("&#").and_then(|s| s.strip_suffix(';')) {
        let code = if let Some(hex) = inner.strip_prefix(['x', 'X']) {
            u32::from_str_radix(hex, 16).ok()
        } else {
            inner.parse::<u32>().ok()
        };
        if let Some(ch) = code.and_then(char::from_u32) {
            return ch.to_string();
        }
    }
    entity.to_string()
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_game_console(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    session_id: String,
    after_sequence: u64,
) -> Result<GameConsoleSnapshot, String> {
    console.get_snapshot(&session_id, after_sequence)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn stop_minecraft(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    session_id: String,
) -> Result<(), String> {
    let Some(stop_tx) = console.take_stop_sender(&session_id)? else {
        return Ok(());
    };
    let (reply_tx, reply_rx) = oneshot::channel();
    if stop_tx.send(reply_tx).is_err() {
        return Ok(());
    }
    reply_rx
        .await
        .unwrap_or(Ok(()))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn copy_game_console(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    session_id: String,
) -> Result<(), String> {
    let output = console.console_text(&session_id)?;
    set_clipboard_text(&output)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn save_game_console(
    app: tauri::AppHandle,
    appearance: tauri::State<'_, Mutex<AppearanceState>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    session_id: String,
) -> Result<String, String> {
    let output = console.console_text(&session_id)?;
    let locale = appearance
        .lock()
        .map(|g| g.current.locale.clone())
        .unwrap_or_else(|_| "en".to_string());
    let title = native_dialog_text(&locale, "consoleSave");
    let filter_name = native_dialog_text(&locale, "consoleLog");

    let mut dialog = rfd::AsyncFileDialog::new()
        .set_title(title)
        .set_file_name("minecraft-console.log")
        .add_filter(filter_name, &["log", "txt"]);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(file) = dialog.save_file().await else {
        return Ok(String::new());
    };
    let dest = file.path().to_path_buf();
    let parent = dest.parent().ok_or_else(|| {
        coded_error("console.saveFailed", "could not save game console", None)
    })?;
    let (mut tmp_file, tmp_path) =
        create_unique_file(parent, ".schema-console-", ".tmp", true).map_err(|e| {
            coded_error("console.saveFailed", "could not save game console", Some(&e))
        })?;
    let mut guard = TempGuard {
        path: Some(tmp_path.clone()),
    };
    use std::io::Write;
    tmp_file
        .write_all(output.as_bytes())
        .and_then(|_| tmp_file.sync_all())
        .map_err(|e| coded_error("console.saveFailed", "could not save game console", Some(&e)))?;
    drop(tmp_file);
    fs::rename(&tmp_path, &dest)
        .map_err(|e| coded_error("console.saveFailed", "could not save game console", Some(&e)))?;
    guard.path = None;
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redactor_masks_tokens_session_and_bearer() {
        let redact = new_console_redactor(&[
            "--username".into(),
            "Steve".into(),
            "--accessToken".into(),
            "secret-access-token".into(),
            "--session".into(),
            "token:legacy-tok:01234567".into(),
        ]);
        let msg = "Auth secret-access-token / legacy-tok Bearer abc.def.ghi --refresh-token=myrefresh";
        let sanitized = redact(msg);
        assert!(!sanitized.contains("secret-access-token"));
        assert!(!sanitized.contains("legacy-tok"));
        assert!(!sanitized.contains("abc.def.ghi"));
        assert!(!sanitized.contains("myrefresh"));
        assert!(sanitized.contains("[redacted]"));
    }

    #[test]
    fn normalizer_handles_log4j_xml_cdata_entities_and_continuations() {
        let out = Arc::new(Mutex::new(Vec::<ConsoleNormalizedLine>::new()));
        let out_ref = out.clone();
        let sanitize = Arc::new(|s: &str| s.to_string());
        let mut norm = ConsoleLogNormalizer::new(sanitize, move |line| {
            out_ref.lock().unwrap().push(line);
        });
        let xml_sample = concat!(
            r#"<log4j:Event logger="net.minecraft.server" timestamp="1700000000000" level="INFO" thread="Server thread">"#,
            r#"<log4j:Message><![CDATA[Started serving on 25565 & <tag>]]></log4j:Message>"#,
            r#"</log4j:Event>"#,
            "\n",
            r#"<log4j:Event logger="Main" timestamp="1700000001000" level="ERROR" thread="Render thread">"#,
            r#"<log4j:Message>Crash &amp; Burn</log4j:Message>"#,
            r#"<log4j:Throwable>java.lang.RuntimeException: boom"#,
            "\n\tat com.example.Foo.bar(Foo.java:42)\n",
            r#"</log4j:Throwable></log4j:Event>"#
        );
        norm.write(xml_sample.as_bytes());
        norm.flush();

        let lines = out.lock().unwrap();
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0].level, "info");
        assert!(lines[0]
            .text
            .contains("[Server thread/net.minecraft.server] Started serving on 25565 & <tag>"));
        assert_eq!(lines[1].level, "error");
        assert!(lines[1].text.contains("[Render thread/Main] Crash & Burn"));
        assert_eq!(lines[2].level, "error");
        assert!(lines[2].text.contains("java.lang.RuntimeException: boom"));
        assert_eq!(lines[3].level, "error");
        assert!(lines[3].text.contains("at com.example.Foo.bar"));
    }

    #[test]
    fn ring_buffer_truncation() {
        let mgr = ConsoleManager::default();
        let tmp = std::env::temp_dir().join(format!("schema-con-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let sid = mgr
            .reserve_game_console(&tmp, "log.txt", &[])
            .unwrap();
        // Fill > CONSOLE_MAX_ENTRIES and check snapshot truncation.
        for i in 0..2050 {
            mgr.append_normalized_line(
                &sid,
                "stdout",
                ConsoleNormalizedLine {
                    text: format!("line {i}"),
                    time: String::new(),
                    level: "info".into(),
                },
            );
        }
        let snap = mgr.get_snapshot(&sid, 0).unwrap();
        assert!(snap.truncated);
        assert_eq!(snap.entries.len(), CONSOLE_BATCH_SIZE);

        let _ = fs::remove_dir_all(&tmp);
    }
}
