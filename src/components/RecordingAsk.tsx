import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { answerRecording, canRecord, recordingAnswer, startRecording, type Answer } from "@/lib/recording";
import { button, LINK } from "@/lib/ui";

/**
 * Asks before recording a visit, once the visitor has clicked something, so the opening map has nothing
 * in front of it. No answer means no recording.
 */
export function RecordingAsk() {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    startRecording();
    if (recordingAnswer()) return;
    const ask = () => setAsking(canRecord() && !recordingAnswer());
    window.addEventListener("click", ask, { once: true });
    return () => window.removeEventListener("click", ask);
  }, []);
  if (!asking) return null;

  const reply = (answer: Answer) => {
    setAsking(false);
    answerRecording(answer);
  };
  return (
    <section
      aria-label="Recording"
      className="fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-30 border-t-4 border-foreground bg-background px-4 py-3.5 md:inset-x-auto md:bottom-5 md:right-5 md:w-[400px] md:border-2 md:p-5"
    >
      <h2 className="text-xl font-extrabold leading-tight stretch-tight">Can we record how you use the site?</h2>
      <p className="pb-3 pt-1.5 text-[15px] leading-snug">
        The pages you see, your taps and your scrolling go to Microsoft Clarity, to show us where people get stuck. What you type is hidden.{" "}
        <Link to="/privacy" className={LINK}>
          Privacy
        </Link>
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={() => reply("yes")} className={button("outline", "min-h-11 flex-1")}>
          Yes, that's OK
        </button>
        <button type="button" onClick={() => reply("no")} className={button("outline", "min-h-11 flex-1")}>
          No thanks
        </button>
      </div>
    </section>
  );
}
