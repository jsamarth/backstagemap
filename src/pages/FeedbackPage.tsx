import { ContactForm } from "@/components/ContactForm";
import { PageHead } from "@/components/PageHead";
import { usePageTitle } from "@/hooks/usePageTitle";

export default function FeedbackPage() {
  usePageTitle("Feedback");
  return (
    <>
      <PageHead title="Tell us what to fix" lead={["Missing venue, wrong time, or an idea?", "We read every message."]} />
      <div className="px-4 pb-9 md:px-7 md:pb-12">
        <ContactForm />
      </div>
    </>
  );
}
