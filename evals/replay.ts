import { cleanEvents, showKey } from "../api/_lib/scrapeRules.js";
import { isActuallyFree, isListed } from "../api/_lib/listingFacts.js";
import { vetReason } from "../api/_lib/vetting.js";
// eslint-disable-next-line no-relative-import-paths/no-relative-import-paths -- the standalone Bun runner has no frontend alias
import { today, type Fixture } from "./listings-v1.js";

export function replay(fixture: Fixture, raw = fixture.raw, answers?: Map<string, string | null>) {
  const clean = cleanEvents(raw, today, fixture.text);
  const actual = clean.filter((e) => {
    const hidden_reason = answers ? (answers.has(e.event_name) ? answers.get(e.event_name)! : "unchecked") : vetReason({
      event_name: e.event_name!, event_type: e.event_type!, artist_name: e.artist_name, description: e.description, genres: e.genres,
    }, "act", null, false);
    return isListed({ event_name: e.event_name!, date: e.date!, hidden_reason });
  });
  // Offline vet intentionally assumes adverse model answers are music: deterministic safety rules
  // should still reject known invalid candidates.
  const expected = new Map(fixture.expected.map((e) => [showKey(e), e]));
  const found = new Map(actual.map((e) => [showKey(e), e]));
  const falsePositives = actual.filter((e) => !expected.has(showKey(e))).map(showKey);
  const falseNegatives = fixture.expected.filter((e) => !found.has(showKey(e))).map(showKey);
  const fieldErrors = fixture.expected.flatMap((e) => {
    const a = found.get(showKey(e));
    if (!a) return [];
    return [
      ...(e.time_start !== undefined && e.time_start !== a.time_start ? ["time_start"] : []),
      ...(e.actuallyFree !== undefined && e.actuallyFree !== isActuallyFree(a) ? ["actuallyFree"] : []),
      ...(e.minimum !== undefined && e.minimum !== (a.minimum_spend_amount ?? null) ? ["minimum"] : []),
    ].map((field) => `${showKey(e)}:${field}`);
  });
  return { id: fixture.id, candidates: raw.length, actual: actual.length, expected: expected.size, truePositives: actual.length - falsePositives.length, falsePositives, falseNegatives, fieldErrors };
}
