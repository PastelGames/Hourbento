# Hourbento 🍱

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
  scrolls sideways. A swipe or wheel moves the week either sideways or up and down,
  never both at once; sideways settles on a day.
- **Zoom**: pinch the plan (or pinch on a trackpad, or Ctrl + mouse wheel) to make the
  hours taller or shorter. Remembered per device. Very short blocks on a phone have no
  resize edges; zoom in to resize them.
- **Move between days** (week view): drag a block into another day's column. Blocks
  that start after where you drop it get pushed down, ones that start before get
  pushed up (same Push/Shrink/Free rules, calendar events are still walls).
- **Edit / delete**: tap a block. Each block can have notes and a link; the 🔗
  button on the block opens the link in your browser.
- **Location and travel time**: in a block, add a 📍 location (**Directions** opens it in
  your maps app; **Rename** calls it "Home") and how long it takes to get there and back. Travel shows as a striped
  strip before and after the block, moves with it, and counts as busy time: blocks and
  calendar events are kept clear of it when things get pushed. Reminders for that
  block come before it's time to leave. On iPhone and iPad, typing a location searches
  Apple Maps, and **Estimate** fills in the travel time by car, on foot or by transit, from
  where you are or a place you've used. Trips in the next few hours are estimated again
  when you open the app.
- **Calendars** (📅 in the top bar): add a calendar's ICS link and its events show
  up read-only (light tint with a coloured edge). Tap one for details. Feeds refresh every
  15 minutes and the last copy is kept for offline use. In Push and Shrink modes,
  calendar events act as walls: blocks pushed into one jump past it (or shrink to
  start after it). The block you're dragging can still be dropped on top of an event,
  and a block that already overlaps an event isn't flung past it.
  - Google: Calendar settings → your calendar → *Secret address in iCal format*
  - iCloud: share the calendar → *Public Calendar* → copy the `webcal://` link
  - Outlook: Settings → Calendar → Shared calendars → *Publish a calendar* → ICS link
- **Repeating blocks**: in a block, pick a repeat: every day, every weekday,
  weekly, every 2 weeks, monthly on the date or on the 2nd Tuesday / last Friday, or
  *Custom* (every N days/weeks/months, on chosen weekdays). It can end **Never**, **On date** or **After** N times
  (counting the block you're on). Repeats show 🔁 and are
  filled in about six weeks ahead (further as you browse). They're ordinary blocks:
  push, shrink and drag them as usual. When you change or delete one, choose **Just
  this one** or **This and later**. Tasks on a block repeat with it too: add them and pick
  **This and later**. A task that repeats comes back unticked on the next one.
  Subtasks of a daily task start each day (from 4am) unticked, finished or not. Ones you moved or edited by hand keep their
  changes when the series changes later.
- **Pomodoro** (🍅 in the top bar, which turns into a live countdown): name the
  session (it suggests the block you're in), start focus. When the time is up it's
  logged by itself and chimes; pick a short or long break (or any length). Still in
  the zone? Keep working and tap **Log until now** to count the extra time. Stop early
  to log what you did, or throw it away. Set focus, short and long break lengths and
  how many sessions before a long break under *Timer settings*. From a block,
  **Focus on this** starts a timer for it and **Log as pomodoro** counts the block's
  time. **Stats**: today, this week (a bar per day), streak, all time, what you
  focused on, and recent sessions (remove one, or log one by hand). The log and
  settings sync; a running timer stays on the device it's on.
- **Colours** (🎨 in the top bar): pick a palette (Classic, Pastel, Sunset, Ocean,
  Earth) or make your own: *Copy* a built-in one or *New palette*, then tap a colour
  to change it, add up to 12, or remove some. Blocks that use a palette colour follow
  the palette when you switch; the rainbow swatch in a block's editor sets a custom
  colour that stays put. *Tasks on the plan* sets one colour for all task chips. Text on a block turns dark automatically on light colours.
- **Undo**: Ctrl/Cmd+Z, or tap **Undo** (it shows for a few seconds after a change).
  Shift+Ctrl/Cmd+Z or Ctrl+Y redoes. Covers blocks, tasks and repeats, until you
  close the app; while you're typing it undoes text as usual.
- **Several blocks at once**: Shift-click (or Ctrl/Cmd-click) blocks, or Shift-drag
  a box over them, then drag any one of them: they all move together, to other days
  too in week view. On a phone, tap **Select**, tap the blocks, then hold and drag
  one. **Esc**, *Done* or a click on empty time ends it.
- **Modes** (top right):
  - **Push**: blocks in the way slide along, cascading. Ones pushed past midnight move to
    the start of the next day, or the end of the previous one when pushed up (whole, never
    split), and push that day's blocks along.
  - **Shrink**: blocks in the way get shorter, then slide once they hit 15 min.
  - **Free**: overlaps allowed, and a block can run past midnight: half today, half tomorrow.
    (You can also type an end time that's before the start. In any mode, what's left of it
    after midnight counts as taken on the next day.)
  - While dragging on desktop: hold **Shift** for shrink, **Alt** for free. **Esc** cancels.

Data is saved on the device (localStorage) and works fully offline. Signing in
(☁️) syncs it across devices.

### Appearance

A calm neutral theme in light and dark. The 🌗 button in the bar cycles
**Match system → Light → Dark** (per device). Block colours come from your palette
either way.
## Reminders

Tap 🔕 in the bar to turn reminders on for this device (each device has its own
settings, so your phone can remind you and your PC can stay quiet). Choose when:

- **Time blocks**: when they start, or 5–60 minutes before. With travel time, that counts from when to leave. A block that carries on
  straight from one with the same name doesn't remind again.
- **Tasks with a due time**: at the due time or before. One you haven't ticked off
  reminds you again at that time every day until you do.
- **Calendar events**: off at first, since calendar apps usually remind you already.
- **Morning list**: what's due today (and overdue) at 6–10am.
- **Tasks with a place** (iPhone and iPad): when you arrive or leave, even with the app
  closed, every time until the task is done. Edit a task to add a place. One with a due
  date waits until the day before. Needs location access ("While Using" is enough, with
  Precise Location on). The phone does the watching itself; only searches and travel
  estimates go to Apple. iOS watches 20 places at most, so tasks at the same place share
  one, and with more the nearest are used. Places added on another device work once the
  app has been opened on the phone.

*Coming up* shows the next few. *Send a test* shows what they look like.

Where they come from:

- **Browser**: while the tab is open.
- **Windows/Mac app**: while Hourbento is open (minimised is fine).
- **iPhone/iPad/Android**: the next week is scheduled with the system (up to 60), so they
  come with the app closed; they're re-scheduled when plans change or you open it.
## Tasks

- **Plan / Tasks / Both** at the top switches between the time blocks, the tasks,
  or both side by side (Both needs a window at least 960px wide).
- Type a task with `#tags` in it ("Email Sam #work"); tags are the only way tasks
  are organised. The sidebar has **All tasks**, **Today** (due today or overdue)
  and **Upcoming** (everything with a due date, by day), then your tags. Tap tags
  to filter; a new task gets the tags you're filtering by.
- **Subtags**: write `#work/email` to put a tag inside another (as deep as you like).
  They're listed under it; `#work` on its own, in the
  sidebar or in a filter, also finds everything in its subtags.
- **Tag colours**: 🎨 next to a tag (under *Edit tags* on a phone) picks its colour.
  Subtags follow their parent unless you give them their own. Colours sync.
- **Pin** a tag (📌, or *Edit tags* on a phone) to put it at the top of the sidebar
  and give it its own section in All tasks. ↑ ↓ reorder pinned tags. Pins sync.
- **Due dates**: the 📅 button next to the new-task field, or tap a task to change
  its text, tags, due date and priority.
- **Due times**: tap a task to give it a time as well as a date. Timed tasks sort
  first on their day and turn overdue once the time passes.
- **On the plan view**, due tasks show up on their day: with a time as a thin
  chip at that time (the same height at any zoom), without one in the all-day row. Open tasks from past days
  collect on today, with the day they were due. Tick them off right there,
  or hide them all with the **Due tasks** button at the top.
  Two or more due at the same time (or on the same day without a time) collapse
  into "3 tasks due"; tap it to see and tick them.
  Tap a task on the plan, or its name inside a block, to show it in the tasks
  view with its subtasks open.
- **Subtasks**: tap a task and use *+ Add a subtask*. The task shows ☑ 2/4; tap
  it to open the checklist under the task, tick items and add more there. A repeat
  or a copy gets the same subtasks, unticked. *+ Add a section* groups them under
  a name (Bathroom, Bedroom…); the menu next to a subtask moves it to another
  section. Tap a section's name to collapse it. Subtasks can have a
  priority: type !1, !2 or !3, or tap ⚑ next to one while editing. Removing a section keeps its subtasks.
- **Filters**: *＋ New filter* in the sidebar (or *+ Filter* on any list, which starts
  from what's on screen). Add conditions on any property: tag, due date (overdue,
  today, this week, the next N days, before/on/after a date…), due time, priority,
  status, text (title, description, tags, subtasks), repeats (at all, never, by the
  day/week/month…, exactly every N units, at least or less often than every N days,
  on a schedule or after it's done), on a time block,
  subtasks, description, link, created, completed. Match all or any, pick a sort, and
  save; the list previews as you build it. Saved filters sit in the sidebar (↑↓ to
  reorder, ✎ to edit) and sync between devices. 📌 a filter to put it with your
  pinned tags and give it its own section at the top of All tasks. New tasks added inside a filter get
  its tags.
- **Sort**: pick due date, priority, newest first or A–Z at the top of any list (↕),
  and what to sort by after that: *Due date* then *Priority* puts each day's most
  important tasks first, whatever their time. It's remembered on this device; in a saved filter it changes that filter's own sort.
  Sections (days, pinned tags) stay, with the tasks sorted inside them.
- **Select several**: *Select* (or Ctrl/Cmd-click a task), tap tasks, then use the
  bar at the bottom: Complete, Reopen, set a due date or priority, add or remove a
  tag, Duplicate or Delete (tap twice). Esc or *Cancel* stops selecting.- **Duplicate**: in a block's editor, it saves the block and puts a copy right
  after it (pushing later blocks along), then opens the copy. In a task's editor, it
  makes an open copy with the same tags, dates, priority, repeat and notes.
- **Description and link**: tap a task to add them. The link shows under the task
  (tap to open) and the description as a short grey line.
- **Repeating**: tap a task and pick Daily, Weekdays, Weekly, Every 2 weeks,
  Monthly, Yearly or a custom "every N days/weeks/…". Ticking one off keeps that one
  as done (so blocks stay ticked) and makes the next one, counted from its due date
  and always after today. Un-ticking it takes the next one back.
  Choose **On schedule** (counts from the due date, e.g. rent on the 1st) or
  **After I finish it** (counts from the day you tick it off, e.g. water the plants
  3 days after you last did). It can end **Never**, **On date** (the last day one can be
  due) or **After** N times (each one you tick off counts); the last one makes no next one.
- **Priority**: type `!1` (high), `!2` (medium) or `!3` (low), or use the ⚑ button.
  The checkbox shows it in red, orange or blue, and higher priority sorts first.
- **Side by side**, drag a task onto the plan and pick what to do: change the task's
  due date and time to where you dropped it, or create a 1-hour block for it (neighbours
  move like in your drag mode). Dropped on a block, you can also add it to that block.
  Esc or a click elsewhere leaves everything as it was.
- A block can have tasks, but doesn't have to: in the block's editor, type to find
  an open task or press Enter to make a new one. Tick them off right on the block
  (it shows *done/total* next to the time). The task list shows where each task is
  planned; tap it to jump to that day.

## Sync

Blocks, repeats, tasks, filters, pomodoro logs, palettes and the calendar list sync through
[Supabase](https://supabase.com) (Postgres + auth). Day/week view, drag mode and
downloaded calendar feeds stay per device.

- Sign-in is email + password, set up for personal use with no email sending at
  all. (`src/cloud.ts` also has emailed-code sign-in, `sendCode`/`verifyCode`, for
  when there's a custom email sender; see below.)
- Each day (and the repeats, palettes, calendar list and each day's pomodoro log)
  is one row. The newest edit of a row wins, so edits to different days on different
  devices never clash. Edits to the *same* day on two devices while offline keep
  the later one.
- Signing in on a device for the first time keeps whatever the account already has
  and uploads only what the account lacks.
- Row Level Security means each account can only read and write its own rows. Note
  that calendar links are synced too, and a Google "secret address" is a secret.
- **Delete account** (in the ☁️ sheet) removes the account and its rows; App Store
  and Google Play both require that option.

### Set up a Supabase project (once)

1. Create a project at supabase.com (the free tier is plenty to start).
2. **SQL Editor** → run `supabase/migrations/20261221000000_kv.sql`
   (or `npx supabase link` then `npx supabase db push`).
3. **Authentication → Sign In / Providers → Email**: turn off **Confirm email**,
   so creating an account in the app needs no email.
4. Create your account in the app (☁️ → *Create account*), then turn off **Allow new
   users to sign up** (Authentication → Sign In / Providers) so nobody else can make
   one. Keep the password in a password manager: without an email sender there's
   no "forgot password".

Before other people use it: set up a custom email sender (**Authentication →
Emails → SMTP**, e.g. Resend), turn **Confirm email** back on, and put
`supabase/templates/code.html` into the *Magic Link* and *Confirm signup* templates
(it shows `{{ .Token }}`) to switch the app to emailed codes.
5. Copy `.env.example` to `.env.local` and fill in the project URL and the
   anon/publishable key (**Project Settings → API**). That key is meant to be
   public; the security comes from Row Level Security.
6. `npm run dev` / `npm run app:build`. The app's CSP allows `https://*.supabase.co`.
   If you use a custom domain, add it to `connect-src` in `src-tauri/tauri.conf.json`.

Without `.env.local` the app builds and works as before, just with no ☁️ button.

### Local Supabase for development

Needs Docker Desktop.

```
npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,storage-api,postgres-meta
npx supabase status        # prints the local API URL and publishable key
```

Put the local values in `.env.development.local` (read only by `npm run dev`), so
they never end up in a built app. Hosted values go in `.env.local` or
`.env.production.local`.

Sign-in emails go to the local inbox at http://127.0.0.1:54324. `npx supabase stop`
shuts it down.

## Layout

- `src/engine.ts`: pure push/shrink logic (tested in `src/engine.test.ts`)
- `src/Timeline.tsx`: the day grid and pointer handling (mouse, pen, touch)
- `src/Editor.tsx`: edit sheet
- `src/store.ts`: persistence helpers
- `src/db.ts`: local storage with sync bookkeeping; `src/sync.ts`: merge rules and
  the sync loop (tested in `src/sync.test.ts`); `src/cloud.ts`: Supabase client,
  sign-in; `src/Account.tsx`: the ☁️ sheet; `supabase/`: schema and email template
- `src/series.ts`: repeating blocks, rules, filling days and edits (tested in
  `src/series.test.ts`); `src/useSeries.ts` runs it, synced as `series` (it also turns the old
  default week, `tpl-0`…`tpl-6`, into weekly repeats once)
- `src/pomodoro.ts`: pomodoro settings, breaks and stats (tested in
  `src/pomodoro.test.ts`); `src/usePomodoro.ts`: the timer; `src/PomodoroSheet.tsx`:
  the sheet. Synced as `pomodoro` and `pomo-<day>`
- `src/undo.ts`: undo and redo (tested in `src/undo.test.ts`)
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
iOS rounds the corners itself, so its set (`src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset`)
is made from a copy without the `rx` on the background: `npx tauri icon <copy> -o <folder>`, then copy `<folder>/ios`.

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
