use crate::console::{ansi_regex, new_console_redactor, ConsoleManager};
use crate::paths::contained_path;
use regex::Regex;
use serde::Serialize;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::SystemTime;

const CRASH_REPORT_MAX_BYTES: usize = 512 * 1024;
const CRASH_REPORT_MAX_FILES: usize = 128;
const CRASH_EVIDENCE_LIMIT: usize = 4;
const CRASH_EVIDENCE_BYTES: usize = 360;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashAnalysis {
    pub session_id: String,
    pub exit_code: Option<i32>,
    pub stopped_by_user: bool,
    pub code: String,
    pub confidence: String,
    pub mods: Vec<String>,
    pub evidence: Vec<String>,
    pub suggestions: Vec<String>,
    pub truncated: bool,
    pub report_used: bool,
}

fn crash_report_name_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^crash-\d{4}-\d{2}-\d{2}_\d{2}\.\d{2}\.\d{2}-client\.txt$").unwrap()
    })
}

fn crash_mod_id_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)\bmod\s+['"]([^'"\r\n]{1,80})['"]\s*\(([a-z0-9_.-]{1,80})\)"#).unwrap()
    })
}

fn crash_bare_mod_id_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\bmod\s+([a-z][a-z0-9_.-]{0,79})\b").unwrap())
}

fn crash_forge_dependency_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r#"(?i)Mod ID:\s*['"]([a-z0-9_.-]{1,80})['"].*Requested by:\s*['"]([a-z0-9_.-]{1,80})['"].*Actual version:\s*['"]\[MISSING\]['"]"#,
        )
        .unwrap()
    })
}

fn crash_forge_requires_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)\bMod\s+([a-z0-9_.-]{1,80})\s+(?:requires|needs)\s+([a-z0-9_.-]{1,80})\b")
            .unwrap()
    })
}

fn crash_graphics_library_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?i)\b(?:atio[a-z0-9_]*|nvoglv[a-z0-9_]*|ig9icd[a-z0-9_]*|igxelpicd[a-z0-9_]*)\.dll\b|\blibnvidia-glcore\.so\b",
        )
        .unwrap()
    })
}

fn no_symlink_ancestors(directory: &Path) -> bool {
    let mut current = directory.to_path_buf();
    loop {
        let Ok(meta) = fs::symlink_metadata(&current) else {
            return false;
        };
        if !meta.is_dir() || meta.file_type().is_symlink() {
            return false;
        }
        let Some(parent) = current.parent() else {
            break;
        };
        if parent == current {
            break;
        }
        current = parent.to_path_buf();
    }
    true
}

#[cfg(windows)]
fn same_file_handle(lstat_meta: &fs::Metadata, file: &File) -> bool {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let Ok(opened) = file.metadata() else {
        return false;
    };
    if !opened.is_file() || opened.len() != lstat_meta.len() {
        return false;
    }
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe {
        GetFileInformationByHandle(HANDLE(file.as_raw_handle() as _), &mut info).is_ok()
    }
}

#[cfg(not(windows))]
fn same_file_handle(lstat_meta: &fs::Metadata, file: &File) -> bool {
    let Ok(opened) = file.metadata() else {
        return false;
    };
    opened.is_file()
        && opened.len() == lstat_meta.len()
        && opened.modified().ok() == lstat_meta.modified().ok()
}

pub fn recent_session_crash_report(
    directory: &Path,
    pid: u32,
    started_at: Option<SystemTime>,
    ended_at: Option<SystemTime>,
) -> (String, bool) {
    let (Some(started), Some(ended)) = (started_at, ended_at) else {
        return (String::new(), false);
    };
    if ended < started || !no_symlink_ancestors(directory) {
        return (String::new(), false);
    }

    let mut selected: Option<PathBuf> = None;
    let mut newest: Option<SystemTime> = None;
    let mut consider = |path: PathBuf| {
        let Ok(meta) = fs::symlink_metadata(&path) else {
            return;
        };
        if meta.file_type().is_symlink() || !meta.is_file() || meta.len() < 1 {
            return;
        }
        let Ok(mtime) = meta.modified() else {
            return;
        };
        if mtime < started || mtime > ended {
            return;
        }
        if newest.map(|prev| mtime > prev).unwrap_or(true) {
            selected = Some(path);
            newest = Some(mtime);
        }
    };

    if let Ok(reports_dir) = contained_path(directory, "crash-reports") {
        if let Ok(meta) = fs::symlink_metadata(&reports_dir) {
            if meta.is_dir() && !meta.file_type().is_symlink() {
                if let Ok(entries) = fs::read_dir(&reports_dir) {
                    for entry in entries.take(CRASH_REPORT_MAX_FILES).flatten() {
                        let name = entry.file_name();
                        let name_str = name.to_string_lossy();
                        if crash_report_name_regex().is_match(&name_str) {
                            if let Ok(path) =
                                contained_path(directory, &format!("crash-reports/{name_str}"))
                            {
                                consider(path);
                            }
                        }
                    }
                }
            }
        }
    }
    if pid > 0 {
        if let Ok(path) = contained_path(directory, &format!("hs_err_pid{pid}.log")) {
            consider(path);
        }
    }

    let Some(sel) = selected else {
        return (String::new(), false);
    };
    let Ok(rel) = sel.strip_prefix(directory) else {
        return (String::new(), false);
    };
    let Ok(path) = contained_path(directory, &rel.to_string_lossy()) else {
        return (String::new(), false);
    };
    let Ok(meta) = fs::symlink_metadata(&path) else {
        return (String::new(), false);
    };
    let Ok(mtime) = meta.modified() else {
        return (String::new(), false);
    };
    if meta.file_type().is_symlink() || !meta.is_file() || mtime < started || mtime > ended {
        return (String::new(), false);
    }
    let Ok(file) = File::open(&path) else {
        return (String::new(), false);
    };
    if !same_file_handle(&meta, &file) {
        return (String::new(), false);
    }

    let mut data = Vec::new();
    if (&file)
        .take((CRASH_REPORT_MAX_BYTES + 1) as u64)
        .read_to_end(&mut data)
        .is_err()
    {
        return (String::new(), false);
    }
    let truncated = data.len() > CRASH_REPORT_MAX_BYTES;
    if truncated {
        data.truncate(CRASH_REPORT_MAX_BYTES);
    }
    let text = String::from_utf8_lossy(&data).into_owned();
    if !text.contains("---- Minecraft Crash Report ----")
        && !text.contains("A fatal error has been detected by the Java Runtime Environment")
        && !text.contains("There is insufficient memory for the Java Runtime Environment")
    {
        return (String::new(), false);
    }
    (text, truncated)
}

pub fn classify_crash_lines(
    result: &mut CrashAnalysis,
    lines: &[String],
    redact: &(dyn Fn(&str) -> String + Send + Sync),
) {
    result.code = "unknown".to_string();
    result.confidence = "low".to_string();
    result.suggestions = vec!["review-log".to_string()];

    let mut set = |code: &str,
                   confidence: &str,
                   line: &str,
                   mods: Vec<String>,
                   suggestions: Vec<&str>| {
        result.code = code.to_string();
        result.confidence = confidence.to_string();
        result.mods = mods;
        result.evidence = vec![crash_evidence(&redact(line))];
        result.suggestions = suggestions.into_iter().map(String::from).collect();
    };

    // Explicit loader diagnostics take precedence over subsequent exception wrappers.
    for (index, line) in lines.iter().enumerate() {
        let lower = line.to_ascii_lowercase();
        let mods = crash_line_mods(line);
        if mods.len() >= 2
            && (lower.contains("is incompatible with")
                || lower.contains("conflicts with")
                || lower.contains(" breaks "))
        {
            set("mod-conflict", "high", line, mods, vec!["update-mods"]);
            return;
        }
        if mods.len() >= 2
            && lower.contains("requires")
            && (lower.contains("which is missing")
                || lower.contains("but only the wrong version")
                || lower.contains("which can't be loaded"))
        {
            set(
                "missing-dependency",
                "high",
                line,
                mods,
                vec!["install-dependency", "update-mods"],
            );
            return;
        }
        if let Some(caps) = crash_forge_dependency_regex().captures(line) {
            set(
                "missing-dependency",
                "high",
                line,
                vec![caps[2].to_string(), caps[1].to_string()],
                vec!["install-dependency", "update-mods"],
            );
            return;
        }
        if let Some(caps) = crash_forge_requires_regex().captures(line) {
            let mut ctx = lower.clone();
            if let Some(next) = lines.get(index + 1) {
                ctx.push(' ');
                ctx.push_str(&next.to_ascii_lowercase());
            }
            let dep_lower = caps[2].to_ascii_lowercase();
            if ctx.contains("is not installed")
                || ctx.contains(&format!("currently, {dep_lower} is not installed"))
                || ctx.contains("is missing")
            {
                set(
                    "missing-dependency",
                    "high",
                    line,
                    vec![caps[1].to_string(), caps[2].to_string()],
                    vec!["install-dependency", "update-mods"],
                );
                return;
            }
            if ctx.contains(&format!("currently, {dep_lower} is ")) {
                set(
                    "mod-conflict",
                    "high",
                    line,
                    vec![caps[1].to_string(), caps[2].to_string()],
                    vec!["update-mods"],
                );
                return;
            }
        }
    }

    for (index, line) in lines.iter().enumerate() {
        let lower = line.to_ascii_lowercase();
        if lower.contains("unable to create native thread")
            || lower.contains("outofmemoryerror: direct buffer memory")
            || (lower.contains("native memory allocation") && lower.contains("failed"))
            || lower.contains("there is insufficient memory for the java runtime environment")
        {
            set(
                "native-memory",
                "high",
                line,
                Vec::new(),
                vec!["close-apps", "reduce-mods"],
            );
            return;
        }
        if lower.contains("outofmemoryerror") {
            let suggestions = if lower.contains("metaspace")
                || lower.contains("compressed class space")
            {
                vec!["reduce-mods", "check-java"]
            } else {
                vec!["allocate-memory", "reduce-mods"]
            };
            set("memory", "high", line, Vec::new(), suggestions);
            return;
        }
        if lower.contains("unsupportedclassversionerror")
            || lower.contains("has been compiled by a more recent version of the java runtime")
            || lower.contains("unrecognized vm option")
            || (lower.contains("requires version") && lower.contains("'java' (java)"))
        {
            set("java-version", "high", line, Vec::new(), vec!["check-java"]);
            return;
        }
        if lower.contains("glfw error 65542")
            || lower.contains("driver does not appear to support opengl")
            || (lower.contains("failed to create window") && lower.contains("glfw"))
            || lower.contains("pixel format not accelerated")
            || (lower.contains("opengl context") && lower.contains("failed"))
        {
            set(
                "graphics",
                "high",
                line,
                Vec::new(),
                vec!["update-drivers", "disable-shaders"],
            );
            return;
        }
        if lower.contains("problematic frame") {
            let mut ctx = line.clone();
            if let Some(next) = lines.get(index + 1) {
                ctx.push(' ');
                ctx.push_str(next);
            }
            if crash_graphics_library_regex().is_match(&ctx) {
                set(
                    "graphics",
                    "medium",
                    &ctx,
                    Vec::new(),
                    vec!["update-drivers", "disable-shaders"],
                );
                return;
            }
        }
    }

    for line in lines.iter().rev() {
        if result.evidence.len() >= CRASH_EVIDENCE_LIMIT {
            break;
        }
        let lower = line.to_ascii_lowercase();
        if lower.contains("exception") || lower.contains("error") || lower.contains("fatal") {
            result.evidence.push(crash_evidence(&redact(line)));
        }
    }
}

fn crash_line_mods(line: &str) -> Vec<String> {
    let mut mods = Vec::new();
    for caps in crash_mod_id_regex().captures_iter(line).take(6) {
        let id = caps[2].to_ascii_lowercase();
        if !mods.contains(&id) {
            mods.push(id);
        }
    }
    if mods.is_empty() {
        for caps in crash_bare_mod_id_regex().captures_iter(line).take(6) {
            let id = caps[1].to_ascii_lowercase();
            if !mods.contains(&id) {
                mods.push(id);
            }
        }
    }
    mods
}

fn crash_evidence(line: &str) -> String {
    let cleaned_ansi = ansi_regex().replace_all(line, "");
    let filtered: String = cleaned_ansi
        .chars()
        .filter(|&c| (c as u32 >= 32 || c == '\t') && c as u32 != 127)
        .collect();
    let trimmed = filtered.trim();
    if trimmed.len() > CRASH_EVIDENCE_BYTES {
        let mut end = CRASH_EVIDENCE_BYTES;
        while end > 0 && !trimmed.is_char_boundary(end) {
            end -= 1;
        }
        format!("{}…", &trimmed[..end])
    } else {
        trimmed.to_string()
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn analyze_game_crash(
    console: tauri::State<'_, Arc<ConsoleManager>>,
    session_id: String,
) -> Result<CrashAnalysis, String> {
    let ctx = console.crash_context(&session_id)?;
    let mut result = CrashAnalysis {
        session_id: ctx.session_id,
        exit_code: ctx.exit_code,
        stopped_by_user: ctx.stopped_by_user,
        code: "not-crashed".to_string(),
        confidence: "high".to_string(),
        mods: Vec::new(),
        evidence: Vec::new(),
        suggestions: Vec::new(),
        truncated: false,
        report_used: false,
    };
    if ctx.running || ctx.stopped_by_user || matches!(ctx.exit_code, None | Some(0)) {
        return Ok(result);
    }

    result.truncated = ctx.truncated;
    let mut lines = ctx.lines;
    let (report, rep_truncated) =
        recent_session_crash_report(&ctx.directory, ctx.pid, ctx.started_at, ctx.ended_at);
    if !report.is_empty() {
        for raw_line in report.split('\n') {
            lines.push((ctx.redact)(raw_line));
        }
        result.report_used = true;
        result.truncated = result.truncated || rep_truncated;
    }

    let fallback = new_console_redactor(&[]);
    let redactor: &(dyn Fn(&str) -> String + Send + Sync) = if lines.is_empty() {
        fallback.as_ref()
    } else {
        ctx.redact.as_ref()
    };
    classify_crash_lines(&mut result, &lines, redactor);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn classifies_mod_conflict_dependency_memory_and_redacts_secrets() {
        let redact = new_console_redactor(&["--accessToken".into(), "top-secret-tok".into()]);

        let mut conflict = CrashAnalysis {
            session_id: "s".into(),
            exit_code: Some(1),
            stopped_by_user: false,
            code: String::new(),
            confidence: String::new(),
            mods: Vec::new(),
            evidence: Vec::new(),
            suggestions: Vec::new(),
            truncated: false,
            report_used: false,
        };
        classify_crash_lines(
            &mut conflict,
            &["Mod 'Sodium' (sodium) is incompatible with mod 'OptiFabric' (optifabric) token=top-secret-tok".into()],
            redact.as_ref(),
        );
        assert_eq!(conflict.code, "mod-conflict");
        assert_eq!(conflict.confidence, "high");
        assert_eq!(conflict.mods, vec!["sodium", "optifabric"]);
        assert!(!conflict.evidence[0].contains("top-secret-tok"));

        let mut oom = conflict.clone();
        oom.mods.clear();
        classify_crash_lines(
            &mut oom,
            &["java.lang.OutOfMemoryError: Java heap space".into()],
            redact.as_ref(),
        );
        assert_eq!(oom.code, "memory");
        assert!(oom.suggestions.contains(&"allocate-memory".to_string()));
    }

    #[test]
    fn scans_only_crash_reports_in_session_window() {
        let tmp = std::env::temp_dir().canonicalize().unwrap().join(format!("schema-crash-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let reports = tmp.join("crash-reports");
        fs::create_dir_all(&reports).unwrap();

        let started = SystemTime::now() - Duration::from_secs(10);
        let valid_report = reports.join("crash-2026-01-01_12.00.00-client.txt");
        fs::write(&valid_report, "---- Minecraft Crash Report ----\njava.lang.UnsupportedClassVersionError: compiled by 65").unwrap();
        // Ignored filename
        fs::write(reports.join("arbitrary.txt"), "---- Minecraft Crash Report ----\n").unwrap();
        let ended = SystemTime::now() + Duration::from_secs(10);

        let (text, truncated) = recent_session_crash_report(&tmp, 999, Some(started), Some(ended));
        assert!(!truncated);
        assert!(text.contains("UnsupportedClassVersionError"));

        let _ = fs::remove_dir_all(&tmp);
    }
}
