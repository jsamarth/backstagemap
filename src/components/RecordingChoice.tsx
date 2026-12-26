import { useState } from "react";
import { answerRecording, canRecord, recordingAnswer } from "@/lib/recording";

/** On the privacy page: says whether this browser's visits are recorded, and changes it. */
export function RecordingChoice() {
  const [answer, setAnswer] = useState(recordingAnswer);
  if (!canRecord()) return <p>Visits from this browser aren't recorded.</p>;
  const next = answer === "yes" ? "no" : "yes";
  return (
    <p>
      Visits from this browser {answer === "yes" ? "are" : "aren't"} recorded.{" "}
      <button
        type="button"
        onClick={() => {
          setAnswer(next);
          answerRecording(next);
        }}
        className="underline"
      >
        {next === "no" ? "Stop recording" : "Allow recording"}
      </button>
    </p>
  );
}
