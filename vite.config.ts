import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
// Preview sites on Vercel show made-up venues and shows, and are given an address that isn't the
// live database. Set LIVE_PREVIEW=1 on Vercel for a preview that reads the real one.
const isSample = process.env.SAMPLE_DATA === "1" || (process.env.VERCEL_ENV === "preview" && process.env.LIVE_PREVIEW !== "1");

// https://vitejs.dev/config/
export default defineConfig(() => ({
  define: isSample
    ? {
        "import.meta.env.VITE_SAMPLE_DATA": JSON.stringify("1"),
        "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://sample.invalid"),
        "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("sample"),
      }
    : {},
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    // Visits to a preview don't belong in the site's Google Analytics.
    isSample && {
      name: "no-analytics-on-previews",
      transformIndexHtml: (html: string) => html.replace(/<!-- Google tag[\s\S]*?gtag\('config'[\s\S]*?<\/script>/, ""),
    },
  ],
  build: {
    rollupOptions: {
      input: {
        app: path.resolve(__dirname, "index.html"),
        page: path.resolve(__dirname, "page.html"),
      },
    },
  },
  resolve: {
    alias: {
      "@api": path.resolve(__dirname, "./api"),
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
