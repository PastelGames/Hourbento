use serde::de::DeserializeOwned;
use tauri::{
  AppHandle, Runtime,
  plugin::{PluginApi, PluginHandle},
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_apple_reminders);

pub fn init<R: Runtime, C: DeserializeOwned>(
  _app: &AppHandle<R>,
  api: PluginApi<R, C>,
) -> crate::Result<AppleReminders<R>> {
  #[cfg(target_os = "ios")]
  let handle = Some(api.register_ios_plugin(init_plugin_apple_reminders)?);
  #[cfg(not(target_os = "ios"))]
  let handle = {
    let _ = api;
    None
  };
  Ok(AppleReminders(handle))
}

pub struct AppleReminders<R: Runtime>(Option<PluginHandle<R>>);

impl<R: Runtime> AppleReminders<R> {
  pub fn fetch_open(&self) -> crate::Result<serde_json::Value> {
    match &self.0 {
      Some(h) => h.run_mobile_plugin("fetchOpen", ()).map_err(Into::into),
      None => Err(crate::Error::Unsupported),
    }
  }
}
