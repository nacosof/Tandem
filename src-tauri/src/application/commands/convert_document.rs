use pdf_oxide::converters::docx_layout::to_docx_bytes_layout;
use pdf_oxide::rendering::{render_page, ImageFormat, RenderOptions};
use pdf_oxide::PdfDocument;
use serde::Serialize;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

const PDF_OUTPUTS: &[&str] = &["docx", "jpg", "png", "txt"];
const DOCX_OUTPUTS: &[&str] = &["pdf"];
const MAX_IMAGE_PAGES: usize = 200;
const IMAGE_DPI: u32 = 144;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedDocument {
    pub path: String,
    pub name: String,
    pub kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertedDocument {
    pub name: String,
    pub path: String,
}

#[tauri::command]
pub async fn pick_document_file(kind: Option<String>) -> Result<Option<PickedDocument>, String> {
    let kind = kind.unwrap_or_default();
    let mut dialog = rfd::AsyncFileDialog::new().set_title("Документ");
    dialog = match kind.as_str() {
        "pdf" => dialog.add_filter("PDF", &["pdf"]),
        "docx" => dialog.add_filter("DOCX", &["docx"]),
        _ => dialog.add_filter("Документы", &["pdf", "docx"]),
    };
    let file = dialog.pick_file().await;
    let Some(file) = file else {
        return Ok(None);
    };
    preview_document(file.path().to_path_buf()).map(Some)
}

#[tauri::command]
pub fn preview_document_path(path: String) -> Result<PickedDocument, String> {
    preview_document(PathBuf::from(path.trim()))
}

#[tauri::command]
pub async fn convert_document_path(path: String, format: String) -> Result<ConvertedDocument, String> {
    tauri::async_runtime::spawn_blocking(move || convert_document(&path, &format))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn save_converted_document(path: String, name: String) -> Result<Option<String>, String> {
    let source = PathBuf::from(path.trim());
    if !is_converted_temp(&source) || !source.is_file() {
        return Err("Сначала конвертируй документ.".into());
    }
    let ext = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("pdf")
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

fn preview_document(path: PathBuf) -> Result<PickedDocument, String> {
    let kind = document_kind(&path)?;
    Ok(PickedDocument {
        name: file_name(&path),
        path: path.display().to_string(),
        kind: kind.to_string(),
    })
}

fn convert_document(path: &str, format: &str) -> Result<ConvertedDocument, String> {
    let source = PathBuf::from(path.trim());
    let kind = document_kind(&source)?;
    let format = format.trim().to_ascii_lowercase();
    let allowed = if kind == "pdf" { PDF_OUTPUTS } else { DOCX_OUTPUTS };
    if !allowed.contains(&format.as_str()) {
        return Err("Этот формат для выбранного документа не подходит.".into());
    }

    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("document");

    let (name, bytes) = match (kind, format.as_str()) {
        ("pdf", "txt") => (format!("{stem}.txt"), pdf_to_txt(&source)?.into_bytes()),
        ("pdf", "docx") => (format!("{stem}.docx"), pdf_to_docx(&source)?),
        ("pdf", "png" | "jpg") => pdf_to_images(&source, stem, &format)?,
        ("docx", "pdf") => (format!("{stem}.pdf"), docx_to_pdf(&source)?),
        _ => return Err("Этот формат для выбранного документа не подходит.".into()),
    };

    let ext = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("bin");
    let output = std::env::temp_dir().join(format!("tandem-doc-{}.{}", Uuid::new_v4(), ext));
    std::fs::write(&output, bytes).map_err(|err| err.to_string())?;
    Ok(ConvertedDocument {
        name,
        path: output.display().to_string(),
    })
}

fn pdf_to_txt(path: &Path) -> Result<String, String> {
    let doc = open_pdf(path)?;
    let pages = doc.page_count().map_err(pdf_error)?;
    let mut parts = Vec::new();
    for index in 0..pages {
        let text = doc.extract_text(index).map_err(pdf_error)?;
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            parts.push(trimmed.to_string());
        }
    }
    if parts.is_empty() {
        return Err("В этом PDF нет текста.".into());
    }
    Ok(parts.join("\n\n"))
}

fn pdf_to_docx(path: &Path) -> Result<Vec<u8>, String> {
    let doc = open_pdf(path)?;
    to_docx_bytes_layout(&doc).map_err(pdf_error)
}

fn pdf_to_images(path: &Path, stem: &str, format: &str) -> Result<(String, Vec<u8>), String> {
    let doc = open_pdf(path)?;
    let pages = doc.page_count().map_err(pdf_error)?;
    if pages == 0 {
        return Err("В этом PDF нет страниц.".into());
    }
    if pages > MAX_IMAGE_PAGES {
        return Err(format!(
            "В PDF больше {MAX_IMAGE_PAGES} страниц. Конвертация в картинки для такого файла пока недоступна."
        ));
    }

    let mut options = RenderOptions::with_dpi(IMAGE_DPI);
    options.background = Some([1.0, 1.0, 1.0, 1.0]);
    if format == "jpg" {
        options = options.as_jpeg(88);
        options.background = Some([1.0, 1.0, 1.0, 1.0]);
    } else {
        options.format = ImageFormat::Png;
    }

    let mut rendered = Vec::with_capacity(pages);
    for index in 0..pages {
        let image = render_page(&doc, index, &options).map_err(pdf_error)?;
        rendered.push(image.data);
    }

    if rendered.len() == 1 {
        return Ok((format!("{stem}.{format}"), rendered.remove(0)));
    }

    let mut zip_bytes = Vec::new();
    {
        let mut zip = ZipWriter::new(std::io::Cursor::new(&mut zip_bytes));
        let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (index, data) in rendered.iter().enumerate() {
            let entry = format!("{stem}-{:03}.{format}", index + 1);
            zip.start_file(entry, options)
                .map_err(|err| format!("Не удалось собрать страницы: {err}"))?;
            zip.write_all(data)
                .map_err(|err| format!("Не удалось собрать страницы: {err}"))?;
        }
        zip.finish()
            .map_err(|err| format!("Не удалось собрать страницы: {err}"))?;
    }
    Ok((format!("{stem}-pages.zip"), zip_bytes))
}

fn docx_to_pdf(path: &Path) -> Result<Vec<u8>, String> {
    let result = office2pdf::convert(path).map_err(|err| format!("Не удалось конвертировать DOCX: {err}"))?;
    if result.pdf.is_empty() {
        return Err("Не удалось конвертировать DOCX.".into());
    }
    Ok(result.pdf)
}

fn open_pdf(path: &Path) -> Result<PdfDocument, String> {
    PdfDocument::open(path).map_err(pdf_error)
}

fn document_kind(path: &Path) -> Result<&'static str, String> {
    if !path.is_file() {
        return Err("Файл не найден.".into());
    }
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mut header = [0u8; 5];
    let mut file = File::open(path).map_err(|err| err.to_string())?;
    let read = std::io::Read::read(&mut file, &mut header).map_err(|err| err.to_string())?;
    match ext.as_str() {
        "pdf" if read >= 4 && header.starts_with(b"%PDF") => Ok("pdf"),
        "docx" if read >= 2 && header.starts_with(b"PK") => Ok("docx"),
        "pdf" | "docx" => Err("Этот файл не похож на PDF или DOCX.".into()),
        _ => Err("Можно выбрать только PDF или DOCX.".into()),
    }
}

fn is_converted_temp(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    name.starts_with("tandem-doc-") && path.starts_with(std::env::temp_dir())
}

fn pdf_error(err: impl std::fmt::Display) -> String {
    format!("Не удалось прочитать PDF: {err}")
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("document")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_other_document_names() {
        let dir = std::env::temp_dir().join(format!("tandem-doc-kind-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let txt = dir.join("notes.txt");
        std::fs::write(&txt, b"hello").expect("txt");
        assert!(document_kind(&txt).is_err());
        let fake = dir.join("notes.pdf");
        std::fs::write(&fake, b"not a pdf").expect("fake");
        assert!(document_kind(&fake).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn converts_pdf_and_docx() {
        let dir = std::env::temp_dir().join(format!("tandem-doc-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let pdf = dir.join("sample.pdf");
        std::fs::write(&pdf, sample_pdf()).expect("pdf");
        assert_eq!(document_kind(&pdf).expect("kind"), "pdf");

        let text = pdf_to_txt(&pdf).expect("txt");
        assert!(text.contains("Tandem PDF"), "{text}");

        let docx = pdf_to_docx(&pdf).expect("docx");
        assert!(docx.starts_with(b"PK"), "docx zip");
        let docx_path = dir.join("sample.docx");
        std::fs::write(&docx_path, &docx).expect("write docx");

        let (png_name, png) = pdf_to_images(&pdf, "sample", "png").expect("png");
        assert_eq!(png_name, "sample.png");
        assert!(png.starts_with(b"\x89PNG"), "png header");

        let two = dir.join("two.pdf");
        std::fs::write(&two, sample_pdf_pages(2)).expect("two page pdf");
        let (zip_name, zip_bytes) = pdf_to_images(&two, "two", "png").expect("zip");
        assert_eq!(zip_name, "two-pages.zip");
        assert!(zip_bytes.starts_with(b"PK"), "zip header");

        let (jpg_name, jpg) = pdf_to_images(&pdf, "sample", "jpg").expect("jpg");
        assert_eq!(jpg_name, "sample.jpg");
        assert!(jpg.starts_with(&[0xFF, 0xD8]), "jpg header");

        let converted = docx_to_pdf(&docx_path).expect("docx to pdf");
        assert!(converted.starts_with(b"%PDF"), "pdf header");

        let source_docx = dir.join("letter.docx");
        write_sample_docx(&source_docx);
        let from_docx = docx_to_pdf(&source_docx).expect("sample docx");
        assert!(from_docx.starts_with(b"%PDF"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    fn sample_pdf() -> Vec<u8> {
        sample_pdf_pages(1)
    }

    fn sample_pdf_pages(pages: usize) -> Vec<u8> {
        let content = "BT /F1 18 Tf 40 100 Td (Tandem PDF) Tj ET";
        let kids = (0..pages)
            .map(|index| format!("{} 0 R", 3 + index * 2))
            .collect::<Vec<_>>()
            .join(" ");
        let mut objects = vec![
            "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
            format!("<< /Type /Pages /Kids [{kids}] /Count {pages} >>"),
        ];
        let font_id = 3 + pages * 2;
        for index in 0..pages {
            let page_id = 3 + index * 2;
            let content_id = page_id + 1;
            objects.push(format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents {content_id} 0 R /Resources << /Font << /F1 {font_id} 0 R >> >> >>"
            ));
            objects.push(format!(
                "<< /Length {} >>\nstream\n{content}\nendstream",
                content.len()
            ));
        }
        objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string());
        let mut pdf = String::from("%PDF-1.4\n");
        let mut offsets = Vec::new();
        for (index, object) in objects.iter().enumerate() {
            offsets.push(pdf.len());
            pdf.push_str(&format!("{} 0 obj\n{object}\nendobj\n", index + 1));
        }
        let xref = pdf.len();
        pdf.push_str(&format!("xref\n0 {}\n", objects.len() + 1));
        pdf.push_str("0000000000 65535 f \n");
        for offset in offsets {
            pdf.push_str(&format!("{offset:010} 00000 n \n"));
        }
        pdf.push_str(&format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            objects.len() + 1
        ));
        pdf.into_bytes()
    }

    fn write_sample_docx(path: &Path) {
        let file = File::create(path).expect("docx file");
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let parts = [
            (
                "[Content_Types].xml",
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"#,
            ),
            (
                "_rels/.rels",
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#,
            ),
            (
                "word/document.xml",
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body><w:p><w:r><w:t>Tandem DOCX</w:t></w:r></w:p></w:body>
</w:document>"#,
            ),
        ];
        for (name, body) in parts {
            zip.start_file(name, options).expect("entry");
            zip.write_all(body.as_bytes()).expect("write");
        }
        zip.finish().expect("finish");
    }
}
