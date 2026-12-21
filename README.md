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

## Shipping to app stores

The app is a plain web build (`base: "./"`), so it can be wrapped as is.
The plan is [Tauri 2](https://v2.tauri.app/), which builds Windows, macOS,
iOS and Android apps from one web frontend. Electron would cover desktop
only.
