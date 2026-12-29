// Offline by default. Optional model evaluation is read-only, explicitly capped, with no DB access.
import OpenAI from "openai";
import { analyzeCalendar } from "../api/_lib/pipeline.js";
import { cleanEvents } from "../api/_lib/scrapeRules.js";
import { vetShows } from "../api/_lib/vetting.js";
import { fixtures, today, version } from "../evals/listings-v1.js";
import { replay } from "../evals/replay.js";

const model = process.argv.includes("--model");
const limit = Number(process.argv.find((x) => x.startsWith("--max-cases="))?.split("=")[1] ?? 0);
if (model && (!process.env.OPENAI_API_KEY || !Number.isInteger(limit) || limit < 1 || limit > 3)) throw Error("Model mode requires OPENAI_API_KEY and --max-cases=1..3. This makes paid requests.");
const openai = model ? new OpenAI({ maxRetries: 0, timeout: 30000 }) : null;
const results = [];
for (const fixture of fixtures.slice(0, model ? limit : fixtures.length)) {
  const raw = openai ? await analyzeCalendar(openai, fixture.venue, fixture.text, today) : fixture.raw;
  const answers = openai ? await vetShows(openai, fixture.venue, cleanEvents(raw, today, fixture.text), fixture.text) : undefined;
  results.push(replay(fixture, raw, answers));
}
const sum = (key: "actual" | "expected" | "truePositives") => results.reduce((sum, row) => sum + row[key], 0);
const errors = results.reduce((sum, r) => sum + r.falsePositives.length + r.falseNegatives.length + r.fieldErrors.length, 0);
console.log(JSON.stringify({ version, mode: model ? "model" : "offline", precision: sum("truePositives") / Math.max(sum("actual"), 1), recall: sum("truePositives") / Math.max(sum("expected"), 1), errors, results }, null, 2));
if (errors) process.exitCode = 1;
