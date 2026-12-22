use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;
use uuid::Uuid;

const VIDEO_EXTS: &[&str] = &[
    "mp4", "m4v", "mov", "webm", "mkv", "avi", "wmv", "flv", "mpg", "mpeg", "mpe", "3gp", "3g2",
    "ts", "mts", "m2ts", "ogv", "ogg", "vob", "f4v", "asf",
];

const OUTPUT_FORMATS: &[&str] = &["mp4", "mov", "webm", "mkv", "avi", "m4v", "wmv", "mpg", "3gp"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedVideo {
    pub path: String,
    pub name: String,
    pub preview: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertedVideo {
    pub name: String,
    pub path: String,
}

#[tauri::command]
pub async fn pick_video_file(app: tauri::AppHandle) -> Result<Option<PickedVideo>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Видео")
        .add_filter("Видео", VIDEO_EXTS)
        .pick_file()
        .await;
    let Some(file) = file else {
        return Ok(None);
    };
    preview_video(app, file.path().to_path_buf()).map(Some)
}

#[tauri::command]
pub async fn preview_video_path(app: tauri::AppHandle, path: String) -> Result<PickedVideo, String> {
    preview_video(app, PathBuf::from(path.trim()))
}

#[tauri::command]
pub async fn convert_video_path(
    app: tauri::AppHandle,
    path: String,
    format: String,
) -> Result<ConvertedVideo, String> {
    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || convert_video(&app_handle, &path, &format))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn save_converted_video(path: String, name: String) -> Result<Option<String>, String> {
    let source = PathBuf::from(path.trim());
    if !is_converted_temp(&source) || !source.is_file() {
        return Err("Сначала конвертируй видео.".into());
    }
    let ext = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("mp4")
        .to_string();
    let file = rfd::AsyncFileDialog::new()
        .set_title("Сохранить")
        .set_file_name(&name)
        .add_filter(ext.to_uppercase(), &[ext.as_str()])
        .save_file()
        .await;
    let Some(file) = file else {
        return Ok(None);
    };
    std::fs::copy(&source, file.path()).map_err(|err| err.to_string())?;
    let _ = std::fs::remove_file(&source);
    Ok(Some(file.path().display().to_string()))
}

fn preview_video(app: tauri::AppHandle, path: PathBuf) -> Result<PickedVideo, String> {
    ensure_video_file(&path)?;
    let ffmpeg = find_ffmpeg(&app)?;
    let thumb = std::env::temp_dir().join(format!("tandem-video-preview-{}.jpg", Uuid::new_v4()));
    let output = Command::new(&ffmpeg)
        .args(["-nostdin", "-hide_banner", "-y", "-ss", "0.1", "-i"])
        .arg(&path)
        .args(["-frames:v", "1", "-vf", "scale=720:-2"])
        .arg(&thumb)
        .output()
        .map_err(|err| format!("Не удалось открыть видео: {err}"))?;
    if !output.status.success() || !thumb.is_file() {
        let _ = std::fs::remove_file(&thumb);
        return Err("Не удалось открыть видео.".into());
    }
    let bytes = std::fs::read(&thumb).map_err(|err| err.to_string())?;
    let _ = std::fs::remove_file(&thumb);
    Ok(PickedVideo {
        name: file_name(&path),
        preview: format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)),
        path: path.display().to_string(),
    })
}

fn convert_video(app: &tauri::AppHandle, path: &str, format: &str) -> Result<ConvertedVideo, String> {
    let source = PathBuf::from(path.trim());
    ensure_video_file(&source)?;
    let format = format.trim().to_ascii_lowercase();
    if !OUTPUT_FORMATS.contains(&format.as_str()) {
        return Err("Этот формат пока не поддерживается.".into());
    }
    let ffmpeg = find_ffmpeg(app)?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("video");
    let name = format!("{stem}.{format}");
    let output = std::env::temp_dir().join(format!("tandem-video-{}.{}", Uuid::new_v4(), format));
    let mut command = Command::new(&ffmpeg);
    command
        .args(["-nostdin", "-hide_banner", "-y", "-i"])
        .arg(&source)
        .args(["-map", "0:v:0", "-map", "0:a:0?"]);
    for arg in encode_args(&format) {
        command.arg(arg);
    }
    let result = command
        .arg(&output)
        .output()
        .map_err(|err| format!("Не удалось конвертировать видео: {err}"))?;
    if !result.status.success() || !output.is_file() {
        let _ = std::fs::remove_file(&output);
        return Err(ffmpeg_error(&result.stderr));
    }
    Ok(ConvertedVideo {
        name,
        path: output.display().to_string(),
    })
}

fn encode_args(format: &str) -> Vec<&'static str> {
    match format {
        "webm" => vec![
            "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", "-row-mt", "1", "-cpu-used", "4",
            "-c:a", "libopus",
        ],
        "avi" => vec!["-c:v", "mpeg4", "-q:v", "5", "-c:a", "libmp3lame"],
        "wmv" => vec!["-c:v", "wmv2", "-c:a", "wmav2"],
        "mpg" => vec!["-c:v", "mpeg2video", "-c:a", "mp2"],
        "3gp" => vec![
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-profile:v", "baseline", "-c:a", "aac", "-ar", "44100",
        ],
        _ => vec![
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a",
            "aac", "-movflags", "+faststart",
        ],
    }
}

pub(crate) fn find_ffmpeg(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(explicit) = std::env::var("TANDEM_FFMPEG") {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            return Ok(path);
        }
    }
    let names = ffmpeg_names();
    if let Ok(dir) = app.path().resource_dir() {
        for name in names {
            for candidate in [dir.join(name), dir.join("resources").join(name)] {
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }
    let mut roots = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            roots.push(dir.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    for root in roots {
        let mut dir = root;
        for _ in 0..6 {
            for name in names {
                let bundled = dir.join("node_modules").join("ffmpeg-static").join(name);
                if bundled.is_file() {
                    return Ok(bundled);
                }
                let local = dir.join("src-tauri").join("resources").join(name);
                if local.is_file() {
                    return Ok(local);
                }
            }
            if !dir.pop() {
                break;
            }
        }
    }
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }
    for candidate in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"] {
        let path = PathBuf::from(candidate);
        if path.is_file() {
            return Ok(path);
        }
    }
    Err("Не найден конвертер видео.".into())
}

fn ffmpeg_names() -> &'static [&'static str] {
    if cfg!(windows) {
        &["ffmpeg.exe"]
    } else {
        &["ffmpeg"]
    }
}

fn ensure_video_file(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Err("Файл не найден.".into());
    }
    if !is_video_name(&file_name(path)) {
        return Err("Можно выбрать только видео.".into());
    }
    Ok(())
}

fn is_video_name(name: &str) -> bool {
    let ext = Path::new(name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    VIDEO_EXTS.contains(&ext.as_str())
}

fn is_converted_temp(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    name.starts_with("tandem-video-") && path.starts_with(std::env::temp_dir())
}

fn ffmpeg_error(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let line = text
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("Не удалось конвертировать видео.");
    format!("Не удалось конвертировать видео: {line}")
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("video")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_video_names() {
        assert!(!is_video_name("photo.png"));
        assert!(!is_video_name("notes.txt"));
        assert!(is_video_name("clip.MP4"));
        assert!(is_video_name("movie.mkv"));
        assert!(is_video_name("old.avi"));
    }

    #[test]
    fn converts_sample_video_to_requested_formats() {
        let ffmpeg = locate_ffmpeg_for_test().expect("ffmpeg");
        let dir = std::env::temp_dir().join(format!("tandem-video-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let source = dir.join("sample.mp4");
        let made = Command::new(&ffmpeg)
            .args([
                "-nostdin", "-hide_banner", "-y", "-f", "lavfi", "-i", "color=c=blue:s=64x64:d=0.4",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=0.4", "-c:v", "libx264", "-pix_fmt",
                "yuv420p", "-c:a", "aac", "-shortest",
            ])
            .arg(&source)
            .output()
            .expect("spawn ffmpeg");
        assert!(made.status.success(), "{}", String::from_utf8_lossy(&made.stderr));

        for format in OUTPUT_FORMATS {
            let output = dir.join(format!("out.{format}"));
            let mut command = Command::new(&ffmpeg);
            command
                .args(["-nostdin", "-hide_banner", "-y", "-i"])
                .arg(&source)
                .args(["-map", "0:v:0", "-map", "0:a:0?"]);
            for arg in encode_args(format) {
                command.arg(arg);
            }
            let converted = command.arg(&output).output().expect("convert");
            assert!(
                converted.status.success() && output.is_file(),
                "{format}: {}",
                String::from_utf8_lossy(&converted.stderr)
            );
            assert!(std::fs::metadata(&output).expect("meta").len() > 0, "{format}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn locate_ffmpeg_for_test() -> Option<PathBuf> {
        let mut dir = std::env::current_dir().ok()?;
        for _ in 0..6 {
            let candidate = dir.join("node_modules").join("ffmpeg-static").join("ffmpeg");
            if candidate.is_file() {
                return Some(candidate);
            }
            if !dir.pop() {
                break;
            }
        }
        None
    }
}
