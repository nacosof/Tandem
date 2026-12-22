use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

use super::convert_video::find_ffmpeg;

const AUDIO_EXTS: &[&str] = &[
    "mp3", "wav", "flac", "aac", "ogg", "oga", "m4a", "opus", "wma", "aiff", "aif", "caf", "alac",
];

const OUTPUT_FORMATS: &[&str] = &["mp3", "wav", "flac", "aac", "ogg", "m4a"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedAudio {
    pub path: String,
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertedAudio {
    pub name: String,
    pub path: String,
}

#[tauri::command]
pub async fn pick_audio_file() -> Result<Option<PickedAudio>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Аудио")
        .add_filter("Аудио", AUDIO_EXTS)
        .pick_file()
        .await;
    let Some(file) = file else {
        return Ok(None);
    };
    preview_audio(file.path().to_path_buf()).map(Some)
}

#[tauri::command]
pub fn preview_audio_path(path: String) -> Result<PickedAudio, String> {
    preview_audio(PathBuf::from(path.trim()))
}

#[tauri::command]
pub async fn convert_audio_path(
    app: tauri::AppHandle,
    path: String,
    format: String,
) -> Result<ConvertedAudio, String> {
    tauri::async_runtime::spawn_blocking(move || convert_audio(&app, &path, &format))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn save_converted_audio(path: String, name: String) -> Result<Option<String>, String> {
    let source = PathBuf::from(path.trim());
    if !is_converted_temp(&source) || !source.is_file() {
        return Err("Сначала конвертируй аудио.".into());
    }
    let ext = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("mp3")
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

fn preview_audio(path: PathBuf) -> Result<PickedAudio, String> {
    ensure_audio_file(&path)?;
    Ok(PickedAudio {
        name: file_name(&path),
        path: path.display().to_string(),
    })
}

fn convert_audio(app: &tauri::AppHandle, path: &str, format: &str) -> Result<ConvertedAudio, String> {
    let source = PathBuf::from(path.trim());
    ensure_audio_file(&source)?;
    let format = format.trim().to_ascii_lowercase();
    if !OUTPUT_FORMATS.contains(&format.as_str()) {
        return Err("Этот формат пока не поддерживается.".into());
    }
    let ffmpeg = find_ffmpeg(app)?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("audio");
    let name = format!("{stem}.{format}");
    let output = std::env::temp_dir().join(format!("tandem-audio-{}.{}", Uuid::new_v4(), format));
    let mut command = Command::new(&ffmpeg);
    command
        .args(["-nostdin", "-hide_banner", "-y", "-i"])
        .arg(&source)
        .args(["-vn", "-map", "0:a:0"]);
    for arg in encode_args(&format) {
        command.arg(arg);
    }
    let result = command
        .arg(&output)
        .output()
        .map_err(|err| format!("Не удалось конвертировать аудио: {err}"))?;
    if !result.status.success() || !output.is_file() {
        let _ = std::fs::remove_file(&output);
        return Err(ffmpeg_error(&result.stderr));
    }
    Ok(ConvertedAudio {
        name,
        path: output.display().to_string(),
    })
}

fn encode_args(format: &str) -> Vec<&'static str> {
    match format {
        "mp3" => vec!["-c:a", "libmp3lame", "-q:a", "2"],
        "wav" => vec!["-c:a", "pcm_s16le"],
        "flac" => vec!["-c:a", "flac"],
        "aac" => vec!["-c:a", "aac", "-b:a", "192k", "-f", "adts"],
        "ogg" => vec!["-c:a", "libvorbis", "-q:a", "5"],
        _ => vec!["-c:a", "aac", "-b:a", "192k"],
    }
}

fn ensure_audio_file(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Err("Файл не найден.".into());
    }
    if !is_audio_name(&file_name(path)) {
        return Err("Можно выбрать только аудио.".into());
    }
    Ok(())
}

fn is_audio_name(name: &str) -> bool {
    let ext = Path::new(name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    AUDIO_EXTS.contains(&ext.as_str())
}

fn is_converted_temp(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    name.starts_with("tandem-audio-") && path.starts_with(std::env::temp_dir())
}

fn ffmpeg_error(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let line = text
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("Не удалось конвертировать аудио.");
    format!("Не удалось конвертировать аудио: {line}")
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("audio")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_audio_names() {
        assert!(!is_audio_name("clip.mp4"));
        assert!(!is_audio_name("photo.png"));
        assert!(is_audio_name("song.MP3"));
        assert!(is_audio_name("track.flac"));
        assert!(is_audio_name("voice.m4a"));
    }

    #[test]
    fn converts_sample_audio_to_requested_formats() {
        let ffmpeg = locate_ffmpeg_for_test().expect("ffmpeg");
        let dir = std::env::temp_dir().join(format!("tandem-audio-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let source = dir.join("sample.wav");
        let made = Command::new(&ffmpeg)
            .args([
                "-nostdin", "-hide_banner", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.3",
                "-c:a", "pcm_s16le",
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
                .args(["-vn", "-map", "0:a:0"]);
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
