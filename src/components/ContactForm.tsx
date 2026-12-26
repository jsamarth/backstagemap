import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Highlight } from "@/components/Highlight";
import { supabase } from "@/integrations/supabase/client";
import { countHumanAction } from "@/lib/humanVisits";
import { button } from "@/lib/ui";

const FIELD = "w-full border-[1.5px] border-foreground bg-background px-3.5 py-[13px] font-normal placeholder:text-muted-foreground";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_MESSAGE = 500;

interface ContactFormProps {
  /** Asks for a listing to be corrected or removed. The show or venue name, or "" when not known yet. */
  listing?: string;
}

export function ContactForm({ listing }: ContactFormProps) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed" | "bad-email">("idle");
  const isListing = listing !== undefined;

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const [name, email, message] = ["name", "email", "message"].map((k) => String(form.get(k) ?? "").trim());
    if (!name || !message) return;
    if (!EMAIL_RE.test(email)) return setStatus("bad-email");
    setStatus("sending");
    const { error } = await supabase.from("feedback").insert({
      name,
      email,
      thoughts: isListing ? `[Listing request]${listing ? ` ${listing}` : ""}: ${message}` : message,
    } as never);
    if (!error) countHumanAction(isListing ? "report_listing" : "send_feedback");
    setStatus(error ? "failed" : "sent");
  };

  if (status === "sent") {
    return (
      <p role="status" className="text-lg">
        <Highlight>
          <strong>Thanks, got it.</strong>
        </Highlight>{" "}
        We'll reply by email if we need to.
      </p>
    );
  }

  return (
    <form onSubmit={send} data-clarity-mask="true" className="grid max-w-[560px] gap-3.5">
      <label className="grid gap-1.5 font-bold">
        Name
        <input name="name" autoComplete="name" required className={FIELD} />
      </label>
      <label className="grid gap-1.5 font-bold">
        Email
        <input name="email" type="email" autoComplete="email" required className={FIELD} />
      </label>
      <label className="grid gap-1.5 font-bold">
        Message
        <textarea
          name="message"
          rows={4}
          maxLength={MAX_MESSAGE}
          required
          placeholder={isListing ? "What should we change or remove?" : "What should we change?"}
          className={FIELD}
        />
      </label>
      {(status === "failed" || status === "bad-email") && (
        <p role="alert" className="font-bold text-destructive">
          {status === "failed" ? "That didn't send. Please try again." : "Please enter a valid email address."}
        </p>
      )}
      <button type="submit" disabled={status === "sending"} className={button("solid")}>
        {status === "sending" ? "Sending" : isListing ? "Send request" : "Send feedback"}
      </button>
      <p className="text-sm text-muted-foreground">
        We use your name and email only to reply. See the{" "}
        <Link to="/privacy" className="underline underline-offset-2">
          privacy policy
        </Link>
        .
      </p>
    </form>
  );
}
