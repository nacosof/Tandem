use crate::domain::file::NewStoredFile;
use crate::domain::memory::ChatAttachment;
use crate::domain::storage::S3Settings;
use crate::infrastructure::sqlite;
use crate::infrastructure::storage::files::{prepare_attachment, remove_local_file, write_local_file};
use crate::infrastructure::storage::s3;
use crate::state::AppState;
use std::fs;
use std::path::Path;

const S3_PREFIX: &str = "s3:";

pub fn load_s3(state: &AppState) -> Result<S3Settings, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    read_s3(&conn)
}

pub fn read_s3(conn: &rusqlite::Connection) -> Result<S3Settings, String> {
    let mut settings = S3Settings::default();
    settings.enabled = sqlite::get_setting(conn, "s3_enabled")
        .map_err(|e| e.to_string())?
        .as_deref()
        == Some("1");
    settings.bucket_url = sqlite::get_setting(conn, "s3_bucket_url")
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    settings.endpoint = sqlite::get_setting(conn, "s3_endpoint")
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    settings.region = sqlite::get_setting(conn, "s3_region")
        .map_err(|e| e.to_string())?
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(settings.region);
    settings.bucket = sqlite::get_setting(conn, "s3_bucket")
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    settings.access_key = sqlite::get_setting(conn, "s3_access_key")
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    settings.secret_key = sqlite::get_setting(conn, "s3_secret_key")
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    settings.prefix = sqlite::get_setting(conn, "s3_prefix")
        .map_err(|e| e.to_string())?
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(settings.prefix);
    if settings.bucket_url.trim().is_empty() && !settings.bucket.trim().is_empty() {
        settings.bucket_url = synthesize_bucket_url(&settings);
    }
    Ok(settings)
}

fn synthesize_bucket_url(settings: &S3Settings) -> String {
    let bucket = settings.bucket.trim();
    let endpoint = settings.endpoint.trim().trim_end_matches('/');
    if endpoint.is_empty() {
        let region = settings.region.trim();
        if region.is_empty() || region == "us-east-1" {
            format!("https://{bucket}.s3.amazonaws.com")
        } else {
            format!("https://{bucket}.s3.{region}.amazonaws.com")
        }
    } else {
        format!("{endpoint}/{bucket}")
    }
}

pub fn save_s3(conn: &rusqlite::Connection, settings: &S3Settings) -> Result<(), String> {
    sqlite::set_setting(conn, "s3_enabled", if settings.enabled { "1" } else { "0" })
        .map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_bucket_url", settings.bucket_url.trim()).map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_endpoint", settings.endpoint.trim()).map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_region", settings.region.trim()).map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_bucket", settings.bucket.trim()).map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_access_key", settings.access_key.trim()).map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_secret_key", settings.secret_key.trim()).map_err(|e| e.to_string())?;
    sqlite::set_setting(conn, "s3_prefix", settings.prefix.trim()).map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn store_attachment(
    state: &AppState,
    attachment: &ChatAttachment,
) -> Result<NewStoredFile, String> {
    let (mut file, bytes) = prepare_attachment(attachment)?;
    let config = load_s3(state)?;
    if config.enabled {
        if !config.configured() {
            return Err("S3 включён, но подключение не заполнено.".into());
        }
        let key = s3::object_key(&config, &file.rel_path);
        s3::put_object(&config, &key, &bytes, &file.mime).await?;
        file.rel_path = format!("{S3_PREFIX}{key}");
    } else {
        write_local_file(&state.attachments_dir()?, &file.rel_path, &bytes)?;
    }
    Ok(file)
}

pub async fn read_stored_bytes_with_remote(
    state: &AppState,
    rel_path: &str,
    remote_path: &str,
) -> Result<Vec<u8>, String> {
    if let Some(key) = rel_path.strip_prefix(S3_PREFIX) {
        return read_s3_bytes(state, key).await;
    }
    let local = state.attachments_dir()?.join(rel_path);
    if local.exists() {
        return fs::read(&local).map_err(|e| format!("Не удалось прочитать файл: {e}"));
    }
    if let Some(key) = remote_path.strip_prefix(S3_PREFIX) {
        return read_s3_bytes(state, key).await;
    }
    Err("Не удалось прочитать файл.".into())
}

async fn read_s3_bytes(state: &AppState, key: &str) -> Result<Vec<u8>, String> {
    let config = load_s3(state)?;
    if !config.configured() {
        return Err("Файл лежит в S3, но подключение не настроено.".into());
    }
    s3::get_object(&config, key).await
}

pub async fn remove_stored_bytes(state: &AppState, rel_path: &str) -> Result<(), String> {
    if let Some(key) = rel_path.strip_prefix(S3_PREFIX) {
        let config = load_s3(state)?;
        if config.configured() {
            let _ = s3::delete_object(&config, key).await;
        }
        return Ok(());
    }
    remove_local_file(&state.attachments_dir()?, rel_path)
}

pub async fn move_local_file_to_s3(
    state: &AppState,
    config: &S3Settings,
    rel_path: &str,
    mime: &str,
) -> Result<Option<String>, String> {
    if rel_path.starts_with(S3_PREFIX) {
        return Ok(None);
    }
    let path = state.attachments_dir()?.join(rel_path);
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(&path).map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
    let key = s3::object_key(config, rel_path);
    s3::put_object(config, &key, &bytes, mime).await?;
    Ok(Some(format!("{S3_PREFIX}{key}")))
}

pub fn remove_local_after_move(attachments_dir: &Path, rel_path: &str) {
    let _ = fs::remove_file(attachments_dir.join(rel_path));
}

pub fn local_file_exists(attachments_dir: &Path, rel_path: &str) -> bool {
    !rel_path.starts_with(S3_PREFIX) && attachments_dir.join(rel_path).exists()
}
