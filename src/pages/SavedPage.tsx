import { Link } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { ShowRow } from "@/components/ShowRow";
import { SignInButton } from "@/components/SignInButton";
import { Skeleton } from "@/components/Skeleton";
import { useAccount } from "@/hooks/useAccount";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useSite } from "@/hooks/useSite";
import { SIGN_IN_ON } from "@/lib/account";
import { sortEvents } from "@/lib/eventFormat";
import { button, H2 } from "@/lib/ui";

export default function SavedPage() {
  const { saved, tonight, isLoadingSaved, savedFailed, retrySaved } = useSite();
  const account = useAccount();
  const coming = sortEvents(saved.filter((e) => e.date >= tonight));
  const past = sortEvents(saved.filter((e) => e.date < tonight)).reverse();
  usePageTitle("Saved shows");

  return (
    <>
      <PageHead title="Saved shows" lead={account ? ["Kept in your account.", "Sign in on any device to see them."] : ["Kept on this device.", "No account needed."]} />
      {savedFailed && <LoadError onRetry={retrySaved} />}
      <section className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        {isLoadingSaved && <Skeleton />}
        {saved.length === 0 && !isLoadingSaved && !savedFailed && <p className="text-lg">Nothing saved yet. Tap Save on any show and it waits for you here.</p>}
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
        {SIGN_IN_ON && account === null && (
          <div className="grid max-w-[700px] gap-[18px] pt-9">
            <h2 className={H2}>Keep them on every device</h2>
            <p className="text-lg">Sign in, free, and your saved shows are on your phone and your computer.</p>
            <SignInButton />
          </div>
        )}
      </section>
    </>
  );
}
