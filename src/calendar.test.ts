import { describe, expect, it } from "vitest";
import { eventsBetween, parseIcs } from "./calendar";

// Floating (local) times keep the test independent of the machine's time zone.
const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:test
BEGIN:VEVENT
UID:standup
SUMMARY:Standup
DTSTART:20261214T093000
DTEND:20261214T094500
RRULE:FREQ=DAILY;COUNT=10
EXDATE:20261216T093000
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID:20261217T093000
SUMMARY:Standup (moved)
DTSTART:20261217T110000
DTEND:20261217T111500
END:VEVENT
BEGIN:VEVENT
UID:party
SUMMARY:Party
LOCATION:Home
URL:https://example.com/party
DTSTART;VALUE=DATE:20261218
DTEND;VALUE=DATE:20261219
END:VEVENT
END:VCALENDAR`;

const day = (d: number) => [new Date(2026, 11, d), new Date(2026, 11, d + 1)] as const;
const feed = parseIcs(ICS);
const on = (d: number) => eventsBetween(feed, "s", ...day(d));

describe("ics", () => {
  it("expands repeats", () => {
    const [e] = on(15);
    expect(e.title).toBe("Standup");
    expect([e.start.getHours(), e.start.getMinutes()]).toEqual([9, 30]);
  });
  it("skips EXDATEs", () => {
    expect(on(16)).toEqual([]);
  });
  it("applies moved occurrences", () => {
    const [e] = on(17);
    expect(e.title).toBe("Standup (moved)");
    expect(e.start.getHours()).toBe(11);
  });
  it("handles all-day events", () => {
    const evs = on(18);
    const party = evs.find((e) => e.title === "Party")!;
    expect(party.allDay).toBe(true);
    expect(party.location).toBe("Home");
    expect(party.url).toBe("https://example.com/party");
    expect(on(19).some((e) => e.title === "Party")).toBe(false);
  });
  it("stops after COUNT", () => {
    expect(on(24)).toEqual([]);
    expect(on(23).length).toBe(1);
  });
});
