use crate::domain::file::NewStoredFile;
use crate::domain::memory::ChatAttachment;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub fn prepare_attachment(
    attachment: &ChatAttachment,
) -> Result<(NewStoredFile, Vec<u8>), String> {
    let id = Uuid::new_v4().to_string();
    let kind = normalize_kind(attachment.kind.trim())?;
    let name = {
        let trimmed = attachment.name.trim();
        if trimmed.is_empty() {
            "file".to_string()
        } else {
            trimmed.chars().take(180).collect()
        }
    };

    let mime = {
        let trimmed = attachment.mime.trim();
        if trimmed.is_empty() {
            default_mime(&kind)
        } else {
            trimmed.to_string()
        }
    };

    let as_base64 = is_base64_encoding(attachment.encoding.as_deref())
        || kind == "image"
        || kind == "video"
        || kind == "audio"
        || (kind == "file" && looks_like_base64(attachment.data.trim()));

    let bytes = if as_base64 {
        STANDARD
            .decode(attachment.data.trim())
            .map_err(|e| format!("Не удалось декодировать файл {name}: {e}"))?
    } else {
        attachment.data.as_bytes().to_vec()
    };

    if bytes.is_empty() && kind != "folder" {
        return Err(format!("Пустой файл: {name}"));
    }

    let ext = ext_for_name_or_mime(&name, &mime, &kind);
    let rel_path = format!("{id}.{ext}");
    let sha256 = hex_sha256(&bytes);
    Ok((
        NewStoredFile {
            id,
            kind,
            name,
            mime,
            size_bytes: bytes.len() as i64,
            sha256,
            rel_path,
        },
        bytes,
    ))
}

pub fn write_local_file(attachments_dir: &Path, rel_path: &str, bytes: &[u8]) -> Result<(), String> {
    let abs = attachments_dir.join(rel_path);
    if let Some(parent) = abs.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    }
    fs::write(&abs, bytes).map_err(|e| format!("Не удалось сохранить файл: {e}"))
}

pub fn remove_local_file(attachments_dir: &Path, rel_path: &str) -> Result<(), String> {
    let abs = attachments_dir.join(rel_path);
    if abs.exists() {
        fs::remove_file(&abs).map_err(|e| format!("Не удалось удалить файл: {e}"))?;
    }
    Ok(())
}

fn normalize_kind(raw: &str) -> Result<String, String> {
    match raw {
        "image" | "video" | "audio" | "file" | "folder" => Ok(raw.to_string()),
        other => Err(format!("Неизвестный тип вложения: {other}")),
    }
}

fn is_base64_encoding(value: Option<&str>) -> bool {
    matches!(
        value.map(|v| v.trim().to_ascii_lowercase()).as_deref(),
        Some("base64") | Some("b64")
    )
}

fn looks_like_base64(value: &str) -> bool {
    if value.len() < 32 || value.contains(' ') || value.contains('\n') {
        return false;
    }
    value
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=')
}

fn default_mime(kind: &str) -> String {
    match kind {
        "image" => "image/png".into(),
        "video" => "video/mp4".into(),
        "audio" => "audio/mpeg".into(),
        "folder" => "inode/directory".into(),
        _ => "application/octet-stream".into(),
    }
}

fn hex_sha256(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn ext_for_name_or_mime(name: &str, mime: &str, kind: &str) -> String {
    if let Some(ext) = PathBuf::from(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.trim().to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 12)
    {
        return sanitize_ext(&ext);
    }
    if let Some(ext) = ext_for_mime(mime) {
        return ext.to_string();
    }
    match kind {
        "image" => "png".into(),
        "video" => "mp4".into(),
        "audio" => "mp3".into(),
        "folder" => "txt".into(),
        _ => "bin".into(),
    }
}

fn sanitize_ext(ext: &str) -> String {
    ext.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_lowercase()
}

fn ext_for_mime(mime: &str) -> Option<&'static str> {
    match mime {
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/svg+xml" => Some("svg"),
        "image/bmp" => Some("bmp"),
        "image/heic" => Some("heic"),
        "video/mp4" => Some("mp4"),
        "video/webm" => Some("webm"),
        "video/quicktime" => Some("mov"),
        "video/x-msvideo" => Some("avi"),
        "video/x-matroska" => Some("mkv"),
        "audio/mpeg" => Some("mp3"),
        "audio/mp4" => Some("m4a"),
        "audio/wav" | "audio/x-wav" => Some("wav"),
        "audio/ogg" => Some("ogg"),
        "audio/flac" => Some("flac"),
        "audio/aac" => Some("aac"),
        "application/pdf" => Some("pdf"),
        "application/zip" => Some("zip"),
        "application/json" => Some("json"),
        "text/plain" => Some("txt"),
        "text/markdown" => Some("md"),
        "text/csv" => Some("csv"),
        "inode/directory" => Some("txt"),
        _ => None,
    }
}
