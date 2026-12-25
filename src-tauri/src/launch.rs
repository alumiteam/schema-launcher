use crate::auth::{
    account_auth_session, alternative_auth_java_args, offline_identity,
    resolve_account_for_launch, AuthRuntime, LaunchIdentity,
};
use crate::background::{show_launcher_window, trim_launcher_memory};
use crate::console::{
    remember_instance_process, ConsoleLogNormalizer, ConsoleManager, GameConsoleSink, LaunchExit,
    LaunchResult,
};
use crate::credentials::AuthState;
use crate::downloads::InstallJobs;
use crate::error::coded_error;
use crate::java::{
    resolve_java_executable, resolve_java_runtime,
    resolve_loader_java_runtime,
};
use crate::minecraft::{read_install_record, rules_allow, CatalogLock};
use crate::network::verify_file;
use crate::paths::{contained_path, existing_directory};
use idna;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::net::{IpAddr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::mpsc;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledLaunchRequest {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub close_launcher_after_launch: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub server_address: String,
    #[serde(default)]
    pub account_id: String,
    #[serde(default)]
    pub instance_id: String,
    #[serde(default)]
    pub game_directory: String,
    #[serde(default)]
    pub java_path: String,
    #[serde(default)]
    pub username: String,
    #[serde(default, rename = "memoryMB")]
    pub memory_mb: i32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub game_args: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub java_args: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto_tune: bool,
    #[serde(default, skip_serializing_if = "String::is_empty", rename = "preferredGC")]
    pub preferred_gc: String,
    /// Set only after the player confirmed "launch anyway" for blocking mod conflicts.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ignore_mod_conflicts: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchRequest {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub close_launcher_after_launch: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub account_id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub username: String,
    #[serde(default)]
    pub java_path: String,
    #[serde(default)]
    pub game_directory: String,
    #[serde(default, rename = "memoryMB")]
    pub memory_mb: i32,
    #[serde(default)]
    pub main_class: String,
    #[serde(default)]
    pub class_path: Vec<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub java_args: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub server_address: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub minecraft_version: String,
    /// Set only after the player confirmed "launch anyway" for blocking mod conflicts.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ignore_mod_conflicts: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MinecraftServerAddress {
    pub host: String,
    pub port: u16,
    pub explicit_port: bool,
}

impl MinecraftServerAddress {
    pub fn canonical(&self) -> String {
        if !self.explicit_port && self.host.parse::<IpAddr>().is_err() {
            return self.host.clone();
        }
        if self.host.parse::<Ipv6Addr>().is_ok() {
            format!("[{}]:{}", self.host, self.port)
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }
}

pub fn parse_minecraft_server_address(input: &str) -> Result<MinecraftServerAddress, String> {
    let trimmed = input.trim();
    if trimmed.is_empty()
        || trimmed.len() > 320
        || trimmed
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
        || trimmed.contains(['/', '\\', '@', '?', '#', '%'])
    {
        return Err(coded_error(
            "server.addressInvalid",
            "enter a server hostname or IP address with an optional port",
            None,
        ));
    }

    let mut host = trimmed;
    let mut port: u16 = 25565;
    let mut explicit_port = false;

    if trimmed.starts_with('[') && trimmed.ends_with(']') {
        host = &trimmed[1..trimmed.len() - 1];
    } else if trimmed.starts_with('[') || trimmed.matches(':').count() == 1 {
        let (parsed_host, port_str) = if trimmed.starts_with('[') {
            let Some(end_bracket) = trimmed.find(']') else {
                return Err(coded_error(
                    "server.addressInvalid",
                    "invalid server address or port",
                    None,
                ));
            };
            let rest = &trimmed[end_bracket + 1..];
            let Some(p) = rest.strip_prefix(':') else {
                return Err(coded_error(
                    "server.addressInvalid",
                    "invalid server address or port",
                    None,
                ));
            };
            (&trimmed[1..end_bracket], p)
        } else {
            let Some((h, p)) = trimmed.split_once(':') else {
                return Err(coded_error(
                    "server.addressInvalid",
                    "invalid server address or port",
                    None,
                ));
            };
            (h, p)
        };
        if port_str.is_empty() || !port_str.bytes().all(|b| b.is_ascii_digit()) {
            if port_str.is_empty() {
                return Err(coded_error(
                    "server.addressInvalid",
                    "invalid server address or port",
                    None,
                ));
            }
            return Err(coded_error(
                "server.portInvalid",
                "server port must be between 1 and 65535",
                None,
            ));
        }
        let Ok(port_num) = port_str.parse::<u16>() else {
            return Err(coded_error(
                "server.portInvalid",
                "server port must be between 1 and 65535",
                None,
            ));
        };
        if port_num == 0 {
            return Err(coded_error(
                "server.portInvalid",
                "server port must be between 1 and 65535",
                None,
            ));
        }
        host = parsed_host;
        port = port_num;
        explicit_port = true;
    }

    if let Ok(ip) = host.parse::<IpAddr>() {
        return Ok(MinecraftServerAddress {
            host: ip.to_string(),
            port,
            explicit_port,
        });
    }
    if host.contains([':', '[', ']']) || trimmed.starts_with('[') {
        return Err(coded_error(
            "server.addressInvalid",
            "invalid IP address",
            None,
        ));
    }

    let without_trailing_dot = host.strip_suffix('.').unwrap_or(host);
    let ascii = idna::domain_to_ascii(without_trailing_dot).map_err(|_| {
        coded_error("server.addressInvalid", "invalid server hostname", None)
    })?;
    if ascii.is_empty() || ascii.len() > 253 {
        return Err(coded_error(
            "server.addressInvalid",
            "invalid server hostname",
            None,
        ));
    }
    for label in ascii.split('.') {
        if label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err(coded_error(
                "server.addressInvalid",
                "invalid server hostname",
                None,
            ));
        }
    }

    Ok(MinecraftServerAddress {
        host: ascii.to_ascii_lowercase(),
        port,
        explicit_port,
    })
}

fn snapshot_version_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(\d{2})w(\d{2})[a-z]$").unwrap())
}

pub fn minecraft_supports_quick_play(version: &str) -> bool {
    if let Some(caps) = snapshot_version_regex().captures(version) {
        let year = caps[1].parse::<i32>().unwrap_or(0);
        let week = caps[2].parse::<i32>().unwrap_or(0);
        return (1..=53).contains(&week) && (year > 23 || (year == 23 && week >= 14));
    }
    let mut parts = version.split('.');
    let Some(major_str) = parts.next() else {
        return false;
    };
    let Some(minor_part) = parts.next() else {
        return false;
    };
    let Ok(major) = major_str.parse::<i32>() else {
        return false;
    };
    let Some(minor_digits) = minor_part
        .split(|c: char| !c.is_ascii_digit())
        .find(|s| !s.is_empty())
    else {
        return false;
    };
    let Ok(minor) = minor_digits.parse::<i32>() else {
        return false;
    };
    major > 1 || (major == 1 && minor >= 20)
}

pub fn merge_server_game_arguments(
    arguments: &[String],
    input: &str,
    minecraft_version: &str,
) -> Result<Vec<String>, String> {
    if input.trim().is_empty() {
        return Ok(arguments.to_vec());
    }
    let address = parse_minecraft_server_address(input)?;
    let mut modern = minecraft_supports_quick_play(minecraft_version);
    for arg in arguments {
        if arg == "--quickPlayMultiplayer" || arg.starts_with("--quickPlayMultiplayer=") {
            modern = true;
        }
    }
    let mut result = Vec::with_capacity(arguments.len() + 4);
    let mut i = 0;
    while i < arguments.len() {
        let arg = &arguments[i];
        if matches!(
            arg.as_str(),
            "--server"
                | "--port"
                | "--quickPlayMultiplayer"
                | "--quickPlaySingleplayer"
                | "--quickPlayRealms"
        ) {
            if i + 1 < arguments.len() && !arguments[i + 1].starts_with("--") {
                i += 1;
            }
            i += 1;
            continue;
        }
        if arg.starts_with("--server=")
            || arg.starts_with("--port=")
            || arg.starts_with("--quickPlayMultiplayer=")
            || arg.starts_with("--quickPlaySingleplayer=")
            || arg.starts_with("--quickPlayRealms=")
        {
            i += 1;
            continue;
        }
        result.push(arg.clone());
        i += 1;
    }
    if modern {
        result.push("--quickPlayMultiplayer".to_string());
        result.push(address.canonical());
    } else {
        result.push("--server".to_string());
        result.push(address.host);
        result.push("--port".to_string());
        result.push(address.port.to_string());
    }
    Ok(result)
}

fn argument_token_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\$\{([^}]+)\}").unwrap())
}

pub fn resolve_tokens(value: &str, tokens: &HashMap<&str, String>) -> Result<String, String> {
    let mut missing: Option<String> = None;
    let replaced = argument_token_regex().replace_all(value, |caps: &regex::Captures| {
        let key = &caps[1];
        if let Some(resolved) = tokens.get(key) {
            resolved.clone()
        } else {
            missing = Some(key.to_string());
            caps[0].to_string()
        }
    });
    if let Some(key) = missing {
        return Err(coded_error(
            "launch.metadata",
            &format!("unsupported Minecraft launch placeholder: {key}"),
            None,
        ));
    }
    Ok(replaced.into_owned())
}

pub fn resolve_arguments(
    arguments: &[Value],
    tokens: &HashMap<&str, String>,
) -> Result<Vec<String>, String> {
    let mut result = Vec::new();
    for arg in arguments {
        if let Some(text) = arg.as_str() {
            result.push(resolve_tokens(text, tokens)?);
            continue;
        }
        #[derive(Deserialize)]
        struct ConditionalArg {
            #[serde(default)]
            rules: Vec<crate::minecraft::MinecraftRule>,
            value: Value,
        }
        let cond: ConditionalArg = serde_json::from_value(arg.clone()).map_err(|e| {
            coded_error(
                "launch.metadata",
                "invalid Minecraft launch argument",
                Some(&e),
            )
        })?;
        if !rules_allow(&cond.rules, None) {
            continue;
        }
        let values: Vec<String> = if let Some(single) = cond.value.as_str() {
            vec![single.to_string()]
        } else if let Some(arr) = cond.value.as_array() {
            let mut list = Vec::with_capacity(arr.len());
            for item in arr {
                let Some(s) = item.as_str() else {
                    return Err(coded_error(
                        "launch.metadata",
                        "invalid conditional Minecraft argument",
                        None,
                    ));
                };
                list.push(s.to_string());
            }
            list
        } else {
            return Err(coded_error(
                "launch.metadata",
                "invalid conditional Minecraft argument",
                None,
            ));
        };
        for val in values {
            result.push(resolve_tokens(&val, tokens)?);
        }
    }
    Ok(result)
}

pub fn merge_game_arguments(base: &[String], extra: &[String]) -> Vec<String> {
    let option_key = |value: &str| -> String {
        if !value.starts_with("--") {
            return String::new();
        }
        value.split_once('=').map(|(k, _)| k).unwrap_or(value).to_string()
    };
    let mut keys = HashSet::new();
    for value in extra {
        let key = option_key(value);
        if !key.is_empty() {
            keys.insert(key);
        }
    }
    let mut result = Vec::with_capacity(base.len() + extra.len());
    let mut i = 0;
    while i < base.len() {
        let value = &base[i];
        let key = option_key(value);
        if !key.is_empty() && keys.contains(&key) {
            if !value.contains('=') && i + 1 < base.len() && option_key(&base[i + 1]).is_empty() {
                i += 1;
            }
            i += 1;
            continue;
        }
        result.push(value.clone());
        i += 1;
    }
    result.extend(extra.iter().cloned());
    result
}

pub fn without_account_overrides(arguments: &[String]) -> Vec<String> {
    let mut result = Vec::with_capacity(arguments.len());
    let mut i = 0;
    while i < arguments.len() {
        let argument = &arguments[i];
        let key = argument
            .split_once('=')
            .map(|(k, _)| k)
            .unwrap_or(argument)
            .to_ascii_lowercase();
        if matches!(
            key.as_str(),
            "--username"
                | "--uuid"
                | "--accesstoken"
                | "--usertype"
                | "--userproperties"
                | "--xuid"
                | "--clientid"
                | "--session"
        ) {
            if !argument.contains('=')
                && i + 1 < arguments.len()
                && !arguments[i + 1].starts_with("--")
            {
                i += 1;
            }
        } else {
            result.push(argument.clone());
        }
        i += 1;
    }
    result
}

pub fn merge_account_game_arguments(
    arguments: &[String],
    identity: &LaunchIdentity,
) -> Vec<String> {
    let mut present = HashSet::new();
    for argument in arguments {
        let key = argument
            .split_once('=')
            .map(|(k, _)| k)
            .unwrap_or(argument)
            .to_ascii_lowercase();
        present.insert(key);
    }
    let mut result = without_account_overrides(arguments);
    result.push("--username".to_string());
    result.push(identity.username.clone());
    let legacy_session = present.contains("--session")
        && !present.contains("--uuid")
        && !present.contains("--accesstoken")
        && !present.contains("--usertype");
    if !legacy_session {
        result.push("--uuid".to_string());
        result.push(identity.uuid.clone());
        result.push("--accessToken".to_string());
        result.push(identity.access_token.clone());
        result.push("--userType".to_string());
        result.push(identity.user_type.clone());
    }
    if present.contains("--xuid") {
        result.push("--xuid".to_string());
        result.push(identity.xuid.clone());
    }
    if present.contains("--clientid") {
        result.push("--clientId".to_string());
        result.push(identity.client_id.clone());
    }
    if present.contains("--userproperties") {
        result.push("--userProperties".to_string());
        result.push("{}".to_string());
    }
    if present.contains("--session") {
        result.push("--session".to_string());
        result.push(account_auth_session(identity));
    }
    result
}

pub fn split_metadata_arguments(value: &str) -> Result<Vec<String>, String> {
    let mut result = Vec::new();
    let mut token = String::new();
    let mut quote: Option<char> = None;
    let mut escape = false;
    let mut have = false;
    for ch in value.chars() {
        if escape {
            token.push(ch);
            escape = false;
            have = true;
            continue;
        }
        if ch == '\\' && quote == Some('"') {
            escape = true;
            continue;
        }
        if let Some(q) = quote {
            if ch == q {
                quote = None;
            } else {
                token.push(ch);
            }
            have = true;
            continue;
        }
        if ch == '"' || ch == '\'' {
            quote = Some(ch);
            have = true;
            continue;
        }
        if matches!(ch, ' ' | '\t' | '\r' | '\n') {
            if have {
                result.push(std::mem::take(&mut token));
                have = false;
            }
            continue;
        }
        token.push(ch);
        have = true;
    }
    if quote.is_some() || escape {
        return Err(coded_error(
            "launch.metadata",
            "unclosed quote in legacy Minecraft arguments",
            None,
        ));
    }
    if have {
        result.push(token);
    }
    Ok(result)
}

#[cfg(any(target_os = "linux", test))]
fn parse_proc_meminfo_mb(text: &str) -> (i32, i32) {
    let mut total_kib: Option<u64> = None;
    let mut avail_kib: Option<u64> = None;
    let mut free_kib: u64 = 0;
    let mut buffers_kib: u64 = 0;
    let mut cached_kib: u64 = 0;

    for line in text.lines() {
        let Some((key, rest)) = line.split_once(':') else {
            continue;
        };
        let value = rest
            .split_whitespace()
            .next()
            .and_then(|v| v.parse::<u64>().ok());
        let Some(kib) = value else {
            continue;
        };
        match key {
            "MemTotal" => total_kib = Some(kib),
            "MemAvailable" => avail_kib = Some(kib),
            "MemFree" => free_kib = kib,
            "Buffers" => buffers_kib = kib,
            "Cached" => cached_kib = kib,
            _ => {}
        }
    }

    let Some(total) = total_kib else {
        return (0, 0);
    };
    let avail = avail_kib.unwrap_or_else(|| free_kib.saturating_add(buffers_kib).saturating_add(cached_kib));
    let total_mb = (total / 1024).min(i32::MAX as u64) as i32;
    let avail_mb = (avail / 1024).min(total_mb.max(0) as u64) as i32;
    (total_mb, avail_mb)
}

#[cfg(any(target_os = "macos", test))]
fn parse_macos_vm_stat_available_mb(text: &str) -> i32 {
    let mut page_size: u64 = 4096;
    let mut pages: u64 = 0;

    for line in text.lines() {
        if let Some(rest) = line.split("page size of ").nth(1) {
            if let Some(bytes) = rest.split_whitespace().next().and_then(|s| s.parse::<u64>().ok()) {
                if bytes > 0 {
                    page_size = bytes;
                }
            }
            continue;
        }
        let Some((label, rest)) = line.split_once(':') else {
            continue;
        };
        let normalized = label.trim().trim_matches('"');
        if matches!(
            normalized,
            "Pages free" | "Pages inactive" | "Pages speculative" | "Pages purgeable"
        ) {
            if let Some(count) = rest
                .trim()
                .trim_end_matches('.')
                .parse::<u64>()
                .ok()
            {
                pages = pages.saturating_add(count);
            }
        }
    }

    ((pages.saturating_mul(page_size)) / (1024 * 1024)).min(i32::MAX as u64) as i32
}

#[cfg(windows)]
pub fn system_memory_mb() -> (i32, i32) {
    use std::mem::size_of;
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut mem = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    if unsafe { GlobalMemoryStatusEx(&mut mem) }.is_ok() {
        let total = (mem.ullTotalPhys / (1024 * 1024)).min(i32::MAX as u64) as i32;
        let avail = (mem.ullAvailPhys / (1024 * 1024)).min(i32::MAX as u64) as i32;
        (total, avail)
    } else {
        (0, 0)
    }
}

#[cfg(target_os = "linux")]
pub fn system_memory_mb() -> (i32, i32) {
    match fs::read_to_string("/proc/meminfo") {
        Ok(text) => parse_proc_meminfo_mb(&text),
        Err(_) => (0, 0),
    }
}

#[cfg(target_os = "macos")]
pub fn system_memory_mb() -> (i32, i32) {
    let total_mb = std::process::Command::new("sysctl")
        .args(["-n", "hw.memsize"])
        .output()
        .ok()
        .filter(|out| out.status.success())
        .and_then(|out| String::from_utf8_lossy(&out.stdout).trim().parse::<u64>().ok())
        .map(|bytes| (bytes / (1024 * 1024)).min(i32::MAX as u64) as i32)
        .unwrap_or(0);
    if total_mb <= 0 {
        return (0, 0);
    }
    let avail_mb = std::process::Command::new("vm_stat")
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| parse_macos_vm_stat_available_mb(&String::from_utf8_lossy(&out.stdout)))
        .unwrap_or(0)
        .clamp(0, total_mb);
    (total_mb, avail_mb)
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
pub fn system_memory_mb() -> (i32, i32) {
    (0, 0)
}

pub fn ensure_macos_jvm_args(java_args: &mut Vec<String>, is_macos: bool) {
    if is_macos && !java_args.iter().any(|arg| arg == "-XstartOnFirstThread") {
        java_args.insert(0, "-XstartOnFirstThread".to_string());
    }
}

pub fn recommended_auto_tune_memory(total_mb: i32, available_mb: i32) -> i32 {
    if total_mb <= 0 {
        return 2048;
    }
    let target = if total_mb > 12288 {
        (total_mb * 3 / 8).min(8192)
    } else {
        (total_mb / 2).min(6144)
    };
    let floor = if total_mb >= 6144 {
        2048
    } else if total_mb >= 2048 {
        1024
    } else {
        512
    };
    let mut budget = target.max(floor);
    if available_mb > 0 && available_mb < budget + 1024 {
        budget = (available_mb - 1024).max(floor);
    }
    (budget.min(8192) / 256 * 256).max(512)
}

pub fn merge_auto_tune_java_args(custom: &[String], generated: &[String]) -> Vec<String> {
    let mut result = Vec::with_capacity(custom.len() + generated.len());
    for arg in custom {
        if arg.starts_with("-Xms") || arg.starts_with("-Xmx") || arg.starts_with("-Xmn") {
            continue;
        }
        if let Some(after) = arg.strip_prefix("-XX:") {
            let trimmed = after.trim_start_matches(['+', '-']);
            let key = trimmed.split_once('=').map(|(k, _)| k).unwrap_or(trimmed);
            if matches!(
                key,
                "UseG1GC"
                    | "UseZGC"
                    | "UseShenandoahGC"
                    | "UseParallelGC"
                    | "UseParallelOldGC"
                    | "UseSerialGC"
                    | "UseConcMarkSweepGC"
                    | "UseParNewGC"
                    | "ZGenerational"
                    | "ShenandoahGCMode"
                    | "UseStringDeduplication"
                    | "ParallelRefProcEnabled"
                    | "MaxHeapSize"
                    | "InitialHeapSize"
                    | "MinHeapSize"
                    | "NewSize"
                    | "MaxNewSize"
                    | "MaxGCPauseMillis"
                    | "G1HeapRegionSize"
                    | "G1NewSizePercent"
                    | "G1MaxNewSizePercent"
                    | "G1ReservePercent"
                    | "G1HeapWastePercent"
                    | "G1MixedGCCountTarget"
                    | "G1MixedGCLiveThresholdPercent"
                    | "G1RSetUpdatingPauseTimePercent"
                    | "InitiatingHeapOccupancyPercent"
                    | "SurvivorRatio"
                    | "MaxTenuringThreshold"
                    | "ParallelGCThreads"
                    | "ConcGCThreads"
            ) {
                continue;
            }
        }
        result.push(arg.clone());
    }
    result.extend(generated.iter().cloned());
    result
}

fn validate_mod_conflicts_for_launch(instance_id: &str, directory: &Path) -> Result<(), String> {
    crate::mod_conflicts::validate_mod_conflicts_for_launch(instance_id, directory)
}

pub async fn validate_launch(request: &LaunchRequest) -> Result<(String, PathBuf, Vec<String>), String> {
    if request.main_class.trim().is_empty() {
        return Err(coded_error(
            "launch.mainClassMissing",
            "launch setup required: provide the installed client's main class",
            None,
        ));
    }
    if request.main_class.contains([' ', '\t', '\r', '\n']) {
        return Err(coded_error(
            "launch.mainClassInvalid",
            "the main class cannot contain spaces",
            None,
        ));
    }
    if request.class_path.is_empty() {
        return Err(coded_error(
            "launch.classPathMissing",
            "launch setup required: provide the installed client's classpath",
            None,
        ));
    }
    if request.memory_mb < 512 || request.memory_mb > 65536 {
        return Err(coded_error(
            "launch.memoryInvalid",
            "allocated memory must be between 512 and 65536 MB",
            None,
        ));
    }
    let directory = existing_directory(&request.game_directory)?;
    let java = match resolve_java_executable(&request.java_path) {
        Some(path) => path.to_string_lossy().into_owned(),
        None => {
            let status = tokio::time::timeout(
                Duration::from_secs(12),
                resolve_java_runtime(&request.java_path, 0),
            )
            .await
            .map_err(|_| {
                coded_error(
                    "launch.javaNotFound",
                    "Java executable was not found; install Java 8 or choose a compatible runtime in Settings",
                    None,
                )
            })??;
            status.path
        }
    };

    let mut class_path = Vec::with_capacity(request.class_path.len());
    for raw_entry in &request.class_path {
        let trimmed = raw_entry.trim();
        if trimmed.is_empty() {
            return Err(coded_error(
                "launch.classPathInvalid",
                "the classpath contains an empty entry",
                None,
            ));
        }
        let mut entry_path = PathBuf::from(trimmed);
        if !entry_path.is_absolute() {
            entry_path = directory.join(&entry_path);
        }
        let is_wildcard = entry_path.file_name().and_then(|n| n.to_str()) == Some("*");
        let check_path = if is_wildcard {
            entry_path
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| entry_path.clone())
        } else {
            entry_path.clone()
        };
        let meta = fs::metadata(&check_path).map_err(|_| {
            coded_error(
                "launch.classPathInvalid",
                &format!("classpath entry does not exist: {}", entry_path.display()),
                None,
            )
        })?;
        if is_wildcard && !meta.is_dir() {
            return Err(coded_error(
                "launch.classPathInvalid",
                &format!(
                    "classpath wildcard must refer to a directory: {}",
                    entry_path.display()
                ),
                None,
            ));
        }
        class_path.push(entry_path.to_string_lossy().into_owned());
    }
    Ok((java, directory, class_path))
}

fn path_list_separator() -> &'static str {
    if cfg!(windows) {
        ";"
    } else {
        ":"
    }
}

pub async fn prepare_installed_launch_internal(
    auth_runtime: &AuthRuntime,
    mut request: InstalledLaunchRequest,
    identity: Option<&LaunchIdentity>,
) -> Result<LaunchRequest, String> {
    let record = read_install_record(&request.instance_id, &request.game_directory)?.ok_or_else(
        || {
            coded_error(
                "install.notInstalled",
                "this instance is not completely installed",
                None,
            )
        },
    )?;

    for file in &record.files {
        if !verify_file(Path::new(&file.path), file.size, &file.sha1, "") {
            return Err(coded_error(
                "download.integrity",
                "an installed Minecraft file failed integrity verification; reinstall this instance",
                None,
            ));
        }
    }

    let (java, major, auto_tune_args) = if request.auto_tune {
        let tuned = crate::auto_tune::tune_java(
            &request.java_path,
            record.instance.java_major,
            &record.instance.loader,
            &request.preferred_gc,
        )
        .await?;
        request.memory_mb = tuned.memory_mb;
        (tuned.path, tuned.major, tuned.args)
    } else {
        let java = tokio::time::timeout(
            Duration::from_secs(12),
            resolve_loader_java_runtime(
                &request.java_path,
                record.instance.java_major,
                &record.instance.loader,
            ),
        )
        .await
        .map_err(|_| {
            coded_error("launch.javaNotFound", "Java executable was not found", None)
        })??;
        (java.path, java.major, Vec::new())
    };

    if !request.ignore_mod_conflicts {
        validate_mod_conflicts_for_launch(
            &record.instance.instance_id,
            Path::new(&record.instance.directory),
        )?;
    }

    let selected_identity = match identity {
        Some(id) => id.clone(),
        None => offline_identity(&request.username),
    };

    let mut asset_index_name = record.metadata.asset_index.spec.id.clone();
    if asset_index_name.is_empty() {
        asset_index_name = record.metadata.assets.clone();
    }
    let root_path = PathBuf::from(&record.instance.root_directory);
    let assets = root_path.join("assets");
    let mut game_assets = assets.clone();
    if !record.metadata.asset_index.spec.id.is_empty() {
        let index_path = assets
            .join("indexes")
            .join(format!("{}.json", record.metadata.asset_index.spec.id));
        if let Ok(data) = fs::read(&index_path) {
            #[derive(Deserialize)]
            struct VirtualCheck {
                #[serde(default, rename = "virtual")]
                is_virtual: bool,
            }
            if let Ok(parsed) = serde_json::from_slice::<VirtualCheck>(&data) {
                if parsed.is_virtual {
                    game_assets = assets
                        .join("virtual")
                        .join(&record.metadata.asset_index.spec.id);
                }
            }
        }
    }

    let sep = path_list_separator();
    let class_path_str = record.class_path.join(sep);
    let primary_jar = record
        .class_path
        .last()
        .and_then(|p| Path::new(p).file_name())
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();
    let library_directory = root_path
        .join("libraries")
        .to_string_lossy()
        .into_owned();

    let mut tokens: HashMap<&str, String> = HashMap::from([
        ("auth_player_name", selected_identity.username.clone()),
        ("version_name", record.instance.version_id.clone()),
        ("game_directory", record.instance.directory.clone()),
        ("assets_root", assets.to_string_lossy().into_owned()),
        ("game_assets", game_assets.to_string_lossy().into_owned()),
        ("assets_index_name", asset_index_name),
        ("auth_uuid", selected_identity.uuid.clone()),
        ("auth_access_token", "0".to_string()),
        ("auth_session", "0".to_string()),
        ("user_type", "legacy".to_string()),
        ("version_type", record.metadata.kind.clone()),
        ("user_properties", "{}".to_string()),
        ("clientid", String::new()),
        ("auth_xuid", String::new()),
        ("natives_directory", record.natives_directory.clone()),
        ("launcher_name", "Schema".to_string()),
        ("launcher_version", "0.1.0".to_string()),
        ("classpath", class_path_str.clone()),
        ("classpath_separator", sep.to_string()),
        ("library_directory", library_directory),
        ("module_path", class_path_str),
        ("ignore_list", String::new()),
        ("primary_jar", primary_jar),
    ]);
    if identity.is_some() {
        tokens.insert("auth_access_token", selected_identity.access_token.clone());
        tokens.insert("clientid", selected_identity.client_id.clone());
        tokens.insert("auth_xuid", selected_identity.xuid.clone());
        tokens.insert("user_type", selected_identity.user_type.clone());
        tokens.insert("auth_session", account_auth_session(&selected_identity));
    }

    let mut game_args = resolve_arguments(&record.metadata.arguments.game, &tokens)?;
    if game_args.is_empty() && !record.metadata.minecraft_arguments.is_empty() {
        for raw_arg in split_metadata_arguments(&record.metadata.minecraft_arguments)? {
            game_args.push(resolve_tokens(&raw_arg, &tokens)?);
        }
    }

    let extra_game_args = if identity.is_some() {
        without_account_overrides(&request.game_args)
    } else {
        request.game_args.clone()
    };
    game_args = merge_game_arguments(&game_args, &extra_game_args);
    game_args = merge_server_game_arguments(
        &game_args,
        &request.server_address,
        &record.instance.version,
    )?;

    let mut java_args = resolve_arguments(&record.metadata.arguments.jvm, &tokens)?;
    if java_args.is_empty() {
        java_args.push(format!("-Djava.library.path={}", record.natives_directory));
    }

    let mut filtered = Vec::with_capacity(java_args.len());
    let mut i = 0;
    while i < java_args.len() {
        let arg = &java_args[i];
        if matches!(arg.as_str(), "-cp" | "-classpath" | "--class-path") {
            i += 2;
            continue;
        }
        if arg.starts_with("-Xmx") {
            i += 1;
            continue;
        }
        filtered.push(arg.clone());
        i += 1;
    }
    java_args = filtered;

    if let Some(logging) = record.metadata.logging.get("client") {
        if !logging.argument.is_empty() {
            let name = if logging.file.id.is_empty() {
                &logging.file.path
            } else {
                &logging.file.id
            };
            let log_cfg = contained_path(&root_path, &format!("assets/log_configs/{name}"))?;
            let exists = fs::metadata(&log_cfg).map(|m| m.is_file()).unwrap_or(false);
            if !exists {
                return Err(coded_error(
                    "install.notInstalled",
                    "Minecraft logging configuration is missing",
                    None,
                ));
            }
            java_args.push(
                logging
                    .argument
                    .replace("${path}", &log_cfg.to_string_lossy()),
            );
        }
    }

    java_args.extend(request.java_args);
    if request.auto_tune {
        java_args = merge_auto_tune_java_args(&java_args, &auto_tune_args);
    }
    java_args = alternative_auth_java_args(auth_runtime, &selected_identity, java_args, major).await?;
    ensure_macos_jvm_args(&mut java_args, cfg!(target_os = "macos"));

    let result = LaunchRequest {
        close_launcher_after_launch: request.close_launcher_after_launch,
        account_id: String::new(),
        username: String::new(),
        java_path: java,
        game_directory: record.instance.directory,
        memory_mb: request.memory_mb,
        main_class: record.metadata.main_class,
        class_path: record.class_path,
        args: game_args,
        java_args,
        server_address: String::new(),
        minecraft_version: record.instance.version,
        ignore_mod_conflicts: request.ignore_mod_conflicts,
    };
    validate_launch(&result).await?;
    Ok(result)
}

#[allow(clippy::too_many_arguments)]
async fn launch_minecraft_impl(
    app: Option<AppHandle>,
    catalog_lock: &CatalogLock,
    install_jobs: &InstallJobs,
    console: &Arc<ConsoleManager>,
    mut request: LaunchRequest,
) -> Result<LaunchResult, String> {
    if !request.server_address.is_empty() {
        request.args = merge_server_game_arguments(
            &request.args,
            &request.server_address,
            &request.minecraft_version,
        )?;
    }
    let (java, directory, class_path) = validate_launch(&request).await?;
    let log_dir = directory.join("logs");
    fs::create_dir_all(&log_dir).map_err(|e| {
        coded_error(
            "launch.logFailed",
            "could not create launch log directory",
            Some(&e),
        )
    })?;
    let log_path = log_dir.join("schema-launcher.log");
    let mut open_opts = OpenOptions::new();
    open_opts.create(true).write(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open_opts.mode(0o600);
    }
    let log_file = open_opts
        .open(&log_path)
        .map_err(|e| coded_error("launch.logFailed", "could not open launch log", Some(&e)))?;
    let log_path_str = log_path.to_string_lossy().into_owned();

    let mut cli_args = request.java_args.clone();
    ensure_macos_jvm_args(&mut cli_args, cfg!(target_os = "macos"));
    cli_args.push(format!("-Xmx{}M", request.memory_mb));
    cli_args.push("-cp".to_string());
    cli_args.push(class_path.join(path_list_separator()));
    cli_args.push(request.main_class.trim().to_string());
    cli_args.extend(request.args.iter().cloned());

    let catalog_guard = catalog_lock.0.lock().await;
    let is_instances_child = directory
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("instances"))
        .unwrap_or(false);
    let job_id = if is_instances_child {
        directory
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string()
    } else {
        String::new()
    };
    if !job_id.is_empty() && install_jobs.is_busy(&job_id) {
        return Err(coded_error(
            "install.busy",
            "wait for this instance's content update to finish",
            None,
        ));
    }
    if !request.ignore_mod_conflicts {
        validate_mod_conflicts_for_launch("", &directory)?;
    }

    let session_id = console.reserve_game_console(&directory, &log_path_str, &request.args)?;
    let redact = console
        .redactor_for_session(&session_id)
        .unwrap_or_else(|| crate::console::new_console_redactor(&request.args));
    let sink = Arc::new(GameConsoleSink {
        manager: console.clone(),
        session_id: session_id.clone(),
        file: Mutex::new(Some(log_file)),
        redact,
    });

    let mut cmd = Command::new(&java);
    cmd.args(&cli_args)
        .current_dir(&directory)
        .stdin(Stdio::null())
        .kill_on_drop(false);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        let flags = if request.close_launcher_after_launch {
            CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
        } else {
            CREATE_NO_WINDOW
        };
        cmd.creation_flags(flags);
    }
    if request.close_launcher_after_launch {
        cmd.stdout(Stdio::null()).stderr(Stdio::null());
        console.mark_detached(&session_id);
        sink.emit(
            "stdout",
            "[Schema] Launcher auto-close is enabled. Minecraft output is available in its own logs/latest.log.",
        );
    } else {
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            console.discard_game_console(&session_id);
            return Err(coded_error(
                "launch.startFailed",
                "Java could not start",
                Some(&e),
            ));
        }
    };
    let pid = child.id().unwrap_or(0);
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    if let Err(e) = remember_instance_process(&directory, pid) {
        let _ = child.start_kill();
        let _ = child.wait().await;
        console.discard_game_console(&session_id);
        return Err(coded_error(
            "launch.startFailed",
            "could not preserve the running Minecraft process",
            Some(&e),
        ));
    }

    let started_wall = SystemTime::now();
    let started_mono = Instant::now();
    let started_ms = started_wall
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as i64)
        .filter(|&ms| ms > 0);
    let (stop_tx, mut stop_rx) = mpsc::unbounded_channel();
    console.activate_game_console(&session_id, pid, started_wall, started_mono, stop_tx);
    drop(catalog_guard);

    if let Some(ref handle) = app {
        use tauri::Manager;
        if let Some(resources) = handle.try_state::<crate::resources::ResourceMonitorState>() {
            resources.track_java_process(pid, request.memory_mb as u32);
        }
    }

    trim_launcher_memory();

    let console_clone = console.clone();
    let sid_clone = session_id.clone();
    let detached_opt_in = request.close_launcher_after_launch;
    let sink_monitor = sink.clone();

    tokio::spawn(async move {
        let spawn_stream = |pipe_opt: Option<tokio::process::ChildStdout>,
                            err_opt: Option<tokio::process::ChildStderr>,
                            stream_name: &'static str,
                            sink_ref: Arc<GameConsoleSink>| {
            tokio::spawn(async move {
                let sanitize: Arc<dyn Fn(&str) -> String + Send + Sync> = {
                    let s = sink_ref.clone();
                    Arc::new(move |raw: &str| s.sanitize(raw))
                };
                let mut normalizer = ConsoleLogNormalizer::new(sanitize, {
                    let s = sink_ref.clone();
                    move |line| s.emit_normalized(stream_name, line)
                });
                let mut buf = [0u8; 4096];
                if let Some(mut reader) = pipe_opt {
                    while let Ok(n) = reader.read(&mut buf).await {
                        if n == 0 {
                            break;
                        }
                        normalizer.write(&buf[..n]);
                    }
                } else if let Some(mut reader) = err_opt {
                    while let Ok(n) = reader.read(&mut buf).await {
                        if n == 0 {
                            break;
                        }
                        normalizer.write(&buf[..n]);
                    }
                }
                normalizer.flush();
            })
        };

        let out_handle = stdout_pipe.map(|p| spawn_stream(Some(p), None, "stdout", sink_monitor.clone()));
        let err_handle = stderr_pipe.map(|p| spawn_stream(None, Some(p), "stderr", sink_monitor.clone()));

        let wait_res = loop {
            tokio::select! {
                status = child.wait() => break status,
                msg = stop_rx.recv() => {
                    let Some(reply) = msg else {
                        break child.wait().await;
                    };
                    let res = match child.try_wait() {
                        Ok(Some(_)) => Ok(()),
                        _ => match child.start_kill() {
                            Ok(()) => {
                                console_clone.mark_stopped_by_user(&sid_clone);
                                Ok(())
                            }
                            Err(err) => {
                                if matches!(child.try_wait(), Ok(Some(_))) {
                                    Ok(())
                                } else {
                                    Err(coded_error(
                                        "console.stopFailed",
                                        "could not stop Minecraft",
                                        Some(&err),
                                    ))
                                }
                            }
                        },
                    };
                    let _ = reply.send(res);
                }
            }
        };

        let flush_deadline = Duration::from_secs(2);
        if let Some(h) = out_handle {
            let _ = tokio::time::timeout(flush_deadline, h).await;
        }
        if let Some(h) = err_handle {
            let _ = tokio::time::timeout(flush_deadline, h).await;
        }
        sink_monitor.close_log_file();

        let (exit_code, exited_badly) = match &wait_res {
            Ok(status) => (status.code().unwrap_or(-1), !status.success()),
            Err(_) => (-1, true),
        };
        let mut exit: LaunchExit = console_clone.finish_game_console(&sid_clone, exit_code);
        if exited_badly && !exit.stopped_by_user {
            exit.error = Some(coded_error(
                "launch.exited",
                "Minecraft process exited unsuccessfully",
                None,
            ));
        }

        if let Some(app_handle) = &app {
            use tauri::Manager;
            if let Some(resources) = app_handle.try_state::<crate::resources::ResourceMonitorState>() {
                resources.forget_java_process(pid);
            }
            if detached_opt_in || console_clone.is_session_detached(&sid_clone) {
                show_launcher_window(app_handle);
            }
            let _ = app_handle.emit("minecraft:exit", exit);
        }
    });

    Ok(LaunchResult {
        session_id,
        pid,
        log_path: log_path_str,
        started_at: started_ms,
        ended_at: None,
        duration_seconds: 0,
    })
}

#[tauri::command(rename_all = "camelCase")]
pub async fn launch_installed_minecraft(
    app: AppHandle,
    auth_runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    request: InstalledLaunchRequest,
) -> Result<LaunchResult, String> {
    let identity = resolve_account_for_launch(&auth_runtime, &auth_state, &request.account_id).await?;
    let command = prepare_installed_launch_internal(&auth_runtime, request, Some(&identity)).await?;
    launch_minecraft_impl(
        Some(app),
        &catalog_lock,
        &install_jobs,
        &console,
        command,
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn launch_minecraft(
    app: AppHandle,
    auth_runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    mut request: LaunchRequest,
) -> Result<LaunchResult, String> {
    let identity = resolve_account_for_launch(&auth_runtime, &auth_state, &request.account_id).await?;
    request.args = merge_account_game_arguments(&request.args, &identity);
    launch_minecraft_impl(
        Some(app),
        &catalog_lock,
        &install_jobs,
        &console,
        request,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::java::InstalledInstance;
    use crate::minecraft::{
        InstalledFile, MinecraftArguments, MinecraftAssetIndex, MinecraftJavaVersion,
        VersionMetadata,
    };
    use serde_json::json;

    #[test]
    fn ignore_mod_conflicts_is_off_unless_the_frontend_sets_it() {
        let installed: InstalledLaunchRequest = serde_json::from_value(json!({
            "instanceId": "a",
            "gameDirectory": "b",
            "javaPath": "c",
            "username": "d",
            "memoryMB": 2048
        }))
        .unwrap();
        assert!(!installed.ignore_mod_conflicts);
        let confirmed: InstalledLaunchRequest = serde_json::from_value(json!({
            "instanceId": "a",
            "ignoreModConflicts": true
        }))
        .unwrap();
        assert!(confirmed.ignore_mod_conflicts);
        let manual: LaunchRequest = serde_json::from_value(json!({})).unwrap();
        assert!(!manual.ignore_mod_conflicts);
        assert!(!serde_json::to_string(&installed)
            .unwrap()
            .contains("ignoreModConflicts"));
    }

    #[test]
    fn server_address_validation_and_quick_play() {
        let valid = [
            ("  Play.Example.org ", "play.example.org"),
            ("localhost:25566", "localhost:25566"),
            ("127.0.0.1", "127.0.0.1:25565"),
            ("[::1]:25567", "[::1]:25567"),
            ("2001:db8::1", "[2001:db8::1]:25565"),
            ("[::1]", "[::1]:25565"),
            ("münchen.example", "xn--mnchen-3ya.example"),
        ];
        for (input, want) in valid {
            let parsed = parse_minecraft_server_address(input).unwrap();
            assert_eq!(parsed.canonical(), want, "input={input}");
        }
        let invalid = [
            "",
            "https://example.com",
            "server.example/path",
            "user@host",
            "host:0",
            "host:65536",
            "host:abc",
            "host:",
            "bad host",
            "host\n.evil",
            "[::1]:",
            "[abcd]",
            "ab:cd:ef",
            "-bad.example",
            "bad..example",
        ];
        for input in invalid {
            assert!(
                parse_minecraft_server_address(input).is_err(),
                "accepted {input}"
            );
        }

        assert!(minecraft_supports_quick_play("1.20"));
        assert!(minecraft_supports_quick_play("1.21.4"));
        assert!(minecraft_supports_quick_play("23w14a"));
        assert!(minecraft_supports_quick_play("24w10a"));
        assert!(!minecraft_supports_quick_play("1.19.4"));
        assert!(!minecraft_supports_quick_play("23w13a"));
    }

    #[test]
    fn argument_merging_token_resolution_and_legacy_tokenizer() {
        let tokens = HashMap::from([
            ("auth_player_name", "Steve".to_string()),
            ("game_directory", "C:/Games/MC".to_string()),
        ]);
        assert_eq!(
            resolve_tokens("--username=${auth_player_name}", &tokens).unwrap(),
            "--username=Steve"
        );
        let err = resolve_tokens("${unknown_key}", &tokens).unwrap_err();
        assert!(err.starts_with("[launch.metadata]"));

        let legacy = split_metadata_arguments(
            r#"--username ${auth_player_name} --gameDir "C:\\My Games\\Test \"MC\"""#,
        )
        .unwrap();
        assert_eq!(
            legacy,
            vec![
                "--username",
                "${auth_player_name}",
                "--gameDir",
                r#"C:\My Games\Test "MC""#
            ]
        );
        assert!(split_metadata_arguments("--unclosed \"quote").is_err());

        let base = vec![
            "--username".into(),
            "Old".into(),
            "--width".into(),
            "854".into(),
            "--demo".into(),
        ];
        let extra = vec!["--width=1280".into(), "--fullscreen".into()];
        assert_eq!(
            merge_game_arguments(&base, &extra),
            vec!["--username", "Old", "--demo", "--width=1280", "--fullscreen"]
        );

        let id = LaunchIdentity {
            username: "PlayerOne".into(),
            uuid: "0123456789abcdef0123456789abcdef".into(),
            access_token: "sec-tok".into(),
            client_id: "cid".into(),
            xuid: "xid".into(),
            user_type: "msa".into(),
            auth_provider: String::new(),
        };
        let legacy_args = merge_account_game_arguments(
            &["--username".into(), "Old".into(), "--session".into(), "old".into()],
            &id,
        );
        assert!(legacy_args.contains(&"--session".to_string()));
        assert!(!legacy_args.contains(&"--uuid".to_string()));

        let srv_modern = merge_server_game_arguments(
            &["--server".into(), "old.example".into(), "--port".into(), "25565".into()],
            "mc.example:25566",
            "1.21.4",
        )
        .unwrap();
        assert_eq!(srv_modern, vec!["--quickPlayMultiplayer", "mc.example:25566"]);

        let auto_merged = merge_auto_tune_java_args(
            &["-Xms512M".into(), "-Xmx4G".into(), "-XX:+UseParallelGC".into(), "-Dfoo=bar".into()],
            &["-Xms1024M".into(), "-XX:+UseZGC".into()],
        );
        assert_eq!(auto_merged, vec!["-Dfoo=bar", "-Xms1024M", "-XX:+UseZGC"]);
    }

    #[tokio::test]
    async fn prepare_installed_launch_redacts_public_and_applies_identity() {
        let _env = crate::paths::TEST_ENV_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        struct EnvGuard;
        impl Drop for EnvGuard {
            fn drop(&mut self) {
                unsafe { std::env::remove_var("SCHEMA_TEST_JAVA_VERSION") };
            }
        }
        let tmp = std::env::temp_dir().join(format!("schema-launch-prep-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let inst_dir = tmp.join("instances").join("prep");
        let nat_dir = inst_dir.join("natives").join("1.21.4");
        let jar_path = tmp.join("versions").join("1.21.4").join("1.21.4.jar");
        fs::create_dir_all(&nat_dir).unwrap();
        fs::create_dir_all(jar_path.parent().unwrap()).unwrap();
        fs::write(&jar_path, b"dummy-jar").unwrap();

        let java = std::env::current_exe().unwrap();
        unsafe { std::env::set_var("SCHEMA_TEST_JAVA_VERSION", "21.0.2") };
        let _env_guard = EnvGuard;

        let record = crate::minecraft::InstallRecord {
            instance: InstalledInstance {
                instance_id: "prep".into(),
                version: "1.21.4".into(),
                loader: "Vanilla".into(),
                loader_version: String::new(),
                directory: inst_dir.to_string_lossy().into_owned(),
                version_id: "1.21.4".into(),
                java_major: 21,
                installed_at: "2026-01-01T00:00:00Z".into(),
                root_directory: tmp.to_string_lossy().into_owned(),
            },
            platform: crate::java::platform_id().into(),
            arch: crate::java::architecture_id().into(),
            metadata: VersionMetadata {
                id: "1.21.4".into(),
                kind: "release".into(),
                main_class: "net.minecraft.client.main.Main".into(),
                inherits_from: String::new(),
                minecraft_arguments: String::new(),
                assets: "17".into(),
                jar: String::new(),
                downloads: HashMap::new(),
                libraries: Vec::new(),
                arguments: MinecraftArguments {
                    game: vec![
                        json!("--username"),
                        json!("${auth_player_name}"),
                        json!("--accessToken"),
                        json!("${auth_access_token}"),
                        json!("--uuid"),
                        json!("${auth_uuid}"),
                        json!("--userType"),
                        json!("${user_type}"),
                    ],
                    jvm: vec![
                        json!("-Djava.library.path=${natives_directory}"),
                        json!("-cp"),
                        json!("${classpath}"),
                        json!("-Xmx2G"),
                    ],
                },
                asset_index: MinecraftAssetIndex::default(),
                java_version: MinecraftJavaVersion {
                    component: String::new(),
                    major_version: 21,
                },
                logging: HashMap::new(),
            },
            class_path: vec![jar_path.to_string_lossy().into_owned()],
            natives_directory: nat_dir.to_string_lossy().into_owned(),
            files: vec![InstalledFile {
                path: jar_path.to_string_lossy().into_owned(),
                size: 9,
                sha1: String::new(),
            }],
            complete: true,
        };
        let rec_bytes = serde_json::to_vec(&record).unwrap();
        fs::write(inst_dir.join(".schema-install.json"), rec_bytes).unwrap();

        let runtime = AuthRuntime::new();
        let req = InstalledLaunchRequest {
            close_launcher_after_launch: true,
            server_address: "play.example.org".into(),
            account_id: "microsoft:ignored".into(),
            instance_id: "prep".into(),
            game_directory: tmp.to_string_lossy().into_owned(),
            java_path: java.to_string_lossy().into_owned(),
            username: "OfflineUser".into(),
            memory_mb: 4096,
            game_args: vec!["--accessToken".into(), "stale-override".into(), "--width".into(), "1280".into()],
            java_args: vec!["-Dcustom=1".into()],
            auto_tune: false,
            preferred_gc: String::new(),
            ignore_mod_conflicts: false,
        };

        let public_cmd = prepare_installed_launch_internal(&runtime, req.clone(), None)
            .await
            .unwrap();
        assert!(public_cmd.close_launcher_after_launch);
        assert!(!serde_json::to_string(&public_cmd).unwrap().contains("private-msa-secret"));
        assert!(public_cmd.args.contains(&"OfflineUser".to_string()));
        assert!(public_cmd.args.contains(&"--quickPlayMultiplayer".to_string()));
        assert!(public_cmd.args.contains(&"play.example.org".to_string()));
        // -cp and -Xmx2G stripped from jvm metadata args
        assert!(!public_cmd.java_args.contains(&"-cp".to_string()));
        assert!(!public_cmd.java_args.contains(&"-Xmx2G".to_string()));

        let id = LaunchIdentity {
            username: "RealPlayer".into(),
            uuid: "0123456789abcdef0123456789abcdef".into(),
            access_token: "private-msa-secret".into(),
            client_id: "cid".into(),
            xuid: "xuid".into(),
            user_type: "msa".into(),
            auth_provider: String::new(),
        };
        let authed_cmd = prepare_installed_launch_internal(&runtime, req, Some(&id))
            .await
            .unwrap();
        assert!(authed_cmd.args.contains(&"RealPlayer".to_string()));
        assert!(authed_cmd.args.contains(&"private-msa-secret".to_string()));
        assert!(!authed_cmd.args.contains(&"stale-override".to_string()));
        assert!(authed_cmd.args.contains(&"--width".to_string()));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn parses_linux_and_macos_memory_metrics_and_macos_jvm_flag() {
        let meminfo = "\
MemTotal:       16384000 kB
MemFree:         2048000 kB
MemAvailable:   10240000 kB
Buffers:          512000 kB
Cached:          4096000 kB
";
        assert_eq!(parse_proc_meminfo_mb(meminfo), (16000, 10000));

        let legacy_meminfo = "\
MemTotal:       8388608 kB
MemFree:        1048576 kB
Buffers:         524288 kB
Cached:         1572864 kB
";
        assert_eq!(parse_proc_meminfo_mb(legacy_meminfo), (8192, 3072));

        let vm_stat = "\
Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                              131072.
Pages active:                            200000.
Pages inactive:                           65536.
Pages speculative:                        16384.
Pages purgeable:                          16384.
";
        assert_eq!(parse_macos_vm_stat_available_mb(vm_stat), 3584);

        let mut args = vec!["-Djava.library.path=natives".to_string()];
        ensure_macos_jvm_args(&mut args, false);
        assert_eq!(args, vec!["-Djava.library.path=natives"]);
        ensure_macos_jvm_args(&mut args, true);
        ensure_macos_jvm_args(&mut args, true);
        assert_eq!(args, vec!["-XstartOnFirstThread", "-Djava.library.path=natives"]);
    }
}
