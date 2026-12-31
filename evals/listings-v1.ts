// Versioned, deliberately small source reconstructions rather than archived HTML or model output.
// Actual offending rows/date checked against the official sources in docs/listings-rca.md.
export const version = "listings-v1";
export const today = "2026-12-29";
const candidate = (event_name: string, date: string, extra: Record<string, unknown> = {}) => ({
  event_name, date, time_start: "18:30", event_type: "live_band", is_music_event: true, ...extra,
});
export type Expected = { event_name: string; date: string; time_start?: string; actuallyFree?: boolean; minimum?: number | null };
export type Fixture = { id: string; venue: string; url: string; text: string; raw: unknown[]; expected: Expected[] };
export const fixtures: Fixture[] = [
  {
    id: "pinkfrog-wrong-date-and-spend", venue: "pinkFROG Cafe", url: "https://pinkfrogcafe.com/?page_id=135",
    text: "Previous music event Tuesday December 29\nSPONTANEOUS JAM\nSun Jan 3, 2027\n6:30 PM\nFree entry; $10 food/drink minimum\nHours\nFriday January 1",
    raw: [candidate("SPONTANEOUS JAM", "2026-12-29", { when_text: "Tuesday December 29", event_type: "jam_session", price_text: "Free entry" }), candidate("SPONTANEOUS JAM", "2027-01-01", { event_type: "jam_session", price_text: "Free entry" })],
    expected: [{ event_name: "SPONTANEOUS JAM", date: "2027-01-03", time_start: "18:30", actuallyFree: false, minimum: 10 }],
  },
  {
    id: "fandi-private-gallery", venue: "Fandi Mata", url: "https://fandimata.com/brooklyn-williamsburg-brooklyn-fandi-mata-events-and-private-dining",
    text: "# Private dining\n![DJ performing on stage](https://example.com/gallery.jpg)\nHours Tuesday December 29, Thursday December 31",
    raw: [candidate("DJ performing on stage", "2026-12-29", { event_type: "dj" }), candidate("DJ performing on stage", "2026-12-31", { event_type: "dj" })],
    expected: [],
  },
  {
    id: "dada-poetry", venue: "DADA", url: "https://dadabar.nyc/most-hated-poets",
    text: "The Most Hated Poets: Open Mic\nLast Tuesday monthly\nPoets share work, 8 PM",
    raw: [candidate("The Most Hated Poets: Open Mic", "2026-12-29", { event_type: "open_mic", when_text: "Last Tuesday monthly" })],
    expected: [],
  },
  {
    id: "bayeux-drink-minimum", venue: "Bar Bayeux", url: "https://www.barbayeux.com/jazz",
    text: "Jazz Quartet\nWed Dec 30\nNo cover; one drink minimum\n6:30 PM",
    raw: [candidate("Jazz Quartet", "2026-12-30", { price_text: "No cover" })],
    expected: [{ event_name: "Jazz Quartet", date: "2026-12-30", actuallyFree: false, minimum: null }],
  },
  {
    id: "suggested-donation", venue: "Synthetic jazz club", url: "https://www.barlunatico.com/music",
    text: "Jazz Quartet\nWed Dec 30\nFree entry, $10 suggested donation\n6:30 PM",
    raw: [candidate("Jazz Quartet", "2026-12-30", { price_text: "Free entry, $10 suggested donation" })],
    expected: [{ event_name: "Jazz Quartet", date: "2026-12-30", actuallyFree: true }],
  },
  {
    id: "conditional-free", venue: "Synthetic club", url: "https://example.com/calendar",
    text: "Night Visions\nSat Jan 2\nFree before 11 RSVP, $10 cover after\n6:30 PM",
    raw: [candidate("Night Visions", "2027-01-02", { event_type: "dj", price_text: "Free before 11 RSVP, $10 cover after" })],
    expected: [{ event_name: "Night Visions", date: "2027-01-02", actuallyFree: false }],
  },
  {
    id: "adjacent-date-headings", venue: "Synthetic jazz club", url: "https://example.com/calendar",
    text: "Wed Dec 30\nAlpha Jazz Quartet\nShow: 8pm\nThu Dec 31\nBravo Jazz Quartet\nShow: 8pm",
    raw: [
      candidate("Alpha Jazz Quartet", "2026-12-30", { when_text: "Wed Dec 30", time_start: "20:00" }),
      candidate("Bravo Jazz Quartet", "2026-12-31", { when_text: "Thu Dec 31", time_start: "20:00" }),
    ],
    expected: [
      { event_name: "Alpha Jazz Quartet", date: "2026-12-30", time_start: "20:00" },
      { event_name: "Bravo Jazz Quartet", date: "2026-12-31", time_start: "20:00" },
    ],
  },
  {
    id: "valid-music", venue: "Synthetic jazz club", url: "https://example.com/calendar",
    text: "Jazz Quartet\nWed Dec 30\nFree entry, 6:30 PM",
    raw: [candidate("Jazz Quartet", "2026-12-30", { price_text: "Free entry" })],
    expected: [{ event_name: "Jazz Quartet", date: "2026-12-30", actuallyFree: true, time_start: "18:30" }],
  },
];
