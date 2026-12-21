const COMMANDS: &[&str] = &["fetch_open"];

fn main() {
  tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
