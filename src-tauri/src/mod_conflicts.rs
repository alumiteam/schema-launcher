use crate::console::ConsoleManager;
use crate::downloads::{download_verified_file, is_cancelled, DownloadSpec, InstallJobs};
use crate::error::coded_error;
use crate::instance_content::{resolve_content_directory, MAX_INSTANCE_CONTENT_BYTES};
use crate::minecraft::{CatalogLock, InstallRecord};
use crate::network::USER_AGENT;
use crate::paths::contained_path;
use crate::zip_safety::{open_bounded_zip, preflight_zip_index, MAX_ARCHIVE_INDEX_BYTES};
use chrono::Utc;
use reqwest::header::{ACCEPT, CONTENT_TYPE, USER_AGENT as REQ_USER_AGENT};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest as Sha2Digest, Sha512};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModConflictIssue {
    pub severity: String, // "error" | "warning"
    pub code: String,
    pub message: String,
    pub mods: Vec<String>,
    pub files: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dependency: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub constraint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDependencyNode {
    pub id: String,
    pub name: String,
    pub version: String,
    pub file: String,
    pub loader: String,
    pub embedded: bool,
    pub builtin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDependencyEdge {
    pub from: String,
    pub to: String,
    pub kind: String,
    pub constraint: String,
    pub satisfied: bool,
    pub unknown: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModConflictReport {
    pub instance_id: String,
    pub checked_at: String,
    pub scanned_files: usize,
    pub complete: bool,
    pub blocking: bool,
    pub issues: Vec<ModConflictIssue>,
    pub nodes: Vec<ModDependencyNode>,
    pub edges: Vec<ModDependencyEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModUpdateItem {
    pub file_name: String,
    pub name: String,
    pub from_version: String,
    pub to_version: String,
    pub source: String,
    pub status: String, // "updated" | "current" | "unmatched" | "error" | "cancelled"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModUpdateResult {
    pub instance_id: String,
    pub total: usize,
    pub updated: usize,
    pub added: usize,
    pub cancelled: usize,
    pub current: usize,
    pub unmatched: usize,
    pub failed: usize,
    pub items: Vec<ModUpdateItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModUpdateProgress {
    pub instance_id: String,
    pub phase: String, // "checking" | "downloading" | "installing" | "complete" | "cancelled"
    pub completed: usize,
    pub total: usize,
    pub file: String,
}

const MAX_CONFLICT_METADATA_BYTES: usize = 256 * 1024;
const MAX_CONFLICT_TOTAL_METADATA_BYTES: usize = 16 * 1024 * 1024;
const MAX_CONFLICT_EMBEDDED_JAR_BYTES: usize = 16 * 1024 * 1024;
const MAX_CONFLICT_TOTAL_EMBEDDED_BYTES: usize = 128 * 1024 * 1024;
const MAX_CONFLICT_ARCHIVE_FILES: usize = 20_000;
const MAX_CONFLICT_DEPTH: usize = 4;
const MAX_CONFLICT_MODS: usize = 10_000;
const MAX_CONFLICT_EDGES: usize = 20_000;
const MAX_CONFLICT_ISSUES: usize = 2_000;

#[derive(Debug, Clone, Default)]
pub struct ConflictContext {
    pub mc_version: String,
    pub loader: String,
    pub loader_version: String,
    pub java_major: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ConstraintStyle {
    Fabric,
    Quilt,
    Maven,
}

#[derive(Debug, Clone)]
struct RawDependency {
    id: String,
    kind: String, // "depends" | "recommends" | "suggests" | "optional" | "breaks" | "conflicts"
    style: ConstraintStyle,
    version: Value,
    constraint: String,
    unless: Option<Box<RawDependency>>,
    unsupported: bool,
}

#[derive(Debug, Clone)]
struct RawModInfo {
    id: String,
    name: String,
    version: String,
    file_name: String,
    loader: String,
    embedded: bool,
    builtin: bool,
    provider_alias: bool,
    provides: Vec<(String, String)>,
    dependencies: Vec<RawDependency>,
}

#[derive(Debug, Clone)]
struct ConflictSemver {
    parts: Vec<i64>,
    pre: String,
}

struct ConflictScan {
    report: ModConflictReport,
    mods: Vec<RawModInfo>,
    ctx: ConflictContext,
    metadata_budget: usize,
    embedded_budget: usize,
    identity_incomplete: bool,
    issue_keys: HashSet<String>,
    /// Mods whose overrides could not be understood; their requirements stay unproven.
    overridden_mods: HashSet<String>,
    /// Parsed `config/fabric_loader_dependencies.json` rules, applied the way the loader does.
    dependency_overrides: HashMap<String, Vec<DependencyOverride>>,
}

#[derive(Debug, Clone)]
struct DependencyOverride {
    remove: bool,
    kind: String,
    dep_id: String,
    version: Value,
}

/// Reads one mod's block from `fabric_loader_dependencies.json`, for example
/// `{"+depends": {"minecraft": ">=26.3"}, "-breaks": {"sodium": ""}}`.
/// Returns `None` when the block uses anything this detector does not understand.
fn parse_dependency_overrides(block: &Value) -> Option<Vec<DependencyOverride>> {
    let block = block.as_object()?;
    let mut rules = Vec::new();
    for (key, entries) in block {
        let (remove, kind) = if let Some(kind) = key.strip_prefix('+') {
            (false, kind)
        } else if let Some(kind) = key.strip_prefix('-') {
            (true, kind)
        } else {
            return None;
        };
        if !matches!(kind, "depends" | "recommends" | "suggests" | "conflicts" | "breaks") {
            return None;
        }
        for (dep_id, value) in entries.as_object()? {
            if !valid_mod_id(dep_id) || rules.len() >= 2048 {
                return None;
            }
            rules.push(DependencyOverride {
                remove,
                kind: kind.to_string(),
                dep_id: dep_id.clone(),
                version: value.clone(),
            });
        }
    }
    Some(rules)
}

fn normalize_loader(loader: &str) -> String {
    loader.trim().to_ascii_lowercase()
}

fn conflict_loader_known(loader: &str) -> bool {
    matches!(loader, "fabric" | "quilt" | "forge" | "neoforge")
}

fn conflict_runtime_id(id: &str) -> bool {
    matches!(
        id,
        "minecraft" | "java" | "fabricloader" | "quilt_loader" | "forge" | "neoforge"
    )
}

fn valid_mod_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && !id.starts_with('.')
        && !id.contains("..")
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

fn bounded_meta_text(raw: &str, max_len: usize) -> String {
    let trimmed = raw.trim();
    if trimmed.chars().count() <= max_len {
        trimmed.to_string()
    } else {
        trimmed.chars().take(max_len).collect()
    }
}

fn strip_utf8_bom(data: &[u8]) -> &[u8] {
    data.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(data)
}

fn constraint_text(raw: &Value) -> String {
    if let Some(s) = raw.as_str() {
        bounded_meta_text(s, 200)
    } else if raw.is_null() {
        "*".to_string()
    } else {
        bounded_meta_text(&raw.to_string(), 200)
    }
}

fn safe_nested_jar_path(raw: &str) -> Option<String> {
    let normalized = raw.trim().strip_prefix("./").unwrap_or(raw.trim());
    if normalized.is_empty()
        || normalized.starts_with('/')
        || normalized.contains('\\')
        || normalized.contains(':')
    {
        return None;
    }
    if normalized.split('/').any(|seg| seg.is_empty() || seg == "." || seg == "..") {
        return None;
    }
    Some(normalized.to_string())
}

fn parse_conflict_version(value: &str) -> Option<ConflictSemver> {
    if value.is_empty()
        || value.contains("${")
        || value.contains('}')
        || value.chars().any(char::is_whitespace)
    {
        return None;
    }
    let without_build = value.split('+').next().unwrap_or("");
    let (core, pre) = match without_build.split_once('-') {
        Some((c, p)) => {
            if p.is_empty() {
                // Fabric writes `<1.21.5-` to mean "below every 1.21.5 pre-release".
                // A numeric `0` pre-release sorts under all real pre-release names.
                (c, "0".to_string())
            } else if !p
                .chars()
                .all(|ch| ch.is_alphanumeric() || ch == '.' || ch == '-')
            {
                return None;
            } else {
                (c, p.to_string())
            }
        }
        None => (without_build, String::new()),
    };
    let mut parts = Vec::new();
    for segment in core.split('.') {
        if segment.is_empty() || segment.len() > 15 || !segment.bytes().all(|b| b.is_ascii_digit())
        {
            return None;
        }
        let num = segment.parse::<i64>().ok()?;
        if parts.len() >= 8 {
            return None;
        }
        parts.push(num);
    }
    Some(ConflictSemver { parts, pre })
}

fn compare_conflict_versions(left: &ConflictSemver, right: &ConflictSemver) -> i32 {
    let max_len = left.parts.len().max(right.parts.len());
    for i in 0..max_len {
        let a = left.parts.get(i).copied().unwrap_or(0);
        let b = right.parts.get(i).copied().unwrap_or(0);
        if a < b {
            return -1;
        }
        if a > b {
            return 1;
        }
    }
    if left.pre == right.pre {
        return 0;
    }
    if left.pre.is_empty() {
        return 1;
    }
    if right.pre.is_empty() {
        return -1;
    }
    let a: Vec<&str> = left.pre.split('.').collect();
    let b: Vec<&str> = right.pre.split('.').collect();
    for (ap, bp) in a.iter().zip(b.iter()) {
        if ap == bp {
            continue;
        }
        match (ap.parse::<i64>(), bp.parse::<i64>()) {
            (Ok(an), Ok(bn)) => return if an < bn { -1 } else { 1 },
            (Ok(_), Err(_)) => return -1,
            (Err(_), Ok(_)) => return 1,
            (Err(_), Err(_)) => {
                return match ap.cmp(bp) {
                    std::cmp::Ordering::Less => -1,
                    std::cmp::Ordering::Greater => 1,
                    std::cmp::Ordering::Equal => 0,
                }
            }
        }
    }
    (a.len() as i32) - (b.len() as i32)
}

fn conflict_predicate_term(version: &str, raw_pred: &str, style: ConstraintStyle) -> (bool, bool) {
    let mut operator = "=";
    let mut explicit_operator = false;
    let mut predicate = raw_pred;
    for candidate in [">=", "<=", ">", "<", "=", "~", "^"] {
        if let Some(rest) = raw_pred.strip_prefix(candidate) {
            operator = candidate;
            predicate = rest;
            explicit_operator = true;
            break;
        }
    }
    if predicate == "*" && operator == "=" {
        return (true, true);
    }
    if predicate.contains(['x', 'X', '*']) {
        if operator != "=" {
            return (false, false);
        }
        if style == ConstraintStyle::Quilt {
            if !predicate.ends_with(".x")
                || predicate.matches('x').count() != 1
                || predicate.contains(['X', '*'])
            {
                return (false, false);
            }
            let (Some(actual), Some(lower)) = (
                parse_conflict_version(version),
                parse_conflict_version(predicate.strip_suffix(".x").unwrap_or("")),
            ) else {
                return (false, false);
            };
            let mut upper_parts = lower.parts.clone();
            if let Some(last) = upper_parts.last_mut() {
                *last += 1;
            }
            let upper = ConflictSemver {
                parts: upper_parts,
                pre: String::new(),
            };
            return (
                compare_conflict_versions(&actual, &lower) >= 0
                    && compare_conflict_versions(&actual, &upper) < 0,
                true,
            );
        }
        let Some(actual) = parse_conflict_version(version) else {
            return (false, false);
        };
        let mut wildcard = false;
        for (i, part) in predicate.split('.').enumerate() {
            if matches!(part, "x" | "X" | "*") {
                wildcard = true;
                continue;
            }
            if wildcard {
                return (false, false);
            }
            let Ok(num) = part.parse::<i64>() else {
                return (false, false);
            };
            if num < 0 {
                return (false, false);
            }
            let val = actual.parts.get(i).copied().unwrap_or(0);
            if val != num {
                return (false, true);
            }
        }
        return (true, true);
    }

    let (Some(actual), Some(wanted)) = (
        parse_conflict_version(version),
        parse_conflict_version(predicate),
    ) else {
        if operator == "="
            && !predicate.contains(['$', '{', '}', '(', ')', '[', ']', '<', '>', '!', '~', '^', '|'])
            && !version.is_empty()
            && version != "unknown"
            && style == ConstraintStyle::Fabric
        {
            return (version == predicate, true);
        }
        return (false, false);
    };

    let comparison = compare_conflict_versions(&actual, &wanted);
    if style == ConstraintStyle::Quilt && !explicit_operator {
        operator = "^";
    }
    match operator {
        "=" => (comparison == 0, true),
        ">=" => (comparison >= 0, true),
        "<=" => (comparison <= 0, true),
        ">" => (comparison > 0, true),
        "<" => (comparison < 0, true),
        "~" | "^" => {
            if style == ConstraintStyle::Fabric {
                let actual_major = actual.parts.first().copied().unwrap_or(0);
                let wanted_major = wanted.parts.first().copied().unwrap_or(0);
                let same_major = actual_major == wanted_major;
                if operator == "^" {
                    return (comparison >= 0 && same_major, true);
                }
                let actual_minor = actual.parts.get(1).copied().unwrap_or(0);
                let wanted_minor = wanted.parts.get(1).copied().unwrap_or(0);
                return (comparison >= 0 && same_major && actual_minor == wanted_minor, true);
            }
            let mut upper_parts = wanted.parts.clone();
            let mut index = 0;
            if operator == "~" && upper_parts.len() > 1 {
                index = 1;
            }
            if let Some(slot) = upper_parts.get_mut(index) {
                *slot += 1;
            }
            if operator == "~" && style == ConstraintStyle::Quilt && wanted.parts.len() == 1 {
                upper_parts = vec![wanted.parts[0], 1];
                index = 1;
            }
            for item in upper_parts.iter_mut().skip(index + 1) {
                *item = 0;
            }
            let upper = ConflictSemver {
                parts: upper_parts,
                pre: String::new(),
            };
            (
                comparison >= 0 && compare_conflict_versions(&actual, &upper) < 0,
                true,
            )
        }
        _ => (false, false),
    }
}

fn conflict_predicate(version: &str, raw: &str, style: ConstraintStyle) -> (bool, bool) {
    let predicate = raw.trim();
    if predicate == "*" || predicate.is_empty() {
        return (true, true);
    }
    if predicate.contains(',') {
        return (false, false);
    }
    if predicate.contains("||") {
        let mut known = true;
        let mut any = false;
        for branch in predicate.split("||") {
            let trimmed = branch.trim();
            if trimmed.is_empty() {
                return (false, false);
            }
            let (matched, valid) = conflict_predicate(version, trimmed, style);
            if valid && matched {
                return (true, true);
            }
            any = any || matched;
            known = known && valid;
        }
        return (any, known);
    }
    let parts: Vec<&str> = predicate.split_whitespace().collect();
    if (style == ConstraintStyle::Quilt && parts.len() != 1) || parts.len() > 16 {
        return (false, false);
    }
    let mut known = true;
    for part in parts {
        let (matched, valid) = conflict_predicate_term(version, part, style);
        if valid && !matched {
            return (false, true);
        }
        known = known && valid;
    }
    (known, known)
}

fn conflict_maven_range(version: &str, raw_range: &str) -> (bool, bool) {
    let mut range_val = raw_range.trim();
    if range_val.is_empty() || range_val == "*" {
        return (true, true);
    }
    if range_val.len() < 2 || (!range_val.starts_with('[') && !range_val.starts_with('(')) {
        return (false, false);
    }
    let Some(actual) = parse_conflict_version(version) else {
        return (false, false);
    };
    let mut known = true;
    while !range_val.is_empty() {
        let Some(end) = range_val.find([']', ')']) else {
            return (false, false);
        };
        let interval = &range_val[..=end];
        let body = &interval[1..interval.len() - 1];
        let bounds: Vec<&str> = body.split(',').collect();
        let mut matched = true;
        let mut valid_interval = true;
        if bounds.len() == 1 {
            if !interval.starts_with('[') || !interval.ends_with(']') {
                return (false, false);
            }
            match parse_conflict_version(body.trim()) {
                Some(wanted) => {
                    matched = compare_conflict_versions(&actual, &wanted) == 0;
                }
                None => {
                    valid_interval = false;
                    matched = false;
                }
            }
        } else if bounds.len() == 2 {
            for (idx, b) in bounds.iter().enumerate() {
                let bound = b.trim();
                if bound.is_empty() {
                    continue;
                }
                match parse_conflict_version(bound) {
                    Some(wanted) => {
                        let cmp = compare_conflict_versions(&actual, &wanted);
                        if (idx == 0 && (cmp < 0 || (cmp == 0 && interval.starts_with('('))))
                            || (idx == 1 && (cmp > 0 || (cmp == 0 && interval.ends_with(')'))))
                        {
                            matched = false;
                        }
                    }
                    None => {
                        valid_interval = false;
                    }
                }
            }
        } else {
            return (false, false);
        }
        if valid_interval && matched {
            return (true, true);
        }
        known = known && valid_interval;
        range_val = range_val[end + 1..].trim();
        if !range_val.is_empty() {
            let Some(rest) = range_val.strip_prefix(',') else {
                return (false, false);
            };
            range_val = rest.trim();
            if !range_val.starts_with('[') && !range_val.starts_with('(') {
                return (false, false);
            }
        }
    }
    (false, known)
}

fn version_matches(
    version: &str,
    raw: &Value,
    style: ConstraintStyle,
    depth: usize,
) -> (bool, bool) {
    if depth > 8 {
        return (false, false);
    }
    if raw.is_null() {
        return (true, true);
    }
    if let Some(predicate) = raw.as_str() {
        return if style == ConstraintStyle::Maven {
            conflict_maven_range(version, predicate)
        } else {
            conflict_predicate(version, predicate, style)
        };
    }
    if let Some(alternatives) = raw.as_array() {
        let mut known = true;
        for part in alternatives {
            let (matched, valid) = version_matches(version, part, style, depth + 1);
            if valid && matched {
                return (true, true);
            }
            known = known && valid;
        }
        return (false, known);
    }
    if style == ConstraintStyle::Quilt {
        if let Some(obj) = raw.as_object() {
            if obj.len() != 1 {
                return (false, false);
            }
            if let Some((op, parts_val)) = obj.iter().next() {
                if !matches!(op.as_str(), "any" | "all") {
                    return (false, false);
                }
                let Some(parts) = parts_val.as_array() else {
                    return (false, false);
                };
                if parts.is_empty() {
                    return (false, false);
                }
                let mut known = true;
                let mut result = op == "all";
                for part in parts {
                    let (matched, valid) = version_matches(version, part, style, depth + 1);
                    if op == "any" && valid && matched {
                        return (true, true);
                    }
                    if op == "all" && valid && !matched {
                        return (false, true);
                    }
                    known = known && valid;
                    if op == "all" {
                        result = result && matched;
                    }
                }
                return (result, known);
            }
        }
    }
    (false, false)
}

fn parse_fabric_manifest(
    data: &[u8],
    file_name: &str,
    embedded: bool,
) -> Result<(Vec<RawModInfo>, Vec<String>), String> {
    let val: Value =
        serde_json::from_slice(strip_utf8_bom(data)).map_err(|_| "invalid Fabric JSON")?;
    let id = val
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    if !valid_mod_id(id) {
        return Err("invalid Fabric mod id".to_string());
    }
    let name = val
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(id);
    let version = val.get("version").and_then(|v| v.as_str()).unwrap_or("");

    let jars = val
        .get("jars")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    item.get("file")
                        .and_then(|v| v.as_str())
                        .or_else(|| item.as_str())
                        .map(String::from)
                })
                .collect()
        })
        .unwrap_or_default();

    if val
        .get("environment")
        .and_then(|v| v.as_str())
        .is_some_and(|env| env.trim().eq_ignore_ascii_case("server"))
    {
        return Ok((Vec::new(), jars));
    }

    let mut provides = Vec::new();
    if let Some(arr) = val.get("provides").and_then(|v| v.as_array()) {
        for item in arr {
            let alias = item
                .as_str()
                .or_else(|| item.get("id").and_then(|v| v.as_str()))
                .map(str::trim)
                .unwrap_or("");
            if valid_mod_id(alias) {
                provides.push((alias.to_string(), bounded_meta_text(version, 128)));
            }
        }
    }

    let mut deps = Vec::new();
    for kind in ["depends", "recommends", "suggests", "breaks", "conflicts"] {
        if let Some(map) = val.get(kind).and_then(|v| v.as_object()) {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            for dep_id in keys {
                if !valid_mod_id(dep_id) || deps.len() >= 2048 {
                    return Err("invalid Fabric dependency".to_string());
                }
                let raw = map[dep_id].clone();
                deps.push(RawDependency {
                    id: dep_id.clone(),
                    kind: kind.to_string(),
                    style: ConstraintStyle::Fabric,
                    constraint: constraint_text(&raw),
                    version: raw,
                    unless: None,
                    unsupported: false,
                });
            }
        }
    }

    Ok((
        vec![RawModInfo {
            id: id.to_string(),
            name: bounded_meta_text(name, 200),
            version: bounded_meta_text(version, 128),
            file_name: file_name.to_string(),
            loader: "fabric".to_string(),
            embedded,
            builtin: false,
            provider_alias: false,
            provides,
            dependencies: deps,
        }],
        jars,
    ))
}

fn quilt_short_id(raw: &str) -> &str {
    raw.rsplit_once(':').map(|(_, id)| id).unwrap_or(raw).trim()
}

fn parse_quilt_dep(val: &Value, kind: &str, depth: usize) -> Result<Option<RawDependency>, String> {
    if depth > 4 {
        return Err("nested Quilt dependency".to_string());
    }
    if let Some(raw_id) = val.as_str() {
        let id = quilt_short_id(raw_id);
        if !valid_mod_id(id) {
            return Err("invalid Quilt dependency id".to_string());
        }
        return Ok(Some(RawDependency {
            id: id.to_string(),
            kind: kind.to_string(),
            style: ConstraintStyle::Quilt,
            version: Value::String("*".to_string()),
            constraint: "*".to_string(),
            unless: None,
            unsupported: false,
        }));
    }
    let Some(obj) = val.as_object() else {
        return Err("complex Quilt dependency".to_string());
    };
    let raw_id = obj.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let id = quilt_short_id(raw_id);
    if !valid_mod_id(id) {
        return Err("complex Quilt dependency".to_string());
    }
    if let Some(env) = obj.get("environment").and_then(|v| v.as_str()) {
        if env.eq_ignore_ascii_case("dedicated_server") || env.eq_ignore_ascii_case("server") {
            return Ok(None);
        }
    }
    let version = obj.get("versions").cloned().unwrap_or(Value::Null);
    let optional = obj.get("optional").and_then(|v| v.as_bool()).unwrap_or(false);
    let eff_kind = if optional && kind == "depends" {
        "optional"
    } else {
        kind
    };
    let mut dep = RawDependency {
        id: id.to_string(),
        kind: eff_kind.to_string(),
        style: ConstraintStyle::Quilt,
        constraint: constraint_text(&version),
        version,
        unless: None,
        unsupported: false,
    };
    if let Some(unless_val) = obj.get("unless") {
        if !unless_val.is_null() {
            match parse_quilt_dep(unless_val, "depends", depth + 1) {
                Ok(Some(u)) => dep.unless = Some(Box::new(u)),
                _ => dep.unsupported = true,
            }
        }
    }
    Ok(Some(dep))
}

fn parse_quilt_manifest(
    data: &[u8],
    file_name: &str,
    embedded: bool,
) -> Result<(Vec<RawModInfo>, Vec<String>), String> {
    let val: Value =
        serde_json::from_slice(strip_utf8_bom(data)).map_err(|_| "invalid Quilt JSON")?;
    let Some(ql) = val.get("quilt_loader").and_then(|v| v.as_object()) else {
        return Err("missing quilt_loader".to_string());
    };
    let id = ql
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    if !valid_mod_id(id) {
        return Err("invalid Quilt mod id".to_string());
    }
    let version = ql.get("version").and_then(|v| v.as_str()).unwrap_or("");
    let name = ql
        .get("metadata")
        .and_then(|m| m.get("name"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(id);

    let jars = ql
        .get("jars")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();

    let mc_env = val
        .get("minecraft")
        .and_then(|m| m.get("environment"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if mc_env.eq_ignore_ascii_case("dedicated_server") || mc_env.eq_ignore_ascii_case("server") {
        return Ok((Vec::new(), jars));
    }

    let mut provides = Vec::new();
    if let Some(arr) = ql.get("provides").and_then(|v| v.as_array()) {
        for raw in arr {
            let (pid, pver) = if let Some(s) = raw.as_str() {
                (quilt_short_id(s), version)
            } else if let Some(obj) = raw.as_object() {
                let pid = quilt_short_id(obj.get("id").and_then(|v| v.as_str()).unwrap_or(""));
                let pver = obj
                    .get("version")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(version);
                (pid, pver)
            } else {
                return Err("invalid Quilt provider".to_string());
            };
            if valid_mod_id(pid) {
                provides.push((pid.to_string(), bounded_meta_text(pver, 128)));
            }
        }
    }

    let mut deps = Vec::new();
    for kind in ["depends", "breaks"] {
        if let Some(arr) = ql.get(kind).and_then(|v| v.as_array()) {
            for raw in arr {
                match parse_quilt_dep(raw, kind, 0) {
                    Ok(Some(dep)) => deps.push(dep),
                    Ok(None) => {}
                    Err(_) => deps.push(RawDependency {
                        id: "quilt-expression".to_string(),
                        kind: kind.to_string(),
                        style: ConstraintStyle::Quilt,
                        version: raw.clone(),
                        constraint: constraint_text(raw),
                        unless: None,
                        unsupported: true,
                    }),
                }
            }
        }
    }

    Ok((
        vec![RawModInfo {
            id: id.to_string(),
            name: bounded_meta_text(name, 200),
            version: bounded_meta_text(version, 128),
            file_name: file_name.to_string(),
            loader: "quilt".to_string(),
            embedded,
            builtin: false,
            provider_alias: false,
            provides,
            dependencies: deps,
        }],
        jars,
    ))
}

fn toml_strip_comment(line: &str) -> &str {
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for (idx, ch) in line.char_indices() {
        if quote == Some('"') && !escaped && ch == '\\' {
            escaped = true;
            continue;
        }
        if !escaped {
            if let Some(q) = quote {
                if ch == q {
                    quote = None;
                }
            } else if ch == '"' || ch == '\'' {
                quote = Some(ch);
            } else if ch == '#' {
                return line[..idx].trim();
            }
        }
        escaped = false;
    }
    line.trim()
}

fn unquote_toml_basic(raw: &str) -> Result<String, String> {
    let inner = raw
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .ok_or_else(|| "invalid TOML string".to_string())?;
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            match chars.next() {
                Some('n') => out.push('\n'),
                Some('r') => out.push('\r'),
                Some('t') => out.push('\t'),
                Some('"') => out.push('"'),
                Some('\\') => out.push('\\'),
                Some(other) => out.push(other),
                None => return Err("unterminated escape".to_string()),
            }
        } else {
            out.push(ch);
        }
    }
    Ok(out)
}

struct TomlTable {
    section: String,
    values: HashMap<String, String>,
}

fn parse_toml_tables(data: &[u8]) -> Result<Vec<TomlTable>, String> {
    let text = String::from_utf8_lossy(strip_utf8_bom(data)).replace("\r\n", "\n");
    let mut tables = vec![TomlTable {
        section: String::new(),
        values: HashMap::new(),
    }];
    let mut current = 0usize;
    let mut multiline: Option<(String, &'static str, String)> = None;

    for original in text.split('\n') {
        let trimmed = original.trim();
        if let Some((key, quote, mut buf)) = multiline.take() {
            if let Some(end) = original.find(quote) {
                buf.push_str(&original[..end]);
                tables[current].values.insert(key, buf.trim().to_string());
            } else {
                if !buf.is_empty() {
                    buf.push('\n');
                }
                buf.push_str(original);
                multiline = Some((key, quote, buf));
            }
            continue;
        }
        let line = toml_strip_comment(trimmed);
        if line.is_empty() {
            continue;
        }
        if let Some(inner) = line
            .strip_prefix("[[")
            .and_then(|s| s.strip_suffix("]]"))
            .or_else(|| line.strip_prefix('[').and_then(|s| s.strip_suffix(']')))
        {
            let section = inner.trim().replace(['"', '\''], "");
            tables.push(TomlTable {
                section,
                values: HashMap::new(),
            });
            current = tables.len() - 1;
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let value = v.trim();
        if let Some(quote) = if value.starts_with("\"\"\"") {
            Some("\"\"\"")
        } else if value.starts_with("'''") {
            Some("'''")
        } else {
            None
        } {
            let after_open = &value[3..];
            if let Some(end) = after_open.find(quote) {
                tables[current]
                    .values
                    .insert(key.to_string(), after_open[..end].trim().to_string());
            } else {
                multiline = Some((
                    key.to_string(),
                    quote,
                    after_open.trim_start_matches('\n').to_string(),
                ));
            }
            continue;
        }
        let decoded = if value.starts_with('"') {
            unquote_toml_basic(value)?
        } else if value.len() >= 2 && value.starts_with('\'') && value.ends_with('\'') {
            value[1..value.len() - 1].to_string()
        } else if value == "true" || value == "false" {
            value.to_string()
        } else {
            if tables[current].section.starts_with("dependencies.")
                && matches!(key, "modId" | "mandatory" | "type" | "versionRange" | "side")
            {
                return Err("unsupported TOML dependency field".to_string());
            }
            continue;
        };
        if (tables[current].section == "mods"
            || tables[current].section.starts_with("dependencies.")
            || tables[current].section.starts_with("features."))
            && tables[current].values.contains_key(key)
        {
            return Err("duplicate TOML key".to_string());
        }
        tables[current].values.insert(key.to_string(), decoded);
    }
    Ok(tables)
}

pub(crate) fn parse_forge_mod_metadata(
    data: &[u8],
    jar_version: &str,
) -> Option<(String, String, String, String, Option<String>)> {
    let tables = parse_toml_tables(data).ok()?;
    let root_logo = tables
        .first()
        .and_then(|t| t.values.get("logoFile"))
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let mod_table = tables.iter().find(|t| t.section == "mods")?;
    let mod_id = mod_table
        .values
        .get("modId")
        .map(|s| s.trim())
        .unwrap_or("")
        .to_string();
    if mod_id.is_empty() {
        return None;
    }
    let display_name = mod_table
        .values
        .get("displayName")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(&mod_id)
        .to_string();
    let mut version = mod_table
        .values
        .get("version")
        .map(|s| s.trim())
        .unwrap_or("")
        .to_string();
    if version.contains("${file.jarVersion}") {
        version = jar_version.to_string();
    }
    let description = mod_table
        .values
        .get("description")
        .map(|s| s.trim())
        .unwrap_or("")
        .to_string();
    let logo_file = mod_table
        .values
        .get("logoFile")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or(root_logo);
    Some((display_name, version, mod_id, description, logo_file))
}

fn parse_conflict_toml(
    data: &[u8],
    file_name: &str,
    loader: &str,
    embedded: bool,
) -> Result<Vec<RawModInfo>, String> {
    let tables = parse_toml_tables(data)?;

    let mut mods = Vec::new();
    for table in &tables {
        if table.section != "mods" {
            continue;
        }
        let id = table.values.get("modId").map(String::as_str).unwrap_or("").trim();
        if !valid_mod_id(id) {
            return Err("invalid TOML mod ID".to_string());
        }
        let name = table
            .values
            .get("displayName")
            .map(String::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(id);
        let version = table.values.get("version").map(String::as_str).unwrap_or("");
        mods.push(RawModInfo {
            id: id.to_string(),
            name: bounded_meta_text(name, 200),
            version: bounded_meta_text(version, 128),
            file_name: file_name.to_string(),
            loader: loader.to_string(),
            embedded,
            builtin: false,
            provider_alias: false,
            provides: Vec::new(),
            dependencies: Vec::new(),
        });
    }

    for table in &tables {
        if let Some(owner) = table.section.strip_prefix("features.") {
            if let Some(java_ver) = table.values.get("javaVersion").filter(|s| !s.is_empty()) {
                for m in &mut mods {
                    if m.id == owner {
                        m.dependencies.push(RawDependency {
                            id: "java".to_string(),
                            kind: "depends".to_string(),
                            style: ConstraintStyle::Maven,
                            version: Value::String(java_ver.clone()),
                            constraint: bounded_meta_text(java_ver, 200),
                            unless: None,
                            unsupported: false,
                        });
                    }
                }
            }
            continue;
        }
        let Some(owner) = table.section.strip_prefix("dependencies.") else {
            continue;
        };
        if table
            .values
            .get("side")
            .is_some_and(|s| s.eq_ignore_ascii_case("SERVER"))
        {
            continue;
        }
        let dep_id = table
            .values
            .get("modId")
            .map(String::as_str)
            .unwrap_or("")
            .trim();
        if !valid_mod_id(dep_id) {
            return Err("invalid TOML dependency ID".to_string());
        }
        let kind = match table.values.get("type").map(String::as_str).unwrap_or("") {
            "" | "required" => {
                if table.values.get("mandatory").map(String::as_str) == Some("false") {
                    "optional"
                } else {
                    "depends"
                }
            }
            "optional" => "optional",
            "incompatible" => "breaks",
            "discouraged" => "conflicts",
            _ => return Err("unsupported TOML dependency type".to_string()),
        };
        let constraint = table
            .values
            .get("versionRange")
            .map(String::as_str)
            .filter(|s| !s.is_empty())
            .unwrap_or("*");
        for m in &mut mods {
            if m.id == owner {
                m.dependencies.push(RawDependency {
                    id: dep_id.to_string(),
                    kind: kind.to_string(),
                    style: ConstraintStyle::Maven,
                    version: Value::String(constraint.to_string()),
                    constraint: bounded_meta_text(constraint, 200),
                    unless: None,
                    unsupported: false,
                });
            }
        }
    }
    Ok(mods)
}

pub(crate) fn manifest_impl_version(data: &[u8]) -> String {
    let text = String::from_utf8_lossy(data).replace("\r\n", "\n");
    for line in text.split('\n') {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("implementation-version") {
                return bounded_meta_text(v.trim(), 128);
            }
        }
    }
    String::new()
}

pub(crate) fn read_zip_entry_bounded<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    let mut entry = archive
        .by_name(name)
        .map_err(|_| "missing archive member".to_string())?;
    if entry.is_dir() || entry.size() > limit as u64 {
        return Err("archive member exceeds limit".to_string());
    }
    let mut data = Vec::new();
    let take_limit = (limit as u64).saturating_add(1);
    (&mut entry)
        .take(take_limit)
        .read_to_end(&mut data)
        .map_err(|_| "could not read archive member".to_string())?;
    if data.len() > limit {
        return Err("archive member exceeds limit".to_string());
    }
    Ok(data)
}

impl ConflictScan {
    fn new(instance_id: &str, ctx: ConflictContext) -> Self {
        Self {
            report: ModConflictReport {
                instance_id: instance_id.to_string(),
                checked_at: Utc::now().to_rfc3339(),
                scanned_files: 0,
                complete: true,
                blocking: false,
                issues: Vec::new(),
                nodes: Vec::new(),
                edges: Vec::new(),
            },
            mods: Vec::new(),
            ctx,
            metadata_budget: MAX_CONFLICT_TOTAL_METADATA_BYTES,
            embedded_budget: MAX_CONFLICT_TOTAL_EMBEDDED_BYTES,
            identity_incomplete: false,
            issue_keys: HashSet::new(),
            overridden_mods: HashSet::new(),
            dependency_overrides: HashMap::new(),
        }
    }

    fn issue(
        &mut self,
        severity: &str,
        code: &str,
        message: impl Into<String>,
        mods: Vec<String>,
        files: Vec<String>,
        dependency: Option<String>,
        constraint: Option<String>,
    ) {
        let mut eff_severity = severity.to_string();
        if eff_severity == "error" && !conflict_loader_known(&self.ctx.loader) {
            eff_severity = "warning".to_string();
        }
        let msg = bounded_meta_text(&message.into(), 500);
        let eff_constraint = constraint.map(|c| bounded_meta_text(&c, 200));
        if matches!(
            code,
            "unreadableMetadata"
                | "unsupportedConstraint"
                | "analysisLimit"
                | "runtimeUnknown"
                | "unverifiedCatalog"
                | "inspectionUnavailable"
                | "loaderConfiguration"
        ) {
            self.report.complete = false;
        }
        if self.report.issues.len() >= MAX_CONFLICT_ISSUES {
            self.report.complete = false;
            return;
        }
        let key = format!(
            "{eff_severity}\x00{code}\x00{}\x00{}\x00{}\x00{}",
            mods.join(","),
            files.join(","),
            dependency.as_deref().unwrap_or(""),
            eff_constraint.as_deref().unwrap_or("")
        );
        if !self.issue_keys.insert(key) {
            return;
        }
        if eff_severity == "error"
            && matches!(
                code,
                "duplicateMod" | "missingDependency" | "dependencyVersion" | "incompatibleMods"
            )
        {
            self.report.blocking = true;
        }
        self.report.issues.push(ModConflictIssue {
            severity: eff_severity,
            code: code.to_string(),
            message: msg,
            mods,
            files,
            dependency,
            constraint: eff_constraint,
        });
    }

    fn metadata_problem(&mut self, file: &str, reason: &str) {
        self.identity_incomplete = true;
        self.issue(
            "warning",
            "unreadableMetadata",
            format!("Could not fully inspect {file}: {reason}"),
            Vec::new(),
            vec![file.to_string()],
            None,
            None,
        );
    }

    fn read_archive<R: Read + Seek>(
        &mut self,
        archive: &mut ZipArchive<R>,
        file: &str,
        embedded: bool,
        depth: usize,
    ) {
        if depth > MAX_CONFLICT_DEPTH || self.mods.len() >= MAX_CONFLICT_MODS {
            self.identity_incomplete = true;
            self.issue(
                "warning",
                "analysisLimit",
                "Nested dependency scan reached its limit",
                Vec::new(),
                vec![file.to_string()],
                None,
                None,
            );
            return;
        }
        let mut entry_set = HashSet::new();
        for name in archive.file_names() {
            if !entry_set.insert(name.to_string())
                && (name.ends_with(".mod.json") || name.ends_with("mods.toml"))
            {
                self.metadata_problem(file, "duplicate metadata entries");
                return;
            }
        }

        let ordered_manifests: [&str; 4] = match self.ctx.loader.as_str() {
            "quilt" => [
                "quilt.mod.json",
                "fabric.mod.json",
                "META-INF/mods.toml",
                "META-INF/neoforge.mods.toml",
            ],
            "forge" => [
                "META-INF/mods.toml",
                "META-INF/neoforge.mods.toml",
                "fabric.mod.json",
                "quilt.mod.json",
            ],
            "neoforge" => [
                "META-INF/neoforge.mods.toml",
                "META-INF/mods.toml",
                "fabric.mod.json",
                "quilt.mod.json",
            ],
            _ => [
                "fabric.mod.json",
                "quilt.mod.json",
                "META-INF/mods.toml",
                "META-INF/neoforge.mods.toml",
            ],
        };

        let mut nested = Vec::new();
        let mut found = false;
        for manifest_name in ordered_manifests {
            if !entry_set.contains(manifest_name) {
                continue;
            }
            found = true;
            let limit = MAX_CONFLICT_METADATA_BYTES.min(self.metadata_budget);
            let Ok(data) = read_zip_entry_bounded(archive, manifest_name, limit) else {
                self.metadata_problem(file, "metadata is unreadable or exceeds scan budget");
                return;
            };
            self.metadata_budget = self.metadata_budget.saturating_sub(data.len());
            if data.is_empty() {
                self.metadata_problem(file, "empty mod manifest");
                return;
            }

            let parsed = if manifest_name == "fabric.mod.json" {
                parse_fabric_manifest(&data, file, embedded)
            } else if manifest_name == "quilt.mod.json" {
                parse_quilt_manifest(&data, file, embedded)
            } else {
                let toml_loader = if manifest_name == "META-INF/neoforge.mods.toml"
                    || self.ctx.loader == "neoforge"
                {
                    "neoforge"
                } else {
                    "forge"
                };
                let mut res = parse_conflict_toml(&data, file, toml_loader, embedded);
                if let Ok(ref mut toml_mods) = res {
                    if entry_set.contains("META-INF/MANIFEST.MF") {
                        if let Ok(mf) = read_zip_entry_bounded(archive, "META-INF/MANIFEST.MF", 64 * 1024) {
                            let jar_ver = manifest_impl_version(&mf);
                            if !jar_ver.is_empty() {
                                for m in toml_mods.iter_mut() {
                                    if m.version.contains("${file.jarVersion}") {
                                        m.version = jar_ver.clone();
                                    }
                                }
                            }
                        }
                    }
                }
                res.map(|mods| (mods, Vec::new()))
            };

            let (mods, manifest_jars) = match parsed {
                Ok(v) => v,
                Err(_) => {
                    self.metadata_problem(file, "unsupported or invalid mod manifest");
                    return;
                }
            };
            nested.extend(manifest_jars);
            for m in mods {
                let compatible = self.ctx.loader.is_empty()
                    || self.ctx.loader == "vanilla"
                    || m.loader == self.ctx.loader
                    || (self.ctx.loader == "quilt" && m.loader == "fabric")
                    || (self.ctx.loader == "neoforge"
                        && self.ctx.mc_version == "1.20.1"
                        && m.loader == "forge");
                if !compatible {
                    self.issue(
                        "warning",
                        "loaderMismatch",
                        format!(
                            "{} is made for {}, not {}; this metadata does not establish a fatal launch conflict",
                            m.name, m.loader, self.ctx.loader
                        ),
                        vec![m.id.clone()],
                        vec![file.to_string()],
                        Some(self.ctx.loader.clone()),
                        None,
                    );
                    if self.ctx.loader != "vanilla" {
                        self.identity_incomplete = true;
                    }
                    return;
                }
                self.mods.push(m);
            }
            break;
        }

        if !found && !embedded {
            if entry_set.contains("optifine/Config.class")
                || entry_set.contains("net/optifine/Config.class")
            {
                self.mods.push(RawModInfo {
                    id: "optifine".to_string(),
                    name: "OptiFine".to_string(),
                    version: String::new(),
                    file_name: file.to_string(),
                    loader: String::new(),
                    embedded: false,
                    builtin: false,
                    provider_alias: false,
                    provides: Vec::new(),
                    dependencies: Vec::new(),
                });
            } else {
                self.metadata_problem(file, "no supported mod metadata");
            }
        }

        if entry_set.contains("META-INF/jarjar/metadata.json") {
            let limit = MAX_CONFLICT_METADATA_BYTES.min(self.metadata_budget);
            match read_zip_entry_bounded(archive, "META-INF/jarjar/metadata.json", limit) {
                Ok(data) => {
                    self.metadata_budget = self.metadata_budget.saturating_sub(data.len());
                    if let Ok(val) = serde_json::from_slice::<Value>(strip_utf8_bom(&data)) {
                        if let Some(arr) = val.get("jars").and_then(|v| v.as_array()) {
                            for item in arr {
                                if let Some(path) = item.get("path").and_then(|v| v.as_str()) {
                                    nested.push(path.to_string());
                                }
                            }
                        }
                    } else {
                        self.metadata_problem(file, "invalid nested JAR metadata");
                    }
                }
                Err(_) => self.metadata_problem(file, "invalid nested JAR metadata"),
            }
        }

        let mut seen_nested = HashSet::new();
        for raw_path in nested {
            if !seen_nested.insert(raw_path.clone()) {
                continue;
            }
            let Some(safe_path) = safe_nested_jar_path(&raw_path) else {
                self.metadata_problem(file, "missing or unsafe nested JAR");
                continue;
            };
            let lookup = if entry_set.contains(&safe_path) {
                safe_path
            } else if entry_set.contains(&raw_path) {
                raw_path
            } else {
                self.metadata_problem(file, "missing nested JAR");
                continue;
            };
            let limit = MAX_CONFLICT_EMBEDDED_JAR_BYTES.min(self.embedded_budget);
            let Ok(data) = read_zip_entry_bounded(archive, &lookup, limit) else {
                self.metadata_problem(file, "nested JAR exceeds inspection budget");
                continue;
            };
            self.embedded_budget = self.embedded_budget.saturating_sub(data.len());
            let mut cursor = Cursor::new(data.as_slice());
            if preflight_zip_index(
                &mut cursor,
                data.len() as u64,
                MAX_CONFLICT_ARCHIVE_FILES,
                MAX_ARCHIVE_INDEX_BYTES,
            )
            .is_err()
            {
                self.metadata_problem(file, "invalid nested JAR");
                continue;
            }
            cursor.set_position(0);
            let Ok(mut nested_archive) = ZipArchive::new(cursor) else {
                self.metadata_problem(file, "invalid nested JAR");
                continue;
            };
            let display = format!("{file}!{lookup}");
            self.read_archive(&mut nested_archive, &display, true, depth + 1);
        }
    }

    fn read_dependency_overrides(&mut self, inst_dir: Option<&Path>) {
        let Some(dir) = inst_dir else {
            return;
        };
        if !matches!(self.ctx.loader.as_str(), "fabric" | "quilt") {
            return;
        }
        let Ok(path) = contained_path(dir, "config/fabric_loader_dependencies.json") else {
            self.issue(
                "warning",
                "loaderConfiguration",
                "Loader dependency overrides are not safely readable; the loader will validate them at launch",
                Vec::new(),
                vec!["config/fabric_loader_dependencies.json".to_string()],
                None,
                None,
            );
            self.overridden_mods
                .extend(self.mods.iter().map(|m| m.id.clone()));
            return;
        };
        if !path.exists() {
            return;
        }
        let ok_data = fs::metadata(&path)
            .ok()
            .filter(|m| m.is_file() && m.len() <= MAX_CONFLICT_METADATA_BYTES as u64)
            .and_then(|_| fs::read(&path).ok());
        if let Some(data) = ok_data {
            if let Ok(val) = serde_json::from_slice::<Value>(strip_utf8_bom(&data)) {
                if let Some(overrides) = val.get("overrides").and_then(|v| v.as_object()) {
                    for (mod_id, block) in overrides {
                        match parse_dependency_overrides(block) {
                            Some(rules) => {
                                self.dependency_overrides.insert(mod_id.clone(), rules);
                            }
                            None => {
                                self.overridden_mods.insert(mod_id.clone());
                            }
                        }
                    }
                    return;
                }
            }
        }
        self.issue(
            "warning",
            "loaderConfiguration",
            "Loader dependency overrides could not be verified; the loader will validate them at launch",
            Vec::new(),
            vec!["config/fabric_loader_dependencies.json".to_string()],
            None,
            None,
        );
        self.overridden_mods
            .extend(self.mods.iter().map(|m| m.id.clone()));
    }

    fn add_runtime(&mut self) {
        let mut push_builtin = |id: &str, name: &str, version: &str| {
            if !version.is_empty() {
                self.mods.push(RawModInfo {
                    id: id.to_string(),
                    name: name.to_string(),
                    version: version.to_string(),
                    file_name: String::new(),
                    loader: String::new(),
                    embedded: false,
                    builtin: true,
                    provider_alias: false,
                    provides: Vec::new(),
                    dependencies: Vec::new(),
                });
            }
        };
        push_builtin("minecraft", "Minecraft", &self.ctx.mc_version.clone());
        if self.ctx.java_major > 0 {
            push_builtin("java", "Java", &self.ctx.java_major.to_string());
        }
        match self.ctx.loader.as_str() {
            "fabric" => push_builtin("fabricloader", "Fabric Loader", &self.ctx.loader_version.clone()),
            "quilt" => {
                push_builtin("quilt_loader", "Quilt Loader", &self.ctx.loader_version.clone());
                push_builtin("fabricloader", "Fabric Loader compatibility", "unknown");
            }
            loader @ ("forge" | "neoforge") => {
                push_builtin(loader, loader, &self.ctx.loader_version.clone());
                if loader == "neoforge" && self.ctx.mc_version == "1.20.1" {
                    push_builtin("forge", "Forge compatibility", &self.ctx.loader_version.clone());
                }
            }
            _ => {}
        }
    }

    fn dependency_match(
        &self,
        dep: &RawDependency,
        providers: &HashMap<String, Vec<RawModInfo>>,
    ) -> (bool, bool, bool) {
        let Some(all_candidates) = providers.get(&dep.id) else {
            if dep.id == "mixinextras" && self.ctx.loader == "fabric" {
                let bundled_ok = match parse_conflict_version(&self.ctx.loader_version) {
                    Some(ver) => {
                        let min = ConflictSemver {
                            parts: vec![0, 15, 0],
                            pre: String::new(),
                        };
                        compare_conflict_versions(&ver, &min) >= 0
                    }
                    None => true,
                };
                if bundled_ok {
                    return (true, false, false);
                }
            }
            if conflict_runtime_id(&dep.id)
                && (self.ctx.loader.is_empty()
                    || (dep.id == "minecraft" && self.ctx.mc_version.is_empty())
                    || (dep.id == "java" && self.ctx.java_major == 0))
            {
                return (false, false, false);
            }
            return (false, false, !self.identity_incomplete);
        };
        if dep.id == "minecraft"
            && parse_conflict_version(&self.ctx.mc_version).is_none()
            && self
                .ctx
                .mc_version
                .chars()
                .any(|c| c == '-' || c.is_ascii_alphabetic())
        {
            return (true, false, false);
        }
        let is_negative = matches!(dep.kind.as_str(), "breaks" | "conflicts");
        let direct: Vec<&RawModInfo> = all_candidates.iter().filter(|c| !c.embedded).collect();
        let candidates: Vec<&RawModInfo> = if direct.is_empty() {
            all_candidates.iter().collect()
        } else {
            direct
        };
        let mut known = true;
        for c in candidates {
            let (matched, valid) = version_matches(&c.version, &dep.version, dep.style, 0);
            if valid && matched {
                return (true, true, true);
            }
            if !valid {
                known = false;
            }
        }
        if !is_negative && all_candidates.len() > 1 {
            // Fabric Loader resolves across top-level and embedded (JiJ) jars and picks the highest match.
            for c in all_candidates.iter().filter(|c| c.embedded) {
                let (matched, valid) = version_matches(&c.version, &dep.version, dep.style, 0);
                if valid && matched {
                    return (true, true, true);
                }
            }
        }
        (true, false, known)
    }

    fn evaluate_dependency(
        &mut self,
        mod_info: &RawModInfo,
        dep: &RawDependency,
        providers: &HashMap<String, Vec<RawModInfo>>,
    ) {
        let (present, matched, mut known) = self.dependency_match(dep, providers);
        if dep.unsupported {
            known = false;
        }
        if let Some(unless) = &dep.unless {
            let (_, unless_matched, unless_known) = self.dependency_match(unless, providers);
            let unless_direct = providers
                .get(&unless.id)
                .is_some_and(|list| list.iter().any(|c| !c.embedded));
            if unless_matched && unless_direct {
                return;
            }
            if !unless_known || (unless_matched && !unless_direct) {
                known = false;
            }
        }
        // A mod that is not installed cannot break anything, and a missing optional
        // or recommended mod never stops the game. Jars that could not be read are
        // already reported on their own, so they must not turn every such entry
        // (for example `breaks: optifabric`) into a "could not verify" warning.
        if !present
            && matches!(
                dep.kind.as_str(),
                "breaks" | "conflicts" | "suggests" | "recommends" | "optional"
            )
        {
            known = true;
        }
        if self.report.edges.len() >= MAX_CONFLICT_EDGES {
            self.issue(
                "warning",
                "analysisLimit",
                "Dependency graph exceeds the bounded analysis limit",
                vec![mod_info.id.clone()],
                vec![mod_info.file_name.clone()],
                None,
                None,
            );
            return;
        }
        self.report.edges.push(ModDependencyEdge {
            from: mod_info.id.clone(),
            to: dep.id.clone(),
            kind: dep.kind.clone(),
            constraint: dep.constraint.clone(),
            satisfied: matched,
            unknown: !known,
        });

        let mut severity = if mod_info.embedded
            || matches!(dep.kind.as_str(), "recommends" | "conflicts" | "optional")
        {
            "warning"
        } else {
            "error"
        };
        if matches!(dep.kind.as_str(), "breaks" | "conflicts") {
            let active_direct = providers
                .get(&dep.id)
                .is_some_and(|list| list.iter().any(|c| !c.embedded));
            if !active_direct {
                severity = "warning";
            }
        }
        let mut mods = vec![mod_info.id.clone()];
        let mut files = vec![mod_info.file_name.clone()];
        if present {
            if let Some(c) = providers
                .get(&dep.id)
                .and_then(|list| list.iter().find(|c| !c.file_name.is_empty()))
            {
                mods.push(c.id.clone());
                files.push(c.file_name.clone());
            }
        }
        if !known {
            self.issue(
                "warning",
                "unsupportedConstraint",
                "Cannot prove the dependency constraint; the loader will validate it",
                mods,
                files,
                Some(dep.id.clone()),
                Some(dep.constraint.clone()),
            );
            return;
        }
        if matches!(dep.kind.as_str(), "breaks" | "conflicts") {
            if present && matched {
                self.issue(
                    severity,
                    "incompatibleMods",
                    format!("{} declares incompatibility with {}", mod_info.name, dep.id),
                    mods,
                    files,
                    Some(dep.id.clone()),
                    Some(dep.constraint.clone()),
                );
            }
            return;
        }
        if dep.kind == "suggests" || (dep.kind == "optional" && !present) {
            return;
        }
        if !present {
            let code = if dep.kind == "recommends" {
                "recommendedDependency"
            } else {
                "missingDependency"
            };
            self.issue(
                severity,
                code,
                format!("{} requires the missing dependency {}", mod_info.name, dep.id),
                mods,
                files,
                Some(dep.id.clone()),
                Some(dep.constraint.clone()),
            );
        } else if !matched {
            self.issue(
                severity,
                "dependencyVersion",
                format!("{} requires a different version of {}", mod_info.name, dep.id),
                mods,
                files,
                Some(dep.id.clone()),
                Some(dep.constraint.clone()),
            );
        }
    }

    fn evaluate(&mut self) {
        let mut providers: HashMap<String, Vec<RawModInfo>> = HashMap::new();
        for m in &self.mods {
            providers.entry(m.id.clone()).or_default().push(m.clone());
            for (alias_id, alias_ver) in &m.provides {
                let mut alias = m.clone();
                alias.id = alias_id.clone();
                alias.version = alias_ver.clone();
                alias.provider_alias = true;
                providers.entry(alias_id.clone()).or_default().push(alias);
            }
        }

        let mut provider_ids: Vec<String> = providers.keys().cloned().collect();
        provider_ids.sort();
        for id in provider_ids {
            let mut files = Vec::new();
            let mut seen_files = HashSet::new();
            for m in &providers[&id] {
                if !m.embedded && !m.builtin && !m.provider_alias && seen_files.insert(m.file_name.clone())
                {
                    files.push(m.file_name.clone());
                }
            }
            if files.len() > 1 {
                self.issue(
                    "error",
                    "duplicateMod",
                    format!("Multiple enabled files provide the same mod: {id}"),
                    vec![id.clone()],
                    files,
                    Some(id),
                    None,
                );
            }
        }

        let mods_snapshot = self.mods.clone();
        for m in &mods_snapshot {
            if m.builtin {
                continue;
            }
            let mut dependencies = m.dependencies.clone();
            if let Some(rules) = self.dependency_overrides.get(&m.id) {
                for rule in rules {
                    dependencies.retain(|d| !(d.kind == rule.kind && d.id == rule.dep_id));
                    if !rule.remove {
                        dependencies.push(RawDependency {
                            id: rule.dep_id.clone(),
                            kind: rule.kind.clone(),
                            style: ConstraintStyle::Fabric,
                            constraint: constraint_text(&rule.version),
                            version: rule.version.clone(),
                            unless: None,
                            unsupported: false,
                        });
                    }
                }
            }
            for dep in &dependencies {
                let mut eff_dep = dep.clone();
                if self.overridden_mods.contains(&m.id) {
                    eff_dep.unsupported = true;
                }
                self.evaluate_dependency(m, &eff_dep, &providers);
            }
        }

        for group in [
            vec!["sodium", "embeddium", "rubidium", "optifine"],
            vec!["lithium", "canary", "radium"],
        ] {
            for (i, first) in group.iter().enumerate() {
                for second in &group[i + 1..] {
                    let (Some(left), Some(right)) = (providers.get(*first), providers.get(*second))
                    else {
                        continue;
                    };
                    if left.is_empty() || right.is_empty() || left[0].file_name == right[0].file_name {
                        continue;
                    }
                    self.issue(
                        "warning",
                        "overlappingFeatures",
                        format!("{first} and {second} replace the same performance subsystem; keep one implementation"),
                        vec![(*first).to_string(), (*second).to_string()],
                        vec![left[0].file_name.clone(), right[0].file_name.clone()],
                        None,
                        None,
                    );
                }
            }
        }
    }
}

pub fn analyze_mod_conflicts_internal(
    instance_id: &str,
    mods_dir: &Path,
    active_loader: &str,
) -> Result<ModConflictReport, String> {
    let ctx = ConflictContext {
        loader: normalize_loader(active_loader),
        ..Default::default()
    };
    analyze_mod_conflicts_with_context(instance_id, mods_dir.parent(), mods_dir, ctx)
}

pub fn analyze_mod_conflicts_with_context(
    instance_id: &str,
    inst_dir: Option<&Path>,
    mods_dir: &Path,
    ctx: ConflictContext,
) -> Result<ModConflictReport, String> {
    let mut scan = ConflictScan::new(instance_id, ctx);
    if !mods_dir.exists() {
        return Ok(scan.report);
    }

    let entries = fs::read_dir(mods_dir)
        .map_err(|e| coded_error("modConflicts.read", "could not read mods directory", Some(&e)))?;

    let mut jar_entries: Vec<(String, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !Path::new(&name)
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("jar"))
        {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_INSTANCE_CONTENT_BYTES {
            scan.metadata_problem(&name, "not a supported regular JAR");
            continue;
        }
        jar_entries.push((name, entry.path()));
    }
    jar_entries.sort_by(|a, b| a.0.cmp(&b.0));

    for (name, path) in jar_entries {
        scan.report.scanned_files += 1;
        match open_bounded_zip(&path, MAX_CONFLICT_ARCHIVE_FILES) {
            Ok(mut archive) => scan.read_archive(&mut archive, &name, false, 0),
            Err(_) => scan.metadata_problem(&name, "invalid or oversized ZIP archive"),
        }
    }

    if scan.report.scanned_files == 0 {
        return Ok(scan.report);
    }

    if (!conflict_loader_known(&scan.ctx.loader) && scan.ctx.loader != "vanilla")
        || scan.ctx.mc_version.is_empty()
    {
        scan.issue(
            "warning",
            "runtimeUnknown",
            "Minecraft and loader versions are unknown; runtime dependencies need loader validation",
            Vec::new(),
            Vec::new(),
            None,
            None,
        );
    }

    scan.add_runtime();
    scan.read_dependency_overrides(inst_dir);
    scan.evaluate();

    scan.report.nodes = scan
        .mods
        .iter()
        .map(|m| ModDependencyNode {
            id: m.id.clone(),
            name: m.name.clone(),
            version: m.version.clone(),
            file: m.file_name.clone(),
            loader: m.loader.clone(),
            embedded: m.embedded,
            builtin: m.builtin,
        })
        .collect();
    scan.report.issues.sort_by_key(|i| i.severity != "error");

    Ok(scan.report)
}

fn read_instance_install_record(instance_dir: &Path) -> Option<InstallRecord> {
    let data = fs::read(instance_dir.join(".schema-install.json")).ok()?;
    serde_json::from_slice(&data).ok()
}

fn conflict_context_from_record(record: &InstallRecord) -> ConflictContext {
    ConflictContext {
        mc_version: record.instance.version.clone(),
        loader: normalize_loader(&record.instance.loader),
        loader_version: record.instance.loader_version.clone(),
        // The install record stores the Java major version the game is launched
        // with. Without it every `java` requirement is reported as unverifiable.
        java_major: if (8..100).contains(&record.instance.java_major) {
            record.instance.java_major
        } else {
            0
        },
    }
}

pub fn validate_mod_conflicts_for_launch(
    instance_id: &str,
    instance_dir: &Path,
) -> Result<(), String> {
    let mods_dir = instance_dir.join("mods");
    if !mods_dir.exists() {
        return Ok(());
    }
    let record = read_instance_install_record(instance_dir);
    let ctx = record
        .as_ref()
        .map(conflict_context_from_record)
        .unwrap_or_default();
    let report = analyze_mod_conflicts_with_context(instance_id, Some(instance_dir), &mods_dir, ctx)?;
    if report.blocking {
        let first_err = report
            .issues
            .iter()
            .find(|i| {
                i.severity == "error"
                    && matches!(
                        i.code.as_str(),
                        "duplicateMod" | "missingDependency" | "dependencyVersion" | "incompatibleMods"
                    )
            })
            .map(|i| i.message.as_str())
            .unwrap_or("mod dependency conflicts detected");
        return Err(coded_error("launch.modConflict", first_err, None));
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn analyze_mod_conflicts(
    instance_id: String,
    game_directory: String,
) -> Result<ModConflictReport, String> {
    let (inst_dir, mods_dir) = resolve_content_directory(&instance_id, &game_directory, "mods")?;
    let record = read_instance_install_record(&inst_dir);
    let ctx = record
        .as_ref()
        .map(conflict_context_from_record)
        .unwrap_or_default();
    let mut report =
        analyze_mod_conflicts_with_context(&instance_id, Some(&inst_dir), &mods_dir, ctx)?;
    if report.scanned_files > 0 && record.is_none() {
        report.complete = false;
        report.issues.push(ModConflictIssue {
            severity: "warning".to_string(),
            code: "loaderConfiguration".to_string(),
            message: "The install record could not establish the active runtime; the detector cannot prove runtime incompatibility".to_string(),
            mods: Vec::new(),
            files: vec![".schema-install.json".to_string()],
            dependency: None,
            constraint: None,
        });
    }
    Ok(report)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn cancel_instance_mod_update(
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
) -> Result<(), String> {
    install_jobs.cancel(&instance_id);
    Ok(())
}

pub fn compute_sha512(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha512::new();
    let mut buf = [0u8; 32 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn update_instance_mods(
    app: AppHandle,
    console: tauri::State<'_, Arc<ConsoleManager>>,
    catalog_lock: tauri::State<'_, Arc<CatalogLock>>,
    install_jobs: tauri::State<'_, Arc<InstallJobs>>,
    instance_id: String,
    game_directory: String,
) -> Result<ModUpdateResult, String> {
    let _guard = catalog_lock.0.lock().await;
    let (inst_dir, mods_dir) = resolve_content_directory(&instance_id, &game_directory, "mods")?;
    if console.instance_directory_running(&inst_dir) {
        return Err(coded_error("content.running", "stop this instance before updating mods", None));
    }

    let record = read_instance_install_record(&inst_dir)
        .ok_or_else(|| coded_error("mods.notInstalled", "install this Minecraft instance before updating mods", None))?;

    let cancel_rx = install_jobs.register(
        &instance_id,
        "mods.busy",
        "wait for this instance's content update to finish",
    )?;
    let p_res = update_instance_mods_internal(&app, &instance_id, &inst_dir, &mods_dir, &record, &cancel_rx).await;
    install_jobs.finish(&instance_id);
    p_res
}

async fn update_instance_mods_internal(
    app: &AppHandle,
    instance_id: &str,
    inst_dir: &Path,
    mods_dir: &Path,
    record: &InstallRecord,
    cancel_rx: &tokio::sync::watch::Receiver<bool>,
) -> Result<ModUpdateResult, String> {
    let emit_progress = |phase: &str, completed: usize, total: usize, file: &str| {
        let _ = app.emit(
            "mods:update",
            ModUpdateProgress {
                instance_id: instance_id.to_string(),
                phase: phase.to_string(),
                completed,
                total,
                file: file.to_string(),
            },
        );
    };

    let entries = fs::read_dir(mods_dir)
        .map_err(|e| coded_error("content.read", "could not read mods directory", Some(&e)))?;

    let mut jar_files: Vec<(String, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(".jar") || name.ends_with(".jar.disabled") {
            jar_files.push((name, entry.path()));
        }
    }

    let total = jar_files.len();
    emit_progress("checking", 0, total, "");

    let mut hash_map: HashMap<String, (String, PathBuf)> = HashMap::new(); // sha512 -> (file_name, path)
    for (idx, (fname, p)) in jar_files.iter().enumerate() {
        if is_cancelled(cancel_rx) {
            emit_progress("cancelled", idx, total, "");
            return Ok(ModUpdateResult {
                instance_id: instance_id.to_string(),
                total,
                updated: 0,
                added: 0,
                cancelled: total - idx,
                current: 0,
                unmatched: 0,
                failed: 0,
                items: Vec::new(),
            });
        }
        if let Ok(h) = compute_sha512(p) {
            hash_map.insert(h, (fname.clone(), p.clone()));
        }
        emit_progress("checking", idx + 1, total, fname);
    }

    let client = crate::network::SHARED_DOWNLOAD_CLIENT.clone();
    let hashes: Vec<String> = hash_map.keys().cloned().collect();

    // Query Modrinth /version_files/update
    let mut update_map: HashMap<String, Value> = HashMap::new();
    if !hashes.is_empty() {
        let loader = record.instance.loader.to_ascii_lowercase();
        let payload = json!({
            "hashes": hashes,
            "algorithm": "sha512",
            "loaders": [loader],
            "game_versions": [record.instance.version],
            "version_types": ["release", "beta"]
        });

        let res = client
            .post("https://api.modrinth.com/v2/version_files/update")
            .header(CONTENT_TYPE, "application/json")
            .header(ACCEPT, "application/json")
            .header(REQ_USER_AGENT, USER_AGENT)
            .json(&payload)
            .send()
            .await;

        if let Ok(resp) = res {
            if resp.status() == StatusCode::OK {
                if let Ok(val) = resp.json::<HashMap<String, Value>>().await {
                    update_map = val;
                }
            }
        }
    }

    let mut items = Vec::new();
    let mut updated_count = 0;
    let mut current_count = 0;
    let mut unmatched_count = 0;
    let mut failed_count = 0;

    let backup_dir = inst_dir.join(".schema-mod-backups");
    let _ = fs::create_dir_all(&backup_dir);

    for (idx, (fname, p)) in jar_files.iter().enumerate() {
        if is_cancelled(cancel_rx) {
            emit_progress("cancelled", idx, total, "");
            break;
        }

        let sha = compute_sha512(p).unwrap_or_default();
        if let Some(update_info) = update_map.get(&sha) {
            let files = update_info.get("files").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let primary_file = files.iter().find(|f| f.get("primary").and_then(|v| v.as_bool()).unwrap_or(false)).or_else(|| files.first());

            if let Some(f) = primary_file {
                let download_url = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
                let new_filename = f.get("filename").and_then(|v| v.as_str()).unwrap_or(fname);
                let to_version = update_info.get("version_number").and_then(|v| v.as_str()).unwrap_or("").to_string();

                if new_filename == fname {
                    current_count += 1;
                    items.push(ModUpdateItem {
                        file_name: fname.clone(),
                        name: fname.clone(),
                        from_version: to_version.clone(),
                        to_version,
                        source: "modrinth".to_string(),
                        status: "current".to_string(),
                        error_code: None,
                        backup_path: None,
                    });
                    continue;
                }

                emit_progress("downloading", idx, total, fname);
                let target_path = mods_dir.join(new_filename);
                let backup_path = backup_dir.join(fname);

                let d_spec = DownloadSpec {
                    url: download_url.to_string(),
                    sha1: f.get("hashes").and_then(|h| h.get("sha1")).and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    size: f.get("size").and_then(|v| v.as_i64()).unwrap_or(0),
                    ..Default::default()
                };

                let dl_res = download_verified_file(
                    &client,
                    &d_spec,
                    "",
                    &target_path,
                    0,
                    cancel_rx,
                    None,
                    None,
                ).await;
                if dl_res.is_ok() {
                    let _ = fs::rename(p, &backup_path);
                    updated_count += 1;
                    items.push(ModUpdateItem {
                        file_name: fname.clone(),
                        name: new_filename.to_string(),
                        from_version: String::new(),
                        to_version,
                        source: "modrinth".to_string(),
                        status: "updated".to_string(),
                        error_code: None,
                        backup_path: Some(backup_path.to_string_lossy().into_owned()),
                    });
                } else {
                    failed_count += 1;
                    items.push(ModUpdateItem {
                        file_name: fname.clone(),
                        name: fname.clone(),
                        from_version: String::new(),
                        to_version,
                        source: "modrinth".to_string(),
                        status: "error".to_string(),
                        error_code: Some("download.failed".to_string()),
                        backup_path: None,
                    });
                }
            } else {
                unmatched_count += 1;
                items.push(ModUpdateItem {
                    file_name: fname.clone(),
                    name: fname.clone(),
                    from_version: String::new(),
                    to_version: String::new(),
                    source: "modrinth".to_string(),
                    status: "unmatched".to_string(),
                    error_code: None,
                    backup_path: None,
                });
            }
        } else {
            unmatched_count += 1;
            items.push(ModUpdateItem {
                file_name: fname.clone(),
                name: fname.clone(),
                from_version: String::new(),
                to_version: String::new(),
                source: "modrinth".to_string(),
                status: "unmatched".to_string(),
                error_code: None,
                backup_path: None,
            });
        }
    }

    emit_progress("complete", total, total, "");

    Ok(ModUpdateResult {
        instance_id: instance_id.to_string(),
        total,
        updated: updated_count,
        added: 0,
        cancelled: 0,
        current: current_count,
        unmatched: unmatched_count,
        failed: failed_count,
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn make_zip_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zw = ZipWriter::new(&mut buf);
            for (name, data) in entries {
                zw.start_file(*name, SimpleFileOptions::default()).unwrap();
                zw.write_all(data).unwrap();
            }
            zw.finish().unwrap();
        }
        buf.into_inner()
    }

    fn temp_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("schema-conflicts-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn analyze_empty_mods_dir_reports_clean() {
        let tmp = temp_test_dir("empty");

        let report = analyze_mod_conflicts_internal("test", &tmp, "fabric").unwrap();
        assert_eq!(report.scanned_files, 0);
        assert!(!report.blocking);
        assert!(report.issues.is_empty());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn fabric_jij_and_provides_satisfy_mod_dependencies() {
        let inst = temp_test_dir("jij");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();

        let sub_lifecycle = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"fabric-lifecycle-events-v1","version":"2.5.0"}"#,
        )]);
        let sub_key = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"fabric-key-mapping-api-v1","version":"1.0.50"}"#,
        )]);
        let sub_resource = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"fabric-resource-loader-v1","version":"3.1.0","provides":["fabric-resource-loader-v0"]}"#,
        )]);
        let fabric_api = make_zip_bytes(&[
            (
                "fabric.mod.json",
                br#"{
                  "id":"fabric-api",
                  "version":"0.141.0+26.3",
                  "provides":["fabric"],
                  "jars":[
                    {"file":"META-INF/jars/lifecycle.jar"},
                    {"file":"META-INF/jars/key.jar"},
                    {"file":"META-INF/jars/resource.jar"}
                  ]
                }"#,
            ),
            ("META-INF/jars/lifecycle.jar", &sub_lifecycle),
            ("META-INF/jars/key.jar", &sub_key),
            ("META-INF/jars/resource.jar", &sub_resource),
        ]);
        let dynamic_fps = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{
              "id":"dynamic_fps",
              "version":"3.11.10",
              "depends":{
                "fabric-lifecycle-events-v1":"*",
                "fabric-resource-loader-v0":"*",
                "fabricloader":">=0.16.0",
                "minecraft":"~26.3"
              }
            }"#,
        )]);
        let server_only = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"server-tool","version":"1.0.0","environment":"server","depends":{"missing-lib":"*"}}"#,
        )]);

        fs::write(mods.join("fabric-api.jar"), fabric_api).unwrap();
        fs::write(mods.join("dynamic_fps.jar"), dynamic_fps).unwrap();
        fs::write(mods.join("server-tool.jar"), server_only).unwrap();

        let report = analyze_mod_conflicts_with_context(
            "test",
            Some(&inst),
            &mods,
            ConflictContext {
                mc_version: "26.3".to_string(),
                loader: "fabric".to_string(),
                loader_version: "0.18.4".to_string(),
                java_major: 21,
            },
        )
        .unwrap();

        assert!(!report.blocking, "unexpected blocking issues: {:?}", report.issues);
        assert!(report.nodes.iter().any(|n| n.id == "fabric-lifecycle-events-v1" && n.embedded));
        assert!(report.nodes.iter().any(|n| n.id == "fabric-key-mapping-api-v1" && n.embedded));
        assert!(!report.nodes.iter().any(|n| n.id == "server-tool"));

        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn breaks_uses_incompatible_mods_code_and_version_constraints() {
        let inst = temp_test_dir("breaks");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();

        let mod_a = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"mod_a","version":"1.0.0","breaks":{"mod_b":"<2.0.0"}}"#,
        )]);
        let mod_b = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"mod_b","version":"2.1.0"}"#,
        )]);
        fs::write(mods.join("a.jar"), mod_a).unwrap();
        fs::write(mods.join("b.jar"), mod_b).unwrap();

        let clean = analyze_mod_conflicts_with_context(
            "test",
            Some(&inst),
            &mods,
            ConflictContext {
                mc_version: "26.3".to_string(),
                loader: "fabric".to_string(),
                loader_version: "0.18.4".to_string(),
                java_major: 21,
            },
        )
        .unwrap();
        assert!(!clean.blocking);

        let mod_b_old = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"mod_b","version":"1.5.0"}"#,
        )]);
        fs::write(mods.join("b.jar"), mod_b_old).unwrap();

        let conflict = analyze_mod_conflicts_with_context(
            "test",
            Some(&inst),
            &mods,
            ConflictContext {
                mc_version: "26.3".to_string(),
                loader: "fabric".to_string(),
                loader_version: "0.18.4".to_string(),
                java_major: 21,
            },
        )
        .unwrap();
        assert!(conflict.blocking);
        assert!(conflict.issues.iter().any(|i| i.code == "incompatibleMods" && i.severity == "error"));

        let _ = fs::remove_dir_all(&inst);
    }

    fn fabric_ctx(mc: &str, java_major: i32) -> ConflictContext {
        ConflictContext {
            mc_version: mc.to_string(),
            loader: "fabric".to_string(),
            loader_version: "0.18.4".to_string(),
            java_major,
        }
    }

    #[test]
    fn java_requirements_are_checked_against_the_launch_java() {
        let inst = temp_test_dir("java-requirement");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();
        let jar = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"needs_java","version":"1.0.0","depends":{"java":">=25"}}"#,
        )]);
        fs::write(mods.join("needs-java.jar"), jar).unwrap();

        let ok = analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.3", 25))
            .unwrap();
        assert!(ok.issues.is_empty(), "unexpected issues: {:?}", ok.issues);
        assert!(ok.complete);

        let too_old =
            analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.3", 21)).unwrap();
        assert!(too_old.blocking);
        assert!(too_old.issues.iter().any(|i| i.code == "dependencyVersion"));

        // Without a known Java version nothing can be proven, so it only warns.
        let unknown =
            analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.3", 0)).unwrap();
        assert!(!unknown.blocking);
        assert!(unknown.issues.iter().any(|i| i.code == "unsupportedConstraint"));

        let _ = fs::remove_dir_all(&inst);
    }

    fn polytone_like_pack(tag: &str, overrides: Option<&str>) -> (PathBuf, PathBuf) {
        let inst = temp_test_dir(tag);
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();
        fs::write(
            mods.join("polytone.jar"),
            make_zip_bytes(&[(
                "fabric.mod.json",
                br#"{"id":"polytone","version":"6.9.1","depends":{"minecraft":">=26.3 <26.3.1","fabricloader":">=0.19.3","sodium":"<0.9"},"recommends":{"nautilus_studio":">=26.3-1.14.1"}}"#,
            )]),
        )
        .unwrap();
        fs::write(
            mods.join("sodium.jar"),
            make_zip_bytes(&[("fabric.mod.json", br#"{"id":"sodium","version":"0.9.3+mc26.3"}"#)]),
        )
        .unwrap();
        if let Some(text) = overrides {
            fs::create_dir_all(inst.join("config")).unwrap();
            fs::write(inst.join("config/fabric_loader_dependencies.json"), text).unwrap();
        }
        (inst, mods)
    }

    #[test]
    fn loader_dependency_overrides_are_applied_instead_of_left_unproven() {
        // The pack replaces polytone's requirements, exactly as the loader would.
        let (inst, mods) = polytone_like_pack(
            "overrides-applied",
            Some(
                r#"{"version":1,"overrides":{"polytone":{
                    "+depends":{"minecraft":">=26.3","fabricloader":">=0.18.0"},
                    "-depends":{"sodium":""}
                }}}"#,
            ),
        );
        let mut ctx = fabric_ctx("26.3.1", 25);
        ctx.loader_version = "0.19.3".to_string();
        let report = analyze_mod_conflicts_with_context("test", Some(&inst), &mods, ctx).unwrap();
        assert!(!report.blocking, "unexpected issues: {:?}", report.issues);
        assert!(
            !report.issues.iter().any(|i| i.code == "unsupportedConstraint"),
            "unexpected issues: {:?}",
            report.issues
        );
        assert!(report.complete);
        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn without_overrides_the_same_pack_is_a_proven_conflict() {
        // Same mods, no override file: polytone really does not accept this sodium or Minecraft.
        let (inst, mods) = polytone_like_pack("overrides-absent", None);
        let mut ctx = fabric_ctx("26.3.1", 25);
        ctx.loader_version = "0.19.3".to_string();
        let report = analyze_mod_conflicts_with_context("test", Some(&inst), &mods, ctx).unwrap();
        assert!(report.blocking);
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "dependencyVersion" && i.dependency.as_deref() == Some("minecraft")));
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "dependencyVersion" && i.dependency.as_deref() == Some("sodium")));
        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn overrides_can_still_leave_a_real_violation() {
        // The override fixes Minecraft but not the sodium bound, which stays a proven error.
        let (inst, mods) = polytone_like_pack(
            "overrides-partial",
            Some(r#"{"version":1,"overrides":{"polytone":{"+depends":{"minecraft":">=26.3"}}}}"#),
        );
        let mut ctx = fabric_ctx("26.3.1", 25);
        ctx.loader_version = "0.19.3".to_string();
        let report = analyze_mod_conflicts_with_context("test", Some(&inst), &mods, ctx).unwrap();
        assert!(report.blocking);
        assert!(!report
            .issues
            .iter()
            .any(|i| i.dependency.as_deref() == Some("minecraft")));
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "dependencyVersion" && i.dependency.as_deref() == Some("sodium")));
        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn unrecognised_override_syntax_only_warns() {
        let (inst, mods) = polytone_like_pack(
            "overrides-unknown",
            Some(r#"{"version":1,"overrides":{"polytone":{"~depends":{"minecraft":"*"}}}}"#),
        );
        let mut ctx = fabric_ctx("26.3.1", 25);
        ctx.loader_version = "0.19.3".to_string();
        let report = analyze_mod_conflicts_with_context("test", Some(&inst), &mods, ctx).unwrap();
        assert!(!report.blocking, "unexpected issues: {:?}", report.issues);
        assert!(report.issues.iter().any(|i| i.code == "unsupportedConstraint"));
        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn absent_incompatible_mods_do_not_warn_when_another_jar_is_unreadable() {
        let inst = temp_test_dir("absent-breaks");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();
        let jar = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"cape_provider","version":"6.0.0","breaks":{"optifabric":"*"},"conflicts":{"capes":"*"},"suggests":{"modmenu":"*"}}"#,
        )]);
        let library = make_zip_bytes(&[("com/example/Library.class", b"not a mod")]);
        fs::write(mods.join("cape-provider.jar"), jar).unwrap();
        fs::write(mods.join("plain-library.jar"), library).unwrap();

        let report =
            analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.3", 25)).unwrap();
        assert!(!report.blocking);
        assert!(
            !report.issues.iter().any(|i| i.code == "unsupportedConstraint"),
            "unexpected issues: {:?}",
            report.issues
        );
        // The jar without metadata is still reported, once, on its own.
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "unreadableMetadata" && i.files == ["plain-library.jar"]));
        assert!(report.edges.iter().filter(|e| e.kind == "breaks" || e.kind == "conflicts").all(|e| !e.unknown));

        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn missing_required_mod_stays_unproven_while_a_jar_is_unreadable() {
        let inst = temp_test_dir("required-unproven");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();
        let jar = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"needs_lib","version":"1.0.0","depends":{"some_library":"*"}}"#,
        )]);
        let library = make_zip_bytes(&[("com/example/Library.class", b"not a mod")]);
        fs::write(mods.join("needs-lib.jar"), jar).unwrap();
        fs::write(mods.join("plain-library.jar"), library).unwrap();

        let report =
            analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.3", 25)).unwrap();
        assert!(!report.blocking, "a possibly hidden provider must not block launch");
        assert!(report.issues.iter().any(|i| i.code == "unsupportedConstraint"));

        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn trailing_hyphen_upper_bounds_are_understood() {
        let inst = temp_test_dir("trailing-hyphen");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();
        let jar = make_zip_bytes(&[(
            "fabric.mod.json",
            br#"{"id":"pinned","version":"1.0.0","depends":{"minecraft":">=26.3 <26.4-"}}"#,
        )]);
        fs::write(mods.join("pinned.jar"), jar).unwrap();

        let inside =
            analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.3", 25)).unwrap();
        assert!(inside.issues.is_empty(), "unexpected issues: {:?}", inside.issues);

        let outside =
            analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("26.4", 25)).unwrap();
        assert!(outside.blocking);
        assert!(outside.issues.iter().any(|i| i.code == "dependencyVersion"));

        let _ = fs::remove_dir_all(&inst);
    }

    #[test]
    fn or_predicates_maven_prereleases_and_jij_upgrades_do_not_false_positive() {
        assert_eq!(conflict_predicate("1.21.8", ">=1.21 <=1.21.4 || 1.21.8", ConstraintStyle::Fabric), (true, true));
        assert_eq!(conflict_predicate("1.21.5", ">=1.21 <=1.21.4 || 1.21.8", ConstraintStyle::Fabric), (false, true));
        assert_eq!(conflict_maven_range("2.1.0-beta.3", "[2.0,3.0)"), (true, true));
        assert_eq!(conflict_maven_range("1.9.0-alpha.1", "[2.0,3.0)"), (false, true));

        let inst = temp_test_dir("jij-upgrade");
        let mods = inst.join("mods");
        fs::create_dir_all(&mods).unwrap();
        fs::write(
            mods.join("lib-old.jar"),
            make_zip_bytes(&[("fabric.mod.json", br#"{"id":"shared_lib","version":"1.0.0"}"#)]),
        ).unwrap();
        let embedded = make_zip_bytes(&[("fabric.mod.json", br#"{"id":"shared_lib","version":"1.5.0"}"#)]);
        fs::write(
            mods.join("app.jar"),
            make_zip_bytes(&[
                ("fabric.mod.json", br#"{"id":"app_mod","version":"1.0.0","depends":{"shared_lib":">=1.4.0"},"jars":[{"file":"META-INF/jars/shared_lib.jar"}]}"#),
                ("META-INF/jars/shared_lib.jar", &embedded),
            ]),
        ).unwrap();
        let report = analyze_mod_conflicts_with_context("test", Some(&inst), &mods, fabric_ctx("1.21.4", 21)).unwrap();
        assert!(!report.blocking, "{:?}", report.issues);
        let _ = fs::remove_dir_all(&inst);
    }
}
