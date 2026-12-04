use crate::network::{is_public_ip, read_limited_body, ReadLimitError, NO_REDIRECT_HTTP_CLIENT};
use tauri::http::{header, Method, Request, Response, StatusCode};
use url::Url;

const MAX_PROXY_RESPONSE_BYTES: usize = 10 * 1024 * 1024;

fn simple_response(status: StatusCode, content_type: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn is_safe_public_host(host: &str) -> bool {
    let lower = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if lower.is_empty()
        || lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
        || lower.ends_with(".lan")
        || lower.ends_with(".localdomain")
    {
        return false;
    }
    if let Ok(ip) = lower.parse::<std::net::IpAddr>() {
        return is_public_ip(ip);
    }
    lower.contains('.')
}

pub fn is_allowed_wiki_host(host: &str) -> bool {
    let lower = host.trim().trim_end_matches('.').to_ascii_lowercase();
    lower == "minecraft.wiki" || lower.ends_with(".minecraft.wiki")
}

fn normalize_wiki_url(mut parsed: Url) -> Result<Url, Response<Vec<u8>>> {
    if !matches!(parsed.scheme(), "http" | "https")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.host_str().is_none()
    {
        return Err(simple_response(
            StatusCode::BAD_REQUEST,
            "text/plain",
            b"invalid url target".to_vec(),
        ));
    }
    let host = parsed
        .host_str()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if !is_safe_public_host(&host) || !is_allowed_wiki_host(&host) {
        return Err(simple_response(
            StatusCode::FORBIDDEN,
            "text/plain",
            b"proxy access is restricted to public minecraft.wiki targets".to_vec(),
        ));
    }
    if let Some(port) = parsed.port() {
        if !matches!(port, 80 | 443) {
            return Err(simple_response(
                StatusCode::FORBIDDEN,
                "text/plain",
                b"access to non-standard ports via browser proxy is forbidden".to_vec(),
            ));
        }
    }
    if host == "pl.minecraft.wiki" {
        let _ = parsed.set_host(Some("minecraft.wiki"));
        let p = parsed.path().to_string();
        if p.is_empty() || p == "/" || p.starts_with("/w/pl:") {
            parsed.set_path("/w/Minecraft_Wiki");
        }
    } else if host == "minecraft.wiki" && parsed.path().starts_with("/w/pl:") {
        parsed.set_path("/w/Minecraft_Wiki");
    }
    Ok(parsed)
}

async fn verify_public_host_dns(url: &Url) -> Result<(), Response<Vec<u8>>> {
    let Some(host) = url.host_str().map(|h| h.trim_end_matches('.')) else {
        return Err(simple_response(
            StatusCode::BAD_REQUEST,
            "text/plain",
            b"invalid url target".to_vec(),
        ));
    };
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        return if is_public_ip(ip) {
            Ok(())
        } else {
            Err(simple_response(
                StatusCode::FORBIDDEN,
                "text/plain",
                b"target resolves to a restricted address".to_vec(),
            ))
        };
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let resolved = tokio::net::lookup_host((host, port))
        .await
        .map_err(|e| {
            simple_response(
                StatusCode::BAD_GATEWAY,
                "text/plain",
                format!("failed to resolve upstream host: {e}").into_bytes(),
            )
        })?;
    let mut saw_ip = false;
    for addr in resolved {
        saw_ip = true;
        if !is_public_ip(addr.ip()) {
            return Err(simple_response(
                StatusCode::FORBIDDEN,
                "text/plain",
                b"target resolves to a restricted address".to_vec(),
            ));
        }
    }
    if !saw_ip {
        return Err(simple_response(
            StatusCode::BAD_GATEWAY,
            "text/plain",
            b"upstream host resolved to no addresses".to_vec(),
        ));
    }
    Ok(())
}

fn replace_bytes(haystack: &[u8], needle: &[u8], replacement: &[u8]) -> Vec<u8> {
    if needle.is_empty() {
        return haystack.to_vec();
    }
    let mut out = Vec::with_capacity(haystack.len());
    let mut i = 0;
    while i + needle.len() <= haystack.len() {
        if &haystack[i..i + needle.len()] == needle {
            out.extend_from_slice(replacement);
            i += needle.len();
        } else {
            out.push(haystack[i]);
            i += 1;
        }
    }
    out.extend_from_slice(&haystack[i..]);
    out
}

fn find_ascii_ci(haystack: &[u8], needle_lower: &[u8]) -> Option<usize> {
    if needle_lower.is_empty() || haystack.len() < needle_lower.len() {
        return None;
    }
    haystack
        .windows(needle_lower.len())
        .position(|w| w.eq_ignore_ascii_case(needle_lower))
}

fn find_head_insert_pos(html: &[u8]) -> Option<usize> {
    let mut offset = 0;
    while let Some(rel) = find_ascii_ci(&html[offset..], b"<head") {
        let start = offset + rel;
        let after = start + 5;
        if let Some(&next) = html.get(after) {
            if matches!(next, b'>' | b' ' | b'\t' | b'\r' | b'\n' | b'/') {
                if let Some(gt) = html[after..].iter().position(|&b| b == b'>') {
                    return Some(after + gt + 1);
                }
            }
        }
        offset = after;
    }
    None
}

async fn handle_browser_proxy(
    client: &reqwest::Client,
    url: &Url,
    accept_language: Option<&str>,
) -> Response<Vec<u8>> {
    let raw_target = url
        .query_pairs()
        .find_map(|(k, v)| (k == "url").then(|| v.into_owned()))
        .unwrap_or_default();
    let raw_target = raw_target.trim();
    if raw_target.is_empty() {
        return simple_response(
            StatusCode::BAD_REQUEST,
            "text/plain",
            b"missing url parameter".to_vec(),
        );
    }
    let parsed = match Url::parse(raw_target) {
        Ok(u) => u,
        Err(_) => {
            return simple_response(
                StatusCode::BAD_REQUEST,
                "text/plain",
                b"invalid url target".to_vec(),
            );
        }
    };
    let mut current_url = match normalize_wiki_url(parsed) {
        Ok(u) => u,
        Err(resp) => return resp,
    };
    let theme = url
        .query_pairs()
        .find_map(|(k, v)| (k == "theme").then(|| v.into_owned()))
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let lang = accept_language
        .filter(|s| !s.is_empty())
        .unwrap_or("uk-UA,uk;q=0.9,ru;q=0.8,en;q=0.7");

    let mut resp_opt = None;
    for _ in 0..10 {
        if let Err(resp) = verify_public_host_dns(&current_url).await {
            return resp;
        }
        let res = client
            .get(current_url.clone())
            .header(
                "User-Agent",
                concat!("SchemaLauncher/", env!("CARGO_PKG_VERSION"), " (+https://github.com/SchemaLauncher/SchemaLauncher; MediaWiki-Client)"),
            )
            .header(
                "Accept",
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            )
            .header("Accept-Language", lang)
            .send()
            .await;

        let resp = match res {
            Ok(r) => r,
            Err(e) => {
                return simple_response(
                    StatusCode::BAD_GATEWAY,
                    "text/plain",
                    format!("failed to fetch page: {e}").into_bytes(),
                );
            }
        };

        if resp.status().is_redirection() {
            let Some(loc) = resp.headers().get(header::LOCATION).and_then(|v| v.to_str().ok()) else {
                return simple_response(
                    StatusCode::BAD_GATEWAY,
                    "text/plain",
                    b"redirect without location header".to_vec(),
                );
            };
            let joined = match current_url.join(loc) {
                Ok(u) => u,
                Err(_) => {
                    return simple_response(
                        StatusCode::BAD_GATEWAY,
                        "text/plain",
                        b"invalid redirect location".to_vec(),
                    );
                }
            };
            current_url = match normalize_wiki_url(joined) {
                Ok(normalized) => normalized,
                Err(resp) => return resp,
            };
            continue;
        }
        resp_opt = Some(resp);
        break;
    }

    let Some(resp) = resp_opt else {
        return simple_response(
            StatusCode::BAD_GATEWAY,
            "text/plain",
            b"too many redirects".to_vec(),
        );
    };

    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::OK);
    let mut builder = Response::builder().status(status);
    let mut content_type = String::new();

    for (k, v) in resp.headers() {
        let lower = k.as_str().to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "x-frame-options"
                | "content-security-policy"
                | "content-security-policy-report-only"
                | "frame-options"
                | "content-length"
                | "content-encoding"
        ) {
            continue;
        }
        if lower == "content-type" {
            content_type = v.to_str().unwrap_or("").to_ascii_lowercase();
        }
        if let Ok(val) = v.to_str() {
            builder = builder.header(k.as_str(), val);
        }
    }
    builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");

    let body = match read_limited_body(resp, MAX_PROXY_RESPONSE_BYTES).await {
        Ok(body) => body,
        Err(err) => {
            let message = match err {
                ReadLimitError::TooLarge => "upstream response exceeds the size limit",
                ReadLimitError::Network(_) => "failed to read upstream response",
            };
            return simple_response(StatusCode::BAD_GATEWAY, "text/plain", message.as_bytes().to_vec());
        }
    };

    if content_type.contains("text/html") {
        let mut html = replace_bytes(&body, br#"target="_top""#, br#"target="_self""#);
        html = replace_bytes(&html, br#"target="_parent""#, br#"target="_self""#);
        html = replace_bytes(&html, b"target='_top'", b"target='_self'");
        html = replace_bytes(&html, b"target='_parent'", b"target='_self'");

        if theme == "dark" {
            html = replace_bytes(&html, b"wgl-theme-light", b"wgl-theme-dark");
            html = replace_bytes(&html, b"wgl-lightmode", b"wgl-darkmode");
            html = replace_bytes(&html, b"skin-theme-clientpref-day", b"skin-theme-clientpref-night");
            html = replace_bytes(&html, b"skin-theme-clientpref-light", b"skin-theme-clientpref-dark");
            html = replace_bytes(&html, b"skin-theme-clientpref-os", b"skin-theme-clientpref-night");
        } else if theme == "light" {
            html = replace_bytes(&html, b"wgl-theme-dark", b"wgl-theme-light");
            html = replace_bytes(&html, b"wgl-darkmode", b"wgl-lightmode");
            html = replace_bytes(&html, b"skin-theme-clientpref-night", b"skin-theme-clientpref-day");
            html = replace_bytes(&html, b"skin-theme-clientpref-dark", b"skin-theme-clientpref-light");
            html = replace_bytes(&html, b"skin-theme-clientpref-os", b"skin-theme-clientpref-day");
        }

        let base_href = format!(
            "{}://{}/",
            current_url.scheme(),
            current_url.host_str().unwrap_or("")
        );
        let safe_theme = match theme.as_str() {
            "dark" => "dark",
            "light" => "light",
            _ => "",
        };
        let fallback_origin = url
            .host_str()
            .map(|h| match url.port() {
                Some(p) => format!("{}://{}:{p}", url.scheme(), h),
                None => format!("{}://{}", url.scheme(), h),
            })
            .unwrap_or_else(|| "http://schema.localhost".to_string());
        let injected = format!(
            r#"<base href="{base_href}"><style id="schema-wiki-theme">html.skin-theme-clientpref-night,html.wgl-theme-dark,body.wgl-theme-dark{{color-scheme:dark!important}}body.wgl-theme-dark,body.wgl-theme-dark #content,body.wgl-theme-dark .mw-body,body.wgl-theme-dark #mw-page-base{{background:#1e1e1e!important;background-image:none!important;color:#e2e8f0!important}}body.wgl-theme-dark #content{{border-color:#334155!important}}body.wgl-theme-dark a{{color:#60a5fa!important}}body.wgl-theme-dark a.new{{color:#f87171!important}}body.wgl-theme-dark .mw-parser-output .mp-section{{background:#27272a!important;border-color:#3f3f46!important}}</style><script>(function(){{var theme='{safe_theme}';var origin=(window.location.origin&&window.location.origin!=='null')?window.location.origin:'{fallback_origin}';var proxyBase=origin+'/api/browser-proxy?theme='+encodeURIComponent(theme)+'&url=';function applyTheme(){{var h=document.documentElement;var b=document.body;var isDark=theme==='dark'||(theme!=='light'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(isDark){{if(h){{h.classList.remove('skin-theme-clientpref-day','skin-theme-clientpref-light','skin-theme-clientpref-os','wgl-theme-light','wgl-lightmode');h.classList.add('skin-theme-clientpref-night','skin-theme-clientpref-dark','wgl-theme-dark');}}if(b){{b.classList.remove('wgl-theme-light','wgl-lightmode','skin-theme-clientpref-day','skin-theme-clientpref-light');b.classList.add('wgl-theme-dark','wgl-darkmode','skin-theme-clientpref-night','skin-theme-clientpref-dark');}}try{{document.cookie='wgmwclientpreferences=wgl-theme-dark; path=/; max-age=31536000';document.cookie='skin-theme-clientpref=night; path=/; max-age=31536000';document.cookie='enwikimwclientpreferences=skin-theme-clientpref-night; path=/; max-age=31536000';document.cookie='ukwikimwclientpreferences=skin-theme-clientpref-night; path=/; max-age=31536000';document.cookie='ruwikimwclientpreferences=skin-theme-clientpref-night; path=/; max-age=31536000';document.cookie='wgl-theme=dark; path=/; max-age=31536000';}}catch(e){{}}}}else{{if(h){{h.classList.remove('skin-theme-clientpref-night','skin-theme-clientpref-dark','skin-theme-clientpref-os','wgl-theme-dark');h.classList.add('skin-theme-clientpref-day','skin-theme-clientpref-light','wgl-theme-light');}}if(b){{b.classList.remove('wgl-theme-dark','wgl-darkmode','skin-theme-clientpref-night','skin-theme-clientpref-dark');b.classList.add('wgl-theme-light','wgl-lightmode','skin-theme-clientpref-day','skin-theme-clientpref-light');}}try{{document.cookie='wgmwclientpreferences=wgl-theme-light; path=/; max-age=31536000';document.cookie='skin-theme-clientpref=day; path=/; max-age=31536000';document.cookie='wgl-theme=light; path=/; max-age=31536000';}}catch(e){{}}}}}}applyTheme();if(document.readyState==='loading'){{document.addEventListener('DOMContentLoaded',applyTheme);window.addEventListener('load',applyTheme);}}try{{var origOpen=window.open;window.open=function(url,target,features){{if(url&&typeof url==='string'){{try{{var u=new URL(url,document.baseURI||window.location.href);if(u.hostname==='minecraft.wiki'||u.hostname.endsWith('.minecraft.wiki')){{window.location.href=proxyBase+encodeURIComponent(u.href);return window;}}}}catch(e){{}}}}return origOpen?origOpen.call(window,url,target,features):null;}};}}catch(e){{}}document.addEventListener('click',function(e){{if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;var a=e.target&&e.target.closest?e.target.closest('a'):null;if(!a)return;a.target='_self';var rawHref=a.getAttribute('href');if(!rawHref||rawHref.indexOf('#')===0||rawHref.indexOf('javascript:')===0)return;try{{var u=new URL(a.href,document.baseURI||window.location.href);if(u.protocol==='http:'||u.protocol==='https:'){{e.preventDefault();e.stopPropagation();if(u.hostname==='minecraft.wiki'||u.hostname.endsWith('.minecraft.wiki')){{window.location.href=proxyBase+encodeURIComponent(u.href);}}else{{window.open(u.href,'_blank','noreferrer');}}}}}}catch(err){{}}}},true);document.addEventListener('submit',function(e){{var form=e.target;if(!form)return;form.target='_self';var action=form.getAttribute('action')||'';try{{var u=new URL(action,document.baseURI||window.location.href);if(u.hostname==='minecraft.wiki'||u.hostname.endsWith('.minecraft.wiki')){{e.preventDefault();e.stopPropagation();var fd=new FormData(form);var p=new URLSearchParams();for(var pair of fd.entries()){{p.append(pair[0],pair[1]);}}var dest=u.origin+u.pathname+(p.toString()?'?'+p.toString():'');window.location.href=proxyBase+encodeURIComponent(dest);}}}}catch(err){{}}}},true);}})();</script>"#
        );

        let modified = if let Some(insert_at) = find_head_insert_pos(&html) {
            let mut buf = Vec::with_capacity(html.len() + injected.len());
            buf.extend_from_slice(&html[..insert_at]);
            buf.extend_from_slice(injected.as_bytes());
            buf.extend_from_slice(&html[insert_at..]);
            buf
        } else if find_ascii_ci(&html, b"<html").is_some() {
            let mut buf = Vec::with_capacity(html.len() + injected.len());
            buf.extend_from_slice(injected.as_bytes());
            buf.extend_from_slice(&html);
            buf
        } else {
            html
        };
        return builder
            .body(modified)
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    builder
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn handle_schema_protocol(
    request: Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    if request.method() == Method::OPTIONS {
        let resp = Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "*")
            .body(Vec::new())
            .unwrap_or_else(|_| Response::new(Vec::new()));
        responder.respond(resp);
        return;
    }

    let uri_str = request.uri().to_string();
    let parsed = match Url::parse(&uri_str).or_else(|_| Url::parse(&format!("schema://localhost{uri_str}"))) {
        Ok(u) => u,
        Err(_) => {
            responder.respond(simple_response(
                StatusCode::BAD_REQUEST,
                "text/plain",
                b"invalid request uri".to_vec(),
            ));
            return;
        }
    };

    let path = parsed.path().to_string();
    let accept_lang = request
        .headers()
        .get(header::ACCEPT_LANGUAGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    tauri::async_runtime::spawn(async move {
        let resp = match path.as_str() {
            "/api/browser-proxy" => {
                handle_browser_proxy(&NO_REDIRECT_HTTP_CLIENT, &parsed, accept_lang.as_deref()).await
            }
            _ => simple_response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec()),
        };
        responder.respond(resp);
    });
}

#[cfg(test)]
mod tests {
    use super::*;


    #[test]
    fn normalizes_polish_wiki_urls() {
        let u = normalize_wiki_url(Url::parse("https://pl.minecraft.wiki/w/pl:Foo").unwrap()).unwrap();
        assert_eq!(u.as_str(), "https://minecraft.wiki/w/Minecraft_Wiki");
    }

    #[test]
    fn wiki_proxy_rejects_non_wiki_hosts_credentials_and_bad_ports() {
        assert!(normalize_wiki_url(Url::parse("https://minecraft.wiki/w/Redstone").unwrap()).is_ok());
        assert!(normalize_wiki_url(Url::parse("https://uk.minecraft.wiki/w/Minecraft_Wiki").unwrap()).is_ok());
        assert!(normalize_wiki_url(Url::parse("https://example.com/").unwrap()).is_err());
        assert!(normalize_wiki_url(Url::parse("https://evilminecraft.wiki/").unwrap()).is_err());
        assert!(normalize_wiki_url(Url::parse("https://user:pass@minecraft.wiki/").unwrap()).is_err());
        assert!(normalize_wiki_url(Url::parse("https://minecraft.wiki:8443/").unwrap()).is_err());
    }

    #[test]
    fn inserts_into_head_with_attributes_only() {
        let html = b"<header>no</header><HEAD lang=\"uk\" data-x=\"1\"><body>";
        let pos = find_head_insert_pos(html).unwrap();
        assert_eq!(&html[pos..], b"<body>");
    }

    #[test]
    fn blocks_unsafe_private_and_local_hosts() {
        assert!(!is_safe_public_host("localhost"));
        assert!(!is_safe_public_host("app.localhost"));
        assert!(!is_safe_public_host("server.local"));
        assert!(!is_safe_public_host("internal"));
        assert!(!is_safe_public_host("127.0.0.1"));
        assert!(!is_safe_public_host("10.0.0.5"));
        assert!(!is_safe_public_host("192.168.1.1"));
        assert!(!is_safe_public_host("172.16.0.1"));
        assert!(!is_safe_public_host("169.254.169.254"));
        assert!(!is_safe_public_host("100.64.0.1"));
        assert!(!is_safe_public_host("::1"));
        assert!(!is_safe_public_host("fd00::1"));
        assert!(!is_safe_public_host("fe80::1"));

        assert!(is_safe_public_host("minecraft.wiki"));
        assert!(is_safe_public_host("uk.minecraft.wiki"));
        assert!(is_safe_public_host("modrinth.com"));
    }
}
