import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { useTheme } from "next-themes";
import { Bookmark, CalendarDays, Clock, Contrast, Map as MapIcon, Search, Star, User, type LucideIcon } from "lucide-react";
import { Link, NavLink, Outlet, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { AccountSheet } from "@/components/sheets/AccountSheet";
import { DateSheet } from "@/components/sheets/DateSheet";
import { FiltersSheet } from "@/components/sheets/FiltersSheet";
import { ListingSheet } from "@/components/sheets/ListingSheet";
import { ShareSheet } from "@/components/sheets/ShareSheet";
import { useAccount } from "@/hooks/useAccount";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { SIGN_IN_ON } from "@/lib/account";
import { clearGoogleCookies, recordPageView } from "@/lib/consent";
import { startChoices } from "@/lib/consentPanel";
import { setCounted } from "@/lib/humanVisits";
import { GUIDES } from "@/lib/shows";
import { cn } from "@/lib/utils";

const [JAMS, FREE_BROOKLYN] = GUIDES;

const NAV = [
  { to: "/", label: "Map" },
  { to: "/tonight", label: "Tonight" },
  { to: "/week", label: "This week" },
  { to: JAMS.path, label: "Open mics", more: " and jams" },
  { to: "/venues", label: "Venues" },
  { to: "/picks", label: "Picks", more: " for you" },
];

const TABS: { to: string; label: string; Icon: LucideIcon }[] = [
  { to: "/", label: "Map", Icon: MapIcon },
  { to: "/tonight", label: "Tonight", Icon: Clock },
  { to: "/week", label: "Week", Icon: CalendarDays },
  { to: "/picks", label: "Picks", Icon: Star },
  { to: "/saved", label: "Saved", Icon: Bookmark },
];

const FOOTER = [
  { to: "/venues", label: "All venues" },
  { to: JAMS.path, label: "Open mics and jams" },
  { to: FREE_BROOKLYN.path, label: "Free in Brooklyn tonight" },
  { to: "/worth-going-out", label: "Worth going out for" },
  { to: "/feedback", label: "Feedback" },
  { to: "/privacy", label: "Privacy" },
];

const TOOL = "flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap px-2.5 font-semibold";

function Header() {
  const { saved, tonight, setDate, date, openSheet } = useSite();
  const account = useAccount();
  const { resolvedTheme, setTheme } = useTheme();
  const other = resolvedTheme === "dark" ? "light" : "dark";

  return (
    <header className="sticky top-0 z-30 flex h-[--top] items-center gap-2 border-b border-soft bg-background px-4 md:gap-4 lg:px-7 xl:gap-7">
      <Link to="/" className="flex min-h-11 flex-none items-center gap-2.5 whitespace-nowrap text-lg font-bold max-[359px]:gap-1.5 max-[359px]:text-base">
        <img src="/logo-no-bg.png" alt="" className="size-8 object-contain" />
        <span className="max-[1099px]:md:sr-only max-[419px]:w-min max-[419px]:whitespace-normal max-[419px]:leading-[1.1]">Backstage Map</span>
      </Link>
      <nav aria-label="Main" className="hidden flex-1 md:flex lg:gap-1">
        {NAV.map(({ to, label, more }) => (
          <NavLink
            key={to}
            to={to}
            end
            // The tab says "Tonight", so it leads back to tonight from any other date.
            onClick={to === "/tonight" && date !== tonight ? () => setDate(tonight) : undefined}
            className={({ isActive }) =>
              cn(
                "flex min-h-11 items-center whitespace-nowrap px-2 font-semibold xl:px-3",
                isActive && "bg-accent text-accent-foreground",
              )
            }
          >
            {label}
            {more && <span className="whitespace-pre max-[1399px]:hidden">{more}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="ml-auto flex gap-1 max-[359px]:gap-0">
        <Link to="/search" aria-label="Search" className={TOOL}>
          <Search className="size-5" aria-hidden />
          <span className="hidden xl:inline">Search</span>
        </Link>
        <Link to="/saved" className={cn(TOOL, "max-md:hidden")}>
          <Bookmark className="size-5" aria-hidden />
          <span className="max-lg:sr-only">Saved</span> {saved.length}
        </Link>
        <button type="button" onClick={() => setTheme(other)} aria-label={`Switch to ${other} theme`} className={TOOL}>
          <Contrast className="size-5" aria-hidden />
          <span className="hidden capitalize xl:inline">{other}</span>
        </button>
        {SIGN_IN_ON && (
          <button type="button" onClick={() => openSheet({ name: "account" })} className={cn(TOOL, account === null && "bg-foreground text-background")}>
            {account === null ? "Sign in" : <User className="size-5" aria-label="Your account" />}
          </button>
        )}
      </div>
    </header>
  );
}

function Tabs() {
  const { tonight, setDate, date, saved } = useSite();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 bg-bar pb-[env(safe-area-inset-bottom,0px)] text-bar-foreground md:hidden [&_:focus-visible]:outline-accent"
    >
      {TABS.map(({ to, label, Icon }) => (
        <NavLink
          key={to}
          to={to}
          end
          onClick={to === "/tonight" && date !== tonight ? () => setDate(tonight) : undefined}
          className={({ isActive }) =>
            cn(
              "grid min-h-[58px] content-center justify-items-center gap-[3px] text-[13px] font-semibold",
              isActive && "bg-accent text-accent-foreground",
            )
          }
        >
          <Icon className="size-5" aria-hidden />
          <span className="whitespace-nowrap">
            {label}
            {to === "/saved" && saved.length > 0 && ` ${saved.length}`}
          </span>
        </NavLink>
      ))}
    </nav>
  );
}

const PLAIN_PAGES = [
  { href: "/live-music/tonight", label: "All live music tonight" },
  { href: "/live-music/this-weekend", label: "This weekend" },
  { href: "/open-mics/nyc", label: "Open mics" },
  { href: "/jam-sessions/nyc", label: "Jam sessions" },
  { href: "/jazz/nyc", label: "Jazz" },
  { href: "/live-music/brooklyn", label: "Brooklyn" },
  { href: "/live-music/manhattan", label: "Manhattan" },
  { href: "/live-music/nyc", label: "All pages" },
];

function Footer() {
  return (
    <footer className="flex flex-wrap items-center gap-x-6 gap-y-1 bg-muted px-4 py-5 md:p-7">
      {FOOTER.map(({ to, label }) => (
        <Link key={to} to={to} className="inline-flex min-h-11 items-center underline underline-offset-[3px]">
          {label}
        </Link>
      ))}
      {/* Ordinary links to the pages api/seo.ts writes, so search engines can find them. Previews don't have those. */}
      {!import.meta.env.VITE_SAMPLE_DATA &&
        PLAIN_PAGES.map(({ href, label }) => (
          <a key={href} href={href} className="inline-flex min-h-11 items-center underline underline-offset-[3px]">
            {label}
          </a>
        ))}
      <p className="basis-full text-sm text-muted-foreground">Listings can change. Check with the venue before you go.</p>
    </footer>
  );
}

/** Handles "/?contact=listing", and "/?count=off", which leaves this browser out of the visit totals. */
function useLinkOptions() {
  const [params, setParams] = useSearchParams();
  const { openSheet } = useSite();
  const { toast } = useToast();
  const contact = params.get("contact");
  const count = params.get("count");

  useEffect(() => {
    if (contact !== "listing" && count !== "off" && count !== "on") return;
    if (contact === "listing") openSheet({ name: "listing", about: "" });
    if (count) {
      setCounted(count === "on");
      if (count === "off") clearGoogleCookies();
      toast({
        title: count === "on" ? "Visits from this browser are counted" : "Visits from this browser aren't counted",
      });
    }
    setParams({}, { replace: true });
  }, [contact, count, openSheet, setParams, toast]);
}

export function Layout() {
  const { pathname, key } = useLocation();
  const { sheet } = useSite();
  useLinkOptions();
  useEffect(() => void startChoices(true), []);
  useEffect(() => recordPageView(), [pathname]);
  const how = useNavigationType();
  const main = useRef<HTMLElement>(null);
  const positions = useRef(new Map<string, number>());
  const previousPath = useRef<string | null>(null);
  useEffect(() => {
    const old = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = old; };
  }, []);
  useLayoutEffect(() => {
    const remembered = positions.current.get(key);
    if (how === "POP" && remembered !== undefined) window.scrollTo(0, remembered);
    else if (previousPath.current !== pathname) window.scrollTo(0, 0);
    previousPath.current = pathname;
    // Record the place in each list, so Back to results does not jump to its first item.
    const remember = () => {
      if (positions.current.size >= 40 && !positions.current.has(key)) positions.current.delete(positions.current.keys().next().value!);
      positions.current.set(key, window.scrollY);
    };
    remember();
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [pathname, key, how]);

  return (
    <div
      style={import.meta.env.VITE_SAMPLE_DATA ? ({ "--banner": "32px" } as CSSProperties) : undefined}
      className="flex min-h-dvh flex-col max-md:pb-[calc(58px+env(safe-area-inset-bottom,0px))]"
    >
      <a
        href="#main"
        onClick={(e) => {
          // Not a new address, which would count as another step for the Back button.
          e.preventDefault();
          main.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:border-[1.5px] focus:border-foreground focus:bg-background focus:px-4 focus:py-2.5 focus:font-bold"
      >
        Skip to main content
      </a>
      {import.meta.env.VITE_SAMPLE_DATA && (
        <p className="bg-accent px-4 py-1.5 text-sm leading-5 font-semibold text-accent-foreground md:px-7">
          Preview. Every show and venue here is made up.
        </p>
      )}
      <Header />
      <main id="main" ref={main} tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      <Footer />
      <Tabs />
      {sheet?.name === "filters" && <FiltersSheet />}
      {sheet?.name === "date" && <DateSheet />}
      {sheet?.name === "account" && <AccountSheet />}
      {sheet?.name === "share" && <ShareSheet show={sheet.show} />}
      {sheet?.name === "listing" && <ListingSheet about={sheet.about} />}
    </div>
  );
}
