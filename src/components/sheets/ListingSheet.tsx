import { ContactForm } from "@/components/ContactForm";
import { Sheet, SheetButtons } from "@/components/sheets/Sheet";
import { useSite } from "@/hooks/useSite";
import { button } from "@/lib/ui";

export function ListingSheet({ about }: { about: string }) {
  const { closeSheet } = useSite();
  return (
    <Sheet
      title="Correct or remove a listing"
      lead={`Run this venue or play this show? Tell us what to fix or take down${about ? ` for ${about}` : ", with the venue or show name"}.`}
      onClose={closeSheet}
    >
      <ContactForm listing={about} />
      <SheetButtons>
        <button type="button" onClick={closeSheet} className={button()}>
          Close
        </button>
      </SheetButtons>
    </Sheet>
  );
}
