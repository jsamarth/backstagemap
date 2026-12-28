import { defineConfig, devices } from "@playwright/test";
import { localSupabase } from "./tests/localSupabase";

// Its own port, and never an already running dev server: that one may be using the live database.
const PORT = 8090;
const PAGES_PORT = 8091;
export const PAGES_URL = `http://127.0.0.1:${PAGES_PORT}`;
const { url, anonKey, serviceRoleKey } = localSupabase();
// Turns accounts on. Google itself is never contacted.
const GOOGLE = { VITE_GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" };

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "on-first-retry",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
  webServer: [
    {
      command: `bun run dev --host 127.0.0.1 --port ${PORT} --strictPort`,
      url: `http://127.0.0.1:${PORT}`,
      reuseExistingServer: false,
      env: { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey, VITE_COUNTED_HOSTS: "127.0.0.1", VITE_CLARITY_PROJECT: "testproject", ...GOOGLE },
    },
    {
      // The site as it is deployed, for the pages that api/seo.ts writes.
      command: "bunx vite build && mv dist/index.html dist/app.html && bun tests/pagesServer.ts",
      url: PAGES_URL,
      reuseExistingServer: false,
      env: {
        PORT: String(PAGES_PORT),
        VITE_SUPABASE_URL: url,
        VITE_SUPABASE_ANON_KEY: anonKey,
        VITE_SUPABASE_PUBLISHABLE_KEY: anonKey,
        SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
        VITE_COUNTED_HOSTS: "127.0.0.1",
        ...GOOGLE,
      },
    },
  ],
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /(site|accounts)\.spec\.ts/ },
  ],
});
