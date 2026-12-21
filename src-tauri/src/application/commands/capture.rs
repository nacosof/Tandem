use crate::domain::memory::{CaptureMemoryInput, MemoryItem};
use crate::domain::provider::find_meta;
use crate::infrastructure::{llm, sqlite, storage};
use crate::state::AppState;
use chrono::Utc;
use tauri::State;

const KINDS: &[&str] = &["note", "idea", "chat", "doc", "link", "voice", "photo", "vault"];

#[tauri::command]
pub async fn capture_memory(
    state: State<'_, AppState>,
    input: CaptureMemoryInput,
) -> Result<MemoryItem, String> {
    let body = input.body.trim().to_string();
    if body.is_empty() && input.attachments.is_empty() {
        return Err("Добавь текст или файл.".into());
    }
    if input.attachments.len() > 40 {
        return Err("Слишком много вложений (максимум 40).".into());
    }

    let composed = compose_body(&body, &input.attachments);
    let forced_kind = normalize_kind(input.kind.as_deref());
    let title_hint = input
        .title
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(96).collect());

    let heuristic_kind = heuristic_kind(&composed, &input.attachments);
    let (_kind, title) = resolve_meta(
        &state,
        &composed,
        forced_kind.clone(),
        heuristic_kind.clone(),
        title_hint,
    )
    .await?;
    let tags = input
        .tags
        .as_deref()
        .map(crate::domain::memory::normalize_tags)
        .filter(|value| !value.is_empty())
        .or_else(|| forced_kind.clone())
        .unwrap_or(heuristic_kind);

    let mut stored_files = Vec::with_capacity(input.attachments.len());
    for item in &input.attachments {
        stored_files.push(storage::store_attachment(state.inner(), item).await?);
    }

    let memory = MemoryItem {
        id: uuid::Uuid::new_v4().to_string(),
        kind: "vault".into(),
        title,
        body: composed,
        created_at: Utc::now().to_rfc3339(),
        related: String::new(),
        tags,
    };

    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::insert_item(&conn, &memory).map_err(|e| e.to_string())?;

        for stored_file in &stored_files {
            let saved = sqlite::insert_file(&conn, stored_file, None, None)
                .map_err(|e| e.to_string())?;
            sqlite::set_file_memory_id(&conn, &saved.id, &memory.id).map_err(|e| e.to_string())?;
        }
    }

    storage::sync_if_enabled(state.inner()).await;
    Ok(memory)
}

async fn resolve_meta(
    state: &State<'_, AppState>,
    body: &str,
    forced_kind: Option<String>,
    heuristic_kind: String,
    title_hint: Option<String>,
) -> Result<(String, String), String> {
    if let (Some(kind), Some(title)) = (forced_kind.clone(), title_hint.clone()) {
        return Ok((kind, title));
    }

    let fallback_title = title_hint
        .clone()
        .unwrap_or_else(|| provisional_title(body));

    let Some((meta, config)) = active_provider(state)? else {
        return Ok((
            forced_kind.unwrap_or(heuristic_kind),
            fallback_title,
        ));
    };

    match classify_with_llm(&meta, &config, body, forced_kind.as_deref()).await {
        Ok((kind, title)) => {
            let kind = forced_kind.unwrap_or(kind);
            let title = title_hint.unwrap_or(title);
            Ok((kind, title))
        }
        Err(_) => Ok((
            forced_kind.unwrap_or(heuristic_kind),
            fallback_title,
        )),
    }
}

fn active_provider(
    state: &State<'_, AppState>,
) -> Result<Option<(crate::domain::provider::ProviderMeta, crate::domain::provider::ProviderConfig)>, String>
{
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let Some(active_id) = sqlite::get_active_provider_id(&conn).map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let Some(meta) = find_meta(&active_id) else {
        return Ok(None);
    };
    let config = sqlite::get_config(&conn, &active_id).map_err(|e| e.to_string())?;
    if meta.key_required && config.api_key.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some((meta, config)))
}

async fn classify_with_llm(
    meta: &crate::domain::provider::ProviderMeta,
    config: &crate::domain::provider::ProviderConfig,
    body: &str,
    forced_kind: Option<&str>,
) -> Result<(String, String), String> {
    let snippet: String = body.chars().take(2500).collect();
    let kind_rule = if let Some(kind) = forced_kind {
        format!("Тип уже выбран пользователем: {kind}. Верни его как kind.")
    } else {
        "Выбери kind строго из списка: note, idea, chat, doc, link, voice, photo, vault.\n\
         vault — смешанное хранилище (разные типы файлов/медиа вместе, «мультипапка»).\n\
         Узкие типы (photo/note/…) — только если содержимое явно одного типа."
            .into()
    };
    let messages = vec![
        crate::domain::memory::ChatMessage {
            role: "system".into(),
            content: format!(
                "Ты классификатор личной памяти. {kind_rule}\n\
                 Придумай короткий title: 2-7 слов, без кавычек.\n\
                 Ответь только JSON: {{\"kind\":\"note\",\"title\":\"...\"}}"
            ),
            images: Vec::new(),
        },
        crate::domain::memory::ChatMessage {
            role: "user".into(),
            content: snippet,
            images: Vec::new(),
        },
    ];
    let raw = llm::chat_completion(meta, config, &messages).await?;
    parse_classify_json(&raw)
}

fn parse_classify_json(raw: &str) -> Result<(String, String), String> {
    let trimmed = raw.trim();
    let start = trimmed.find('{').ok_or_else(|| "bad classify json".to_string())?;
    let end = trimmed.rfind('}').ok_or_else(|| "bad classify json".to_string())?;
    let slice = &trimmed[start..=end];
    let value: serde_json::Value =
        serde_json::from_str(slice).map_err(|e| e.to_string())?;
    let kind = value
        .get("kind")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|v| KINDS.contains(v))
        .unwrap_or("note")
        .to_string();
    let title = value
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| v.chars().take(64).collect::<String>())
        .ok_or_else(|| "empty title".to_string())?;
    Ok((kind, title))
}

fn normalize_kind(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim().to_ascii_lowercase();
    if value.is_empty() || value == "auto" {
        return None;
    }
    KINDS
        .iter()
        .find(|kind| **kind == value)
        .map(|kind| (*kind).to_string())
}

fn heuristic_kind(body: &str, attachments: &[crate::domain::memory::ChatAttachment]) -> String {
    let has_text = !body.trim().is_empty();
    let has_image = attachments.iter().any(|item| item.kind == "image");
    let has_video = attachments.iter().any(|item| item.kind == "video");
    let has_audio = attachments.iter().any(|item| item.kind == "audio");
    let has_file = attachments
        .iter()
        .any(|item| item.kind == "file" || item.kind == "folder");
    let media_kinds = [has_image, has_video, has_audio, has_file]
        .into_iter()
        .filter(|v| *v)
        .count();

    if media_kinds >= 2 || (has_text && media_kinds >= 1 && (has_file || has_audio || has_video)) {
        return "vault".into();
    }
    if attachments.len() >= 3 {
        return "vault".into();
    }
    if has_image || has_video {
        return "photo".into();
    }
    if has_audio || has_file {
        return "vault".into();
    }
    let text = body.trim();
    if is_url(text) {
        return "link".into();
    }
    let lower = text.to_ascii_lowercase();
    if lower.contains("http://") || lower.contains("https://") {
        return "link".into();
    }
    if text.chars().count() > 1800 {
        return "doc".into();
    }
    if looks_like_idea(text) {
        return "idea".into();
    }
    if looks_like_chat(text) {
        return "chat".into();
    }
    "note".into()
}

fn looks_like_idea(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("идея")
        || lower.contains("idea")
        || lower.starts_with("что если")
        || lower.starts_with("what if")
}

fn looks_like_chat(text: &str) -> bool {
    text.lines().filter(|line| line.contains(':')).count() >= 3
}

fn is_url(text: &str) -> bool {
    let t = text.trim();
    (t.starts_with("http://") || t.starts_with("https://")) && !t.contains(char::is_whitespace)
}

fn provisional_title(body: &str) -> String {
    let line = body
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with('['))
        .unwrap_or("Без названия");
    line.chars().take(48).collect()
}

fn compose_body(
    message: &str,
    attachments: &[crate::domain::memory::ChatAttachment],
) -> String {
    let mut parts = Vec::new();
    if !message.is_empty() {
        parts.push(message.to_string());
    }
    for item in attachments {
        let name = {
            let trimmed = item.name.trim();
            if trimmed.is_empty() {
                "file"
            } else {
                trimmed
            }
        };
        match item.kind.as_str() {
            "image" => parts.push(format!("[photo: {name}]")),
            "video" => parts.push(format!("[video: {name}]")),
            "audio" => parts.push(format!("[audio: {name}]")),
            "folder" => parts.push(format!("[folder: {name}]")),
            _ => parts.push(format!("[file: {name}]")),
        }
    }
    parts.join("\n\n")
}
