use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub model: String,
    pub locale: Option<String>,
    pub theme: Option<String>,
    pub locale_chosen: bool,
}
