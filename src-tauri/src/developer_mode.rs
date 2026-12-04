use crate::auth::AuthRuntime;
use crate::console::ConsoleManager;
use crate::dialogs::open_directory_in_shell;
use crate::error::coded_error;
use crate::java::{
    read_install_record_data, resolve_loader_java_runtime, InstalledInstance, JavaRuntimeStatus,
};
use crate::launch::{
    prepare_installed_launch_internal, validate_launch, without_account_overrides,
    InstalledLaunchRequest,
};
use crate::minecraft::InstallRecord;
use crate::paths::{config_dir, contained_path, installation_root, safe_name};
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, OnceLock};

const DEVELOPER_MAX_AUDIT_FILES: usize = 4096;
const DEVELOPER_MAX_AUDIT_ISSUES: usize = 200;
const DEVELOPER_MAX_AUDIT_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const DEVELOPER_MAX_ARGUMENTS: usize = 512;
const DEVELOPER_MAX_ARG_BYTES: usize = 16 * 1024;
const DEVELOPER_MAX_ARGS_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeveloperRequest {
    pub instance_id: String,
    pub game_directory: String,
    pub java_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeveloperDiagnostics {
    pub launcher_version: String,
    pub runtime_version: String,
    pub platform: String,
    pub arch: String,
    pub config_path: String,
    pub root_directory: String,
    pub java: JavaRuntimeStatus,
    pub instance: Option<InstalledInstance>,
    pub class_path_count: usize,
    pub tracked_files: usize,
    pub console_sessions: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeveloperFileIssue {
    pub path: String,
    pub code: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeveloperVerification {
    pub checked_files: usize,
    pub total_files: usize,
    pub complete: bool,
    pub issues: Vec<DeveloperFileIssue>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeveloperLaunchPreview {
    pub java_path: String,
    pub working_directory: String,
    pub main_class: String,
    #[serde(rename = "memoryMB")]
    pub memory_mb: i32,
    pub java_args: Vec<String>,
    pub game_args: Vec<String>,
    pub class_path: Vec<String>,
    pub command: String,
    pub auto_tune_applied: bool,
}

fn require_developer_mode() -> Result<(), String> {
    let c_dir = config_dir().map_err(|e: String| {
        coded_error("developer.disabled", "could not locate config directory", Some(&e))
    })?;
    let config_file = c_dir.join("schema.json");
    if !config_file.is_file() {
        return Err(coded_error(
            "developer.disabled",
            "enable Developer mode in Settings before using developer tools",
            None,
        ));
    }
    let data = std::fs::read(&config_file).map_err(|_| {
        coded_error(
            "developer.disabled",
            "enable Developer mode in Settings before using developer tools",
            None,
        )
    })?;
    let val: serde_json::Value = serde_json::from_slice(&data).map_err(|_| {
        coded_error(
            "developer.disabled",
            "enable Developer mode in Settings before using developer tools",
            None,
        )
    })?;
    let enabled = val
        .get("settings")
        .and_then(|s| s.get("developerMode"))
        .and_then(|d| d.as_bool())
        .unwrap_or(false);
    if !enabled {
        return Err(coded_error(
            "developer.disabled",
            "enable Developer mode in Settings before using developer tools",
            None,
        ));
    }
    Ok(())
}

fn validate_developer_arguments(groups: &[&[String]]) -> Result<(), String> {
    let mut count = 0;
    let mut size = 0;
    for g in groups {
        count += g.len();
        if count > DEVELOPER_MAX_ARGUMENTS {
            return Err(coded_error(
                "developer.arguments",
                "too many custom arguments to preview",
                None,
            ));
        }
        for arg in *g {
            size += arg.len();
            if arg.len() > DEVELOPER_MAX_ARG_BYTES || size > DEVELOPER_MAX_ARGS_BYTES || arg.contains('\0') {
                return Err(coded_error(
                    "developer.arguments",
                    "custom launch arguments exceed the preview limits",
                    None,
                ));
            }
        }
    }
    Ok(())
}

fn quote_developer_argument(arg: &str) -> String {
    if !arg.is_empty()
        && !arg.contains([
            ' ', '\t', '\r', '\n', '"', '\'', '&', '|', '<', '>', '(', ')', ';', '$', '`', '^', '%',
            '!',
        ])
    {
        return arg.to_string();
    }
    if !cfg!(windows) {
        return format!("'{}'", arg.replace('\'', "'\\''"));
    }
    let mut result = String::with_capacity(arg.len() + 2);
    result.push('"');
    let mut backslashes = 0;
    for c in arg.chars() {
        if c == '\\' {
            backslashes += 1;
            continue;
        }
        if c == '"' {
            result.push_str(&"\\".repeat(backslashes * 2 + 1));
        } else {
            result.push_str(&"\\".repeat(backslashes));
        }
        backslashes = 0;
        result.push(c);
    }
    result.push_str(&"\\".repeat(backslashes * 2));
    result.push('"');
    result
}

static TOKEN_RE: OnceLock<Regex> = OnceLock::new();

fn redact_developer_string(s: &str) -> String {
    let re = TOKEN_RE.get_or_init(|| {
        Regex::new(r#"(?i)(?:token|password|secret|authorization|key|session)\s*[=:]\s*([^\s,"'&;]+)"#)
            .unwrap()
    });
    re.replace_all(s, "[redacted]").to_string()
}

#[tauri::command]
pub async fn get_developer_diagnostics(
    console_state: tauri::State<'_, Arc<ConsoleManager>>,
    request: DeveloperRequest,
) -> Result<DeveloperDiagnostics, String> {
    require_developer_mode()?;

    let c_dir = config_dir().map_err(|e| {
        coded_error("developer.config", "could not locate config directory", Some(&e.to_string()))
    })?;
    let config_path = c_dir.join("schema.json").to_string_lossy().to_string();
    let root = installation_root(&request.game_directory)?;
    let root_directory = root.to_string_lossy().to_string();

    let mut instance_opt: Option<InstalledInstance> = None;
    let mut class_path_count = 0;
    let mut tracked_files = 0;
    let mut required_java = 0;
    let mut loader = String::new();

    if !request.instance_id.is_empty() && safe_name(&request.instance_id) {
        if let Ok((Some(raw), _)) = read_install_record_data(&request.instance_id, &request.game_directory) {
            if let Ok(rec) = serde_json::from_slice::<InstallRecord>(&raw) {
                class_path_count = rec.class_path.len();
                tracked_files = rec.files.len();
                required_java = rec.instance.java_major;
                loader = rec.instance.loader.clone();
                instance_opt = Some(rec.instance);
            }
        }
    }

    let java_status = resolve_loader_java_runtime(&request.java_path, required_java, &loader)
        .await
        .unwrap_or(JavaRuntimeStatus {
            available: false,
            path: request.java_path.clone(),
            major: 0,
            required_major: required_java,
        });

    let console_sessions = console_state.session_count();

    Ok(DeveloperDiagnostics {
        launcher_version: env!("CARGO_PKG_VERSION").to_string(),
        runtime_version: "tauri/rustc".to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        config_path,
        root_directory,
        java: java_status,
        instance: instance_opt,
        class_path_count,
        tracked_files,
        console_sessions,
    })
}

#[tauri::command]
pub async fn verify_developer_instance(
    request: DeveloperRequest,
) -> Result<DeveloperVerification, String> {
    require_developer_mode()?;

    if !safe_name(&request.instance_id) {
        return Err(coded_error("install.invalid", "invalid instance identifier", None));
    }
    let root = installation_root(&request.game_directory)?;

    let (raw, _) = match read_install_record_data(&request.instance_id, &request.game_directory)? {
        (Some(r), root) => (r, root),
        (None, _) => {
            return Err(coded_error(
                "install.notInstalled",
                "this instance has no completed installation record",
                None,
            ));
        }
    };
    let record: InstallRecord = serde_json::from_slice(&raw).map_err(|e| {
        coded_error("install.corrupt", "could not parse install record", Some(&e.to_string()))
    })?;

    let total_files = record.files.len();
    let mut issues = Vec::new();
    let mut checked_files = 0;
    let mut hashed_bytes: u64 = 0;

    for (index, file_entry) in record.files.iter().enumerate() {
        if checked_files >= DEVELOPER_MAX_AUDIT_FILES || issues.len() >= DEVELOPER_MAX_AUDIT_ISSUES {
            break;
        }

        let p = Path::new(&file_entry.path);
        let rel = match p.strip_prefix(&root) {
            Ok(r) => r.to_string_lossy().replace('\\', "/"),
            Err(_) => {
                checked_files += 1;
                issues.push(DeveloperFileIssue {
                    path: format!(".schema-install.json (file #{})", index + 1),
                    code: "pathUnsafe".to_string(),
                });
                continue;
            }
        };

        let label = rel.clone();
        let target_path = match contained_path(&root, &rel) {
            Ok(tp) => tp,
            Err(_) => {
                checked_files += 1;
                issues.push(DeveloperFileIssue {
                    path: label,
                    code: "pathUnsafe".to_string(),
                });
                continue;
            }
        };

        if file_entry.size < 0 {
            checked_files += 1;
            issues.push(DeveloperFileIssue {
                path: label,
                code: "metadataInvalid".to_string(),
            });
            continue;
        }

        let meta = match target_path.symlink_metadata() {
            Ok(m) => m,
            Err(_) => {
                checked_files += 1;
                issues.push(DeveloperFileIssue {
                    path: label,
                    code: "missing".to_string(),
                });
                continue;
            }
        };

        if !meta.is_file() {
            checked_files += 1;
            issues.push(DeveloperFileIssue {
                path: label,
                code: "notRegular".to_string(),
            });
            continue;
        }

        if file_entry.size > 0 && meta.len() != file_entry.size as u64 {
            checked_files += 1;
            issues.push(DeveloperFileIssue {
                path: label,
                code: "sizeMismatch".to_string(),
            });
            continue;
        }

        if !file_entry.sha1.is_empty() {
            let remaining = DEVELOPER_MAX_AUDIT_BYTES.saturating_sub(hashed_bytes);
            if meta.len() > remaining {
                break;
            }

            match File::open(&target_path) {
                Ok(mut f) => {
                    let mut hasher = Sha1::new();
                    let mut buf = [0u8; 16 * 1024];
                    let mut read_err = false;
                    let mut file_hashed = 0u64;
                    loop {
                        match f.read(&mut buf) {
                            Ok(0) => break,
                            Ok(n) => {
                                hasher.update(&buf[..n]);
                                file_hashed += n as u64;
                            }
                            Err(_) => {
                                read_err = true;
                                break;
                            }
                        }
                    }
                    hashed_bytes += file_hashed;

                    if !read_err {
                        let actual_hash = hex::encode(hasher.finalize());
                        if !actual_hash.eq_ignore_ascii_case(&file_entry.sha1) {
                            issues.push(DeveloperFileIssue {
                                path: label,
                                code: "hashMismatch".to_string(),
                            });
                        }
                    } else {
                        issues.push(DeveloperFileIssue {
                            path: label,
                            code: "unreadable".to_string(),
                        });
                    }
                }
                Err(_) => {
                    issues.push(DeveloperFileIssue {
                        path: label,
                        code: "unreadable".to_string(),
                    });
                }
            }
        }

        checked_files += 1;
    }

    let complete = checked_files == total_files;
    Ok(DeveloperVerification {
        checked_files,
        total_files,
        complete,
        issues,
    })
}

#[tauri::command]
pub async fn preview_developer_launch(
    auth_runtime: tauri::State<'_, Arc<AuthRuntime>>,
    mut request: InstalledLaunchRequest,
) -> Result<DeveloperLaunchPreview, String> {
    require_developer_mode()?;

    let custom_java_args = request.java_args.clone();
    let custom_game_args = request.game_args.clone();

    validate_developer_arguments(&[&custom_java_args, &custom_game_args])?;

    request.username = "Developer".to_string();
    request.account_id.clear();
    request.auto_tune = false;
    request.game_args = without_account_overrides(&custom_game_args);

    let prepared = prepare_installed_launch_internal(&auth_runtime, request, None).await?;
    let java_args = prepared.java_args.clone();
    let game_args = prepared.args.clone();

    validate_developer_arguments(&[&java_args, &game_args])?;

    let (java, directory, class_path) = validate_launch(&prepared).await?;

    let java_path = redact_developer_string(&java);
    let working_directory = redact_developer_string(&directory.to_string_lossy());
    let main_class = redact_developer_string(prepared.main_class.trim());
    let memory_mb = prepared.memory_mb;

    let redacted_java_args: Vec<String> = java_args.iter().map(|a| redact_developer_string(a)).collect();
    let redacted_game_args: Vec<String> = game_args.iter().map(|a| redact_developer_string(a)).collect();
    let redacted_class_path: Vec<String> = class_path.iter().map(|a| redact_developer_string(a)).collect();

    let cp_sep = if cfg!(windows) { ";" } else { ":" };
    let joined_cp = redacted_class_path.join(cp_sep);

    let mut cmd_parts = vec![quote_developer_argument(&java_path)];
    for arg in &redacted_java_args {
        cmd_parts.push(quote_developer_argument(arg));
    }
    cmd_parts.push(format!("-Xmx{}M", memory_mb));
    cmd_parts.push("-cp".to_string());
    cmd_parts.push(quote_developer_argument(&joined_cp));
    cmd_parts.push(quote_developer_argument(&main_class));
    for arg in &redacted_game_args {
        cmd_parts.push(quote_developer_argument(arg));
    }

    let command = cmd_parts.join(" ");

    Ok(DeveloperLaunchPreview {
        java_path,
        working_directory,
        main_class,
        memory_mb,
        java_args: redacted_java_args,
        game_args: redacted_game_args,
        class_path: redacted_class_path,
        command,
        auto_tune_applied: false,
    })
}

#[tauri::command]
pub async fn open_developer_directory(
    request: DeveloperRequest,
    target: String,
) -> Result<(), String> {
    require_developer_mode()?;

    if target == "config" {
        let c_dir = config_dir().map_err(|e| {
            coded_error("developer.target", "could not locate config directory", Some(&e.to_string()))
        })?;
        return open_directory_in_shell(&c_dir);
    }

    let root = installation_root(&request.game_directory)?;
    let relative = match target.as_str() {
        "libraries" | "versions" => target.clone(),
        "instance" | "mods" | "game-config" | "logs" | "crash-reports" => {
            if !safe_name(&request.instance_id) {
                return Err(coded_error("install.invalid", "invalid instance identifier", None));
            }
            let mut rel = format!("instances/{}", request.instance_id);
            if target == "game-config" {
                rel.push_str("/config");
            } else if target != "instance" {
                rel.push('/');
                rel.push_str(&target);
            }
            rel
        }
        _ => return Err(coded_error("developer.target", "unsupported developer directory target", None)),
    };

    let path = contained_path(&root, &relative)?;
    if !path.is_dir() {
        return Err(coded_error("dialog.directoryMissing", "the requested directory does not exist", None));
    }

    open_directory_in_shell(&path)
}
