import { createRoot } from "react-dom/client";
import App from "@/App.tsx";
import { finishSignIn } from "@/lib/account";
import { startAdVisit } from "@/lib/humanVisits";
import "@/index.css";

async function start() {
  // Preview sites never touch the live database: see vite.config.ts.
  if (import.meta.env.VITE_SAMPLE_DATA) {
    const { answerWithSample } = await import("@/lib/sampleData");
    answerWithSample(import.meta.env.VITE_SUPABASE_URL);
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

// First, so the code Google adds to the address is gone before anything reads the address.
void finishSignIn();
startAdVisit();
void start();
