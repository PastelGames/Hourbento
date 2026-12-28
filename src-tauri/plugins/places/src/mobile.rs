use serde::de::DeserializeOwned;
use serde_json::Value;
use tauri::{
  AppHandle, Runtime,
  plugin::{PluginApi, PluginHandle},
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_places);

pub fn init<R: Runtime, C: DeserializeOwned>(
  _app: &AppHandle<R>,
  api: PluginApi<R, C>,
) -> crate::Result<Places<R>> {
  #[cfg(target_os = "ios")]
  let handle = Some(api.register_ios_plugin(init_plugin_places)?);
  #[cfg(not(target_os = "ios"))]
  let handle = {
    let _ = api;
    None
  };
  Ok(Places(handle))
}

pub struct Places<R: Runtime>(Option<PluginHandle<R>>);

impl<R: Runtime> Places<R> {
  pub fn call(&self, method: &str, payload: Value) -> crate::Result<Value> {
    match &self.0 {
      Some(h) => h.run_mobile_plugin(method, payload).map_err(Into::into),
      None => Err(crate::Error::Unsupported),
    }
  }
}
