use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
use serde::Serialize;
use std::io::Cursor;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedImage {
    pub path: String,
    pub name: String,
    pub preview: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertedImage {
    pub name: String,
    pub mime: String,
    pub data: String,
}

#[tauri::command]
pub async fn pick_image_file() -> Result<Option<PickedImage>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Фото")
        .add_filter(
            "Изображения",
            &[
                "png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff", "avif", "ico", "heic",
                "heif", "svg",
            ],
        )
        .pick_file()
        .await;
    let Some(file) = file else {
        return Ok(None);
    };
    let path = file.path().to_path_buf();
    let image = load_image_path(&path)?;
    Ok(Some(PickedImage {
        name: file_name(&path),
        preview: preview_data_url(&image)?,
        path: path.display().to_string(),
    }))
}

#[tauri::command]
pub fn preview_image_path(path: String) -> Result<PickedImage, String> {
    let path = PathBuf::from(path.trim());
    let image = load_image_path(&path)?;
    Ok(PickedImage {
        name: file_name(&path),
        preview: preview_data_url(&image)?,
        path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn preview_image_bytes(name: String, data: String) -> Result<PickedImage, String> {
    let bytes = decode_base64(&data)?;
    let image = load_image_bytes(&bytes, &name)?;
    Ok(PickedImage {
        path: String::new(),
        name,
        preview: preview_data_url(&image)?,
    })
}

#[tauri::command]
pub fn convert_image_path(path: String, format: String) -> Result<ConvertedImage, String> {
    let path = PathBuf::from(path.trim());
    let image = load_image_path(&path)?;
    encode_converted(&image, &file_name(&path), &format)
}

#[tauri::command]
pub fn convert_image_bytes(name: String, data: String, format: String) -> Result<ConvertedImage, String> {
    let bytes = decode_base64(&data)?;
    let image = load_image_bytes(&bytes, &name)?;
    encode_converted(&image, &name, &format)
}

#[tauri::command]
pub async fn save_converted_image(name: String, data: String) -> Result<Option<String>, String> {
    let bytes = decode_base64(&data)?;
    let ext = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("png")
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
    std::fs::write(file.path(), bytes).map_err(|err| err.to_string())?;
    Ok(Some(file.path().display().to_string()))
}

fn encode_converted(image: &DynamicImage, source_name: &str, format: &str) -> Result<ConvertedImage, String> {
    let format = format.trim().to_ascii_lowercase();
    let stem = Path::new(source_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("image");
    let (ext, mime, bytes) = match format.as_str() {
        "png" => ("png", "image/png", encode_format(image, ImageFormat::Png)?),
        "jpg" | "jpeg" => ("jpg", "image/jpeg", encode_jpeg(image)?),
        "webp" => ("webp", "image/webp", encode_format(image, ImageFormat::WebP)?),
        "avif" => ("avif", "image/avif", encode_format(image, ImageFormat::Avif)?),
        "gif" => ("gif", "image/gif", encode_format(image, ImageFormat::Gif)?),
        "bmp" => ("bmp", "image/bmp", encode_format(image, ImageFormat::Bmp)?),
        "tiff" | "tif" => ("tiff", "image/tiff", encode_format(image, ImageFormat::Tiff)?),
        "ico" => ("ico", "image/x-icon", encode_ico(image)?),
        "svg" => ("svg", "image/svg+xml", encode_svg(image)?),
        _ => return Err("Этот формат пока не поддерживается.".into()),
    };
    Ok(ConvertedImage {
        name: format!("{stem}.{ext}"),
        mime: mime.into(),
        data: STANDARD.encode(bytes),
    })
}

fn encode_format(image: &DynamicImage, format: ImageFormat) -> Result<Vec<u8>, String> {
    let mut bytes = Cursor::new(Vec::new());
    image
        .write_to(&mut bytes, format)
        .map_err(|err| format!("Не удалось сохранить изображение: {err}"))?;
    Ok(bytes.into_inner())
}

fn encode_jpeg(image: &DynamicImage) -> Result<Vec<u8>, String> {
    let flat = flatten_alpha(image);
    let mut bytes = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut bytes, 90);
    encoder
        .encode_image(&flat)
        .map_err(|err| format!("Не удалось сохранить JPG: {err}"))?;
    Ok(bytes)
}

fn encode_ico(image: &DynamicImage) -> Result<Vec<u8>, String> {
    let icon = if image.width() > 256 || image.height() > 256 {
        image.resize(256, 256, FilterType::Lanczos3)
    } else {
        image.clone()
    };
    encode_format(&icon, ImageFormat::Ico)
}

fn encode_svg(image: &DynamicImage) -> Result<Vec<u8>, String> {
    let png = encode_format(image, ImageFormat::Png)?;
    let svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\"><image href=\"data:image/png;base64,{data}\" width=\"{w}\" height=\"{h}\"/></svg>\n",
        w = image.width(),
        h = image.height(),
        data = STANDARD.encode(png),
    );
    Ok(svg.into_bytes())
}

fn flatten_alpha(image: &DynamicImage) -> DynamicImage {
    let rgba = image.to_rgba8();
    let mut flat = RgbaImage::new(rgba.width(), rgba.height());
    for (x, y, pixel) in rgba.enumerate_pixels() {
        let alpha = pixel[3] as f32 / 255.0;
        let blend = |channel: u8| ((channel as f32) * alpha + 255.0 * (1.0 - alpha)).round() as u8;
        flat.put_pixel(
            x,
            y,
            Rgba([blend(pixel[0]), blend(pixel[1]), blend(pixel[2]), 255]),
        );
    }
    DynamicImage::ImageRgba8(flat)
}

fn preview_data_url(image: &DynamicImage) -> Result<String, String> {
    let preview = if image.width() > 720 || image.height() > 720 {
        image.resize(720, 720, FilterType::Triangle)
    } else {
        image.clone()
    };
    let bytes = encode_format(&preview, ImageFormat::Png)?;
    Ok(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}

fn load_image_path(path: &Path) -> Result<DynamicImage, String> {
    if !path.is_file() {
        return Err("Файл не найден.".into());
    }
    if !is_photo_name(&file_name(path)) {
        return Err("Можно выбрать только фото.".into());
    }
    match image::open(path) {
        Ok(image) => Ok(image),
        Err(err) => decode_fallback(path).map_err(|_| format!("Не удалось открыть изображение: {err}")),
    }
}

fn load_image_bytes(bytes: &[u8], name: &str) -> Result<DynamicImage, String> {
    if !is_photo_name(name) {
        return Err("Можно выбрать только фото.".into());
    }
    match image::load_from_memory(bytes) {
        Ok(image) => Ok(image),
        Err(err) => {
            let temp = std::env::temp_dir().join(format!("tandem-convert-{}", safe_name(name)));
            std::fs::write(&temp, bytes).map_err(|write_err| write_err.to_string())?;
            let decoded = decode_fallback(&temp);
            let _ = std::fs::remove_file(&temp);
            decoded.map_err(|_| format!("Не удалось открыть изображение: {err}"))
        }
    }
}

fn is_photo_name(name: &str) -> bool {
    let ext = Path::new(name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "tif" | "tiff" | "avif" | "ico" | "heic" | "heif" | "svg"
    )
}

fn decode_fallback(path: &Path) -> Result<DynamicImage, String> {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext != "heic" && ext != "heif" && ext != "avif" {
        return Err("Формат не поддерживается.".into());
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::env::temp_dir().join(format!("tandem-preview-{}.png", safe_name(&file_name(path))));
        let status = std::process::Command::new("sips")
            .args(["-s", "format", "png", &path.display().to_string(), "--out"])
            .arg(&out)
            .status()
            .map_err(|err| err.to_string())?;
        if !status.success() {
            return Err("Не удалось открыть изображение.".into());
        }
        let image = image::open(&out).map_err(|err| err.to_string());
        let _ = std::fs::remove_file(&out);
        return image;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Err("Этот формат на этой системе не открывается.".into())
    }
}

fn decode_base64(data: &str) -> Result<Vec<u8>, String> {
    let payload = data
        .split_once(',')
        .map(|(_, value)| value)
        .unwrap_or(data)
        .trim();
    STANDARD
        .decode(payload)
        .map_err(|_| "Не удалось прочитать файл.".into())
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("image")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};

    #[test]
    fn rejects_non_photo_names() {
        assert!(!is_photo_name("notes.txt"));
        assert!(!is_photo_name("clip.mp4"));
        assert!(!is_photo_name("archive.zip"));
        assert!(is_photo_name("photo.JPG"));
        assert!(is_photo_name("shot.heic"));
    }

    #[test]
    fn converts_photo_to_requested_formats() {
        let mut pixels = RgbaImage::new(8, 6);
        for pixel in pixels.pixels_mut() {
            *pixel = Rgba([40, 120, 200, 255]);
        }
        let image = DynamicImage::ImageRgba8(pixels);
        for format in ["png", "jpg", "webp", "avif", "gif", "svg", "bmp", "tiff", "ico"] {
            let converted = encode_converted(&image, "photo.png", format).expect(format);
            assert!(converted.name.ends_with(&format!(".{format}")));
            let bytes = STANDARD.decode(converted.data).expect("base64");
            assert!(!bytes.is_empty(), "{format}");
            if format == "svg" {
                let text = String::from_utf8(bytes).expect("svg");
                assert!(text.contains("<svg"));
            } else if format == "avif" {
                assert!(bytes.windows(4).any(|chunk| chunk == b"ftyp"), "avif");
                let temp = std::env::temp_dir().join("tandem-test.avif");
                std::fs::write(&temp, &bytes).expect("write avif");
                load_image_path(&temp).unwrap_or_else(|err| panic!("avif: {err}"));
                let _ = std::fs::remove_file(&temp);
            } else {
                image::load_from_memory(&bytes).unwrap_or_else(|err| panic!("{format}: {err}"));
            }
        }
    }
}

fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '.' { ch } else { '_' })
        .collect();
    if cleaned.is_empty() {
        "image".into()
    } else {
        cleaned
    }
}
