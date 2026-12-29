import { useState } from "react";
import { SignInButton } from "@/components/SignInButton";
import { Sheet, SheetButtons } from "@/components/sheets/Sheet";
import { useAccount } from "@/hooks/useAccount";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { deleteAccount, signOut } from "@/lib/account";
import { button, LINK } from "@/lib/ui";

export function AccountSheet() {
  const { closeSheet } = useSite();
  const account = useAccount();
  const { toast } = useToast();
  const [step, setStep] = useState<"account" | "confirm" | "deleting">("account");

  const leave = async () => {
    await signOut();
    closeSheet();
    toast({ title: "You're signed out" });
  };
  const remove = async () => {
    setStep("deleting");
    try {
      await deleteAccount();
      closeSheet();
      toast({ title: "Your account is deleted" });
    } catch {
      setStep("confirm");
      toast({ title: "Your account wasn't deleted", description: "Please try again in a minute.", variant: "destructive" });
    }
  };

  if (!account) {
    return (
      <Sheet
        title="Sign in to see every night"
        lead="Tonight is open to everyone. A free account unlocks every full lineup, keeps your saved shows on every device, and gives you picks for the week."
        onClose={closeSheet}
      >
        <SignInButton />
        <SheetButtons>
          <button type="button" onClick={closeSheet} className={button()}>
            Close
          </button>
        </SheetButtons>
      </Sheet>
    );
  }

  if (step !== "account") {
    return (
      <Sheet
        title="Delete your account?"
        lead="This can't be undone. The shows saved in it are deleted too. You can sign up again at any time."
        onClose={closeSheet}
      >
        <SheetButtons>
          <button type="button" disabled={step === "deleting"} onClick={() => void remove()} className={button("solid")}>
            {step === "deleting" ? "Deleting" : "Delete account"}
          </button>
          <button type="button" onClick={() => setStep("account")} className={button()}>
            Keep it
          </button>
        </SheetButtons>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Your account"
      lead={
        <>
          {/* Clarity's recordings leave this out. */}
          Signed in as <b data-clarity-mask="true" className="[overflow-wrap:anywhere]">{account.email}</b>. Every coming night is open to you, and your saved shows are here on every device you sign in on.
        </>
      }
      onClose={closeSheet}
    >
      <SheetButtons>
        <button type="button" onClick={() => void leave()} className={button("solid")}>
          Sign out
        </button>
        <button type="button" onClick={closeSheet} className={button()}>
          Close
        </button>
      </SheetButtons>
      <button type="button" onClick={() => setStep("confirm")} className={`${LINK} mt-4 min-h-11`}>
        Delete account
      </button>
    </Sheet>
  );
}
