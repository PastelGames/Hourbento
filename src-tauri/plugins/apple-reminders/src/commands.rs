use tauri::{AppHandle, Runtime, command};

use crate::AppleRemindersExt;
use crate::Result;

/// `{ reminders: [{ id, title, list, priority, notes?, url?, due?, dueTime? }] }`
#[command]
pub(crate) async fn fetch_open<R: Runtime>(app: AppHandle<R>) -> Result<serde_json::Value> {
  app.apple_reminders().fetch_open()
}
