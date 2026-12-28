//! Places for Hourbento: search, arrive and leave alerts, and travel times.
//! Only iOS has an implementation; elsewhere every command reports it isn't supported.

use tauri::{
  Manager, Runtime,
  plugin::{Builder, TauriPlugin},
};

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

mod commands;
mod error;

pub use error::{Error, Result};

#[cfg(desktop)]
use desktop::Places;
#[cfg(mobile)]
use mobile::Places;

pub trait PlacesExt<R: Runtime> {
  fn places(&self) -> &Places<R>;
}

impl<R: Runtime, T: Manager<R>> crate::PlacesExt<R> for T {
  fn places(&self) -> &Places<R> {
    self.state::<Places<R>>().inner()
  }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
  Builder::new("places")
    .invoke_handler(tauri::generate_handler![
      commands::status,
      commands::allow,
      commands::here,
      commands::search,
      commands::eta,
      commands::watch
    ])
    .setup(|app, api| {
      #[cfg(mobile)]
      let places = mobile::init(app, api)?;
      #[cfg(desktop)]
      let places = desktop::init(app, api)?;
      app.manage(places);
      Ok(())
    })
    .build()
}
