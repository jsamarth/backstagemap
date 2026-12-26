import { Link } from "react-router-dom";
import { PageHead } from "@/components/PageHead";
import { ShowRow } from "@/components/ShowRow";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useSite } from "@/hooks/useSite";
import { sortEvents } from "@/lib/eventFormat";
import { button, H2 } from "@/lib/ui";

export default function SavedPage() {
  const { saved, tonight } = useSite();
  const coming = sortEvents(saved.filter((e) => e.date >= tonight));
  const past = sortEvents(saved.filter((e) => e.date < tonight)).reverse();
  usePageTitle("Saved shows");

  return (
    <>
      <PageHead title="Saved shows" lead={["Kept on this device.", "No account needed."]} />
      <section className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        {saved.length === 0 && <p className="text-lg">Nothing saved yet. Tap Save on any show and it waits for you here.</p>}
        <ul>
          {coming.map((e) => (
            <ShowRow key={e.id} show={e} dated />
          ))}
        </ul>
        {past.length > 0 && (
          <>
            <h2 className={`${H2} pb-4 pt-9`}>Already happened</h2>
            <ul>
              {past.map((e) => (
                <ShowRow key={e.id} show={e} dated />
              ))}
            </ul>
          </>
        )}
        {saved.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-[26px]">
            <Link to="/picks" className={button("solid", "flex-none")}>
              See picks based on these
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
