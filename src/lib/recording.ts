import { countHumanAction, isCounted } from "@/lib/humanVisits";

// The Microsoft Clarity project that keeps the recordings. The tests use a made-up one.
const PROJECT = import.meta.env.VITE_CLARITY_PROJECT ?? "zz9mr80oak";
const ANSWER_KEY = "backstagemap_recording";

type Clarity = ((...args: unknown[]) => void) & { q?: unknown[][] };
type ClarityWindow = Window & { clarity?: Clarity };

export type Answer = "yes" | "no";

/** Whether this visitor can be asked. Browsers that signal "don't share my data" never are. */
export function canRecord() {
  try {
    const signalsNo = (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
    // A link that turns counting off is still being handled when the page starts.
    const changingCount = new URLSearchParams(window.location.search).has("count");
    return !signalsNo && !changingCount && isCounted();
  } catch {
    return false; // Storage is blocked, so an answer couldn't be kept.
  }
}

export function recordingAnswer(): Answer | null {
  try {
    const answer = localStorage.getItem(ANSWER_KEY);
    return answer === "yes" || answer === "no" ? answer : null;
  } catch {
    return null;
  }
}

/** Loads Clarity, only for someone who said yes. Until then Microsoft gets nothing. */
export function startRecording() {
  const w = window as ClarityWindow;
  if (w.clarity || recordingAnswer() !== "yes" || !canRecord()) return;
  const clarity: Clarity = (...args) => void (clarity.q ??= []).push(args);
  w.clarity = clarity;
  clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.clarity.ms/tag/${PROJECT}`;
  document.head.append(script);
}

export function answerRecording(answer: Answer) {
  localStorage.setItem(ANSWER_KEY, answer);
  countHumanAction(answer === "yes" ? "allow_recording" : "refuse_recording");
  const { clarity } = window as ClarityWindow;
  if (answer === "yes") return startRecording();
  if (!clarity) return;
  // Clears its cookies. It would go on without them, so the page is loaded again without Clarity.
  clarity("consent", false);
  window.location.reload();
}
