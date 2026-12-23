use crate::domain::memory::{
    AskResult, ChatAttachment, ChatImage, ChatMessage, ChatResult, MemoryItem,
};
use crate::domain::provider::find_meta;
use crate::infrastructure::{llm, sqlite, storage};
use crate::state::AppState;
use chrono::{DateTime, Datelike, Duration, Local, TimeZone};
use tauri::State;

#[tauri::command]
pub async fn ask_memory(state: State<'_, AppState>, query: String) -> Result<AskResult, String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Err("Введите запрос к памяти.".into());
    }

    let now = Local::now();
    let timeline = timeline_range(&query, now);
    let (matched, catalog, provider) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let catalog = sqlite::list_items(&conn, None).map_err(|e| e.to_string())?;
        let matched = if let Some(range) = timeline.as_ref() {
            timeline_matches(&catalog, range, &query)
        } else {
            sqlite::search_items(&conn, &query).map_err(|e| e.to_string())?
        };
        let provider = active_provider(&conn)?;
        (matched, catalog, provider)
    };

    let fallback = if matched.is_empty() {
        timeline
            .as_ref()
            .map(|range| range.empty_answer.clone())
            .unwrap_or_else(|| format!("Ничего не нашлось по «{query}»."))
    } else if timeline.is_some() {
        format!("Сохранено записей: {}.", matched.len())
    } else {
        format!("Найдено записей: {}.", matched.len())
    };

    let Some((meta, config)) = provider else {
        return Ok(AskResult {
            query,
            answer: fallback,
            items: matched,
        });
    };

    let context_items = if timeline.is_some() {
        matched.iter().take(40).cloned().collect()
    } else if catalog.len() <= 24 {
        catalog
    } else if matched.is_empty() {
        catalog.into_iter().take(24).collect()
    } else {
        matched.clone()
    };

    let context = memory_context(&context_items, 500);
    let today = now.format("%d.%m.%Y %H:%M").to_string();

    let messages = vec![
        ChatMessage {
            role: "system".into(),
            content: format!(
                "Ты помогаешь искать по личной памяти и Timeline. Сейчас {today}.\n\
                 У каждой записи указано время сохранения.\n\
                 Если пользователь спрашивает, что сохранено сегодня, вчера, позавчера или в другой день, отвечай по этому времени.\n\
                 Ответь на запрос пользователя по записям ниже.\n\
                 Если подходящих записей нет, скажи об этом прямо и ничего не выдумывай.\n\
                 Отвечай на языке пользователя.\n\
                 Последней строкой напиши IDS: и через запятую id подходящих записей, либо IDS: none."
            ),
            images: Vec::new(),
        },
        ChatMessage {
            role: "user".into(),
            content: format!("Запрос: {query}\n\nПамять:\n{context}"),
            images: Vec::new(),
        },
    ];

    let raw = llm::chat_completion(&meta, &config, &messages).await?;
    let (answer, ids) = split_search_answer(&raw);
    let items = if ids.is_empty() {
        matched.clone()
    } else {
        let mut picked = Vec::new();
        for id in ids {
            if let Some(item) = context_items.iter().find(|item| item.id == id) {
                picked.push(item.clone());
            }
        }
        if picked.is_empty() {
            matched.clone()
        } else {
            picked
        }
    };

    let answer = if answer.is_empty() || (timeline.is_some() && !matched.is_empty() && looks_unaware(&answer)) {
        if let Some(range) = timeline.as_ref() {
            timeline_listing(range, &matched, &query)
        } else if answer.is_empty() {
            fallback
        } else {
            answer
        }
    } else {
        answer
    };

    Ok(AskResult {
        query,
        answer,
        items,
    })
}

fn active_provider(
    conn: &rusqlite::Connection,
) -> Result<Option<(crate::domain::provider::ProviderMeta, crate::domain::provider::ProviderConfig)>, String>
{
    let Some(active_id) = sqlite::get_active_provider_id(conn).map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let Some(meta) = find_meta(&active_id) else {
        return Ok(None);
    };
    let config = sqlite::get_config(conn, &active_id).map_err(|e| e.to_string())?;
    if meta.key_required && config.api_key.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some((meta, config)))
}

fn plain_memory_body(body: &str) -> String {
    let trimmed = body.trim();
    if !trimmed.starts_with('{') {
        return body.to_string();
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) else {
        return body.to_string();
    };
    let Some(nodes) = value.get("nodes").and_then(|nodes| nodes.as_array()) else {
        return body.to_string();
    };
    nodes
        .iter()
        .filter_map(|node| {
            if node.get("type").and_then(|kind| kind.as_str()) != Some("text") {
                return None;
            }
            node.get("value")
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|value| !value.is_empty())
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn split_search_answer(raw: &str) -> (String, Vec<String>) {
    let mut answer_lines = Vec::new();
    let mut ids = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed
            .strip_prefix("IDS:")
            .or_else(|| trimmed.strip_prefix("ids:"))
        {
            if rest.trim().eq_ignore_ascii_case("none") {
                continue;
            }
            ids.extend(
                rest.split(|ch: char| ch == ',' || ch.is_whitespace())
                    .map(str::trim)
                    .filter(|id| !id.is_empty())
                    .map(str::to_string),
            );
            continue;
        }
        answer_lines.push(line);
    }
    (answer_lines.join("\n").trim().to_string(), ids)
}

#[tauri::command]
pub async fn chat_memory(
    state: State<'_, AppState>,
    chat_id: String,
    message: String,
    attachments: Option<Vec<ChatAttachment>>,
) -> Result<ChatResult, String> {
    let attachments = attachments.unwrap_or_default();
    let message = message.trim().to_string();
    if message.is_empty() && attachments.is_empty() {
        return Err("Введите сообщение или прикрепите файл.".into());
    }
    if chat_id.trim().is_empty() {
        return Err("Чат не выбран.".into());
    }
    if attachments.len() > 12 {
        return Err("Слишком много вложений (максимум 12).".into());
    }

    let (stored_message, turn_images) = compose_user_payload(&message, &attachments)?;
    let mut stored_files = Vec::with_capacity(attachments.len());
    for item in &attachments {
        stored_files.push(storage::store_attachment(state.inner(), item).await?);
    }

    let (meta, config, items, mut history, count_before, current_title) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let chat = sqlite::get_chat(&conn, &chat_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Чат не найден.".to_string())?;

        let active_id = sqlite::get_active_provider_id(&conn)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Сначала выбери активного провайдера в настройках API.".to_string())?;
        let meta = find_meta(&active_id).ok_or_else(|| "Неизвестный провайдер.".to_string())?;
        let config = sqlite::get_config(&conn, &active_id).map_err(|e| e.to_string())?;
        if meta.key_required && config.api_key.trim().is_empty() {
            return Err("У активного провайдера нет API-ключа.".into());
        }

        let count_before = sqlite::count_messages(&conn, &chat_id).map_err(|e| e.to_string())?;
        if count_before == 0 {
            let provisional = provisional_title(&stored_message, &attachments);
            sqlite::rename_chat(&conn, &chat_id, &provisional).map_err(|e| e.to_string())?;
        }

        let mut file_ids = Vec::new();
        for stored_file in &stored_files {
            let saved = sqlite::insert_file(&conn, stored_file, Some(&chat_id), None)
                .map_err(|e| e.to_string())?;
            file_ids.push(saved.id);
        }

        let user_message = sqlite::insert_message(&conn, &chat_id, "user", &stored_message)
            .map_err(|e| e.to_string())?;
        for (ordinal, file_id) in file_ids.iter().enumerate() {
            sqlite::attach_to_message(&conn, &user_message.id, file_id, ordinal as i64)
                .map_err(|e| e.to_string())?;
        }

        let stored = sqlite::list_messages(&conn, &chat_id).map_err(|e| e.to_string())?;
        let history: Vec<ChatMessage> = stored
            .into_iter()
            .filter(|m| m.role == "user" || m.role == "assistant")
            .map(|m| ChatMessage {
                role: m.role,
                content: m.content,
                images: Vec::new(),
            })
            .collect();

        let search_seed = if message.is_empty() {
            attachments
                .iter()
                .map(|item| item.name.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            message.clone()
        };
        let catalog = sqlite::list_items(&conn, None).map_err(|e| e.to_string())?;
        let mut items = if let Some(range) = timeline_range(&search_seed, Local::now()) {
            timeline_matches(&catalog, &range, &search_seed)
        } else {
            sqlite::search_items(&conn, &search_seed).map_err(|e| e.to_string())?
        };
        if timeline_range(&search_seed, Local::now()).is_none() && items.len() < 4 {
            for item in catalog.into_iter().take(8) {
                if !items.iter().any(|existing| existing.id == item.id) {
                    items.push(item);
                }
                if items.len() >= 8 {
                    break;
                }
            }
        }
        let item_limit = if timeline_range(&search_seed, Local::now()).is_some() {
            40
        } else {
            8
        };
        if items.len() > item_limit {
            items.truncate(item_limit);
        }

        (meta, config, items, history, count_before, chat.title)
    };

    if let Some(last) = history.last_mut() {
        if last.role == "user" {
            last.images = turn_images;
        }
    }

    let context = if items.is_empty() {
        if timeline_range(&message, Local::now()).is_some() {
            "За этот период в Timeline записей нет.".to_string()
        } else {
            "В памяти пользователя пока нет записей.".to_string()
        }
    } else {
        memory_context(&items, 600)
    };
    let today = Local::now().format("%d.%m.%Y %H:%M").to_string();

    let system = format!(
        "Ты личный ассистент. У тебя есть доступ к локальной памяти пользователя и Timeline.\n\
         Сейчас {today}. У каждой записи указано время сохранения.\n\
         Если пользователь спрашивает, что сохранено сегодня, вчера, позавчера или в другой день, отвечай по этому времени.\n\
         Используй записи только если они реально помогают ответить на текущий вопрос.\n\
         Не предлагай случайные темы из памяти и не упоминай название приложения.\n\
         Если в памяти нет нужного — скажи об этом прямо.\n\
         Если пользователь прикрепил файлы или изображения — опирайся на их содержимое.\n\
         Отвечай на языке пользователя.\n\n\
         Память:\n{context}"
    );

    let mut messages = Vec::with_capacity(history.len() + 1);
    messages.push(ChatMessage {
        role: "system".into(),
        content: system,
        images: Vec::new(),
    });
    messages.extend(history);

    let has_images = messages.iter().any(|m| !m.images.is_empty());
    let answer = match llm::chat_completion(&meta, &config, &messages).await {
        Ok(answer) => answer,
        Err(err) if has_images && looks_like_vision_error(&err) => {
            vision_fallback_reply(&stored_message)
        }
        Err(err) => {
            let conn = state.db.lock().map_err(|e| e.to_string())?;
            let _ = rollback_last_user(&conn, &chat_id);
            return Err(err);
        }
    };
    let answer = if let Some(range) = timeline_range(&message, Local::now()) {
        if items.is_empty() || looks_unaware(&answer) {
            timeline_listing(&range, &items, &message)
        } else {
            answer
        }
    } else {
        answer
    };

    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::insert_message(&conn, &chat_id, "assistant", &answer).map_err(|e| e.to_string())?;
    }

    let should_smart_title = count_before == 0 || (count_before == 4 && current_title != "Новый чат");
    if should_smart_title {
        if let Ok(title) = suggest_chat_title(&meta, &config, &stored_message, &answer).await {
            let conn = state.db.lock().map_err(|e| e.to_string())?;
            let _ = sqlite::rename_chat(&conn, &chat_id, &title);
        }
    }

    Ok(ChatResult { answer, items })
}

fn compose_user_payload(
    message: &str,
    attachments: &[ChatAttachment],
) -> Result<(String, Vec<ChatImage>), String> {
    let mut parts = Vec::new();
    if !message.is_empty() {
        parts.push(message.to_string());
    }

    let mut images = Vec::new();
    for item in attachments {
        let name = item.name.trim();
        let name = if name.is_empty() { "file" } else { name };
        match item.kind.as_str() {
            "image" => {
                if item.data.trim().is_empty() {
                    return Err(format!("Пустое изображение: {name}"));
                }
                let mime = if item.mime.trim().is_empty() {
                    "image/png".to_string()
                } else {
                    item.mime.trim().to_string()
                };
                images.push(ChatImage {
                    mime,
                    data: item.data.trim().to_string(),
                });
                parts.push(format!("[image: {name}]"));
            }
            "video" => parts.push(format!("[video: {name}]")),
            "audio" => parts.push(format!("[audio: {name}]")),
            "file" | "folder" => {
                let label = if item.kind == "folder" {
                    "folder"
                } else {
                    "file"
                };
                let encoding = item
                    .encoding
                    .as_deref()
                    .unwrap_or("")
                    .eq_ignore_ascii_case("base64");
                if encoding {
                    parts.push(format!("[{label}: {name}]"));
                } else {
                    let body = item.data.trim();
                    if body.is_empty() {
                        parts.push(format!("[{label}: {name}]\n(empty)"));
                    } else {
                        let clipped: String = body.chars().take(200_000).collect();
                        parts.push(format!("[{label}: {name}]\n{clipped}"));
                    }
                }
            }
            other => return Err(format!("Неизвестный тип вложения: {other}")),
        }
    }

    if parts.is_empty() {
        return Err("Введите сообщение или прикрепите файл.".into());
    }

    Ok((parts.join("\n\n"), images))
}

fn looks_like_vision_error(err: &str) -> bool {
    let lower = err.to_ascii_lowercase();
    const MARKERS: &[&str] = &[
        "vision",
        "image_url",
        "image input",
        "image inputs",
        "images are not supported",
        "image not supported",
        "does not support image",
        "don't support image",
        "do not support image",
        "cannot process image",
        "can't process image",
        "unable to process image",
        "multimodal",
        "mmproj",
        "unsupported image",
        "invalid image",
        "unknown part type",
        "only text",
        "text-only",
        "text only",
    ];
    MARKERS.iter().any(|marker| lower.contains(marker))
}

fn vision_fallback_reply(user_message: &str) -> String {
    let russian = user_message.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c));
    if russian {
        "К сожалению, я не могу посмотреть это фото: у текущей модели нет режима vision.\n\nВыбери модель с поддержкой изображений и отправь снимок ещё раз.".into()
    } else {
        "Sorry — I can't view this photo: the current model has no vision support.\n\nPlease switch to a vision-capable model and send the image again.".into()
    }
}

fn provisional_title(stored: &str, attachments: &[ChatAttachment]) -> String {
    let from_text: String = stored.chars().take(48).collect();
    if !from_text.trim().is_empty() && !from_text.starts_with('[') {
        return from_text;
    }
    if let Some(first) = attachments.first() {
        let name: String = first.name.chars().take(48).collect();
        if !name.trim().is_empty() {
            return name;
        }
    }
    from_text
}

async fn suggest_chat_title(
    meta: &crate::domain::provider::ProviderMeta,
    config: &crate::domain::provider::ProviderConfig,
    user_message: &str,
    assistant_message: &str,
) -> Result<String, String> {
    let user_snip: String = user_message.chars().take(240).collect();
    let assistant_snip: String = assistant_message.chars().take(240).collect();
    let messages = vec![
        ChatMessage {
            role: "system".into(),
            content: "Придумай короткое название чата на языке пользователя: 2-6 слов, без кавычек и точки. Только название.".into(),
            images: Vec::new(),
        },
        ChatMessage {
            role: "user".into(),
            content: format!("Пользователь: {user_snip}\nАссистент: {assistant_snip}"),
            images: Vec::new(),
        },
    ];
    let raw = llm::chat_completion(meta, config, &messages).await?;
    let cleaned = raw
        .trim()
        .trim_matches(|c| c == '"' || c == '\'' || c == '«' || c == '»' || c == '.')
        .chars()
        .take(64)
        .collect::<String>()
        .trim()
        .to_string();
    if cleaned.is_empty() {
        Err("empty title".into())
    } else {
        Ok(cleaned)
    }
}

struct TimelineRange {
    start: DateTime<Local>,
    end: DateTime<Local>,
    title_ru: String,
    title_en: String,
    empty_answer: String,
}

fn memory_context(items: &[MemoryItem], body_limit: usize) -> String {
    if items.is_empty() {
        return "В памяти пока нет записей.".to_string();
    }
    items
        .iter()
        .map(|item| {
            let body: String = plain_memory_body(&item.body).chars().take(body_limit).collect();
            format!(
                "- id={} | сохранено {} | {} | теги: {} | {}",
                item.id,
                saved_label(item),
                item.title,
                if item.tags.trim().is_empty() {
                    "нет"
                } else {
                    item.tags.as_str()
                },
                body
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn timeline_range(query: &str, now: DateTime<Local>) -> Option<TimelineRange> {
    let q = normalize_query(query);
    if q.contains("позавчера") || q.contains("day before yesterday") {
        return Some(with_empty_answer(
            day_range(now, 2, "Позавчера", "The day before yesterday"),
            query,
        ));
    }
    if q.contains("вчера") || contains_word(&q, "yesterday") {
        return Some(with_empty_answer(day_range(now, 1, "Вчера", "Yesterday"), query));
    }
    if q.contains("сегодня") || contains_word(&q, "today") {
        return Some(with_empty_answer(day_range(now, 0, "Сегодня", "Today"), query));
    }
    if let Some(days) = days_ago(&q) {
        let title_ru = format!("{days} дн. назад");
        let title_en = format!("{days} days ago");
        return Some(with_empty_answer(
            day_range(now, days, &title_ru, &title_en),
            query,
        ));
    }
    if q.contains("на этой неделе") || q.contains("this week") {
        let start_day = now.date_naive() - Duration::days(now.weekday().num_days_from_monday() as i64);
        let start = local_midnight(start_day);
        return Some(TimelineRange {
            start,
            end: now + Duration::seconds(1),
            title_ru: "На этой неделе".into(),
            title_en: "This week".into(),
            empty_answer: empty_period_answer(query, "На этой неделе", "This week"),
        });
    }
    None
}

fn with_empty_answer(mut range: TimelineRange, query: &str) -> TimelineRange {
    range.empty_answer = empty_period_answer(query, &range.title_ru, &range.title_en);
    range
}

fn day_range(now: DateTime<Local>, days_ago: i64, title_ru: &str, title_en: &str) -> TimelineRange {
    let day = now.date_naive() - Duration::days(days_ago);
    let start = local_midnight(day);
    TimelineRange {
        start,
        end: start + Duration::days(1),
        title_ru: title_ru.to_string(),
        title_en: title_en.to_string(),
        empty_answer: String::new(),
    }
}

fn timeline_matches(catalog: &[MemoryItem], range: &TimelineRange, query: &str) -> Vec<MemoryItem> {
    let tokens = leftover_tokens(query);
    catalog
        .iter()
        .filter(|item| item_in_range(item, range))
        .filter(|item| tokens.is_empty() || item_matches_tokens(item, &tokens))
        .cloned()
        .collect()
}

fn leftover_tokens(query: &str) -> Vec<String> {
    const STOP: &[&str] = &[
        "что", "я", "мне", "мой", "моя", "мои", "мы", "сохранил", "сохранила", "сохранено",
        "сохранял", "сохраняла", "сохранялось", "было", "есть", "покажи", "найди", "список",
        "сегодня", "вчера", "позавчера", "назад", "день", "дня", "дней", "неделе", "этой", "на",
        "типа", "типо", "what", "did", "i", "my", "the", "a", "saved", "save", "show", "list",
        "find", "please", "today", "yesterday", "day", "days", "ago", "before", "this", "week",
        "me", "have", "has",
    ];
    normalize_query(query)
        .split(|ch: char| !ch.is_alphanumeric())
        .map(str::trim)
        .filter(|part| part.chars().count() >= 2)
        .filter(|part| !STOP.contains(part))
        .filter(|part| part.parse::<i64>().is_err())
        .map(str::to_string)
        .collect()
}

fn item_matches_tokens(item: &MemoryItem, tokens: &[String]) -> bool {
    let hay = format!(
        "{} {} {}",
        item.title,
        plain_memory_body(&item.body),
        item.tags
    )
    .to_lowercase();
    tokens.iter().any(|token| hay.contains(token))
}

fn item_in_range(item: &MemoryItem, range: &TimelineRange) -> bool {
    saved_at(item).is_some_and(|time| time >= range.start && time < range.end)
}

fn saved_at(item: &MemoryItem) -> Option<DateTime<Local>> {
    DateTime::parse_from_rfc3339(&item.created_at)
        .ok()
        .map(|time| time.with_timezone(&Local))
}

fn saved_label(item: &MemoryItem) -> String {
    saved_at(item)
        .map(|time| time.format("%d.%m.%Y %H:%M").to_string())
        .unwrap_or_else(|| item.created_at.clone())
}

fn timeline_listing(range: &TimelineRange, items: &[MemoryItem], query: &str) -> String {
    let english = !query.chars().any(|ch| ('\u{0400}'..='\u{04FF}').contains(&ch));
    if items.is_empty() {
        return empty_period_answer(query, &range.title_ru, &range.title_en);
    }
    let title = if english { &range.title_en } else { &range.title_ru };
    let mut lines = vec![if english {
        format!("{title} saved:")
    } else {
        format!("{title} сохранено:")
    }];
    for item in items.iter().take(40) {
        lines.push(format!("- {} ({})", item.title, saved_label(item)));
    }
    lines.join("\n")
}

fn empty_period_answer(query: &str, title_ru: &str, title_en: &str) -> String {
    if query.chars().any(|ch| ('\u{0400}'..='\u{04FF}').contains(&ch)) {
        format!("{title_ru} ничего не сохранялось.")
    } else {
        format!("Nothing was saved {title_en}.")
    }
}

fn looks_unaware(answer: &str) -> bool {
    let text = normalize_query(answer);
    [
        "не знаю",
        "нет доступа",
        "не могу сказать",
        "не вижу",
        "don't know",
        "do not know",
        "no access",
        "cannot tell",
        "can't tell",
    ]
    .iter()
    .any(|marker| text.contains(marker))
}

fn days_ago(query: &str) -> Option<i64> {
    let parts: Vec<&str> = query.split_whitespace().collect();
    for window in parts.windows(3) {
        let Ok(days) = window[0].parse::<i64>() else {
            continue;
        };
        let unit = window[1];
        let ago = window[2].trim_matches(|ch: char| !ch.is_alphanumeric());
        let unit_ok = unit.starts_with("дн") || unit.starts_with("ден") || unit == "day" || unit == "days";
        if days > 0 && unit_ok && (ago == "назад" || ago == "ago") {
            return Some(days);
        }
    }
    None
}

fn local_midnight(day: chrono::NaiveDate) -> DateTime<Local> {
    let naive = day.and_hms_opt(0, 0, 0).expect("midnight");
    Local
        .from_local_datetime(&naive)
        .earliest()
        .unwrap_or_else(|| Local.from_utc_datetime(&naive))
}

fn normalize_query(query: &str) -> String {
    query.to_lowercase().replace('ё', "е")
}

fn contains_word(query: &str, word: &str) -> bool {
    query
        .split(|ch: char| !ch.is_alphanumeric())
        .any(|part| part == word)
}

fn rollback_last_user(conn: &rusqlite::Connection, chat_id: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM chat_messages
         WHERE id = (
           SELECT id FROM chat_messages
           WHERE chat_id = ?1 AND role = 'user'
           ORDER BY created_at DESC
           LIMIT 1
         )",
        rusqlite::params![chat_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn item(id: &str, title: &str, created_at: DateTime<Local>) -> MemoryItem {
        MemoryItem {
            id: id.into(),
            kind: "note".into(),
            title: title.into(),
            body: title.into(),
            created_at: created_at.to_rfc3339(),
            related: String::new(),
            tags: String::new(),
        }
    }

    #[test]
    fn yesterday_and_day_before_are_separate_ranges() {
        let now = Local.with_ymd_and_hms(2026, 12, 23, 21, 0, 0).unwrap();
        let yesterday = timeline_range("что я вчера сохранил", now).unwrap();
        let before = timeline_range("а позавчера?", now).unwrap();
        assert_eq!(yesterday.start.date_naive().to_string(), "2026-12-22");
        assert_eq!(before.start.date_naive().to_string(), "2026-12-21");

        let catalog = vec![
            item("today", "Сегодняшнее", now),
            item(
                "yday",
                "Вчерашнее",
                Local.with_ymd_and_hms(2026, 12, 22, 18, 10, 0).unwrap(),
            ),
            item(
                "before",
                "Позавчерашнее",
                Local.with_ymd_and_hms(2026, 12, 21, 9, 0, 0).unwrap(),
            ),
        ];
        let saved_yesterday = timeline_matches(&catalog, &yesterday, "что я вчера сохранил");
        let saved_before = timeline_matches(&catalog, &before, "что я позавчера сохранил");
        assert_eq!(saved_yesterday.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["yday"]);
        assert_eq!(saved_before.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["before"]);
    }
}
