//! Reads open reminders from Apple Reminders, for Hourbento's one-time task import.
//! Only iOS has an implementation; elsewhere `fetch_open` reports it isn't supported.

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
use desktop::AppleReminders;
#[cfg(mobile)]
use mobile::AppleReminders;

pub trait AppleRemindersExt<R: Runtime> {
  fn apple_reminders(&self) -> &AppleReminders<R>;
}

impl<R: Runtime, T: Manager<R>> crate::AppleRemindersExt<R> for T {
  fn apple_reminders(&self) -> &AppleReminders<R> {
    self.state::<AppleReminders<R>>().inner()
  }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
  Builder::new("apple-reminders")
    .invoke_handler(tauri::generate_handler![commands::fetch_open])
    .setup(|app, api| {
      #[cfg(mobile)]
      let apple_reminders = mobile::init(app, api)?;
      #[cfg(desktop)]
      let apple_reminders = desktop::init(app, api)?;
      app.manage(apple_reminders);
      Ok(())
    })
    .build()
}
