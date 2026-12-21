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
- **Day / Week**: toggle in the top bar. The week starts on your locale's first day;
  arrows move a week at a time; tap a day's header to open it. On phones the week
  scrolls sideways.
- **Move between days** (week view): drag a block into another day's column. Blocks
  that start after where you drop it get pushed down, ones that start before get
  pushed up (same Push/Shrink/Free rules, calendar events are still walls).
- **Edit / delete**: tap a block. Each block can have notes and a link; the 🔗
  button on the block opens the link in your browser.
- **Calendars** (📅 in the top bar): add a calendar's ICS link and its events show
  up read-only (light tint with a coloured edge). Tap one for details. Feeds refresh every
  15 minutes and the last copy is kept for offline use. In Push and Shrink modes,
  calendar events act as walls: blocks pushed into one jump past it (or shrink to
  start after it). The block you're dragging can still be dropped on top of an event,
  and a block that already overlaps an event isn't flung past it.
  - Google: Calendar settings → your calendar → *Secret address in iCal format*
  - iCloud: share the calendar → *Public Calendar* → copy the `webcal://` link
  - Outlook: Settings → Calendar → Shared calendars → *Publish a calendar* → ICS link
- **Default week** (📋 in the top bar): plan your usual week once (*Plan default
  week* opens a week of plain weekdays you edit like any other), or save a week
  you've already planned. Then, for the week on screen: **Fill empty days** adds the
  template only to days with nothing planned; **Replace days** (tap twice) swaps the
  plans on the template's days for the template. Days the template leaves empty are
  never touched. Applied blocks are ordinary blocks, so editing them doesn't change
  the template.
- **Colours** (🎨 in the top bar): pick a palette (Classic, Pastel, Sunset, Ocean,
  Earth) or make your own: *Copy* a built-in one or *New palette*, then tap a colour
  to change it, add up to 12, or remove some. Blocks that use a palette colour follow
  the palette when you switch; the rainbow swatch in a block's editor sets a custom
  colour that stays put. Text on a block turns dark automatically on light colours.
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
- `src/template.ts`: the default week, stored per weekday as `tpl-0`…`tpl-6`
  (tested in `src/template.test.ts`); `src/WeekTemplate.tsx` is its sheet
- `src/palette.ts`: palettes and colour resolution (tested in `src/palette.test.ts`);
  `src/Palettes.tsx` and `src/ColorPicker.tsx` are the UI
- `src/calendar.ts`: ICS fetching and parsing, recurring events (tested in `src/calendar.test.ts`)
- `src/platform.ts`: browser vs. Tauri differences (opening links, cross-site fetch).
  In `npm run dev` feeds go through a localhost-only proxy in `vite.config.ts`;
  the app uses the Tauri HTTP plugin.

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
