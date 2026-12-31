# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
bun run dev          # Start dev server on port 8080
bun run build        # Production build
bun run lint         # Run ESLint
bun run test         # Run Vitest tests once
bun run test:watch   # Run Vitest in watch mode
bun run test:db      # Start a local test database in Docker (migrations + supabase/seed.sql)
bun run test:e2e     # Run the Playwright browser and security tests against that database
bun tests/load.ts    # Send a crowd, some signing in, at that database (never at the live site: Vercel forbids load tests)
```

`.github/workflows/tests.yml` runs the linter, the unit tests, the build and the browser tests on every pull request and on `main`.

## Architecture

**BackstageMap** is a single-page React app for discovering music events in NYC. The stack is React 18 + TypeScript + Vite, with Supabase as the backend (PostgreSQL + PostGIS), Tailwind CSS + shadcn/ui for styling, react-map-gl + MapLibre for the map, and TanStack React Query for data fetching.

### Data Flow

Each page in `src/pages/` is a route (see `src/App.tsx`), inside `Layout` (header, phone tabs, footer, sheets). The map, `MapPage`, is the home page. `SiteProvider` holds what pages share, read with `useSite()`: the chosen night, filters, time of day, saved shows and the open sheet.

- `useShows` loads lists through `api/shows.ts`, whose answers Vercel keeps for everyone (10 minutes), so a crowd doesn't reach the database. `bun run dev` and made-up previews ask Supabase directly, because `api/` isn't there. `useShow` / `useVenue` read one show or venue through `api/listing.ts`. `src/lib/shows.ts` filters, groups and searches them, and splits a night into afternoon, evening (6 PM) and late night (11 PM).
- `useBookmarks` keeps saved shows in the browser, or in the `bookmarks` table for someone signed in. Signing in moves the browser's shows into the account. A show the scraper deletes also leaves the accounts that saved it. `useOpened` keeps opened shows, always in the browser. So does `src/lib/follows.ts` with followed venues, whose next shows come first on the home screen (`FollowedVenues`). Picks are based on both.

The database has about 0.4 GB of memory and failed on December 30, 2026, so read lightly. Jobs find out first which venues have work and load only those (`fetchOfVenues` in `api/_lib/listings.ts`). Pages keep the older list when the database fails, and `listingsClient` gives up after 8 seconds, so that visits don't pile up.

"Tonight" lasts until 3 AM in New York (`NIGHT_ENDS_HOUR` in `api/_lib/nights.ts`).

### Accounts

Two levels: without an account, visitors see all of tonight and up to three matching shows per night for the next six nights. Signing in with Google (free) opens every date. `SIGN_IN_ON` turns this on when `VITE_GOOGLE_CLIENT_ID` is set, for the app (`src/lib/account.ts`) and the server (`api/_lib/signInOn.ts`). Without it every night is open.

- `api/shows.ts?preview=1` applies date, style, price, area, time and search filters before sampling, returns real matching counts separately, and never returns more than three shows per future night or any beyond six nights. Free-text search uses a private POST body. `full=1` requires a valid token (never shared in the cache). Row-level security still stops the public key at tonight; the server functions use the service role and explicit fields.
- Individual event details, the sitemap and venue metadata stay open because people share them and search engines read them. Bulk venue, recurring dates and SEO listings are capped. This is a discovery/conversion gate, not a mechanism to make public event information secret: a different filter may reveal a different sample. `VITE_GATE_EXPERIMENT=1` enables persistent device-randomized control (tonight only) versus preview; otherwise preview is the default.
- Sign-in goes to Google and back to `/signed-in`, then through `api/google.ts` to Supabase. We ask only for the email address. `api/account.ts` deletes an account.
- `bun run dev` asks Supabase directly, so without signing in, a link to a later show says it's gone there. In previews with made-up shows the button signs in at once, without Google.
- Tests sign in with `tests/signIn.ts`.

### Links that open with filters on

`/`, `/tonight` and `/week` read `styles`, `prices`, `areas` and `night` from the address when the site loads (`src/lib/siteLinks.ts`), as in `/week?styles=jam`. Our ads use these links, so don't rename them. A linked night with nothing that fits moves to the next one that has something (`useLinkedView`); a guest preview does not discard the requested filters or imply absence beyond its window. Filters set by a link are not counted as something the visitor did.

### Short links people share

The Share button gives `backstagemap.com/s/<code>`. The code is the start of the show's id (`api/_lib/shareLinks.ts`), so no table holds it. `api/seo.ts` sends it on to the show's full address with `utm_source=share`, which is how Google Analytics tells these visits apart. In `bun run dev` and previews with made-up shows, Share gives the full address.

### Counting what visitors do

`src/lib/humanVisits.ts` lists every action the site counts. `countHumanAction` sends it to Google Analytics and, for some, adds to our own `daily_usage` totals; `countSight` reports what happens to them: places they get stuck, such as a page with no shows, and how a sign-in ended. Add new buttons to that list, and keep `src/pages/Privacy.tsx` accurate when what is sent changes.

Google Analytics and screen recordings (Microsoft Clarity) load only through `src/lib/consent.ts`, which follows the visitor's country (`api/country.ts`). In the US, Analytics is always on. In Europe, the UK or an unknown country it waits for a yes. Elsewhere it is on until turned off. Recordings always wait for a yes, and Global Privacy Control turns both off. `src/lib/consentPanel.ts` asks on arrival, on the plain pages too, and must never suggest a choice that a visitor doesn't have. Never load either another way. Text people type must stay out of page addresses, because recordings and analytics include them.

### When the site breaks

`src/lib/browserErrors.ts` reports errors in our own scripts, and lists that don't load, to the `browser_errors` table. It leaves out what `isCounted` leaves out, and never says who the visitor was. `api/health.ts` gives only their number, and the daily `health-check.yml` workflow fails when there were any in the last day, so GitHub emails. To see them: `select * from public.browser_errors order by hour desc;`

### Prices

The site shows "Free" or an amount with confidence bars, or "Check venue for price" without them (`src/components/Price.tsx`). A price needs the exact words from the venue's own site (`priceFromQuote` in `api/_lib/listingFacts.ts`). When the calendar has none, `findPrices` in `api/_lib/pipeline.ts` opens the show's own page, then the venue's info pages, with a plain fetch only: no Firecrawl, no ticket sellers. High means the price is stated for that show, medium that it is on the venue's site but not tied to that show, and low is everything else.

### Dates and places the scraper corrects

`api/_lib/scrapeRules.ts` turns UTC times in page data into New York times, and works out the dates of nights that a page only calls "Mondays" or "1st & 3rd Mondays" (`repeatingDates`), or "Wednesday - Saturday". "Live music five days a week" names no day, so it lists nothing (`isGuessedDay`). A run such as "Jan 12 - Jan 17" is listed on each night, up to a week; of a longer range only the two days it names (`runDates`). A show that a calendar lists at another venue we know is dropped (`placeCheck`). What we know about single venues, such as a calendar that is years old, is in `api/_lib/venueRules.ts`.

### Finding places we don't list

The `find-venues` task goes through `api/_lib/nycPlaces.json`: every open bar, club and music space in the city that has a website, from Overture Maps (never Google, whose terms don't allow storing it). It adds a place only when its own site lists a coming music show and gives the address we have. `api/_lib/findVenues.ts` explains the rest. What it added, and the "leads" that name music but list nothing we can read, are in `scrape_logs` under `find_venues`. When every place is done it rests for 30 days. After changing the list, change `LIST`. A place someone names goes near the top of the list, and into `ADD_ANYWAY` once its music is confirmed by hand on its own site. A venue deleted on purpose must go into `EXCLUDED_VENUES`, or it comes back.

A scrape whose homepage shows no calendar looks for one itself, among the page's links and in the site's sitemap (`findShowPages`). Shows in a Google Calendar embedded in a page are read through Google's API (`api/_lib/googleCalendars.ts`), which needs `GOOGLE_CALENDAR_API_KEY` in Trigger.dev.

### Only music is listed

DJ nights and karaoke count as music. Before a scrape saves its shows, `api/_lib/vetting.ts` asks a model, in a call of its own, what kind of event each one is. What isn't music is saved with a `hidden_reason` that starts with "Vetting: ", so it stays off the site and a wrong call can be found and undone. Reasons from the performer check stay. The `vet-listings` task runs twice an hour for venues whose last scrape wasn't vetted. After changing the prompt or rules, move `RULES_SINCE` in that file up, and every venue is vetted again. `isNotAShow` in `api/_lib/listingFacts.ts` holds names that settle it alone, such as "$1 Wing Mondays", and the app uses it too.

### Shows listed twice

`api/_lib/repeats.ts` hides the second copy of a show, with a `hidden_reason` that starts with "Repeat: ". It covers venues that share a calendar (`SHARED`, such as Elsewhere and its room Zone One) and two names for one show on one night. It runs after `vet-listings`, and shows a copy again once the other one is gone.

### A show's own page

`src/lib/genreLook.ts` gives each genre one color and one picture (`src/assets/genres/`, drawn for this site). A show without a genre gets the gray stage. Yellow stays for free shows and the current choice, so no genre uses it. `VenueMap` shows the street and opens the venue on the map. We never show a venue's logo, flyer or photo.

The Spotify logo follows Spotify's rules: the whole logo, at least 70px wide, never recolored or inside a sentence, green only on pure black or white.

### Shows that repeat

Shows with one name at one venue on two or more dates are one event, whether weekly or six nights in a row. `recurring_events` stores what its dates share (artist, description, type, genre, price, source) once. Each date keeps its row in `events`, whose id saved shows, votes and shared links use, and `own_details` names what that date doesn't share, such as a dearer night.

- Read shows from the views, never details from `events`: `shows` for visitors, `show_details` for the server (it has descriptions).
- A full write to `events` includes `ALL_ITS_OWN` (`api/_lib/recurring.ts`), so the row counts as it is. After each batch `foldRecurring` moves what is shared. Change only a genre with `setGenres`.
- Venue pages and search name an event once with its dates (`api/_lib/eventDates.ts`). Lists for one night show it on each night.
- `unfold_recurring_events()` in the database undoes it, which going back to older code needs.

### One genre per show

`api/_lib/genres.ts` gives each show its one most likely genre, judged per show and never copied from the venue's other nights. After prices, a scrape opens the pages of shows whose listing names no genre, and a model reads the listing, that page, the act's own website when the calendar links to it (`actSites`), what Wikidata and MusicBrainz say the acts play (`noteGenres` in `api/_lib/performers.ts`), and how the venue describes itself. It must copy the words that show the genre, and `holds` checks that they are there. Without evidence `genres` stays empty and the site shows no genre: "Live music" is never one. Open mic, jam and DJ are a show's type, shown apart from its genre. Karaoke gets a genre only from its own name, and "singer-songwriter" in what a source says about an act is a job, not folk or country (`stands`). Spotify is not a source: its API lists no genres and its terms forbid it. The `find-genres` task does the shows that no scrape has judged. It doesn't read venue pages, so the next scrape judges those shows again. After changing the prompt or rules, move `GENRES_SINCE` up. To try a change on a preview, open `/api/cron/performers?dryRun=1&genres=Union+Pool`, which saves nothing.

The one-tap filters are the genres marked `oneTap` in `STYLES` (`src/lib/shows.ts`). The rest are under Filters.

### Jams checked by hand

`api/_lib/jams.ts` lists jam sessions that repeat and that the scraper can't read, each confirmed on the venue's or host's own page, and the venues we list only for their jams. Every scraper run saves their dates for the next 6 weeks (`saveJams`). A jam on the venue's own calendar replaces ours. A jam not checked again within 90 days (`checked`) stops being listed. Other jam directories are only leads.

### "No proof, no listing" (on trial)

`api/_lib/proof.ts` asks a model for the venue's own words about each show, without telling it what we list, and the code checks that they are on the page and agree with our day, time, price and place. The `check-proof` task runs it twice an hour and changes no listing. Dates and times that stand beside a show's name are found by the code first (`besideNames`), because the model loses its place in long calendars. After changing the rule, move `PROOF_SINCE` up, and every saved page is judged again. It is only a report until Samarth has seen what it would hide. In `scrape_logs`, `page_read` holds the latest page text and raw model answer per venue, to replay a mistake on the real page, and `proof_check` holds what the rule would hold back (`hold`) or leave blank (`blank`).

### Neighborhoods

A venue's neighborhood comes only from its coordinates and the city's boundary shapes (`getNeighborhoodFromCoords` in `src/trigger/lib/geo.ts`). `areaName` in `src/lib/areas.ts` turns that key into the name shown, joining halves such as Bushwick (West) and (East). `src/data/areas.json` is what the map draws, built from the same boundaries by `scripts/build-areas.ts`.

### Previews show made-up listings

On a Vercel preview, or with `SAMPLE_DATA=1 bun run dev`, the site never contacts the live database: `vite.config.ts` gives it a placeholder address and `src/lib/sampleData.ts` answers. Set `LIVE_PREVIEW=1` on Vercel for a preview with real listings.

### Supabase

The Supabase client is initialized in `src/integrations/supabase/client.ts` using `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The generated types in `src/integrations/supabase/types.ts` reflect the live schema — regenerate them with the Supabase CLI when the schema changes. Migrations live in `supabase/migrations/`.

### Pages for search engines

`vercel.json` sends every page through `api/seo.ts`, so its raw HTML has real content. The build renames `index.html` to `app.html`, because Vercel serves a file before any rewrite.

- `/`, `/event/...` and `/venue/...?map=1` fill in `app.html`, which then starts the React app.
- `/venue/...` and topic pages such as `/open-mics/brooklyn` fill in `page.html`: plain HTML with no React, only `src/plainPage.ts` for visit counts.
- A venue's page is `api/_lib/venuePage.ts`: the next show beside a map, its week as a chart, and shows within a walk tonight. A venue with one or two nights that week shows its neighbors' week instead. Sky blue (`skyblue`) marks only the next show, tonight and the venue's pin, always with black. Yellow stays for free shows. `src/plainPage.ts` adds Save, Follow and the map (`plainMap.ts`); the page is complete without them.
- `/venues` fills in `app.html` with every venue that has a show coming up (`api/_lib/venueList.ts`). The app's list and search read the same venues from `/api/listing?venues=1`, on every date for everyone. A new venue joins it and the sitemap by itself with its first show.
- `api/_lib/topics.ts` decides which topic pages exist and which shows are on them. Free pages stay off until `FREE_IS_RELIABLE` is true.
- `bun run dev` doesn't run `api/`, so venue links open the app and topic pages aren't there. The same goes for previews with made-up listings.
- `/venue/...?map=1` ("Open the map" on a venue page) opens the map with that venue picked. The app's own pages, such as `/tonight`, are `noindex` in `vercel.json`: the topic pages are the ones meant for search results.
- A new app route also needs a rewrite to `/app.html` in `vercel.json`, or it is a 404 when opened directly.
- `tests/pagesServer.ts` serves the built site as Vercel would.

### Path Alias

`@/` maps to `src/` throughout the codebase (configured in `vite.config.ts` and `tsconfig.app.json`).

### Styling

Use Tailwind utility classes. Custom design tokens (colors, fonts, animations) are defined in `tailwind.config.ts`. The font is Archivo, narrowed with the `stretch-*` utilities. Yellow (`accent`) marks the current choice and free shows. Every page works in light and dark. Use `cn()` from `lib/utils.ts` for conditional class merging.

## Project Specs

`PROJECT_SPECS/main.md` and `PROJECT_SPECS/phase1.md` contain the product vision and phased technical plan — consult these for feature scope and priorities before adding new functionality.


<!-- TRIGGER.DEV basic START -->
# Trigger.dev Basic Tasks (v4)

**MUST use `@trigger.dev/sdk`, NEVER `client.defineJob`**

## Basic Task

```ts
import { task } from "@trigger.dev/sdk";

export const processData = task({
  id: "process-data",
  retry: {
    maxAttempts: 10,
    factor: 1.8,
    minTimeoutInMs: 500,
    maxTimeoutInMs: 30_000,
    randomize: false,
  },
  run: async (payload: { userId: string; data: any[] }) => {
    // Task logic - runs for long time, no timeouts
    console.log(`Processing ${payload.data.length} items for user ${payload.userId}`);
    return { processed: payload.data.length };
  },
});
```

## Schema Task (with validation)

```ts
import { schemaTask } from "@trigger.dev/sdk";
import { z } from "zod";

export const validatedTask = schemaTask({
  id: "validated-task",
  schema: z.object({
    name: z.string(),
    age: z.number(),
    email: z.string().email(),
  }),
  run: async (payload) => {
    // Payload is automatically validated and typed
    return { message: `Hello ${payload.name}, age ${payload.age}` };
  },
});
```

## Triggering Tasks

### From Backend Code

```ts
import { tasks } from "@trigger.dev/sdk";
import type { processData } from "./trigger/tasks";

// Single trigger
const handle = await tasks.trigger<typeof processData>("process-data", {
  userId: "123",
  data: [{ id: 1 }, { id: 2 }],
});

// Batch trigger (up to 1,000 items, 3MB per payload)
const batchHandle = await tasks.batchTrigger<typeof processData>("process-data", [
  { payload: { userId: "123", data: [{ id: 1 }] } },
  { payload: { userId: "456", data: [{ id: 2 }] } },
]);
```

### Debounced Triggering

Consolidate multiple triggers into a single execution:

```ts
// Multiple rapid triggers with same key = single execution
await myTask.trigger(
  { userId: "123" },
  {
    debounce: {
      key: "user-123-update",  // Unique key for debounce group
      delay: "5s",              // Wait before executing
    },
  }
);

// Trailing mode: use payload from LAST trigger
await myTask.trigger(
  { data: "latest-value" },
  {
    debounce: {
      key: "trailing-example",
      delay: "10s",
      mode: "trailing",  // Default is "leading" (first payload)
    },
  }
);
```

**Debounce modes:**
- `leading` (default): Uses payload from first trigger, subsequent triggers only reschedule
- `trailing`: Uses payload from most recent trigger

### From Inside Tasks (with Result handling)

```ts
export const parentTask = task({
  id: "parent-task",
  run: async (payload) => {
    // Trigger and continue
    const handle = await childTask.trigger({ data: "value" });

    // Trigger and wait - returns Result object, NOT task output
    const result = await childTask.triggerAndWait({ data: "value" });
    if (result.ok) {
      console.log("Task output:", result.output); // Actual task return value
    } else {
      console.error("Task failed:", result.error);
    }

    // Quick unwrap (throws on error)
    const output = await childTask.triggerAndWait({ data: "value" }).unwrap();

    // Batch trigger and wait
    const results = await childTask.batchTriggerAndWait([
      { payload: { data: "item1" } },
      { payload: { data: "item2" } },
    ]);

    for (const run of results) {
      if (run.ok) {
        console.log("Success:", run.output);
      } else {
        console.log("Failed:", run.error);
      }
    }
  },
});

export const childTask = task({
  id: "child-task",
  run: async (payload: { data: string }) => {
    return { processed: payload.data };
  },
});
```

> Never wrap triggerAndWait or batchTriggerAndWait calls in a Promise.all or Promise.allSettled as this is not supported in Trigger.dev tasks.

## Waits

```ts
import { task, wait } from "@trigger.dev/sdk";

export const taskWithWaits = task({
  id: "task-with-waits",
  run: async (payload) => {
    console.log("Starting task");

    // Wait for specific duration
    await wait.for({ seconds: 30 });
    await wait.for({ minutes: 5 });
    await wait.for({ hours: 1 });
    await wait.for({ days: 1 });

    // Wait until specific date
    await wait.until({ date: new Date("2024-12-25") });

    // Wait for token (from external system)
    await wait.forToken({
      token: "user-approval-token",
      timeoutInSeconds: 3600, // 1 hour timeout
    });

    console.log("All waits completed");
    return { status: "completed" };
  },
});
```

> Never wrap wait calls in a Promise.all or Promise.allSettled as this is not supported in Trigger.dev tasks.

## Key Points

- **Result vs Output**: `triggerAndWait()` returns a `Result` object with `ok`, `output`, `error` properties - NOT the direct task output
- **Type safety**: Use `import type` for task references when triggering from backend
- **Waits > 5 seconds**: Automatically checkpointed, don't count toward compute usage
- **Debounce + idempotency**: Idempotency keys take precedence over debounce settings

## NEVER Use (v2 deprecated)

```ts
// BREAKS APPLICATION
client.defineJob({
  id: "job-id",
  run: async (payload, io) => {
    /* ... */
  },
});
```

Use SDK (`@trigger.dev/sdk`), check `result.ok` before accessing `result.output`

<!-- TRIGGER.DEV basic END -->

<!-- TRIGGER.DEV scheduled-tasks START -->
# Scheduled tasks (cron)

Recurring tasks using cron. For one-off future runs, use the **delay** option.

## Define a scheduled task

```ts
import { schedules } from "@trigger.dev/sdk";

export const task = schedules.task({
  id: "first-scheduled-task",
  run: async (payload) => {
    payload.timestamp; // Date (scheduled time, UTC)
    payload.lastTimestamp; // Date | undefined
    payload.timezone; // IANA, e.g. "America/New_York" (default "UTC")
    payload.scheduleId; // string
    payload.externalId; // string | undefined
    payload.upcoming; // Date[]

    payload.timestamp.toLocaleString("en-US", { timeZone: payload.timezone });
  },
});
```

> Scheduled tasks need at least one schedule attached to run.

## Attach schedules

**Declarative (sync on dev/deploy):**

```ts
schedules.task({
  id: "every-2h",
  cron: "0 */2 * * *", // UTC
  run: async () => {},
});

schedules.task({
  id: "tokyo-5am",
  cron: { pattern: "0 5 * * *", timezone: "Asia/Tokyo", environments: ["PRODUCTION", "STAGING"] },
  run: async () => {},
});
```

**Imperative (SDK or dashboard):**

```ts
await schedules.create({
  task: task.id,
  cron: "0 0 * * *",
  timezone: "America/New_York", // DST-aware
  externalId: "user_123",
  deduplicationKey: "user_123-daily", // updates if reused
});
```

### Dynamic / multi-tenant example

```ts
// /trigger/reminder.ts
export const reminderTask = schedules.task({
  id: "todo-reminder",
  run: async (p) => {
    if (!p.externalId) throw new Error("externalId is required");
    const user = await db.getUser(p.externalId);
    await sendReminderEmail(user);
  },
});
```

```ts
// app/reminders/route.ts
export async function POST(req: Request) {
  const data = await req.json();
  return Response.json(
    await schedules.create({
      task: reminderTask.id,
      cron: "0 8 * * *",
      timezone: data.timezone,
      externalId: data.userId,
      deduplicationKey: `${data.userId}-reminder`,
    })
  );
}
```

## Cron syntax (no seconds)

```
* * * * *
| | | | └ day of week (0–7 or 1L–7L; 0/7=Sun; L=last)
| | | └── month (1–12)
| | └──── day of month (1–31 or L)
| └────── hour (0–23)
└──────── minute (0–59)
```

## When schedules won't trigger

- **Dev:** only when the dev CLI is running.
- **Staging/Production:** only for tasks in the **latest deployment**.

## SDK management (quick refs)

```ts
await schedules.retrieve(id);
await schedules.list();
await schedules.update(id, { cron: "0 0 1 * *", externalId: "ext", deduplicationKey: "key" });
await schedules.deactivate(id);
await schedules.activate(id);
await schedules.del(id);
await schedules.timezones(); // list of IANA timezones
```

## Dashboard

Create/attach schedules visually (Task, Cron pattern, Timezone, Optional: External ID, Dedup key, Environments). Test scheduled tasks from the **Test** page.

<!-- TRIGGER.DEV scheduled-tasks END -->

<!-- TRIGGER.DEV realtime START -->
# Trigger.dev Realtime (v4)

**Real-time monitoring and updates for runs**

## Core Concepts

Realtime allows you to:

- Subscribe to run status changes, metadata updates, and streams
- Build real-time dashboards and UI updates
- Monitor task progress from frontend and backend

## Authentication

### Public Access Tokens

```ts
import { auth } from "@trigger.dev/sdk";

// Read-only token for specific runs
const publicToken = await auth.createPublicToken({
  scopes: {
    read: {
      runs: ["run_123", "run_456"],
      tasks: ["my-task-1", "my-task-2"],
    },
  },
  expirationTime: "1h", // Default: 15 minutes
});
```

### Trigger Tokens (Frontend only)

```ts
// Single-use token for triggering tasks
const triggerToken = await auth.createTriggerPublicToken("my-task", {
  expirationTime: "30m",
});
```

## Backend Usage

### Subscribe to Runs

```ts
import { runs, tasks } from "@trigger.dev/sdk";

// Trigger and subscribe
const handle = await tasks.trigger("my-task", { data: "value" });

// Subscribe to specific run
for await (const run of runs.subscribeToRun<typeof myTask>(handle.id)) {
  console.log(`Status: ${run.status}, Progress: ${run.metadata?.progress}`);
  if (run.status === "COMPLETED") break;
}

// Subscribe to runs with tag
for await (const run of runs.subscribeToRunsWithTag("user-123")) {
  console.log(`Tagged run ${run.id}: ${run.status}`);
}

// Subscribe to batch
for await (const run of runs.subscribeToBatch(batchId)) {
  console.log(`Batch run ${run.id}: ${run.status}`);
}
```

### Realtime Streams v2 (Recommended)

```ts
import { streams, InferStreamType } from "@trigger.dev/sdk";

// 1. Define streams (shared location)
export const aiStream = streams.define<string>({
  id: "ai-output",
});

export type AIStreamPart = InferStreamType<typeof aiStream>;

// 2. Pipe from task
export const streamingTask = task({
  id: "streaming-task",
  run: async (payload) => {
    const completion = await openai.chat.completions.create({
      model: "gpt-4",
      messages: [{ role: "user", content: payload.prompt }],
      stream: true,
    });

    const { waitUntilComplete } = aiStream.pipe(completion);
    await waitUntilComplete();
  },
});

// 3. Read from backend
const stream = await aiStream.read(runId, {
  timeoutInSeconds: 300,
  startIndex: 0, // Resume from specific chunk
});

for await (const chunk of stream) {
  console.log("Chunk:", chunk); // Fully typed
}
```

Enable v2 by upgrading to 4.1.0 or later.

## React Frontend Usage

### Installation

```bash
npm add @trigger.dev/react-hooks
```

### Triggering Tasks

```tsx
"use client";
import { useTaskTrigger, useRealtimeTaskTrigger } from "@trigger.dev/react-hooks";
import type { myTask } from "../trigger/tasks";

function TriggerComponent({ accessToken }: { accessToken: string }) {
  // Basic trigger
  const { submit, handle, isLoading } = useTaskTrigger<typeof myTask>("my-task", {
    accessToken,
  });

  // Trigger with realtime updates
  const {
    submit: realtimeSubmit,
    run,
    isLoading: isRealtimeLoading,
  } = useRealtimeTaskTrigger<typeof myTask>("my-task", { accessToken });

  return (
    <div>
      <button onClick={() => submit({ data: "value" })} disabled={isLoading}>
        Trigger Task
      </button>

      <button onClick={() => realtimeSubmit({ data: "realtime" })} disabled={isRealtimeLoading}>
        Trigger with Realtime
      </button>

      {run && <div>Status: {run.status}</div>}
    </div>
  );
}
```

### Subscribing to Runs

```tsx
"use client";
import { useRealtimeRun, useRealtimeRunsWithTag } from "@trigger.dev/react-hooks";
import type { myTask } from "../trigger/tasks";

function SubscribeComponent({ runId, accessToken }: { runId: string; accessToken: string }) {
  // Subscribe to specific run
  const { run, error } = useRealtimeRun<typeof myTask>(runId, {
    accessToken,
    onComplete: (run) => {
      console.log("Task completed:", run.output);
    },
  });

  // Subscribe to tagged runs
  const { runs } = useRealtimeRunsWithTag("user-123", { accessToken });

  if (error) return <div>Error: {error.message}</div>;
  if (!run) return <div>Loading...</div>;

  return (
    <div>
      <div>Status: {run.status}</div>
      <div>Progress: {run.metadata?.progress || 0}%</div>
      {run.output && <div>Result: {JSON.stringify(run.output)}</div>}

      <h3>Tagged Runs:</h3>
      {runs.map((r) => (
        <div key={r.id}>
          {r.id}: {r.status}
        </div>
      ))}
    </div>
  );
}
```

### Realtime Streams with React

```tsx
"use client";
import { useRealtimeStream } from "@trigger.dev/react-hooks";
import { aiStream } from "../trigger/streams";

function StreamComponent({ runId, accessToken }: { runId: string; accessToken: string }) {
  // Pass defined stream directly for type safety
  const { parts, error } = useRealtimeStream(aiStream, runId, {
    accessToken,
    timeoutInSeconds: 300,
    throttleInMs: 50, // Control re-render frequency
  });

  if (error) return <div>Error: {error.message}</div>;
  if (!parts) return <div>Loading...</div>;

  const text = parts.join(""); // parts is typed as AIStreamPart[]

  return <div>Streamed Text: {text}</div>;
}
```

### Wait Tokens

```tsx
"use client";
import { useWaitToken } from "@trigger.dev/react-hooks";

function WaitTokenComponent({ tokenId, accessToken }: { tokenId: string; accessToken: string }) {
  const { complete } = useWaitToken(tokenId, { accessToken });

  return <button onClick={() => complete({ approved: true })}>Approve Task</button>;
}
```

### SWR Hooks (Fetch Once)

```tsx
"use client";
import { useRun } from "@trigger.dev/react-hooks";
import type { myTask } from "../trigger/tasks";

function SWRComponent({ runId, accessToken }: { runId: string; accessToken: string }) {
  const { run, error, isLoading } = useRun<typeof myTask>(runId, {
    accessToken,
    refreshInterval: 0, // Disable polling (recommended)
  });

  if (isLoading) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;

  return <div>Run: {run?.status}</div>;
}
```

## Run Object Properties

Key properties available in run subscriptions:

- `id`: Unique run identifier
- `status`: `QUEUED`, `EXECUTING`, `COMPLETED`, `FAILED`, `CANCELED`, etc.
- `payload`: Task input data (typed)
- `output`: Task result (typed, when completed)
- `metadata`: Real-time updatable data
- `createdAt`, `updatedAt`: Timestamps
- `costInCents`: Execution cost

## Best Practices

- **Use Realtime over SWR**: Recommended for most use cases due to rate limits
- **Scope tokens properly**: Only grant necessary read/trigger permissions
- **Handle errors**: Always check for errors in hooks and subscriptions
- **Type safety**: Use task types for proper payload/output typing
- **Cleanup subscriptions**: Backend subscriptions auto-complete, frontend hooks auto-cleanup

<!-- TRIGGER.DEV realtime END -->