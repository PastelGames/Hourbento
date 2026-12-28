//! The payloads and answers are described in src/places.ts and PlacesPlugin.swift.

use serde_json::{Value, json};
use tauri::{AppHandle, Runtime, command};

use crate::{PlacesExt, Result};

#[command]
pub(crate) async fn status<R: Runtime>(app: AppHandle<R>) -> Result<Value> {
  app.places().call("status", json!({}))
}

#[command]
pub(crate) async fn allow<R: Runtime>(app: AppHandle<R>) -> Result<Value> {
  app.places().call("allow", json!({}))
}

#[command]
pub(crate) async fn here<R: Runtime>(app: AppHandle<R>) -> Result<Value> {
  app.places().call("here", json!({}))
}

#[command]
pub(crate) async fn search<R: Runtime>(app: AppHandle<R>, payload: Value) -> Result<Value> {
  app.places().call("search", payload)
}

#[command]
pub(crate) async fn eta<R: Runtime>(app: AppHandle<R>, payload: Value) -> Result<Value> {
  app.places().call("eta", payload)
}

#[command]
pub(crate) async fn watch<R: Runtime>(app: AppHandle<R>, payload: Value) -> Result<Value> {
  app.places().call("watch", payload)
}
