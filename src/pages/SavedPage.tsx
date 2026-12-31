import { Bookmark, CalendarDays } from "lucide-react";
import { hasEnded } from "@api/_lib/nights";
import { Link } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { ShowRow } from "@/components/ShowRow";
import { SortMenu } from "@/components/SortMenu";
import { SignInButton } from "@/components/SignInButton";
import { Skeleton } from "@/components/Skeleton";
import { useAccount } from "@/hooks/useAccount";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useSite } from "@/hooks/useSite";
import { SIGN_IN_ON } from "@/lib/account";
import { distanceMiles } from "@/lib/distances";
import { sortEvents } from "@/lib/eventFormat";
import { sortShows } from "@/lib/sorting";
import { button, H2 } from "@/lib/ui";

export default function SavedPage() {
  const { saved, tonight, isLoadingSaved, savedFailed, retrySaved, sort, position } = useSite();
  const account = useAccount();
  const coming = sortShows(saved.filter((e) => e.date >= tonight && !hasEnded(e)), sort ?? "time", position);
  const past = sortEvents(saved.filter((e) => e.date < tonight || hasEnded(e))).reverse();
  usePageTitle("Saved shows");

  return (
    <>
      <PageHead title="Saved shows" lead={account ? ["Kept in your account.", "Sign in on any device to see them."] : ["Kept on this device.", "No account needed."]} />
      {savedFailed && <LoadError onRetry={retrySaved} />}
      <section className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        {isLoadingSaved && <Skeleton />}
        {saved.length === 0 && !isLoadingSaved && !savedFailed && (
          <div className="mb-6 max-w-[680px] border border-soft bg-muted/60 p-6 md:p-8">
            <Bookmark aria-hidden className="mb-4 size-8" />
            <h2 className="mb-2 text-2xl font-extrabold stretch-tight md:text-3xl">Nothing saved yet.</h2>
            <p className="mb-5 leading-relaxed text-muted-foreground">Tap Save on any show and build a little lineup of places to go. Your saves stay here, even without an account.</p>
            <Link to="/" className={button("solid")}>Find live music</Link>
          </div>
        )}
        {coming.length > 0 && (
          <>
            <h2 className="mb-4 flex items-center gap-2 text-2xl font-extrabold stretch-tight md:text-3xl"><CalendarDays aria-hidden className="size-5" /> Upcoming <span className="text-sm font-semibold tracking-normal text-muted-foreground">{coming.length}</span></h2>
            {coming.length > 1 && <SortMenu usual="Date" className="pb-4" />}
            <ul>{coming.map((e) => <ShowRow key={e.id} show={e} dated miles={sort === "distance" && position ? distanceMiles(position, e.venues) : undefined} />)}</ul>
          </>
        )}
        {past.length > 0 && coming.length === 0 && (
          <div className="mb-6 flex flex-wrap items-center gap-3 border border-soft bg-muted/60 p-4">
            <p className="flex-1 font-semibold">No upcoming saved shows.</p>
            <Link to="/" className={button("solid")}>Find something new</Link>
          </div>
        )}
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
        {SIGN_IN_ON && account === null && (
          <div className="mt-9 grid max-w-[700px] gap-4 border-t border-soft pt-6">
            <h2 className={H2}>Keep them on every device</h2>
            <p className="text-lg">Sign in for free to sync your saved shows from your phone to your computer.</p>
            <SignInButton />
          </div>
        )}
      </section>
    </>
  );
}
