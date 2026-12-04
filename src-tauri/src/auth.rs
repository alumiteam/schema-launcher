use crate::credentials::{
    configured_microsoft_client_id, valid_microsoft_client_id, AccountCredential, AuthState,
};
use crate::error::coded_error;
use crate::network::{
    build_auth_http_client, build_restricted_http_client, is_loopback_host, read_limited_body,
    url_hostname, valid_download_url, ReadLimitError, USER_AGENT,
};
use crate::open_url_in_browser;
use crate::paths::{atomic_write_bytes, config_path, contained_path};
use chrono::{DateTime, Duration as ChronoDuration, SecondsFormat, Utc};
use md5::{Digest as Md5Digest, Md5};
use regex::Regex;
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::Sha256;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::{watch, Mutex as AsyncMutex};
use url::Url;
use zeroize::Zeroize;

const MICROSOFT_SCOPE: &str = "XboxLive.signin XboxLive.offline_access";
const AUTH_RESPONSE_LIMIT: usize = 1024 * 1024;
const AUTH_TOKEN_MAX_LIFETIME_SECS: i64 = 366 * 24 * 60 * 60;

// Pin the unmodified upstream Java agent. Updating the agent requires a
// launcher update; account input never supplies executable URLs.
pub const AUTHLIB_INJECTOR_VERSION: &str = "1.2.8";
pub const AUTHLIB_INJECTOR_URL: &str =
    "https://authlib-injector.yushi.moe/artifact/56/authlib-injector-1.2.8.jar";
pub const AUTHLIB_INJECTOR_SHA256: &str =
    "9c7f4343e6c82034958ffb48c14a2cb0c85928be7283103ce17da00c6d5a7b10";
pub const AUTHLIB_INJECTOR_SIZE: u64 = 349_681;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub username: String,
    pub uuid: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceChallenge {
    pub session_id: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: i32,
    pub interval: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlternativeChallenge {
    pub session_id: String,
    pub profiles: Vec<Account>,
}

#[derive(Debug, Clone, Default)]
pub struct LaunchIdentity {
    pub username: String,
    pub uuid: String,
    pub access_token: String,
    pub client_id: String,
    pub xuid: String,
    pub user_type: String,
    pub auth_provider: String,
}

#[derive(Debug, Clone)]
pub struct AuthEndpoints {
    pub device: String,
    pub token: String,
    pub xbox: String,
    pub xsts: String,
    pub minecraft: String,
    pub entitlements: String,
    pub profile: String,
}

impl Default for AuthEndpoints {
    fn default() -> Self {
        Self {
            device: "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode".into(),
            token: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token".into(),
            xbox: "https://user.auth.xboxlive.com/user/authenticate".into(),
            xsts: "https://xsts.auth.xboxlive.com/xsts/authorize".into(),
            minecraft: "https://api.minecraftservices.com/authentication/login_with_xbox".into(),
            entitlements: "https://api.minecraftservices.com/entitlements/license".into(),
            profile: "https://api.minecraftservices.com/minecraft/profile".into(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct AlternativeEndpoints {
    pub authenticate: String,
    pub refresh: String,
    pub validate: String,
}

#[derive(Clone)]
struct MicrosoftSession {
    challenge: DeviceChallenge,
    device_code: String,
    client_id: String,
    cancel_tx: Arc<watch::Sender<bool>>,
    expires: Instant,
    completing: bool,
}

struct AlternativeSession {
    provider: String,
    access_token: String,
    client_token: String,
    selected_uuid: String,
    profiles: Vec<Account>,
    cancel_tx: Arc<watch::Sender<bool>>,
    expires: Instant,
    completing: bool,
}

impl Drop for AlternativeSession {
    fn drop(&mut self) {
        self.access_token.zeroize();
        self.client_token.zeroize();
        self.profiles.clear();
    }
}

#[derive(Default)]
struct PendingSessions {
    microsoft: HashMap<String, MicrosoftSession>,
    alternative: HashMap<String, AlternativeSession>,
}

pub struct AuthRuntime {
    sessions: Mutex<PendingSessions>,
    refresh_lock: AsyncMutex<()>,
    authlib_injector_lock: AsyncMutex<()>,
    client: OnceLock<reqwest::Client>,
    endpoints: AuthEndpoints,
    local_test_origin: Option<String>,
    alternative_endpoints: HashMap<String, AlternativeEndpoints>,
    authlib_artifact: (String, String, u64),
    poll_wait_cap_ms: Option<u64>,
}

impl Default for AuthRuntime {
    fn default() -> Self {
        Self::new()
    }
}

pub(crate) fn canonical_loopback_origin(parsed: &Url) -> Option<String> {
    if parsed.scheme() != "http"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.authority().contains('@')
    {
        return None;
    }
    let host = url_hostname(parsed);
    if !is_loopback_host(&host) {
        return None;
    }
    let port = parsed.port()?;
    let formatted_host = if host == "::1" {
        "[::1]"
    } else {
        host.as_str()
    };
    Some(format!("http://{formatted_host}:{port}"))
}

fn parse_local_test_origin(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 256 {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    if (!parsed.path().is_empty() && parsed.path() != "/")
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return None;
    }
    canonical_loopback_origin(&parsed)
}

impl AuthRuntime {
    pub fn from_local_test_url(raw: Option<&str>) -> Self {
        let local_test_origin = raw.and_then(parse_local_test_origin);
        let endpoints = match &local_test_origin {
            Some(base) => AuthEndpoints {
                device: format!("{base}/devicecode"),
                token: format!("{base}/token"),
                xbox: format!("{base}/xbox"),
                xsts: format!("{base}/xsts"),
                minecraft: format!("{base}/mc"),
                entitlements: format!("{base}/entitlements"),
                profile: format!("{base}/profile"),
            },
            None => AuthEndpoints::default(),
        };
        Self {
            sessions: Mutex::new(PendingSessions::default()),
            refresh_lock: AsyncMutex::new(()),
            authlib_injector_lock: AsyncMutex::new(()),
            client: OnceLock::new(),
            endpoints,
            local_test_origin,
            alternative_endpoints: HashMap::new(),
            authlib_artifact: (
                AUTHLIB_INJECTOR_URL.to_string(),
                AUTHLIB_INJECTOR_SHA256.to_string(),
                AUTHLIB_INJECTOR_SIZE,
            ),
            poll_wait_cap_ms: None,
        }
    }

    pub fn new() -> Self {
        #[cfg(any(test, debug_assertions))]
        let sandbox = std::env::temp_dir().join("SchemaLauncher-MicrosoftTest");
        #[cfg(any(test, debug_assertions))]
        let test_url = crate::paths::config_dir().ok()
            .filter(|dir| dir == &sandbox)
            .filter(|dir| fs::symlink_metadata(dir).is_ok_and(|meta| meta.file_type().is_dir()))
            .and_then(|_| std::env::var("SCHEMA_MICROSOFT_TEST_URL").ok());
        #[cfg(not(any(test, debug_assertions)))]
        let test_url: Option<String> = None;
        Self::from_local_test_url(test_url.as_deref())
    }

    pub fn local_test_origin(&self) -> Option<&str> {
        self.local_test_origin.as_deref()
    }

    pub fn profile_endpoint(&self) -> &str {
        &self.endpoints.profile
    }

    pub fn cancel_all_logins(&self) {
        if let Ok(mut guard) = self.sessions.lock() {
            for (_, session) in guard.microsoft.drain() {
                let _ = session.cancel_tx.send(true);
            }
            for (_, session) in guard.alternative.drain() {
                let _ = session.cancel_tx.send(true);
            }
        }
    }

    fn alternative_provider_endpoints(&self, provider: &str) -> Option<AlternativeEndpoints> {
        let base = match provider {
            "elyby" => "https://authserver.ely.by/auth/",
            _ => return None,
        };
        if let Some(custom) = self.alternative_endpoints.get(provider) {
            return Some(custom.clone());
        }
        Some(AlternativeEndpoints {
            authenticate: format!("{base}authenticate"),
            refresh: format!("{base}refresh"),
            validate: format!("{base}validate"),
        })
    }
}

pub fn valid_minecraft_uuid(uuid: &str) -> bool {
    uuid.len() == 32
        && uuid
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn valid_minecraft_username(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 16
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn valid_auth_token_lifetime(seconds: i64) -> bool {
    seconds > 0 && seconds <= AUTH_TOKEN_MAX_LIFETIME_SECS
}

fn valid_alternative_token(token: &str) -> bool {
    !token.is_empty()
        && token.len() <= 32 * 1024
        && !token
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
}

fn valid_verification_uri_for(value: &str, local_test_origin: Option<&str>) -> bool {
    if value.len() > 2048 {
        return false;
    }
    let Ok(parsed) = Url::parse(value) else {
        return false;
    };
    if parsed.authority().contains('@') {
        return false;
    }
    if parsed.scheme() == "https" && parsed.port().is_none() {
        return matches!(
            url_hostname(&parsed).as_str(),
            "microsoft.com"
                | "www.microsoft.com"
                | "login.microsoftonline.com"
                | "login.live.com"
                | "account.microsoft.com"
        );
    }
    if let Some(origin) = local_test_origin {
        return canonical_loopback_origin(&parsed).as_deref() == Some(origin);
    }
    false
}

fn aadsts_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"AADSTS[0-9]+").unwrap())
}

fn public_client_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?i)must be marked as ['"]?mobile[.'"]*(?:\s|$)"#).unwrap())
}

#[derive(Deserialize)]
struct MicrosoftErrorResponse {
    #[serde(default)]
    error: String,
    #[serde(default)]
    error_description: String,
    #[serde(default)]
    error_codes: Vec<i64>,
}

fn microsoft_authorization_error(
    status: u16,
    data: &[u8],
    device_authorization: bool,
) -> String {
    let parsed: MicrosoftErrorResponse =
        serde_json::from_slice(data).unwrap_or(MicrosoftErrorResponse {
            error: String::new(),
            error_description: String::new(),
            error_codes: Vec::new(),
        });
    let mut code = "auth.microsoft";
    let mut message = String::from("Microsoft rejected the authorization request");
    let mut details: Vec<String> = Vec::with_capacity(3);
    match parsed.error.as_str() {
        "invalid_client" | "unauthorized_client" => {
            code = "auth.clientConfiguration";
            message = String::from("Microsoft application registration does not permit this sign-in; check its client ID, personal accounts and public client flow");
            details.push(parsed.error.clone());
        }
        "invalid_scope"
        | "invalid_request"
        | "invalid_grant"
        | "access_denied"
        | "temporarily_unavailable"
        | "server_error"
        | "unsupported_grant_type"
        | "interaction_required"
        | "consent_required"
        | "login_required" => {
            details.push(parsed.error.clone());
        }
        _ => {}
    }

    let mut provider_code = String::new();
    for val in &parsed.error_codes {
        if *val >= 100 && *val <= 999_999_999_999 {
            provider_code = format!("AADSTS{val}");
            break;
        }
    }
    if provider_code.is_empty() {
        for m in aadsts_regex().find_iter(&parsed.error_description) {
            let s = m.as_str();
            if s.len() >= "AADSTS".len() + 3 && s.len() <= "AADSTS".len() + 12 {
                provider_code = s.to_string();
                break;
            }
        }
    }
    if !provider_code.is_empty() {
        details.push(provider_code.clone());
    }
    if device_authorization
        && parsed.error == "invalid_client"
        && provider_code == "AADSTS70002"
        && public_client_regex().is_match(&parsed.error_description)
    {
        code = "auth.publicClient";
        message = String::from("Enable Allow public client flows in Microsoft Entra application Authentication settings, then retry sign-in");
    }
    if (100..=599).contains(&status) {
        details.push(format!("HTTP {status}"));
    }
    if !details.is_empty() {
        message.push_str(&format!(" ({})", details.join(", ")));
    }
    coded_error(code, &message, None)
}

fn minecraft_known_error_category(value: &str) -> Option<&'static str> {
    const KNOWN: [&str; 12] = [
        "ForbiddenOperationException",
        "Forbidden",
        "InvalidAppRegistration",
        "UnauthorizedOperationException",
        "Unauthorized",
        "AuthenticationException",
        "IllegalArgumentException",
        "BadRequest",
        "NotFound",
        "TooManyRequests",
        "ServiceUnavailable",
        "InternalServerError",
    ];
    let trimmed = value.trim();
    KNOWN
        .into_iter()
        .find(|candidate| candidate.eq_ignore_ascii_case(trimmed))
}

fn minecraft_registration_diagnostic(value: &str) -> bool {
    let normalized = value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    let trimmed = normalized.trim_end_matches('.');
    matches!(
        trimmed,
        "invalidappregistration"
            | "invalid app registration"
            | "invalid app registration, see https://aka.ms/appreginfo for more information"
    )
}

fn minecraft_failure_metadata(data: &[u8]) -> (&'static str, String, bool) {
    let Ok(text) = std::str::from_utf8(data) else {
        return ("non-json", String::new(), false);
    };
    if text.trim().is_empty() {
        return ("empty", String::new(), false);
    }
    let Ok(parsed) = serde_json::from_slice::<Value>(data) else {
        return ("non-json", String::new(), false);
    };
    let Some(root) = parsed.as_object() else {
        return ("json", String::new(), false);
    };
    let mut objects = vec![root];
    if let Some(nested) = root.get("error").and_then(Value::as_object) {
        objects.push(nested);
    }
    let mut provider = String::new();
    let mut registration_rejected = false;
    for (idx, obj) in objects.into_iter().enumerate() {
        let mut fields = vec!["error", "code", "errorType", "type"];
        if idx > 0 {
            fields.push("name");
        }
        for field in fields {
            if let Some(s) = obj.get(field).and_then(Value::as_str) {
                if provider.is_empty() {
                    if let Some(known) = minecraft_known_error_category(s) {
                        provider = known.to_string();
                    }
                }
                if minecraft_registration_diagnostic(s) {
                    registration_rejected = true;
                }
            }
        }
        for field in ["errorMessage", "error_description", "message"] {
            if let Some(s) = obj.get(field).and_then(Value::as_str) {
                if minecraft_registration_diagnostic(s) {
                    registration_rejected = true;
                }
            }
        }
    }
    ("json", provider, registration_rejected)
}

fn minecraft_authorization_error(status: u16, data: &[u8]) -> String {
    let (response_type, provider, registration_rejected) = minecraft_failure_metadata(data);
    let mut code = "auth.minecraft";
    let mut message = "Minecraft Services could not complete sign-in";
    if status == StatusCode::FORBIDDEN.as_u16() {
        code = "auth.minecraftForbidden";
        message =
            "Minecraft Services denied sign-in; the response did not identify an application registration problem";
        if registration_rejected {
            code = "auth.clientRejected";
            message = "Minecraft Services rejected this application registration; the launcher developer must obtain Minecraft API approval for its client ID";
        }
    }
    let mut details = Vec::with_capacity(3);
    if (100..=599).contains(&status) {
        details.push(format!("HTTP {status}"));
    }
    details.push(format!("response={response_type}"));
    if !provider.is_empty() {
        details.push(format!("provider={provider}"));
    }
    coded_error(code, &format!("{message} ({})", details.join("; ")), None)
}

enum AuthPayload<'a> {
    None,
    Form(Vec<(&'a str, String)>),
    Json(Value),
}

async fn auth_request(
    runtime: &AuthRuntime,
    method: Method,
    endpoint: &str,
    payload: AuthPayload<'_>,
    bearer: &str,
) -> Result<(u16, Vec<u8>), String> {
    let mut builder = runtime
        .client
        .get_or_init(build_auth_http_client)
        .request(method, endpoint)
        .header("Accept", "application/json")
        .header("User-Agent", USER_AGENT);
    if endpoint == runtime.endpoints.xbox || endpoint == runtime.endpoints.xsts {
        builder = builder.header("x-xbl-contract-version", "1");
    }
    if !bearer.is_empty() {
        builder = builder.bearer_auth(bearer);
    }
    match payload {
        AuthPayload::None => {
            builder = builder.header("Content-Type", "application/json");
        }
        AuthPayload::Form(params) => {
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            for (k, v) in params {
                ser.append_pair(k, &v);
            }
            builder = builder
                .header("Content-Type", "application/x-www-form-urlencoded")
                .body(ser.finish());
        }
        AuthPayload::Json(val) => {
            let encoded = serde_json::to_vec(&val).map_err(|_| {
                coded_error("auth.request", "could not encode authentication request", None)
            })?;
            builder = builder
                .header("Content-Type", "application/json")
                .body(encoded);
        }
    }
    let response = builder.send().await.map_err(|_| {
        coded_error("auth.network", "authentication service is unavailable", None)
    })?;
    let status = response.status();
    if status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error() {
        return Err(coded_error(
            "auth.network",
            "authentication service is temporarily unavailable",
            None,
        ));
    }
    let bytes = read_limited_body(response, AUTH_RESPONSE_LIMIT)
        .await
        .map_err(|err| match err {
            ReadLimitError::TooLarge => {
                coded_error("auth.response", "authentication response is too large", None)
            }
            ReadLimitError::Network(_) => coded_error(
                "auth.network",
                "authentication response was interrupted",
                None,
            ),
        })?;
    Ok((status.as_u16(), bytes))
}

async fn race_session<F, T>(
    cancel_rx: &mut watch::Receiver<bool>,
    deadline: Instant,
    fut: F,
) -> Result<T, String>
where
    F: std::future::Future<Output = T>,
{
    if *cancel_rx.borrow() {
        return Err(coded_error("auth.cancelled", "login was cancelled", None));
    }
    let now = Instant::now();
    if now >= deadline {
        return Err(coded_error("auth.expired", "login session expired", None));
    }
    let sleep_until = tokio::time::sleep(deadline - now);
    tokio::pin!(sleep_until);
    tokio::select! {
        res = fut => Ok(res),
        _ = &mut sleep_until => Err(coded_error("auth.expired", "login session expired", None)),
        _ = cancel_rx.changed() => {
            Err(coded_error("auth.cancelled", "login was cancelled", None))
        }
    }
}

#[derive(Deserialize)]
struct DeviceResponse {
    #[serde(default)]
    device_code: String,
    #[serde(default)]
    user_code: String,
    #[serde(default)]
    verification_uri: String,
    #[serde(default)]
    expires_in: i32,
    #[serde(default)]
    interval: i32,
}

#[derive(Deserialize)]
struct MicrosoftTokenResponse {
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    refresh_token: String,
    #[serde(default)]
    expires_in: i64,
    #[serde(default)]
    error: String,
}

#[derive(Deserialize)]
struct XboxXuiClaim {
    #[serde(default)]
    uhs: String,
    #[serde(default)]
    xid: String,
}

#[derive(Default, Deserialize)]
struct XboxDisplayClaims {
    #[serde(default)]
    xui: Vec<XboxXuiClaim>,
}

#[derive(Deserialize)]
struct XboxTokenResponse {
    #[serde(default, rename = "Token")]
    token: String,
    #[serde(default, rename = "XErr")]
    x_err: u64,
    #[serde(default, rename = "DisplayClaims")]
    display_claims: XboxDisplayClaims,
}

async fn xbox_token(
    runtime: &AuthRuntime,
    endpoint: &str,
    payload: Value,
) -> Result<XboxTokenResponse, String> {
    let (status, data) = auth_request(
        runtime,
        Method::POST,
        endpoint,
        AuthPayload::Json(payload),
        "",
    )
    .await?;
    let parsed: XboxTokenResponse = serde_json::from_slice(&data)
        .map_err(|_| coded_error("auth.response", "invalid Xbox response", None))?;
    if status != StatusCode::OK.as_u16() {
        let code = match parsed.x_err {
            2148916233 => "auth.xboxProfile",
            2148916235 => "auth.xboxRegion",
            2148916236..=2148916238 => "auth.xboxChild",
            _ => "auth.xbox",
        };
        return Err(coded_error(
            code,
            "Xbox authentication could not be completed",
            None,
        ));
    }
    if parsed.token.is_empty()
        || parsed.display_claims.xui.len() != 1
        || parsed.display_claims.xui[0].uhs.is_empty()
    {
        return Err(coded_error("auth.response", "Xbox identity is missing", None));
    }
    Ok(parsed)
}

async fn verify_minecraft_ownership(runtime: &AuthRuntime, access_token: &str) -> Result<(), String> {
    let mut req_id = [0u8; 16];
    getrandom::fill(&mut req_id)
        .map_err(|_| coded_error("auth.request", "could not create ownership request", None))?;
    req_id[6] = (req_id[6] & 0x0f) | 0x40;
    req_id[8] = (req_id[8] & 0x3f) | 0x80;
    let h = hex::encode(req_id);
    let request_uuid = format!(
        "{}-{}-{}-{}-{}",
        &h[..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..]
    );
    let mut entitlement_url = Url::parse(&runtime.endpoints.entitlements)
        .map_err(|_| coded_error("auth.request", "invalid ownership service", None))?;
    entitlement_url
        .query_pairs_mut()
        .append_pair("requestId", &request_uuid);

    let (status, data) = auth_request(
        runtime,
        Method::GET,
        entitlement_url.as_str(),
        AuthPayload::None,
        access_token,
    )
    .await?;
    #[derive(Deserialize)]
    struct EntitlementItem {
        #[serde(default)]
        name: String,
    }
    #[derive(Deserialize)]
    struct EntitlementsResponse {
        #[serde(default)]
        items: Vec<EntitlementItem>,
    }
    let entitlements: EntitlementsResponse = if status == StatusCode::OK.as_u16() {
        serde_json::from_slice(&data).map_err(|_| {
            coded_error("auth.ownership", "could not verify Minecraft ownership", None)
        })?
    } else {
        return Err(coded_error(
            "auth.ownership",
            "could not verify Minecraft ownership",
            None,
        ));
    };
    let owned = entitlements
        .items
        .iter()
        .any(|i| i.name == "game_minecraft" || i.name == "product_minecraft");
    if !owned {
        return Err(coded_error(
            "auth.notOwned",
            "this Microsoft account does not own Minecraft Java Edition",
            None,
        ));
    }
    Ok(())
}

async fn exchange_minecraft(
    runtime: &AuthRuntime,
    client_id: &str,
    microsoft: MicrosoftTokenResponse,
) -> Result<AccountCredential, String> {
    let xbox_payload = json!({
        "Properties": {
            "AuthMethod": "RPS",
            "SiteName": "user.auth.xboxlive.com",
            "RpsTicket": format!("d={}", microsoft.access_token),
        },
        "RelyingParty": "http://auth.xboxlive.com",
        "TokenType": "JWT"
    });
    let xbox = xbox_token(runtime, &runtime.endpoints.xbox, xbox_payload).await?;
    let xsts_payload = json!({
        "Properties": {
            "SandboxId": "RETAIL",
            "UserTokens": [xbox.token],
        },
        "RelyingParty": "rp://api.minecraftservices.com/",
        "TokenType": "JWT"
    });
    let xsts = xbox_token(runtime, &runtime.endpoints.xsts, xsts_payload).await?;
    if xbox.display_claims.xui[0].uhs != xsts.display_claims.xui[0].uhs {
        return Err(coded_error(
            "auth.response",
            "Xbox identity changed during login",
            None,
        ));
    }
    let identity_token = format!(
        "XBL3.0 x={};{}",
        xsts.display_claims.xui[0].uhs, xsts.token
    );
    let (status, data) = auth_request(
        runtime,
        Method::POST,
        &runtime.endpoints.minecraft,
        AuthPayload::Json(json!({ "identityToken": identity_token })),
        "",
    )
    .await?;
    if status != StatusCode::OK.as_u16() {
        return Err(minecraft_authorization_error(status, &data));
    }
    let mc: MicrosoftTokenResponse = serde_json::from_slice(&data).map_err(|_| {
        coded_error("auth.minecraft", "could not sign in to Minecraft Services", None)
    })?;
    if mc.access_token.is_empty() || !valid_auth_token_lifetime(mc.expires_in) {
        return Err(coded_error(
            "auth.minecraft",
            "could not sign in to Minecraft Services",
            None,
        ));
    }

    verify_minecraft_ownership(runtime, &mc.access_token).await?;

    let (status, data) = auth_request(
        runtime,
        Method::GET,
        &runtime.endpoints.profile,
        AuthPayload::None,
        &mc.access_token,
    )
    .await?;
    if status == StatusCode::NOT_FOUND.as_u16() {
        return Err(coded_error(
            "auth.profileMissing",
            "create your Minecraft Java profile before signing in",
            None,
        ));
    }
    #[derive(Deserialize)]
    struct ProfileResponse {
        #[serde(default)]
        id: String,
        #[serde(default)]
        name: String,
    }
    let profile: ProfileResponse = if status == StatusCode::OK.as_u16() {
        serde_json::from_slice(&data)
            .map_err(|_| coded_error("auth.profile", "could not load Minecraft profile", None))?
    } else {
        return Err(coded_error(
            "auth.profile",
            "could not load Minecraft profile",
            None,
        ));
    };
    let uuid = profile.id.replace('-', "").to_ascii_lowercase();
    if !valid_minecraft_uuid(&uuid) || !valid_minecraft_username(&profile.name) {
        return Err(coded_error("auth.response", "invalid Minecraft profile", None));
    }
    let mut xuid = xsts.display_claims.xui[0].xid.clone();
    if xuid.is_empty() {
        xuid = "0".to_string();
    }
    let expires_at = (Utc::now() + ChronoDuration::seconds(mc.expires_in))
        .to_rfc3339_opts(SecondsFormat::Nanos, true);

    Ok(AccountCredential {
        id: format!("microsoft:{uuid}"),
        kind: "microsoft".to_string(),
        username: profile.name,
        uuid,
        client_id: client_id.to_string(),
        client_token: String::new(),
        refresh_token: microsoft.refresh_token,
        access_token: mc.access_token,
        expires_at,
        xuid,
        extra: Default::default(),
    })
}

pub async fn begin_microsoft_login_impl(
    runtime: &AuthRuntime,
    client_id: String,
) -> Result<DeviceChallenge, String> {
    let mut trimmed = client_id.trim().to_string();
    if trimmed.is_empty() {
        trimmed = configured_microsoft_client_id();
    }
    if !valid_microsoft_client_id(&trimmed) {
        return Err(coded_error(
            "auth.clientId",
            "configure your registered Microsoft application client ID",
            None,
        ));
    }

    let (status, data) = auth_request(
        runtime,
        Method::POST,
        &runtime.endpoints.device,
        AuthPayload::Form(vec![
            ("client_id", trimmed.clone()),
            ("scope", MICROSOFT_SCOPE.to_string()),
        ]),
        "",
    )
    .await?;
    if status != StatusCode::OK.as_u16() {
        return Err(microsoft_authorization_error(status, &data, true));
    }
    let response: DeviceResponse = serde_json::from_slice(&data).map_err(|_| {
        coded_error("auth.response", "invalid device authorization response", None)
    })?;
    if response.device_code.is_empty()
        || response.user_code.is_empty()
        || !valid_verification_uri_for(&response.verification_uri, runtime.local_test_origin())
        || response.expires_in <= 0
        || response.expires_in > 3600
    {
        return Err(coded_error(
            "auth.response",
            "invalid device authorization response",
            None,
        ));
    }
    if response.interval < 0 || response.interval > response.expires_in {
        return Err(coded_error(
            "auth.response",
            "invalid device authorization polling interval",
            None,
        ));
    }
    let interval = if response.interval == 0 {
        5
    } else {
        response.interval
    };
    let mut random = [0u8; 24];
    getrandom::fill(&mut random)
        .map_err(|_| coded_error("auth.session", "could not create login session", None))?;
    let challenge = DeviceChallenge {
        session_id: hex::encode(random),
        user_code: response.user_code,
        verification_uri: response.verification_uri,
        expires_in: response.expires_in,
        interval,
    };
    let expires = Instant::now() + Duration::from_secs(response.expires_in as u64);
    let (cancel_tx, _) = watch::channel(false);

    let mut guard = runtime
        .sessions
        .lock()
        .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
    let now = Instant::now();
    guard.microsoft.retain(|_, s| {
        if s.expires <= now {
            let _ = s.cancel_tx.send(true);
            false
        } else {
            true
        }
    });
    if guard.microsoft.len() >= 4 {
        return Err(coded_error(
            "auth.busy",
            "too many pending login sessions",
            None,
        ));
    }
    guard.microsoft.insert(
        challenge.session_id.clone(),
        MicrosoftSession {
            challenge: challenge.clone(),
            device_code: response.device_code,
            client_id: trimmed,
            cancel_tx: Arc::new(cancel_tx),
            expires,
            completing: false,
        },
    );
    Ok(challenge)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn begin_microsoft_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    client_id: String,
) -> Result<DeviceChallenge, String> {
    begin_microsoft_login_impl(&runtime, client_id).await
}

#[tauri::command(rename_all = "camelCase")]
pub fn open_microsoft_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    session_id: String,
) -> Result<(), String> {
    let uri = {
        let guard = runtime
            .sessions
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        let Some(session) = guard.microsoft.get(&session_id) else {
            return Err(coded_error("auth.expired", "login session expired", None));
        };
        if Instant::now() >= session.expires || *session.cancel_tx.borrow() {
            return Err(coded_error("auth.expired", "login session expired", None));
        }
        session.challenge.verification_uri.clone()
    };
    if !valid_verification_uri_for(&uri, runtime.local_test_origin()) {
        return Err(coded_error(
            "auth.response",
            "invalid Microsoft verification URI",
            None,
        ));
    }
    open_url_in_browser(&uri)
}

#[tauri::command(rename_all = "camelCase")]
pub fn cancel_microsoft_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    session_id: String,
) -> Result<(), String> {
    if let Ok(mut guard) = runtime.sessions.lock() {
        if let Some(session) = guard.microsoft.remove(&session_id) {
            let _ = session.cancel_tx.send(true);
        }
    }
    Ok(())
}

pub async fn complete_microsoft_login_impl(
    runtime: &AuthRuntime,
    auth_state: &Mutex<AuthState>,
    session_id: String,
) -> Result<Account, String> {
    let (client_id, device_code, mut interval_secs, expires, cancel_tx) = {
        let mut guard = runtime
            .sessions
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        let Some(session) = guard.microsoft.get_mut(&session_id) else {
            return Err(coded_error("auth.expired", "login session expired", None));
        };
        if Instant::now() >= session.expires {
            let removed = guard.microsoft.remove(&session_id);
            if let Some(s) = removed {
                let _ = s.cancel_tx.send(true);
            }
            return Err(coded_error("auth.expired", "login session expired", None));
        }
        if session.completing {
            return Err(coded_error(
                "auth.busy",
                "login completion is already in progress",
                None,
            ));
        }
        session.completing = true;
        (
            session.client_id.clone(),
            session.device_code.clone(),
            session.challenge.interval.max(1) as u64,
            session.expires,
            session.cancel_tx.clone(),
        )
    };

    let mut cancel_rx = cancel_tx.subscribe();
    let result = async {
        let token = loop {
            let mut wait_dur = Duration::from_secs(interval_secs);
            if let Some(cap) = runtime.poll_wait_cap_ms {
                wait_dur = wait_dur.min(Duration::from_millis(cap));
            }
            race_session(&mut cancel_rx, expires, tokio::time::sleep(wait_dur)).await?;

            let (status, data) = race_session(
                &mut cancel_rx,
                expires,
                auth_request(
                    runtime,
                    Method::POST,
                    &runtime.endpoints.token,
                    AuthPayload::Form(vec![
                        (
                            "grant_type",
                            "urn:ietf:params:oauth:grant-type:device_code".to_string(),
                        ),
                        ("client_id", client_id.clone()),
                        ("device_code", device_code.clone()),
                    ]),
                    "",
                ),
            )
            .await??;

            let token: MicrosoftTokenResponse = serde_json::from_slice(&data).map_err(|_| {
                coded_error("auth.response", "invalid Microsoft token response", None)
            })?;
            if status == StatusCode::OK.as_u16()
                && !token.access_token.is_empty()
                && !token.refresh_token.is_empty()
            {
                if !token.error.is_empty() || !valid_auth_token_lifetime(token.expires_in) {
                    return Err(coded_error(
                        "auth.response",
                        "invalid Microsoft token response",
                        None,
                    ));
                }
                break token;
            }
            match token.error.as_str() {
                "authorization_pending" => continue,
                "slow_down" => {
                    interval_secs = interval_secs.saturating_add(5);
                    continue;
                }
                "authorization_declined" | "access_denied" => {
                    return Err(coded_error("auth.denied", "Microsoft login was denied", None));
                }
                "expired_token" | "bad_verification_code" => {
                    return Err(coded_error("auth.expired", "login session expired", None));
                }
                _ => return Err(microsoft_authorization_error(status, &data, false)),
            }
        };

        let credential = race_session(
            &mut cancel_rx,
            expires,
            exchange_minecraft(runtime, &client_id, token),
        )
        .await??;

        let _refresh_guard = runtime.refresh_lock.lock().await;
        if *cancel_rx.borrow() {
            return Err(coded_error("auth.cancelled", "login was cancelled", None));
        }
        if Instant::now() >= expires {
            return Err(coded_error("auth.expired", "login session expired", None));
        }
        let account = Account {
            id: credential.id.clone(),
            kind: credential.kind.clone(),
            username: credential.username.clone(),
            uuid: credential.uuid.clone(),
        };
        let mut vault_guard = auth_state
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        vault_guard.load_vault()?;
        let mut next = vault_guard.vault.clone();
        next.accounts.insert(credential.id.clone(), credential);
        vault_guard.persist_vault(next)?;
        Ok(account)
    }
    .await;

    if let Ok(mut guard) = runtime.sessions.lock() {
        if let Some(session) = guard.microsoft.remove(&session_id) {
            let _ = session.cancel_tx.send(true);
        }
    }
    result
}

#[tauri::command(rename_all = "camelCase")]
pub async fn complete_microsoft_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    session_id: String,
) -> Result<Account, String> {
    complete_microsoft_login_impl(&runtime, &auth_state, session_id).await
}

#[derive(Deserialize)]
struct AlternativeProfile {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
}

#[derive(Serialize)]
struct AlternativeProfileRef<'a> {
    id: &'a str,
    name: &'a str,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AlternativeResponse {
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    client_token: String,
    #[serde(default)]
    available_profiles: Vec<AlternativeProfile>,
    selected_profile: Option<AlternativeProfile>,
    #[serde(default)]
    error: String,
}

fn alternative_account(provider: &str, profile: &AlternativeProfile) -> Option<Account> {
    let uuid = profile.id.to_ascii_lowercase();
    if provider != "elyby"
        || !valid_minecraft_uuid(&uuid)
        || !valid_minecraft_username(&profile.name)
    {
        return None;
    }
    Some(Account {
        id: format!("{provider}:{uuid}"),
        kind: provider.to_string(),
        username: profile.name.clone(),
        uuid,
    })
}

fn alternative_service_error(
    status: u16,
    data: &[u8],
    authenticating: bool,
    provider: &str,
) -> String {
    if authenticating && provider == "elyby" && status == StatusCode::UNAUTHORIZED.as_u16() {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct TwoFactorError {
            #[serde(default)]
            error: String,
            #[serde(default)]
            error_message: String,
        }
        if let Ok(failure) = serde_json::from_slice::<TwoFactorError>(data) {
            if failure.error == "ForbiddenOperationException"
                && failure.error_message == "Account protected with two factor auth."
            {
                return coded_error(
                    "auth.alternativeOTP",
                    "enter the Ely.by two-factor authentication code",
                    None,
                );
            }
        }
    }
    if matches!(status, 400 | 401 | 403) {
        if authenticating {
            return coded_error(
                "auth.alternativeCredentials",
                "check the alternative account login, password and authentication code",
                None,
            );
        }
        return coded_error(
            "auth.signInRequired",
            "alternative account session expired; sign in again",
            None,
        );
    }
    coded_error(
        "auth.alternativeService",
        "alternative authentication service could not complete the request",
        None,
    )
}

pub async fn begin_alternative_login_impl(
    runtime: &AuthRuntime,
    provider: String,
    login: String,
    password: String,
    otp: String,
) -> Result<AlternativeChallenge, String> {
    let Some(endpoints) = runtime.alternative_provider_endpoints(&provider) else {
        return Err(coded_error(
            "auth.alternativeProvider",
            "unsupported alternative account provider",
            None,
        ));
    };
    let login = login.trim().to_string();
    let otp = otp.trim().to_string();
    if login.is_empty()
        || login.len() > 320
        || login.contains(['\r', '\n', '\0'])
        || password.is_empty()
        || password.len() > 4096
    {
        return Err(coded_error(
            "auth.alternativeCredentials",
            "enter the alternative account login and password",
            None,
        ));
    }
    let mut secret_password = password;
    if !otp.is_empty() {
        if otp.len() != 6 || !otp.bytes().all(|b| b.is_ascii_digit()) {
            secret_password.zeroize();
            return Err(coded_error(
                "auth.alternativeCredentials",
                "enter a six-digit two-factor authentication code",
                None,
            ));
        }
        secret_password.push(':');
        secret_password.push_str(&otp);
    }
    let mut random = [0u8; 40];
    if getrandom::fill(&mut random).is_err() {
        secret_password.zeroize();
        return Err(coded_error(
            "auth.session",
            "could not create login session",
            None,
        ));
    }
    let client_token = hex::encode(&random[..16]);
    let session_id = hex::encode(&random[16..]);
    let payload = json!({
        "agent": { "name": "Minecraft", "version": 1 },
        "username": login,
        "password": secret_password,
        "clientToken": client_token,
    });
    secret_password.zeroize();

    let res = tokio::time::timeout(
        Duration::from_secs(30),
        auth_request(
            runtime,
            Method::POST,
            &endpoints.authenticate,
            AuthPayload::Json(payload),
            "",
        ),
    )
    .await
    .map_err(|_| coded_error("auth.expired", "login session expired", None))?;
    let (status, data) = res?;
    if status != StatusCode::OK.as_u16() {
        return Err(alternative_service_error(status, &data, true, &provider));
    }
    let response: AlternativeResponse = serde_json::from_slice(&data).map_err(|_| {
        coded_error(
            "auth.alternativeResponse",
            "invalid alternative authentication response",
            None,
        )
    })?;
    if !response.error.is_empty()
        || !valid_alternative_token(&response.access_token)
        || response.client_token != client_token
        || response.available_profiles.len() > 256
    {
        return Err(coded_error(
            "auth.alternativeResponse",
            "invalid alternative authentication response",
            None,
        ));
    }

    let mut profiles = Vec::with_capacity(response.available_profiles.len());
    let mut seen = HashSet::new();
    for p in &response.available_profiles {
        let Some(account) = alternative_account(&provider, p) else {
            return Err(coded_error(
                "auth.alternativeResponse",
                "invalid alternative account profile list",
                None,
            ));
        };
        if !seen.insert(account.uuid.clone()) {
            return Err(coded_error(
                "auth.alternativeResponse",
                "invalid alternative account profile list",
                None,
            ));
        }
        profiles.push(account);
    }
    let mut selected_uuid = String::new();
    if let Some(sel) = &response.selected_profile {
        let Some(account) = alternative_account(&provider, sel) else {
            return Err(coded_error(
                "auth.alternativeResponse",
                "invalid selected alternative account profile",
                None,
            ));
        };
        if !profiles.is_empty() && !seen.contains(&account.uuid) {
            return Err(coded_error(
                "auth.alternativeResponse",
                "invalid selected alternative account profile",
                None,
            ));
        }
        selected_uuid = account.uuid.clone();
        profiles = vec![account];
    }
    if profiles.is_empty() {
        return Err(coded_error(
            "auth.alternativeProfiles",
            "create a game profile on the selected provider before signing in",
            None,
        ));
    }

    let (cancel_tx, _) = watch::channel(false);
    let expires = Instant::now() + Duration::from_secs(10 * 60);
    let session = AlternativeSession {
        provider,
        access_token: response.access_token,
        client_token,
        selected_uuid,
        profiles: profiles.clone(),
        cancel_tx: Arc::new(cancel_tx),
        expires,
        completing: false,
    };

    let mut guard = runtime
        .sessions
        .lock()
        .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
    let now = Instant::now();
    guard.alternative.retain(|_, prev| {
        if prev.expires <= now {
            let _ = prev.cancel_tx.send(true);
            false
        } else {
            true
        }
    });
    if guard.alternative.len() >= 4 {
        return Err(coded_error(
            "auth.busy",
            "too many pending login sessions",
            None,
        ));
    }
    guard.alternative.insert(session_id.clone(), session);
    Ok(AlternativeChallenge {
        session_id,
        profiles,
    })
}

#[tauri::command(rename_all = "camelCase")]
pub async fn begin_alternative_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    provider: String,
    login: String,
    password: String,
    otp: String,
) -> Result<AlternativeChallenge, String> {
    begin_alternative_login_impl(&runtime, provider, login, password, otp).await
}

#[tauri::command(rename_all = "camelCase")]
pub fn cancel_alternative_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    session_id: String,
) -> Result<(), String> {
    if let Ok(mut guard) = runtime.sessions.lock() {
        if let Some(session) = guard.alternative.remove(&session_id) {
            let _ = session.cancel_tx.send(true);
        }
    }
    Ok(())
}

async fn refresh_alternative_credential(
    runtime: &AuthRuntime,
    mut credential: AccountCredential,
    select_profile: bool,
) -> Result<AccountCredential, String> {
    let Some(endpoints) = runtime.alternative_provider_endpoints(&credential.kind) else {
        return Err(coded_error(
            "auth.alternativeProvider",
            "unsupported alternative account provider",
            None,
        ));
    };
    let mut payload = json!({
        "accessToken": credential.access_token,
        "clientToken": credential.client_token,
    });
    if select_profile {
        payload.as_object_mut().unwrap().insert(
            "selectedProfile".to_string(),
            serde_json::to_value(AlternativeProfileRef {
                id: &credential.uuid,
                name: &credential.username,
            })
            .unwrap(),
        );
    }
    let (status, data) = auth_request(
        runtime,
        Method::POST,
        &endpoints.refresh,
        AuthPayload::Json(payload),
        "",
    )
    .await?;
    if status != StatusCode::OK.as_u16() {
        return Err(alternative_service_error(
            status,
            &data,
            false,
            &credential.kind,
        ));
    }
    let response: AlternativeResponse = serde_json::from_slice(&data).map_err(|_| {
        coded_error(
            "auth.alternativeResponse",
            "invalid refreshed alternative account response",
            None,
        )
    })?;
    if !response.error.is_empty()
        || !valid_alternative_token(&response.access_token)
        || response.client_token != credential.client_token
    {
        return Err(coded_error(
            "auth.alternativeResponse",
            "invalid refreshed alternative account response",
            None,
        ));
    }
    let Some(sel) = response.selected_profile else {
        return Err(coded_error(
            "auth.alternativeResponse",
            "invalid refreshed alternative account response",
            None,
        ));
    };
    let Some(account) = alternative_account(&credential.kind, &sel) else {
        return Err(coded_error(
            "auth.alternativeResponse",
            "invalid refreshed alternative account profile",
            None,
        ));
    };
    if account.id != credential.id {
        return Err(coded_error(
            "auth.accountChanged",
            "alternative login returned a different game profile",
            None,
        ));
    }
    credential.username = account.username;
    credential.uuid = account.uuid;
    credential.access_token = response.access_token;
    Ok(credential)
}

pub async fn complete_alternative_login_impl(
    runtime: &AuthRuntime,
    auth_state: &Mutex<AuthState>,
    session_id: String,
    profile_id: String,
) -> Result<Account, String> {
    let (account, selected_uuid, mut credential, expires, cancel_tx) = {
        let mut guard = runtime
            .sessions
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        let Some(session) = guard.alternative.get_mut(&session_id) else {
            return Err(coded_error("auth.expired", "login session expired", None));
        };
        if Instant::now() >= session.expires || *session.cancel_tx.borrow() {
            if let Some(removed) = guard.alternative.remove(&session_id) {
                let _ = removed.cancel_tx.send(true);
            }
            return Err(coded_error("auth.expired", "login session expired", None));
        }
        if session.completing {
            return Err(coded_error(
                "auth.busy",
                "login completion is already in progress",
                None,
            ));
        }
        let chosen = session
            .profiles
            .iter()
            .find(|p| profile_id == p.id || profile_id == p.uuid)
            .cloned();
        let Some(account) = chosen else {
            return Err(coded_error(
                "auth.alternativeProfile",
                "choose one of the available game profiles",
                None,
            ));
        };
        session.completing = true;
        let cred = AccountCredential {
            id: account.id.clone(),
            kind: account.kind.clone(),
            username: account.username.clone(),
            uuid: account.uuid.clone(),
            client_id: String::new(),
            client_token: session.client_token.clone(),
            refresh_token: String::new(),
            access_token: session.access_token.clone(),
            expires_at: String::new(),
            xuid: String::new(),
            extra: Default::default(),
        };
        let _ = &session.provider;
        (
            account,
            session.selected_uuid.clone(),
            cred,
            session.expires,
            session.cancel_tx.clone(),
        )
    };

    let mut cancel_rx = cancel_tx.subscribe();
    let res = async {
        if selected_uuid.is_empty() {
            credential = race_session(
                &mut cancel_rx,
                expires,
                refresh_alternative_credential(runtime, credential, true),
            )
            .await??;
        }
        let _refresh_guard = runtime.refresh_lock.lock().await;
        if *cancel_rx.borrow() {
            return Err(coded_error("auth.cancelled", "login was cancelled", None));
        }
        if Instant::now() >= expires {
            return Err(coded_error("auth.expired", "login session expired", None));
        }
        let mut vault_guard = auth_state
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        vault_guard.load_vault()?;
        let mut next = vault_guard.vault.clone();
        next.accounts.insert(credential.id.clone(), credential);
        vault_guard.persist_vault(next)?;
        Ok(account)
    }
    .await;

    if let Ok(mut guard) = runtime.sessions.lock() {
        if let Some(removed) = guard.alternative.remove(&session_id) {
            let _ = removed.cancel_tx.send(true);
        }
    }
    res
}

#[tauri::command(rename_all = "camelCase")]
pub async fn complete_alternative_login(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    session_id: String,
    profile_id: String,
) -> Result<Account, String> {
    complete_alternative_login_impl(&runtime, &auth_state, session_id, profile_id).await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn remove_account_credentials(
    runtime: tauri::State<'_, Arc<AuthRuntime>>,
    auth_state: tauri::State<'_, Mutex<AuthState>>,
    account_id: String,
) -> Result<(), String> {
    let _refresh_guard = runtime.refresh_lock.lock().await;
    let mut vault_guard = auth_state
        .lock()
        .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
    vault_guard.load_vault()?;
    let mut next = vault_guard.vault.clone();
    next.accounts.remove(&account_id);
    vault_guard.persist_vault(next)
}

pub fn offline_identity(username: &str) -> LaunchIdentity {
    let trimmed = username.trim();
    let final_name = if trimmed.is_empty() {
        "Player"
    } else {
        trimmed
    };
    let mut digest = Md5::digest(format!("OfflinePlayer:{final_name}").as_bytes());
    digest[6] = (digest[6] & 0x0f) | 0x30;
    digest[8] = (digest[8] & 0x3f) | 0x80;
    LaunchIdentity {
        username: final_name.to_string(),
        uuid: hex::encode(digest),
        access_token: "0".to_string(),
        client_id: String::new(),
        xuid: String::new(),
        user_type: "legacy".to_string(),
        auth_provider: String::new(),
    }
}

pub fn account_auth_session(identity: &LaunchIdentity) -> String {
    if identity.user_type == "msa" || identity.auth_provider == "elyby" {
        format!("token:{}:{}", identity.access_token, identity.uuid)
    } else {
        "0".to_string()
    }
}

pub async fn resolve_account_for_launch(
    runtime: &AuthRuntime,
    auth_state: &Mutex<AuthState>,
    account_id: &str,
) -> Result<LaunchIdentity, String> {
    if !account_id.starts_with("microsoft:") {
        return Err(coded_error(
            "auth.gameOwnershipRequired",
            "sign in with a Microsoft account that owns Minecraft: Java Edition to play",
            None,
        ));
    }
    let identity = resolve_account_identity(runtime, auth_state, account_id, "").await?;
    verify_minecraft_ownership(runtime, &identity.access_token).await?;
    Ok(identity)
}

pub async fn resolve_account_identity(
    runtime: &AuthRuntime,
    auth_state: &Mutex<AuthState>,
    account_id: &str,
    username: &str,
) -> Result<LaunchIdentity, String> {
    if account_id.is_empty() || account_id.starts_with("offline:") {
        let trimmed = username.trim();
        if !trimmed.is_empty() && !valid_minecraft_username(trimmed) {
            return Err(coded_error(
                "auth.usernameInvalid",
                "offline nickname must contain 1–16 letters, numbers or underscores",
                None,
            ));
        }
        return Ok(offline_identity(trimmed));
    }
    if account_id.starts_with("elyby:") {
        return resolve_alternative_account_for_launch(runtime, auth_state, account_id).await;
    }
    let Some(expected_uuid) = account_id.strip_prefix("microsoft:") else {
        return Err(coded_error(
            "auth.gameOwnershipRequired",
            "sign in with a Microsoft account that owns Minecraft: Java Edition to play",
            None,
        ));
    };
    if !valid_minecraft_uuid(expected_uuid) {
        return Err(coded_error(
            "auth.accountMissing",
            "selected account is unavailable",
            None,
        ));
    }

    let _refresh_guard = runtime.refresh_lock.lock().await;
    let mut credential = {
        let mut vault_guard = auth_state
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        vault_guard.load_vault()?;
        vault_guard
            .vault
            .accounts
            .get(account_id)
            .cloned()
            .ok_or_else(|| {
                coded_error(
                    "auth.signInRequired",
                    "sign in to this Microsoft account again",
                    None,
                )
            })?
    };

    if credential.id != account_id
        || credential.kind != "microsoft"
        || credential.access_token.is_empty()
        || credential.uuid != expected_uuid
        || !valid_minecraft_username(&credential.username)
    {
        return Err(coded_error(
            "auth.signInRequired",
            "sign in to this Microsoft account again",
            None,
        ));
    }

    let valid_token = DateTime::parse_from_rfc3339(&credential.expires_at)
        .map(|dt| dt.with_timezone(&Utc) > Utc::now() + ChronoDuration::minutes(2))
        .unwrap_or(false);

    if !valid_token {
        if credential.refresh_token.is_empty() {
            return Err(coded_error(
                "auth.signInRequired",
                "sign in to this Microsoft account again",
                None,
            ));
        }
        let refreshed = tokio::time::timeout(Duration::from_secs(120), async {
            let (status, data) = auth_request(
                runtime,
                Method::POST,
                &runtime.endpoints.token,
                AuthPayload::Form(vec![
                    ("grant_type", "refresh_token".to_string()),
                    ("client_id", credential.client_id.clone()),
                    ("refresh_token", credential.refresh_token.clone()),
                    ("scope", MICROSOFT_SCOPE.to_string()),
                ]),
                "",
            )
            .await?;
            let mut token: MicrosoftTokenResponse = serde_json::from_slice(&data).map_err(|_| {
                coded_error(
                    "auth.signInRequired",
                    "Microsoft session expired; sign in again",
                    None,
                )
            })?;
            if status != StatusCode::OK.as_u16()
                || token.access_token.is_empty()
                || !token.error.is_empty()
                || !valid_auth_token_lifetime(token.expires_in)
            {
                return Err(coded_error(
                    "auth.signInRequired",
                    "Microsoft session expired; sign in again",
                    None,
                ));
            }
            if token.refresh_token.is_empty() {
                token.refresh_token = credential.refresh_token.clone();
            }
            exchange_minecraft(runtime, &credential.client_id, token).await
        })
        .await
        .map_err(|_| coded_error("auth.expired", "login session expired", None))??;

        if refreshed.id != credential.id {
            return Err(coded_error(
                "auth.accountChanged",
                "Microsoft login returned a different Minecraft account",
                None,
            ));
        }

        let mut vault_guard = auth_state
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        let mut next = vault_guard.vault.clone();
        next.accounts
            .insert(account_id.to_string(), refreshed.clone());
        vault_guard.persist_vault(next)?;
        credential = refreshed;
    }

    Ok(LaunchIdentity {
        username: credential.username,
        uuid: credential.uuid,
        access_token: credential.access_token,
        client_id: credential.client_id,
        xuid: credential.xuid,
        user_type: "msa".to_string(),
        auth_provider: String::new(),
    })
}

async fn resolve_alternative_account_for_launch(
    runtime: &AuthRuntime,
    auth_state: &Mutex<AuthState>,
    account_id: &str,
) -> Result<LaunchIdentity, String> {
    let Some((provider, uuid)) = account_id.split_once(':') else {
        return Err(coded_error(
            "auth.accountMissing",
            "selected account is unavailable",
            None,
        ));
    };
    let Some(endpoints) = runtime.alternative_provider_endpoints(provider) else {
        return Err(coded_error(
            "auth.accountMissing",
            "selected account is unavailable",
            None,
        ));
    };
    if !valid_minecraft_uuid(uuid) {
        return Err(coded_error(
            "auth.accountMissing",
            "selected account is unavailable",
            None,
        ));
    }

    let _refresh_guard = runtime.refresh_lock.lock().await;
    let mut credential = {
        let mut vault_guard = auth_state
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        vault_guard.load_vault()?;
        vault_guard
            .vault
            .accounts
            .get(account_id)
            .cloned()
            .ok_or_else(|| {
                coded_error(
                    "auth.signInRequired",
                    "sign in to this alternative account again",
                    None,
                )
            })?
    };

    if credential.id != account_id
        || credential.kind != provider
        || credential.uuid != uuid
        || !valid_minecraft_username(&credential.username)
        || !valid_alternative_token(&credential.access_token)
        || !valid_alternative_token(&credential.client_token)
    {
        return Err(coded_error(
            "auth.signInRequired",
            "sign in to this alternative account again",
            None,
        ));
    }

    let payload = json!({
        "accessToken": credential.access_token,
        "clientToken": credential.client_token,
    });
    let (status, data) = tokio::time::timeout(
        Duration::from_secs(60),
        auth_request(
            runtime,
            Method::POST,
            &endpoints.validate,
            AuthPayload::Json(payload),
            "",
        ),
    )
    .await
    .map_err(|_| coded_error("auth.expired", "login session expired", None))??;

    if status == StatusCode::OK.as_u16() || status == StatusCode::NO_CONTENT.as_u16() {
        let body_text = std::str::from_utf8(&data).unwrap_or("");
        if !body_text.trim().is_empty() {
            return Err(coded_error(
                "auth.alternativeResponse",
                "invalid alternative token validation response",
                None,
            ));
        }
    } else if matches!(status, 400 | 401 | 403) {
        let refreshed = tokio::time::timeout(
            Duration::from_secs(60),
            refresh_alternative_credential(runtime, credential, false),
        )
        .await
        .map_err(|_| coded_error("auth.expired", "login session expired", None))??;
        let mut vault_guard = auth_state
            .lock()
            .map_err(|_| coded_error("auth.lock", "auth lock poisoned", None))?;
        let mut next = vault_guard.vault.clone();
        next.accounts
            .insert(account_id.to_string(), refreshed.clone());
        vault_guard.persist_vault(next)?;
        credential = refreshed;
    } else {
        return Err(alternative_service_error(status, &data, false, provider));
    }

    Ok(LaunchIdentity {
        username: credential.username,
        uuid: credential.uuid,
        access_token: credential.access_token,
        client_id: String::new(),
        xuid: String::new(),
        user_type: "mojang".to_string(),
        auth_provider: provider.to_string(),
    })
}

fn alternative_auth_root(provider: &str) -> Result<&'static str, String> {
    match provider {
        "elyby" => Ok("https://authserver.ely.by/api/authlib-injector"),
        _ => Err(coded_error(
            "auth.alternativeProvider",
            "unsupported alternative account provider",
            None,
        )),
    }
}

fn authlib_injector_cache_path() -> Result<std::path::PathBuf, String> {
    let cfg = config_path()?;
    let parent = cfg
        .parent()
        .ok_or_else(|| coded_error("config.path", "missing configuration directory", None))?;
    contained_path(
        parent,
        &format!("cache/authlib-injector/authlib-injector-{AUTHLIB_INJECTOR_VERSION}.jar"),
    )
}

fn verified_authlib_injector(path: &Path, expected_sha256: &str, expected_size: u64) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if !meta.file_type().is_file() || meta.len() != expected_size {
        return false;
    }
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 32 * 1024];
    let mut written: u64 = 0;
    loop {
        match file.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                written += n as u64;
                if written > expected_size {
                    return false;
                }
                hasher.update(&buf[..n]);
            }
            Err(_) => return false,
        }
    }
    written == expected_size && hex::encode(hasher.finalize()) == expected_sha256
}

async fn ensure_authlib_injector(
    destination: &Path,
    url_str: &str,
    expected_sha256: &str,
    expected_size: u64,
) -> Result<(), String> {
    if expected_size == 0
        || expected_size > 8 * 1024 * 1024
        || expected_sha256.len() != 64
        || hex::decode(expected_sha256).is_err()
    {
        return Err(coded_error(
            "download.integrity",
            "invalid authentication agent release metadata",
            None,
        ));
    }
    if verified_authlib_injector(destination, expected_sha256, expected_size) {
        return Ok(());
    }
    let initial = valid_download_url(url_str)?;
    let initial_host = url_hostname(&initial);
    if let Ok(meta) = fs::symlink_metadata(destination) {
        if !meta.file_type().is_file() {
            return Err(coded_error(
                "install.path",
                "authentication agent cache must be a regular file",
                None,
            ));
        }
    }
    let client = build_restricted_http_client(Duration::from_secs(90), move |next_url, hops| {
        if hops >= 10 || valid_download_url(next_url.as_str()).is_err() {
            return Err("authentication agent download redirect was rejected".to_string());
        }
        let host = url_hostname(next_url);
        if host != initial_host && host != "github.com" && host != "release-assets.githubusercontent.com"
        {
            return Err(
                "authentication agent download redirected to an unsupported host".to_string(),
            );
        }
        Ok(())
    });

    let response = client.get(url_str).send().await.map_err(|_| {
        coded_error(
            "download.network",
            "could not download the authentication agent",
            None,
        )
    })?;
    if response.status() != StatusCode::OK {
        return Err(coded_error(
            "download.http",
            &format!(
                "authentication agent download returned HTTP {}",
                response.status().as_u16()
            ),
            None,
        ));
    }
    if let Some(len) = response.content_length() {
        if len > expected_size {
            return Err(coded_error(
                "download.integrity",
                "authentication agent exceeds its pinned release size",
                None,
            ));
        }
    }
    let data = read_limited_body(response, expected_size as usize)
        .await
        .map_err(|err| match err {
            ReadLimitError::TooLarge => coded_error(
                "download.integrity",
                "authentication agent did not match its pinned release checksum",
                None,
            ),
            ReadLimitError::Network(_) => coded_error(
                "download.network",
                "authentication agent download was interrupted",
                None,
            ),
        })?;
    if data.len() as u64 != expected_size
        || hex::encode(Sha256::digest(&data)) != expected_sha256
    {
        return Err(coded_error(
            "download.integrity",
            "authentication agent did not match its pinned release checksum",
            None,
        ));
    }
    atomic_write_bytes(destination, &data, true).map_err(|e| {
        coded_error(
            "install.write",
            "could not install authentication agent",
            Some(&e),
        )
    })
}

pub async fn alternative_auth_java_args(
    runtime: &AuthRuntime,
    identity: &LaunchIdentity,
    arguments: Vec<String>,
    java_major: i32,
) -> Result<Vec<String>, String> {
    if identity.auth_provider.is_empty() {
        return Ok(arguments);
    }
    let root = alternative_auth_root(&identity.auth_provider)?;
    if java_major < 8 {
        return Err(coded_error(
            "auth.alternativeJavaRequired",
            "alternative accounts require Java 8 or newer",
            None,
        ));
    }
    for argument in &arguments {
        let lower = argument.to_ascii_lowercase();
        if lower.starts_with("-javaagent:")
            && (lower.contains("authlib-injector") || lower.contains("authlibinjector"))
        {
            return Err(coded_error(
                "auth.alternativeAgentConflict",
                "remove the manually configured authlib-injector Java agent before using an alternative account",
                None,
            ));
        }
    }
    let path = authlib_injector_cache_path()?;
    let path_str = path.to_string_lossy().into_owned();
    if path_str.contains(['=', '\r', '\n', '\0']) {
        return Err(coded_error(
            "install.path",
            "the authentication agent cache path contains an unsupported character",
            None,
        ));
    }
    let _guard = runtime.authlib_injector_lock.lock().await;
    let (ref url_str, ref sha256_str, size) = runtime.authlib_artifact;
    tokio::time::timeout(
        Duration::from_secs(90),
        ensure_authlib_injector(&path, url_str, sha256_str, size),
    )
    .await
    .map_err(|_| {
        coded_error(
            "download.network",
            "could not download the authentication agent",
            None,
        )
    })??;
    let mut result = Vec::with_capacity(arguments.len() + 1);
    result.push(format!("-javaagent:{path_str}={root}"));
    result.extend(arguments);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    struct AuthEnvGuard;
    impl Drop for AuthEnvGuard {
        fn drop(&mut self) {
            unsafe { std::env::remove_var("SCHEMA_CONFIG_DIR") };
        }
    }

    async fn spawn_mock_server<F>(handler: F) -> String
    where
        F: Fn(String) -> (u16, Vec<u8>) + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handler = Arc::new(handler);
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let h = handler.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 8192];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let first_line = req.lines().next().unwrap_or("").to_string();
                    let (status, body) = h(first_line);
                    let header = format!(
                        "HTTP/1.1 {status} OK\r\nContent-Length: {}\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(header.as_bytes()).await;
                    let _ = socket.write_all(&body).await;
                });
            }
        });
        format!("http://{addr}")
    }

    #[test]
    fn offline_identity_matches_mojang_uuid_v3() {
        let id = offline_identity("Steve");
        assert_eq!(id.username, "Steve");
        assert!(valid_minecraft_uuid(&id.uuid));
        // Exact v3 UUID verification: version nibble = 3, variant = 8/9/a/b
        assert_eq!(id.uuid.as_bytes()[12], b'3');
        assert!(matches!(id.uuid.as_bytes()[16], b'8' | b'9' | b'a' | b'b'));
        assert_eq!(id.user_type, "legacy");
        assert_eq!(account_auth_session(&id), "0");
    }

    #[test]
    fn microsoft_error_parser_extracts_aadsts_and_public_client_without_leaking_text() {
        let data = br#"{"error":"invalid_client","error_description":"AADSTS70002: secret-tenant-name must be marked as 'mobile'."}"#;
        let err = microsoft_authorization_error(400, data, true);
        assert!(err.starts_with("[auth.publicClient]"));
        assert!(err.contains("AADSTS70002"));
        assert!(!err.contains("secret-tenant-name"));

        let mc_forbidden = br#"{"error":"ForbiddenOperationException","errorMessage":"Invalid app registration, see https://aka.ms/appreginfo for more information."}"#;
        let err = minecraft_authorization_error(403, mc_forbidden);
        assert!(err.starts_with("[auth.clientRejected]"));
        assert!(err.contains("provider=ForbiddenOperationException"));
    }

    #[tokio::test]
    async fn microsoft_device_flow_roundtrip_stores_credential_without_exposing_tokens() {
        let _env = crate::paths::TEST_ENV_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let tmp = std::env::temp_dir().join(format!("schema-auth-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        unsafe { std::env::set_var("SCHEMA_CONFIG_DIR", &tmp) };
        let _clean = AuthEnvGuard;

        let token_calls = Arc::new(AtomicUsize::new(0));
        let token_calls_ref = token_calls.clone();
        let ownership_checks = Arc::new(AtomicUsize::new(0));
        let checks = ownership_checks.clone();
        let base = spawn_mock_server(move |line| {
            if line.starts_with("POST /devicecode") {
                return (
                    200,
                    br#"{"device_code":"dev-123","user_code":"ABCD-1234","verification_uri":"https://login.live.com/oauth20_remoteconnect.srf","expires_in":300,"interval":1}"#.to_vec(),
                );
            }
            if line.starts_with("POST /token") {
                let n = token_calls_ref.fetch_add(1, Ordering::SeqCst);
                if n == 0 {
                    return (400, br#"{"error":"authorization_pending"}"#.to_vec());
                }
                return (
                    200,
                    br#"{"access_token":"ms-tok","refresh_token":"ms-ref","expires_in":3600}"#.to_vec(),
                );
            }
            if line.starts_with("POST /xbox") {
                return (200, br#"{"Token":"xb-tok","DisplayClaims":{"xui":[{"uhs":"uhs-1"}]}}"#.to_vec());
            }
            if line.starts_with("POST /xsts") {
                return (200, br#"{"Token":"xsts-tok","DisplayClaims":{"xui":[{"uhs":"uhs-1","xid":"25354123"}]}}"#.to_vec());
            }
            if line.starts_with("POST /mc") {
                return (200, br#"{"access_token":"mc-access","expires_in":3600}"#.to_vec());
            }
            if line.starts_with("GET /entitlements") {
                if checks.fetch_add(1, Ordering::SeqCst) < 2 {
                    return (200, br#"{"items":[{"name":"game_minecraft"}]}"#.to_vec());
                }
                return (200, br#"{"items":[]}"#.to_vec());
            }
            if line.starts_with("GET /profile") {
                return (200, br#"{"id":"0123456789abcdef0123456789abcdef","name":"Alex"}"#.to_vec());
            }
            (404, b"{}".to_vec())
        })
        .await;

        let mut runtime = AuthRuntime::new();
        runtime.endpoints = AuthEndpoints {
            device: format!("{base}/devicecode"),
            token: format!("{base}/token"),
            xbox: format!("{base}/xbox"),
            xsts: format!("{base}/xsts"),
            minecraft: format!("{base}/mc"),
            entitlements: format!("{base}/entitlements"),
            profile: format!("{base}/profile"),
        };
        runtime.poll_wait_cap_ms = Some(10);

        let auth_state = Mutex::new(AuthState::default());
        let challenge =
            begin_microsoft_login_impl(&runtime, "11111111-2222-3333-4444-555555555555".into())
                .await
                .unwrap();
        assert_eq!(challenge.user_code, "ABCD-1234");
        let account = complete_microsoft_login_impl(&runtime, &auth_state, challenge.session_id)
            .await
            .unwrap();
        assert_eq!(account.id, "microsoft:0123456789abcdef0123456789abcdef");
        assert_eq!(account.username, "Alex");

        let resolved = resolve_account_for_launch(&runtime, &auth_state, &account.id)
            .await
            .unwrap();
        assert_eq!(resolved.access_token, "mc-access");
        assert_eq!(resolved.xuid, "25354123");

        for id in ["", "offline:Player", "elyby:0123456789abcdef0123456789abcdef"] {
            let error = resolve_account_for_launch(&runtime, &auth_state, id)
                .await.err().expect("unlicensed profile must be blocked");
            assert!(error.starts_with("[auth.gameOwnershipRequired]"));
        }
        let error = resolve_account_for_launch(&runtime, &auth_state, &account.id)
            .await.err().expect("cached token is not proof of current ownership");
        assert!(error.starts_with("[auth.notOwned]"));

        unsafe { std::env::remove_var("SCHEMA_CONFIG_DIR") };
        let _ = fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn elyby_login_and_authlib_injector_download_verify_and_prepend_agent() {
        let _env = crate::paths::TEST_ENV_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let tmp = std::env::temp_dir().join(format!("schema-ely-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        unsafe { std::env::set_var("SCHEMA_CONFIG_DIR", &tmp) };
        let _clean = AuthEnvGuard;

        let jar_bytes = b"fake-authlib-injector-jar-content".to_vec();
        let jar_sha = hex::encode(Sha256::digest(&jar_bytes));
        let jar_size = jar_bytes.len() as u64;
        let jar_clone = jar_bytes.clone();

        let base = spawn_mock_server(move |line| {
            if line.starts_with("GET /authlib.jar") {
                return (200, jar_clone.clone());
            }
            if line.starts_with("POST /validate") {
                return (204, Vec::new());
            }
            (404, b"{}".to_vec())
        })
        .await;

        let mut runtime = AuthRuntime::new();
        runtime.authlib_artifact = (format!("{base}/authlib.jar"), jar_sha, jar_size);
        let identity = LaunchIdentity {
            username: "ElyUser".into(),
            uuid: "0123456789abcdef0123456789abcdef".into(),
            access_token: "ely-tok".into(),
            user_type: "mojang".into(),
            auth_provider: "elyby".into(),
            ..Default::default()
        };
        let args = alternative_auth_java_args(&runtime, &identity, vec!["-Xmx2G".into()], 21)
            .await
            .unwrap();
        assert!(args[0].starts_with("-javaagent:"));
        assert!(args[0].ends_with("=https://authserver.ely.by/api/authlib-injector"));
        assert_eq!(args[1], "-Xmx2G");

        // Conflict check
        assert!(alternative_auth_java_args(
            &runtime,
            &identity,
            vec!["-javaagent:custom-authlib-injector.jar".into()],
            21
        )
        .await
        .unwrap_err()
        .starts_with("[auth.alternativeAgentConflict]"));

        unsafe { std::env::remove_var("SCHEMA_CONFIG_DIR") };
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn local_test_origin_allows_only_loopback_http_with_port() {
        assert_eq!(
            parse_local_test_origin("http://127.0.0.1:4567/").as_deref(),
            Some("http://127.0.0.1:4567")
        );
        assert_eq!(
            parse_local_test_origin("http://localhost:8080").as_deref(),
            Some("http://localhost:8080")
        );
        assert_eq!(
            parse_local_test_origin("http://[::1]:9000").as_deref(),
            Some("http://[::1]:9000")
        );
        assert_eq!(parse_local_test_origin("https://127.0.0.1:4567"), None);
        assert_eq!(parse_local_test_origin("http://127.0.0.1"), None);
        assert_eq!(parse_local_test_origin("http://192.168.1.5:8080"), None);
        assert_eq!(parse_local_test_origin("http://evil.example:8080"), None);
        assert_eq!(parse_local_test_origin("http://user@127.0.0.1:8080"), None);
        assert_eq!(parse_local_test_origin("http://127.0.0.1:8080/api"), None);
        assert_eq!(parse_local_test_origin("http://127.0.0.1:8080?x=1"), None);
    }

    #[tokio::test]
    async fn local_test_roundtrip_and_verification_uri_work_end_to_end() {
        let _env = crate::paths::TEST_ENV_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let tmp = std::env::temp_dir().join(format!("schema-local-auth-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        unsafe { std::env::set_var("SCHEMA_CONFIG_DIR", &tmp) };
        let _clean = AuthEnvGuard;

        let base_holder = Arc::new(Mutex::new(String::new()));
        let base_holder_ref = base_holder.clone();
        let base = spawn_mock_server(move |line| {
            let origin = base_holder_ref.lock().unwrap().clone();
            if line.starts_with("POST /devicecode") {
                let body = format!(
                    r#"{{"device_code":"dev-local","user_code":"TEST-5678","verification_uri":"{origin}/link","expires_in":300,"interval":1}}"#
                );
                return (200, body.into_bytes());
            }
            if line.starts_with("POST /token") {
                return (
                    200,
                    br#"{"access_token":"ms-local","refresh_token":"ms-local-ref","expires_in":3600}"#
                        .to_vec(),
                );
            }
            if line.starts_with("POST /xbox") {
                return (
                    200,
                    br#"{"Token":"xb-local","DisplayClaims":{"xui":[{"uhs":"uhs-local"}]}}"#
                        .to_vec(),
                );
            }
            if line.starts_with("POST /xsts") {
                return (
                    200,
                    br#"{"Token":"xsts-local","DisplayClaims":{"xui":[{"uhs":"uhs-local","xid":"25354999"}]}}"#
                        .to_vec(),
                );
            }
            if line.starts_with("POST /mc") {
                return (
                    200,
                    br#"{"access_token":"mc-local-access","expires_in":3600}"#.to_vec(),
                );
            }
            if line.starts_with("GET /entitlements") {
                return (200, br#"{"items":[{"name":"game_minecraft"}]}"#.to_vec());
            }
            if line.starts_with("GET /profile") {
                return (
                    200,
                    br#"{"id":"0123456789abcdef0123456789abcdef","name":"LocalTester"}"#.to_vec(),
                );
            }
            (404, b"{}".to_vec())
        })
        .await;
        *base_holder.lock().unwrap() = base.clone();

        let mut runtime = AuthRuntime::from_local_test_url(Some(&base));
        runtime.poll_wait_cap_ms = Some(10);

        assert!(valid_verification_uri_for(
            &format!("{base}/link"),
            runtime.local_test_origin()
        ));
        assert!(!valid_verification_uri_for(
            "http://127.0.0.1:1/link",
            runtime.local_test_origin()
        ));
        assert!(!valid_verification_uri_for(
            "http://evil.example/link",
            runtime.local_test_origin()
        ));

        let auth_state = Mutex::new(AuthState::default());
        let challenge = begin_microsoft_login_impl(&runtime, String::new())
            .await
            .unwrap();
        assert_eq!(challenge.user_code, "TEST-5678");
        assert_eq!(challenge.verification_uri, format!("{base}/link"));

        let account = complete_microsoft_login_impl(&runtime, &auth_state, challenge.session_id)
            .await
            .unwrap();
        assert_eq!(account.username, "LocalTester");
        assert_eq!(account.id, "microsoft:0123456789abcdef0123456789abcdef");

        unsafe { std::env::remove_var("SCHEMA_CONFIG_DIR") };
        let _ = fs::remove_dir_all(&tmp);
    }
}
