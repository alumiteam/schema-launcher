use crate::error::coded_error;
use crate::paths::{create_unique_file, TempGuard};
use md5::{Digest as Md5Digest, Md5};
use reqwest::redirect::Policy;
use reqwest::StatusCode;
use sha1::Sha1;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, LazyLock};
use std::time::Duration;
use url::Url;

pub const USER_AGENT: &str = concat!("SchemaLauncher/", env!("CARGO_PKG_VERSION"));

fn tuned_client_builder(timeout: Duration) -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .timeout(timeout)
        .connect_timeout(Duration::from_secs(10))
        .pool_max_idle_per_host(16)
        .pool_idle_timeout(Duration::from_secs(90))
        .tcp_nodelay(true)
        .http2_adaptive_window(true)
        .user_agent(USER_AGENT)
}

pub(crate) static NO_REDIRECT_HTTP_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    tuned_client_builder(Duration::from_secs(15))
        .redirect(Policy::none())
        .build()
        .unwrap_or_default()
});

pub(crate) static SHARED_DOWNLOAD_CLIENT: LazyLock<reqwest::Client> =
    LazyLock::new(|| build_download_http_client(Duration::from_secs(35)));

pub(crate) static SHARED_API_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    tuned_client_builder(Duration::from_secs(30))
        .build()
        .unwrap_or_default()
});

pub fn url_hostname(u: &Url) -> String {
    u.host_str()
        .unwrap_or("")
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase()
}

pub fn is_loopback_host(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "::1")
}

pub fn valid_download_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw)
        .map_err(|e| coded_error("download.url", "invalid download URL", Some(&e)))?;
    let host = url_hostname(&parsed);
    let raw_authority = raw
        .split_once("://")
        .map(|(_, rest)| rest.split(['/', '?', '#']).next().unwrap_or(""))
        .unwrap_or("");
    if host.is_empty()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || raw_authority.contains('@')
        || raw_authority.to_ascii_lowercase().contains("%40")
    {
        return Err(coded_error("download.url", "invalid download URL", None));
    }
    let ok = parsed.scheme() == "https" || (parsed.scheme() == "http" && is_loopback_host(&host));
    if !ok {
        return Err(coded_error("download.url", "downloads require HTTPS", None));
    }
    Ok(parsed)
}

pub fn build_download_http_client(timeout: Duration) -> reqwest::Client {
    let policy = Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 {
            return attempt.error("too many redirects");
        }
        if let Err(err) = valid_download_url(attempt.url().as_str()) {
            return attempt.error(err);
        }
        attempt.follow()
    });
    tuned_client_builder(timeout)
        .redirect(policy)
        .build()
        .unwrap_or_default()
}

pub fn build_restricted_http_client<F>(timeout: Duration, check: F) -> reqwest::Client
where
    F: Fn(&Url, usize) -> Result<(), String> + Send + Sync + 'static,
{
    let checker = Arc::new(check);
    let policy = Policy::custom(move |attempt| {
        if let Err(err) = checker(attempt.url(), attempt.previous().len()) {
            return attempt.error(err);
        }
        attempt.follow()
    });
    tuned_client_builder(timeout)
        .redirect(policy)
        .build()
        .unwrap_or_default()
}

pub fn build_auth_http_client() -> reqwest::Client {
    tuned_client_builder(Duration::from_secs(25))
        .redirect(Policy::none())
        .build()
        .unwrap_or_default()
}

pub async fn get_with_retry(
    client: &reqwest::Client,
    url: &str,
) -> Result<reqwest::Response, reqwest::Error> {
    let first = client.get(url).send().await;
    let should_retry = match &first {
        Err(err) => err.is_timeout() || err.is_connect() || err.is_request() || err.is_body(),
        Ok(resp) => {
            !resp.headers().contains_key("retry-after")
                && matches!(
                    resp.status(),
                    StatusCode::INTERNAL_SERVER_ERROR
                        | StatusCode::BAD_GATEWAY
                        | StatusCode::SERVICE_UNAVAILABLE
                        | StatusCode::GATEWAY_TIMEOUT
                )
        }
    };
    if !should_retry {
        return first;
    }
    drop(first);
    tokio::time::sleep(Duration::from_millis(150)).await;
    client.get(url).send().await
}

pub enum ReadLimitError {
    Network(String),
    TooLarge,
}

pub async fn read_limited_body(
    mut response: reqwest::Response,
    limit: usize,
) -> Result<Vec<u8>, ReadLimitError> {
    if let Some(len) = response.content_length() {
        if len > limit as u64 {
            return Err(ReadLimitError::TooLarge);
        }
    }
    let mut out = response
        .content_length()
        .map_or_else(Vec::new, |len| Vec::with_capacity((len as usize).min(limit).min(8 * 1024 * 1024)));
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| ReadLimitError::Network(e.to_string()))?
    {
        if out.len().saturating_add(chunk.len()) > limit {
            return Err(ReadLimitError::TooLarge);
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

pub async fn fetch_metadata_bytes_with_client(
    client: &reqwest::Client,
    address: &str,
    limit: usize,
    net_code: &str,
    http_code: &str,
    meta_code: &str,
) -> Result<Vec<u8>, String> {
    valid_download_url(address)?;
    let response = get_with_retry(client, address).await.map_err(|e| {
        coded_error(
            net_code,
            "could not retrieve metadata",
            Some(&e.to_string()),
        )
    })?;
    let status = response.status();
    if status != StatusCode::OK {
        return Err(coded_error(
            http_code,
            &format!("metadata server returned HTTP {}", status.as_u16()),
            None,
        ));
    }
    read_limited_body(response, limit)
        .await
        .map_err(|err| match err {
            ReadLimitError::TooLarge => {
                coded_error(meta_code, "metadata exceeded the size limit", None)
            }
            ReadLimitError::Network(msg) => {
                coded_error(net_code, "could not read metadata", Some(&msg))
            }
        })
}

pub async fn fetch_json_bytes_with_client(
    client: &reqwest::Client,
    address: &str,
    limit: usize,
    net_code: &str,
    http_code: &str,
    meta_code: &str,
) -> Result<Vec<u8>, String> {
    let data = fetch_metadata_bytes_with_client(client, address, limit, net_code, http_code, meta_code).await?;
    if serde_json::from_slice::<serde::de::IgnoredAny>(&data).is_err() {
        return Err(coded_error(meta_code, "invalid JSON metadata", None));
    }
    Ok(data)
}

pub fn verify_bytes(data: &[u8], expected_size: i64, expected_sha1: &str) -> Result<(), String> {
    if expected_size > 0 && data.len() as i64 != expected_size {
        return Err(coded_error(
            "download.integrity",
            "downloaded file size does not match metadata",
            None,
        ));
    }
    if !expected_sha1.is_empty() {
        let digest = Sha1::digest(data);
        if !hex::encode(digest).eq_ignore_ascii_case(expected_sha1) {
            return Err(coded_error(
                "download.integrity",
                "downloaded file hash does not match metadata",
                None,
            ));
        }
    }
    Ok(())
}

pub fn verify_file(
    path: &Path,
    expected_size: i64,
    expected_sha1: &str,
    expected_md5: &str,
) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let Ok(meta) = file.metadata() else {
        return false;
    };
    if !meta.file_type().is_file() {
        return false;
    }
    let actual_size = meta.len() as i64;
    if expected_size > 0 && actual_size != expected_size {
        return false;
    }
    if expected_size == 0 && expected_sha1.is_empty() && expected_md5.is_empty() && actual_size == 0
    {
        return false;
    }
    if !expected_sha1.is_empty() || !expected_md5.is_empty() {
        let mut sha1_hash = (!expected_sha1.is_empty()).then(Sha1::new);
        let mut md5_hash = (!expected_md5.is_empty()).then(Md5::new);
        let mut buf = [0u8; 32 * 1024];
        loop {
            match file.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if let Some(h) = sha1_hash.as_mut() {
                        h.update(&buf[..n]);
                    }
                    if let Some(h) = md5_hash.as_mut() {
                        h.update(&buf[..n]);
                    }
                }
                Err(_) => return false,
            }
        }
        if let Some(h) = sha1_hash {
            if !hex::encode(h.finalize()).eq_ignore_ascii_case(expected_sha1) {
                return false;
            }
        }
        if let Some(h) = md5_hash {
            if !hex::encode(h.finalize()).eq_ignore_ascii_case(expected_md5) {
                return false;
            }
        }
    }
    true
}

pub(crate) fn is_public_ip(addr: std::net::IpAddr) -> bool {
    match addr {
        std::net::IpAddr::V4(ip) => {
            if ip.is_loopback()
                || ip.is_private()
                || ip.is_link_local()
                || ip.is_multicast()
                || ip.is_broadcast()
                || ip.is_documentation()
                || ip.is_unspecified()
            {
                return false;
            }
            let octets = ip.octets();
            if octets[0] == 0
                || octets[0] >= 240
                || (octets[0] == 100 && (octets[1] & 0xc0) == 64)
                || (octets[0] == 198 && (octets[1] & 0xfe) == 18)
                || (octets[0] == 192 && octets[1] == 0 && octets[2] == 0)
            {
                return false;
            }
            true
        }
        std::net::IpAddr::V6(ip) => {
            if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
                return false;
            }
            if let Some(v4) = ip.to_ipv4_mapped() {
                return is_public_ip(std::net::IpAddr::V4(v4));
            }
            let segments = ip.segments();
            if (segments[0] & 0xe000) != 0x2000 {
                return false;
            }
            if segments[0] == 0x2001 && segments[1] == 0x0db8 {
                return false;
            }
            true
        }
    }
}

pub fn valid_hex_checksum(value: &str, expected_bytes: usize) -> bool {
    value.len() == expected_bytes * 2 && hex::decode(value).is_ok()
}

pub fn atomic_copy_file(src: &Path, dst: &Path) -> Result<(), String> {
    let mut input = File::open(src)
        .map_err(|e| coded_error("install.write", "could not open source file", Some(&e)))?;
    let parent = dst
        .parent()
        .ok_or_else(|| coded_error("install.write", "missing destination parent", None))?;
    let (mut output, tmp_path) = create_unique_file(parent, ".schema-copy-", ".part", false)
        .map_err(|e| coded_error("install.write", "could not create temporary file", Some(&e)))?;
    let mut guard = TempGuard {
        path: Some(tmp_path.clone()),
    };
    std::io::copy(&mut input, &mut output)
        .map_err(|e| coded_error("install.write", "could not copy file", Some(&e)))?;
    output
        .sync_all()
        .map_err(|e| coded_error("install.write", "could not finish copied file", Some(&e)))?;
    drop(output);
    fs::rename(&tmp_path, dst)
        .map_err(|e| coded_error("install.write", "could not finalize copied file", Some(&e)))?;
    guard.path = None;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn read_limit_applies_to_chunked_responses() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = [0; 1024];
                assert!(socket.read(&mut request).await.unwrap() > 0);
                socket.write_all(
                    b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n2\r\nab\r\n2\r\ncd\r\n0\r\n\r\n",
                ).await.unwrap();
            }
        });
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        let response = client.get(&url).send().await.unwrap();
        assert!(matches!(read_limited_body(response, 4).await, Ok(bytes) if bytes == b"abcd"));
        let response = client.get(&url).send().await.unwrap();
        assert!(matches!(read_limited_body(response, 3).await, Err(ReadLimitError::TooLarge)));
        server.await.unwrap();
    }

    #[test]
    fn valid_download_url_enforces_https_or_loopback() {
        assert!(valid_download_url("https://piston-meta.mojang.com/test.json").is_ok());
        assert!(valid_download_url("http://127.0.0.1:8080/a").is_ok());
        assert!(valid_download_url("http://localhost:3000/a").is_ok());
        assert!(valid_download_url("http://[::1]:3000/a").is_ok());
        assert!(valid_download_url("http://example.com/a").is_err());
        assert!(valid_download_url("https://user:pass@example.com/a").is_err());
        assert!(valid_download_url("https://@example.com/a").is_err());
        assert!(valid_download_url("file:///c:/windows/win.ini").is_err());
    }
}
