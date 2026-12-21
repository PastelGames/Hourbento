# Day Planner 🌸

A cute time-blocking day planner. Drag blocks around and the ones in the way
get pushed or shrunk in the direction you're moving.

## Run

```
npm install
npm run dev     # http://localhost:5173
npm test        # engine tests
npm run build   # static build in dist/
```

## Using it

- **Create**: click an empty slot (1 hour), or drag on empty space to draw a block.
  On touch: long-press empty space, or tap **+**.
- **Move**: drag a block. On touch, long-press it first (so the day can still scroll).
- **Resize**: drag the top or bottom edge.
- **Edit / delete**: tap a block.
- **Modes** (top right):
  - **Push**: blocks in the way slide along, cascading.
  - **Shrink**: blocks in the way get shorter, then slide once they hit 15 min.
  - **Free**: overlaps allowed.
  - While dragging on desktop: hold **Shift** for shrink, **Alt** for free. **Esc** cancels.

Data is saved per day in the browser's localStorage.

## Layout

- `src/engine.ts`: pure push/shrink logic (tested in `src/engine.test.ts`)
- `src/Timeline.tsx`: the day grid and pointer handling (mouse, pen, touch)
- `src/Editor.tsx`: edit sheet
- `src/store.ts`: persistence helpers

## Native apps (Tauri 2)

`src-tauri/` wraps the web build with [Tauri 2](https://v2.tauri.app/),
which builds Windows, macOS, iOS and Android apps from the same frontend.
Bundle id: `games.pastelpink.dayplanner` (in `src-tauri/tauri.conf.json`).
Icons are generated from `app-icon.svg`: after editing it, run `npx tauri icon app-icon.svg`.

### Prerequisites

- **All platforms**: [Rust](https://rustup.rs) and Node.
- **Windows**: Visual Studio Build Tools with "Desktop development with C++",
  plus WebView2 (preinstalled on Windows 11).
- **macOS**: Xcode command line tools (`xcode-select --install`).
- **iOS**: macOS with full Xcode; an Apple Developer account to ship.
- **Android**: Android Studio with the SDK, NDK, and `JAVA_HOME` / `ANDROID_HOME` / `NDK_HOME` set.

### Desktop

```
npm run app          # dev window with hot reload
npm run app:build    # installers in src-tauri/target/release/bundle/
```

Windows gives an `.msi` and a setup `.exe`; macOS gives a `.app` and a `.dmg`.

**Windows long paths:** if the project sits in a deeply nested folder, the linker
fails with `LNK1104: cannot open file ...build_script_build.exe` (260-character path
limit). Point the Rust build output somewhere short before building:

```
$env:CARGO_TARGET_DIR = "$env:USERPROFILE\dp-target"
```

The bundles then land in that folder's `release\bundle\`.
Mac builds must be made on a Mac (or in CI).

### Mobile

```
npx tauri android init     # once
npx tauri android dev      # emulator or USB device
npx tauri android build    # .aab for Google Play

npx tauri ios init         # once, on a Mac
npx tauri ios dev
npx tauri ios build        # for App Store Connect
```

### Store submission notes

- **Mac App Store / iOS**: needs signing with your Apple Developer certificates;
  see Tauri's "App Store" distribution guide.
- **Microsoft Store**: the `.msi` / `.exe` can be submitted, ideally code-signed.
- **Google Play**: upload the `.aab` from `tauri android build`, signed with your upload key.
