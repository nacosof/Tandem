use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub created_at: String,
    pub related: String,
    #[serde(default)]
    pub tags: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMemoryItem {
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub related: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureMemoryInput {
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub tags: Option<String>,
    #[serde(default)]
    pub attachments: Vec<ChatAttachment>,
}

pub fn normalize_tags(raw: &str) -> String {
    let mut tags = Vec::new();
    for part in raw.split(|ch: char| ch == ',' || ch == ';' || ch == '#' || ch.is_whitespace()) {
        let tag: String = part
            .trim()
            .to_lowercase()
            .chars()
            .take(32)
            .collect();
        if tag.is_empty() || tags.iter().any(|item| item == &tag) {
            continue;
        }
        tags.push(tag);
        if tags.len() == 8 {
            break;
        }
    }
    tags.join(", ")
}

pub fn item_tags(item: &MemoryItem) -> Vec<String> {
    let source = if item.tags.trim().is_empty() {
        item.kind.as_str()
    } else {
        item.tags.as_str()
    };
    normalize_tags(source)
        .split(',')
        .map(str::trim)
        .filter(|tag| !tag.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn primary_tag(item: &MemoryItem) -> String {
    item_tags(item)
        .into_iter()
        .next()
        .unwrap_or_else(|| "vault".into())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskResult {
    pub query: String,
    pub answer: String,
    pub items: Vec<MemoryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatImage {
    pub mime: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAttachment {
    pub kind: String,
    pub name: String,
    pub mime: String,
    pub data: String,
    #[serde(default)]
    pub encoding: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub images: Vec<ChatImage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResult {
    pub answer: String,
    pub items: Vec<MemoryItem>,
}
