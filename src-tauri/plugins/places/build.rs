const COMMANDS: &[&str] = &["status", "allow", "here", "search", "eta", "watch"];

fn main() {
  tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
