use serde::de::DeserializeOwned;
use tauri::{AppHandle, Runtime, plugin::PluginApi};

pub fn init<R: Runtime, C: DeserializeOwned>(
  app: &AppHandle<R>,
  _api: PluginApi<R, C>,
) -> crate::Result<AppleReminders<R>> {
  Ok(AppleReminders(app.clone()))
}

pub struct AppleReminders<R: Runtime>(#[allow(dead_code)] AppHandle<R>);

impl<R: Runtime> AppleReminders<R> {
  pub fn fetch_open(&self) -> crate::Result<serde_json::Value> {
    Err(crate::Error::Unsupported)
  }
}
