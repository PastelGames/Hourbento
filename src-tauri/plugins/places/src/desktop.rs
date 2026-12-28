use serde::de::DeserializeOwned;
use serde_json::Value;
use tauri::{AppHandle, Runtime, plugin::PluginApi};

pub fn init<R: Runtime, C: DeserializeOwned>(
  app: &AppHandle<R>,
  _api: PluginApi<R, C>,
) -> crate::Result<Places<R>> {
  Ok(Places(app.clone()))
}

pub struct Places<R: Runtime>(#[allow(dead_code)] AppHandle<R>);

impl<R: Runtime> Places<R> {
  pub fn call(&self, _method: &str, _payload: Value) -> crate::Result<Value> {
    Err(crate::Error::Unsupported)
  }
}
