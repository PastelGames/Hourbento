export type Span = { id: string; start: number; end: number };

/** Side-by-side lanes for anything that overlaps (free-mode blocks, calendar events). */
export function lanes(items: Span[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  // from/to: the whole cluster of overlapping items this one is in
  const out = new Map<string, { lane: number; of: number; from: number; to: number }>();
  let cluster: Span[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const b of cluster) Object.assign(out.get(b.id)!, { of: laneEnds.length, from: cluster[0].start, to: clusterEnd });
    cluster = [];
    laneEnds = [];
  };
  for (const b of sorted) {
    if (b.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((e) => e <= b.start);
    if (lane === -1) lane = laneEnds.push(0) - 1;
    laneEnds[lane] = b.end;
    out.set(b.id, { lane, of: 1, from: b.start, to: b.end });
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, b.end);
  }
  flush();
  return out;
}

/**
 * Where across a column (0 to 1) a due task goes, given the lanes of what's under it.
 * It stays within one lane instead of straddling two: empty space first, then a lane
 * whose title it won't cover, then the rightmost.
 */
export function markSpot(under: { lane: number; of: number; titled: boolean }[]) {
  const edges = [...new Set([0, 1, ...under.flatMap((u) => [u.lane / u.of, (u.lane + 1) / u.of])])].sort((a, b) => a - b);
  const kinds = ["empty", "body", "title"] as const;
  const spots: { left: number; right: number; on: (typeof kinds)[number] }[] = [];
  for (let i = 1; i < edges.length; i++) {
    const [left, right] = [edges[i - 1], edges[i]];
    const over = under.filter((u) => u.lane / u.of < right && (u.lane + 1) / u.of > left);
    const on = !over.length ? "empty" : over.some((u) => u.titled) ? "title" : "body";
    const last = spots[spots.length - 1];
    if (on === "empty" && last?.on === "empty") last.right = right;
    else spots.push({ left, right, on });
  }
  // the widest of the best kind; the rightmost when they're (nearly) equal
  return spots.reduce((best, s) => {
    const better = kinds.indexOf(best.on) - kinds.indexOf(s.on);
    return better > 0 || (better === 0 && s.right - s.left > best.right - best.left - 1e-6) ? s : best;
  });
}
