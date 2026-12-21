use crate::domain::storage::S3Settings;
use hmac::{Hmac, Mac};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION, CONTENT_TYPE, HOST};
use sha2::{Digest, Sha256};
use std::time::Duration;

type HmacSha256 = Hmac<Sha256>;

const EMPTY_HASH: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

pub async fn put_object(
    config: &S3Settings,
    key: &str,
    bytes: &[u8],
    mime: &str,
) -> Result<(), String> {
    let response = send_object(config, "PUT", key, Some(bytes), Some(mime)).await?;
    ensure_success(response, "S3 не принял файл").await
}

pub async fn get_object(config: &S3Settings, key: &str) -> Result<Vec<u8>, String> {
    match get_object_if_exists(config, key).await? {
        Some(bytes) => Ok(bytes),
        None => Err("S3 не отдал файл (404).".into()),
    }
}

pub async fn get_object_if_exists(config: &S3Settings, key: &str) -> Result<Option<Vec<u8>>, String> {
    let response = send_object(config, "GET", key, None, None).await?;
    if response.status().as_u16() == 404 {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(s3_error(response, "S3 не отдал файл").await);
    }
    response
        .bytes()
        .await
        .map(|bytes| Some(bytes.to_vec()))
        .map_err(|e| format!("Не удалось прочитать ответ S3: {e}"))
}

pub async fn delete_object(config: &S3Settings, key: &str) -> Result<(), String> {
    let response = send_object(config, "DELETE", key, None, None).await?;
    if response.status().as_u16() == 404 {
        return Ok(());
    }
    ensure_success(response, "S3 не удалил файл").await
}

pub async fn test_connection(config: &S3Settings) -> Result<(), String> {
    if !config.configured() {
        return Err("Заполни S3 URL, название бакета, регион, ключ и секрет.".into());
    }
    let key = object_key(config, ".tandem-check");
    let body = b"tandem";
    put_object(config, &key, body, "text/plain").await?;
    let read = get_object(config, &key).await?;
    delete_object(config, &key).await?;
    if read != body {
        return Err("S3 вернул другой проверочный файл.".into());
    }
    Ok(())
}

pub struct ParsedBucketUrl {
    pub endpoint: String,
    pub bucket: String,
}

pub fn parse_bucket_url(raw: &str) -> Result<ParsedBucketUrl, String> {
    let raw = raw.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err("Укажи S3 URL.".into());
    }
    let parsed = reqwest::Url::parse(raw).map_err(|_| "S3 URL указан неверно.".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("S3 URL должен начинаться с https://.".into());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "В S3 URL нет адреса.".to_string())?
        .to_ascii_lowercase();
    let segments: Vec<&str> = parsed
        .path()
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    if segments.len() > 1 {
        return Err("Нужен URL самого бакета, без пути к файлу внутри него.".into());
    }

    if let Some(parsed_amazon) = parse_amazon_url(&host, segments.first().copied())? {
        let path_style = host == "s3.amazonaws.com"
            || (host.starts_with("s3.") && host.ends_with(".amazonaws.com"));
        if !path_style && !segments.is_empty() {
            return Err("Нужен URL хранилища или бакета, без пути к файлу внутри него.".into());
        }
        return Ok(parsed_amazon);
    }

    if host == "storage.yandexcloud.net" {
        return Ok(ParsedBucketUrl {
            endpoint: "https://storage.yandexcloud.net".into(),
            bucket: segments.first().copied().unwrap_or("").to_string(),
        });
    }
    if let Some(bucket) = host.strip_suffix(".storage.yandexcloud.net") {
        if bucket.is_empty() || bucket.contains('.') {
            return Err("В URL хранилища нет адреса.".into());
        }
        return Ok(ParsedBucketUrl {
            endpoint: "https://storage.yandexcloud.net".into(),
            bucket: bucket.to_string(),
        });
    }

    if host == "s3.twcstorage.ru" {
        return Ok(ParsedBucketUrl {
            endpoint: "https://s3.twcstorage.ru".into(),
            bucket: segments.first().copied().unwrap_or("").to_string(),
        });
    }
    if let Some(bucket) = host.strip_suffix(".s3.twcstorage.ru") {
        if bucket.is_empty() || bucket.contains('.') {
            return Err("В URL хранилища нет адреса.".into());
        }
        if !segments.is_empty() {
            return Err("Нужен URL хранилища или бакета, без пути к файлу внутри него.".into());
        }
        return Ok(ParsedBucketUrl {
            endpoint: "https://s3.twcstorage.ru".into(),
            bucket: bucket.to_string(),
        });
    }

    if let Some((bucket, service_host)) = split_virtual_host(&host) {
        if !segments.is_empty() {
            return Err("Нужен URL хранилища или бакета, без пути к файлу внутри него.".into());
        }
        return Ok(ParsedBucketUrl {
            endpoint: format!(
                "{}://{}",
                parsed.scheme(),
                host_with_port(&parsed, &service_host)
            ),
            bucket,
        });
    }

    Ok(ParsedBucketUrl {
        endpoint: format!("{}://{}", parsed.scheme(), host_with_port(&parsed, &host)),
        bucket: segments.first().copied().unwrap_or("").to_string(),
    })
}

fn parse_amazon_url(host: &str, path_bucket: Option<&str>) -> Result<Option<ParsedBucketUrl>, String> {
    if host == "s3.amazonaws.com" || (host.starts_with("s3.") && host.ends_with(".amazonaws.com")) {
        return Ok(Some(ParsedBucketUrl {
            endpoint: String::new(),
            bucket: path_bucket.unwrap_or("").to_string(),
        }));
    }

    if let Some((bucket, rest)) = host.split_once(".s3.") {
        if rest.ends_with(".amazonaws.com") || rest == "amazonaws.com" {
            return Ok(Some(ParsedBucketUrl {
                endpoint: String::new(),
                bucket: bucket.to_string(),
            }));
        }
    }

    if let Some((bucket, rest)) = host.split_once(".s3-") {
        if rest.strip_suffix(".amazonaws.com").is_some() {
            return Ok(Some(ParsedBucketUrl {
                endpoint: String::new(),
                bucket: bucket.to_string(),
            }));
        }
    }

    Ok(None)
}

pub fn endpoint_for_bucket(endpoint: &str, bucket: &str) -> String {
    let endpoint = endpoint.trim().trim_end_matches('/');
    let bucket = bucket.trim();
    if endpoint.is_empty() || bucket.is_empty() {
        return endpoint.to_string();
    }
    let Ok(parsed) = reqwest::Url::parse(endpoint) else {
        return endpoint.to_string();
    };
    let Some(host) = parsed.host_str() else {
        return endpoint.to_string();
    };
    let prefix = format!("{bucket}.");
    let Some(rest) = host.strip_prefix(&prefix) else {
        return endpoint.to_string();
    };
    if !rest.contains('.') {
        return endpoint.to_string();
    }
    format!(
        "{}://{}",
        parsed.scheme(),
        host_with_port(&parsed, rest)
    )
}

fn host_with_port(parsed: &reqwest::Url, host: &str) -> String {
    match parsed.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    }
}

fn split_virtual_host(host: &str) -> Option<(String, String)> {
    let (bucket, rest) = host.split_once('.')?;
    if bucket.is_empty() || is_service_label(bucket) || !rest.contains('.') {
        return None;
    }
    if is_r2_service_host(host) || !(is_known_service_host(rest) || is_r2_service_host(rest)) {
        return None;
    }
    Some((bucket.to_string(), rest.to_string()))
}

fn is_service_label(label: &str) -> bool {
    matches!(label, "s3" | "hb" | "storage" | "global")
}

fn is_known_service_host(host: &str) -> bool {
    host == "s3.cloud.ru"
        || host == "s3.regru.cloud"
        || host.ends_with(".storage.selcloud.ru")
        || host.ends_with(".digitaloceanspaces.com")
        || host.ends_with(".backblazeb2.com")
        || host.ends_with(".wasabisys.com")
        || host.ends_with(".vkcs.cloud")
        || host.ends_with(".vkcloud-storage.ru")
        || host.ends_with(".cloud.ru")
        || host.ends_with(".storage.beget.cloud")
        || host.ends_with(".regru.cloud")
}

fn is_r2_jurisdiction(label: &str) -> bool {
    matches!(label, "eu" | "us" | "fedramp")
}

fn is_r2_service_host(host: &str) -> bool {
    let Some(head) = host.strip_suffix(".r2.cloudflarestorage.com") else {
        return false;
    };
    let labels: Vec<&str> = head.split('.').filter(|part| !part.is_empty()).collect();
    labels.len() == 1 || (labels.len() == 2 && is_r2_jurisdiction(labels[1]))
}

pub fn object_key(config: &S3Settings, name: &str) -> String {
    let prefix = config.prefix.trim().trim_matches('/');
    let name = name.trim().trim_start_matches('/');
    if prefix.is_empty() {
        format!("files/{name}")
    } else {
        format!("{prefix}/files/{name}")
    }
}

pub fn catalog_key(config: &S3Settings) -> String {
    let prefix = config.prefix.trim().trim_matches('/');
    if prefix.is_empty() {
        "catalog.json".into()
    } else {
        format!("{prefix}/catalog.json")
    }
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("Не удалось создать HTTP-клиент: {e}"))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Addressing {
    Path,
    Virtual,
}

async fn send_object(
    config: &S3Settings,
    method: &str,
    key: &str,
    body: Option<&[u8]>,
    mime: Option<&str>,
) -> Result<reqwest::Response, String> {
    let styles = addressing_order(config);
    let mut first_error = None;
    for (index, style) in styles.iter().enumerate() {
        let last = index + 1 == styles.len();
        match send_object_once(config, method, key, body, mime, *style).await {
            Ok(response) => {
                let status = response.status().as_u16();
                let missing_delete = method == "DELETE" && status == 404;
                if response.status().is_success() || (missing_delete && last) {
                    return Ok(response);
                }
                if !last && (missing_delete || retryable_status(status)) {
                    first_error = Some(s3_error(response, request_fallback(method)).await);
                    continue;
                }
                return Ok(response);
            }
            Err(error) => {
                if !last && *style == Addressing::Virtual {
                    first_error = Some(error);
                    continue;
                }
                return Err(first_error.unwrap_or(error));
            }
        }
    }
    Err(first_error.unwrap_or_else(|| "S3 не ответил.".into()))
}

async fn send_object_once(
    config: &S3Settings,
    method: &str,
    key: &str,
    body: Option<&[u8]>,
    mime: Option<&str>,
    style: Addressing,
) -> Result<reqwest::Response, String> {
    let payload_hash = match body {
        Some(bytes) => hex_sha256(bytes),
        None => EMPTY_HASH.to_string(),
    };
    let (url, host, canonical_uri) = object_target(config, key, style)?;
    let headers = signed_headers(
        config,
        method,
        &canonical_uri,
        &host,
        &payload_hash,
        mime,
        &chrono::Utc::now(),
        &[],
    )?;
    let client = client()?;
    let request = match method {
        "PUT" => client.put(url),
        "GET" => client.get(url),
        "DELETE" => client.delete(url),
        _ => return Err("Неизвестный запрос S3.".into()),
    };
    let request = request.headers(headers);
    let request = match body {
        Some(bytes) => request.body(bytes.to_vec()),
        None => request,
    };
    request
        .send()
        .await
        .map_err(|e| format!("{}: {e}", request_fallback(method)))
}

fn request_fallback(method: &str) -> &'static str {
    match method {
        "PUT" => "Не удалось отправить файл в S3",
        "GET" => "Не удалось прочитать файл из S3",
        "DELETE" => "Не удалось удалить файл в S3",
        _ => "S3 не ответил",
    }
}

fn addressing_order(config: &S3Settings) -> Vec<Addressing> {
    let bucket = config.bucket.trim();
    let endpoint = config.endpoint.trim();
    if endpoint.is_empty() || bucket.contains('.') {
        return vec![Addressing::Path];
    }
    let preferred = preferred_addressing(endpoint);
    let alternate = match preferred {
        Addressing::Path => Addressing::Virtual,
        Addressing::Virtual => Addressing::Path,
    };
    vec![preferred, alternate]
}

fn preferred_addressing(endpoint: &str) -> Addressing {
    let Ok(parsed) = reqwest::Url::parse(endpoint) else {
        return Addressing::Path;
    };
    let Some(host) = parsed.host_str() else {
        return Addressing::Path;
    };
    let host = host.to_ascii_lowercase();
    if host.ends_with(".digitaloceanspaces.com") || host.ends_with(".storage.selcloud.ru") {
        Addressing::Virtual
    } else {
        Addressing::Path
    }
}

fn retryable_status(status: u16) -> bool {
    matches!(status, 301 | 302 | 307 | 308 | 400 | 403 | 404 | 405)
}

async fn ensure_success(response: reqwest::Response, fallback: &str) -> Result<(), String> {
    if response.status().is_success() {
        Ok(())
    } else {
        Err(s3_error(response, fallback).await)
    }
}

async fn s3_error(response: reqwest::Response, fallback: &str) -> String {
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let detail = body
        .split("<Message>")
        .nth(1)
        .and_then(|rest| rest.split("</Message>").next())
        .unwrap_or("")
        .trim();
    if detail.is_empty() {
        format!("{fallback} ({status}).")
    } else {
        format!("{fallback}: {detail}")
    }
}

fn object_target(
    config: &S3Settings,
    key: &str,
    style: Addressing,
) -> Result<(String, String, String), String> {
    let bucket = config.bucket.trim();
    if bucket.is_empty() {
        return Err("Не указан бакет S3.".into());
    }
    let encoded_key = encode_key(key);
    let endpoint = config.endpoint.trim().trim_end_matches('/');
    if endpoint.is_empty() {
        let region = region(config);
        if bucket.contains('.') {
            let host = format!("s3.{region}.amazonaws.com");
            let uri = format!("/{}/{}", encode_segment(bucket), encoded_key);
            return Ok((format!("https://{host}{uri}"), host, uri));
        }
        let host = format!("{bucket}.s3.{region}.amazonaws.com");
        let uri = format!("/{encoded_key}");
        return Ok((format!("https://{host}{uri}"), host, uri));
    }

    let parsed = reqwest::Url::parse(endpoint)
        .map_err(|_| "Адрес S3 указан неверно.".to_string())?;
    let host_name = parsed
        .host_str()
        .ok_or_else(|| "В адресе S3 нет хоста.".to_string())?;
    let host = match parsed.port() {
        Some(port) => format!("{host_name}:{port}"),
        None => host_name.to_string(),
    };
    let base_path = parsed.path().trim_end_matches('/');
    if style == Addressing::Virtual && !bucket.contains('.') {
        let virtual_host = format!("{bucket}.{host}");
        let uri = if base_path.is_empty() {
            format!("/{encoded_key}")
        } else {
            format!("{base_path}/{encoded_key}")
        };
        let url = format!("{}://{}{}", parsed.scheme(), virtual_host, uri);
        return Ok((url, virtual_host, uri));
    }
    let uri = format!("{base_path}/{}/{}", encode_segment(bucket), encoded_key);
    let url = format!("{}://{}{}", parsed.scheme(), host, uri);
    Ok((url, host, uri))
}

fn signed_headers(
    config: &S3Settings,
    method: &str,
    canonical_uri: &str,
    host: &str,
    payload_hash: &str,
    content_type: Option<&str>,
    now: &chrono::DateTime<chrono::Utc>,
    extra: &[(&str, &str)],
) -> Result<HeaderMap, String> {
    let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
    let date = now.format("%Y%m%d").to_string();
    let region = region(config);
    let mut signed = vec![
        ("host", host.to_string()),
        ("x-amz-content-sha256", payload_hash.to_string()),
        ("x-amz-date", amz_date.clone()),
    ];
    if let Some(mime) = content_type {
        signed.push(("content-type", mime.to_string()));
    }
    for (name, value) in extra {
        signed.push((*name, (*value).to_string()));
    }
    signed.sort_by(|a, b| a.0.cmp(b.0));

    let canonical_headers = signed
        .iter()
        .map(|(name, value)| format!("{name}:{value}\n"))
        .collect::<String>();
    let signed_headers = signed
        .iter()
        .map(|(name, _)| *name)
        .collect::<Vec<_>>()
        .join(";");
    let canonical_request = format!(
        "{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    );
    let scope = format!("{date}/{region}/s3/aws4_request");
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        hex_sha256(canonical_request.as_bytes())
    );
    let signature = authorization_signature(config, &date, &region, &string_to_sign);
    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={signed_headers}, Signature={signature}",
        config.access_key.trim()
    );

    let mut headers = HeaderMap::new();
    headers.insert(
        HOST,
        HeaderValue::from_str(host).map_err(|_| "Некорректный хост S3.".to_string())?,
    );
    headers.insert(
        "x-amz-content-sha256",
        HeaderValue::from_str(payload_hash).map_err(|_| "Некорректный хеш файла.".to_string())?,
    );
    headers.insert(
        "x-amz-date",
        HeaderValue::from_str(&amz_date).map_err(|_| "Некорректная дата запроса.".to_string())?,
    );
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&authorization).map_err(|_| "Не удалось подписать запрос S3.".to_string())?,
    );
    if let Some(mime) = content_type {
        headers.insert(
            CONTENT_TYPE,
            HeaderValue::from_str(mime).map_err(|_| "Некорректный тип файла.".to_string())?,
        );
    }
    for (name, value) in extra {
        let header_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| "Некорректный заголовок S3.".to_string())?;
        headers.insert(
            header_name,
            HeaderValue::from_str(value).map_err(|_| "Некорректный заголовок S3.".to_string())?,
        );
    }
    Ok(headers)
}

fn authorization_signature(config: &S3Settings, date: &str, region: &str, string_to_sign: &str) -> String {
    hex_bytes(&signing_key(
        config.secret_key.trim(),
        date,
        region,
        string_to_sign,
    ))
}

fn signing_key(secret: &str, date: &str, region: &str, string_to_sign: &str) -> Vec<u8> {
    let k_date = hmac_sha256(format!("AWS4{secret}").as_bytes(), date.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, b"s3");
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    hmac_sha256(&k_signing, string_to_sign.as_bytes())
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn region(config: &S3Settings) -> String {
    let region = config.region.trim();
    if region.is_empty() {
        "us-east-1".into()
    } else {
        region.to_string()
    }
}

fn encode_key(key: &str) -> String {
    key.split('/')
        .map(encode_segment)
        .collect::<Vec<_>>()
        .join("/")
}

fn encode_segment(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn hex_sha256(bytes: &[u8]) -> String {
    hex_bytes(&Sha256::digest(bytes))
}

fn hex_bytes(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_object_key_segments() {
        assert_eq!(encode_key("tandem/files/a b.png"), "tandem/files/a%20b.png");
    }

    #[test]
    fn builds_path_style_target_for_custom_endpoint() {
        let config = S3Settings {
            endpoint: "https://storage.yandexcloud.net".into(),
            bucket: "my-bucket".into(),
            ..S3Settings::default()
        };
        let (url, host, uri) = object_target(&config, "tandem/files/a.png", Addressing::Path).unwrap();
        assert_eq!(host, "storage.yandexcloud.net");
        assert_eq!(uri, "/my-bucket/tandem/files/a.png");
        assert_eq!(url, "https://storage.yandexcloud.net/my-bucket/tandem/files/a.png");
    }

    #[test]
    fn matches_aws_get_object_signature() {
        let config = S3Settings {
            region: "us-east-1".into(),
            bucket: "examplebucket".into(),
            access_key: "AKIAIOSFODNN7EXAMPLE".into(),
            secret_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
            ..S3Settings::default()
        };
        let now = chrono::DateTime::parse_from_rfc3339("2013-05-24T00:00:00Z")
            .unwrap()
            .with_timezone(&chrono::Utc);
        let headers = signed_headers(
            &config,
            "GET",
            "/test.txt",
            "examplebucket.s3.amazonaws.com",
            EMPTY_HASH,
            None,
            &now,
            &[("range", "bytes=0-9")],
        )
        .unwrap();
        let authorization = headers.get(AUTHORIZATION).unwrap().to_str().unwrap();
        assert!(authorization.contains(
            "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
        ));
    }

    #[test]
    fn reads_bucket_from_amazon_url() {
        let parsed = parse_bucket_url("https://my-bucket.s3.eu-central-1.amazonaws.com").unwrap();
        assert_eq!(parsed.bucket, "my-bucket");
        assert!(parsed.endpoint.is_empty());

        let path = parse_bucket_url("https://s3.us-west-2.amazonaws.com/my-bucket").unwrap();
        assert_eq!(path.bucket, "my-bucket");
    }

    #[test]
    fn reads_yandex_bucket_url() {
        let parsed = parse_bucket_url("https://my-bucket.storage.yandexcloud.net").unwrap();
        assert_eq!(parsed.bucket, "my-bucket");
        assert_eq!(parsed.endpoint, "https://storage.yandexcloud.net");
    }

    #[test]
    fn reads_timeweb_storage_url() {
        let endpoint = parse_bucket_url("https://s3.twcstorage.ru").unwrap();
        assert!(endpoint.bucket.is_empty());
        assert_eq!(endpoint.endpoint, "https://s3.twcstorage.ru");

        let path = parse_bucket_url("https://s3.twcstorage.ru/my-bucket").unwrap();
        assert_eq!(path.bucket, "my-bucket");
        assert_eq!(path.endpoint, "https://s3.twcstorage.ru");
    }

    #[test]
    fn strips_bucket_from_virtual_hosted_url() {
        let parsed = parse_bucket_url("https://my-bucket.s3.ru-1.storage.selcloud.ru").unwrap();
        assert_eq!(
            endpoint_for_bucket(&parsed.endpoint, "my-bucket"),
            "https://s3.ru-1.storage.selcloud.ru"
        );

        let spaces = parse_bucket_url("https://my-bucket.nyc3.digitaloceanspaces.com").unwrap();
        assert_eq!(
            endpoint_for_bucket(&spaces.endpoint, "my-bucket"),
            "https://nyc3.digitaloceanspaces.com"
        );
    }

    #[test]
    fn builds_virtual_host_target_for_digitalocean() {
        let config = S3Settings {
            endpoint: "https://nyc3.digitaloceanspaces.com".into(),
            bucket: "my-bucket".into(),
            region: "nyc3".into(),
            ..S3Settings::default()
        };
        let (url, host, uri) =
            object_target(&config, "tandem/files/a.png", Addressing::Virtual).unwrap();
        assert_eq!(host, "my-bucket.nyc3.digitaloceanspaces.com");
        assert_eq!(uri, "/tandem/files/a.png");
        assert_eq!(url, "https://my-bucket.nyc3.digitaloceanspaces.com/tandem/files/a.png");
        assert_eq!(
            addressing_order(&config),
            vec![Addressing::Virtual, Addressing::Path]
        );
    }

    #[test]
    fn reads_virtual_hosted_provider_urls() {
        let selectel = parse_bucket_url("https://my-bucket.s3.ru-1.storage.selcloud.ru").unwrap();
        assert_eq!(selectel.bucket, "my-bucket");
        assert_eq!(selectel.endpoint, "https://s3.ru-1.storage.selcloud.ru");

        let beget = parse_bucket_url("https://my-bucket.s3.ru1.storage.beget.cloud").unwrap();
        assert_eq!(beget.bucket, "my-bucket");
        assert_eq!(beget.endpoint, "https://s3.ru1.storage.beget.cloud");

        let spaces = parse_bucket_url("https://nyc3.digitaloceanspaces.com").unwrap();
        assert!(spaces.bucket.is_empty());
        assert_eq!(spaces.endpoint, "https://nyc3.digitaloceanspaces.com");
    }

    #[test]
    fn keeps_r2_account_endpoint_without_bucket() {
        let service = parse_bucket_url("https://abc123.r2.cloudflarestorage.com").unwrap();
        assert!(service.bucket.is_empty());
        assert_eq!(service.endpoint, "https://abc123.r2.cloudflarestorage.com");

        let eu = parse_bucket_url("https://abc123.eu.r2.cloudflarestorage.com").unwrap();
        assert!(eu.bucket.is_empty());
        assert_eq!(eu.endpoint, "https://abc123.eu.r2.cloudflarestorage.com");

        let bucket = parse_bucket_url("https://my-bucket.abc123.eu.r2.cloudflarestorage.com").unwrap();
        assert_eq!(bucket.bucket, "my-bucket");
        assert_eq!(bucket.endpoint, "https://abc123.eu.r2.cloudflarestorage.com");
    }

    #[test]
    fn builds_virtual_host_target_for_selectel() {
        let config = S3Settings {
            endpoint: "https://s3.ru-1.storage.selcloud.ru".into(),
            bucket: "my-bucket".into(),
            region: "ru-1".into(),
            ..S3Settings::default()
        };
        let (url, host, uri) =
            object_target(&config, "tandem/files/a.png", Addressing::Virtual).unwrap();
        assert_eq!(host, "my-bucket.s3.ru-1.storage.selcloud.ru");
        assert_eq!(uri, "/tandem/files/a.png");
        assert_eq!(url, "https://my-bucket.s3.ru-1.storage.selcloud.ru/tandem/files/a.png");
        assert_eq!(
            addressing_order(&config),
            vec![Addressing::Virtual, Addressing::Path]
        );
    }
}
