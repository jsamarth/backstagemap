import { Link, useLocation } from "react-router-dom";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { startSignIn } from "@/lib/account";
import { countHumanAction, countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { button, LINK } from "@/lib/ui";

/** Google's own logo and colors, as its rules for this button ask. */
function GoogleLogo() {
  return (
    <svg className="size-5 flex-none" viewBox="0 0 24 24" aria-hidden>
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

export function SignInButton() {
  const { date, filters, time, sort, closeSheet } = useSite();
  const { pathname, search, state } = useLocation();
  const { toast } = useToast();

  const signIn = async () => {
    countHumanAction("start_sign_in", { ...dayAnalytics(date), ...filterAnalytics(filters) });
    // Restore known view options, never arbitrary query parameters or private search terms in the URL.
    const params = new URLSearchParams(search);
    const route = new URLSearchParams();
    if (params.has("map")) route.set("map", "1");
    if (params.get("calendar") === "1") route.set("calendar", "1");
    if (params.get("weekend") === "1") route.set("weekend", "1");
    const path = pathname + (route.size ? `?${route}` : "");
    try {
      await startSignIn({ path, date, filters, time, sort: sort === "distance" ? null : sort, ...(pathname === "/search" && typeof state?.query === "string" ? { searchQuery: state.query.slice(0, 120) } : {}) });
      if (import.meta.env.VITE_SAMPLE_DATA) closeSheet();
    } catch {
      countSight("sign_in_failed", { ...dayAnalytics(date), ...filterAnalytics(filters) });
      toast({ title: "Sign-in didn't start", description: "Your browser may be blocking storage for this site.", variant: "destructive" });
    }
  };

  return (
    <div className="grid justify-items-start gap-3">
      <button type="button" onClick={() => void signIn()} className={button("outline", "border-black bg-white text-black max-md:w-full")}>
        <GoogleLogo />
        Continue with Google
      </button>
      <p className="text-[15px] text-muted-foreground">
        We only ask Google for your email address.{" "}
        <Link to="/privacy" onClick={closeSheet} className={LINK}>
          Privacy
        </Link>
      </p>
    </div>
  );
}
