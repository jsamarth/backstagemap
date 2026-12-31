import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PageHead } from "@/components/PageHead";
import { usePageTitle } from "@/hooks/usePageTitle";
import { canAsk } from "@/lib/consent";
import { openChoices } from "@/lib/consentPanel";
import { button, H2 } from "@/lib/ui";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className={`${H2} pb-2`}>{title}</h2>
      {children}
    </section>
  );
}

function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline"
    >
      {children}
    </a>
  );
}

export default function Privacy() {
  usePageTitle("Privacy");
  return (
    <>
      <PageHead title="Privacy" lead={["Last updated: December 26, 2026"]} />
      <div className="px-4 pb-9 md:px-7 md:pb-12">
        <div className="max-w-[700px] space-y-8 text-lg leading-[1.55]">
          <p>
            BackstageMap is a free map of live music in New York City. This page explains what the site
            collects when you use it, and why. You don't need an account to see tonight's shows, and we don't sell your data.
          </p>

          <Section title="What you send us">
            <p>
              The feedback and listing request forms ask for your name, your email address and a message.
              We store them in our database, hosted by <External href="https://supabase.com/privacy">Supabase</External>,
              and use them only to read your message, act on it and reply. We don't publish them.
            </p>
          </Section>

          <Section title="Your account">
            <p>
              Seeing later nights needs a free account, which you make by signing in
              with <External href="https://policies.google.com/privacy">Google</External>. Google sends us your email
              address and a number that stands for your Google account. We don't ask for your name, your picture or
              anything else, and we never see your password.
            </p>
            <p>
              We store those two, when you signed up and last signed in, and the shows you save while signed in
              with when you saved them, in our database at Supabase. Shows already saved in your browser move to
              your account when you sign in. Only you can see your saved shows on the site. Supabase
              also keeps sign-in records with IP addresses, for security. We use all of this only to sign you in, to
              show your saved shows on every device and to know how many people have accounts. We don't publish it,
              and we would ask you before emailing you anything.
            </p>
            <p>The venues you follow are kept only in your browser, also when you're signed in.</p>
            <p>
              Your browser keeps you signed in until you sign out. To delete your account, open it from the top of
              any page and choose Delete account. That deletes it and its saved shows right away. Supabase's
              log of past sign-ins can keep your email address for longer.
            </p>
          </Section>

          <Section title="What we count">
            <p>
              When you open a show, follow its source link, or vote on whether its details are right, we add
              one to a total for that show in our database. The total doesn't say who you are.
            </p>
            <p>
              We also keep daily totals of how many visits came from real people. The first time each day that you
              move the map, use a filter, open a show or venue, or follow a source link, we add one to that day's
              total for that action. We don't store your name or your IP address with them.
            </p>
            <p>
              To learn whether people come back, your browser remembers the first day it was counted. If you return
              within a week, it tells us once how many days that took, and we add one to a total.
            </p>
            <p>
              If you came from one of our ads or the Product Hunt launch, we add one to that campaign's totals for the day when you arrive, when the site has been
              open for 30 seconds and for two minutes, when you open a show, a venue or a source link, and on your first successful save, share, directions or listing click. Your browser
              keeps track of this until you close the tab. The totals don't say who you are.
            </p>
            <p>
              If something on the site breaks in your browser, it sends us the error message, where in our code it
              happened and which kind of page you were on, such as a show's page. We take web links' details and email
              addresses out of the message, store nothing about who you are with it, and delete it after 30 days.
            </p>
            {/* These links load the page afresh, because Google Analytics can't be stopped once it runs. */}
            <p>
              To leave your browser out of these totals, error reports, Google Analytics and recordings,{" "}
              <a href="/?count=off" className="underline">open this link</a>.
            </p>
          </Section>

          <Section title="Cookies and recordings">
            <p>
              We use Google Analytics and, only if you say yes, Microsoft Clarity recordings. How Google Analytics
              works depends on the country your internet connection appears to be in:
            </p>
            <ul className="space-y-1 list-disc list-inside">
              <li>In the United States it is on for every visit, and our cookie panel has no switch for it.</li>
              <li>
                In the European Economic Area, the UK and Switzerland, or if we can't tell the country, it stays off
                unless you accept it.
              </li>
              <li>Everywhere else it is on until you turn it off in the panel.</li>
            </ul>
            <p>
              If you turned it off earlier, it stays off until you change your choices. Browsers that send the Global
              Privacy Control signal get neither. Anyone, in any country, can keep both off
              by <a href="/?count=off" className="underline">opening this link</a>.
            </p>
            <p>
              <External href="https://policies.google.com/technologies/partner-sites">Google Analytics 4</External> tells
              us which pages are visited, roughly where visitors are, how long visits last, which ad or shared link they came from and
              which devices people use. We also send it what people do here, such as opening a show, changing a filter,
              saving, following a venue, sharing or signing in and whether that worked, how many search results there are (but not the search words), and when a page has nothing to show or needs an account. We never
              send it your email address or what you write in our forms. It sets cookies to tell visitors and visits apart.
            </p>
            <p>
              <External href="https://clarity.microsoft.com">Microsoft Clarity</External> records how you use the site:
              which pages you see, and where you tap, move and scroll. What you type is hidden. It sets a cookie to
              join up your visits. With recording consent, we also mark sessions with broad action categories so we can review usability. We keep most recordings for 30 days and some for up to nine months. Microsoft
              handles this data under
              its <External href="https://www.microsoft.com/privacy/privacystatement">privacy statement</External>.
            </p>
            {canAsk() ? (
              <button type="button" onClick={() => openChoices(true)} className={button()}>
                Change your choices
              </button>
            ) : (
              <p>Both are off in this browser.</p>
            )}
          </Section>

          <Section title="Counts without cookies">
            <p>
              <External href="https://vercel.com/docs/analytics/privacy-policy">Vercel Web Analytics</External> counts
              page views, and <External href="https://vercel.com/docs/speed-insights/privacy-policy">Vercel Speed Insights</External> measures
              how fast pages load. Vercel says neither uses cookies, so these run for everyone, like our own totals
              above.
            </p>
          </Section>

          <Section title="Services that load the site">
            <p>
              Your browser gets the site and lists of shows from Vercel, your sign-in from Google and Supabase, map images
              from <External href="https://openfreemap.org">OpenFreeMap</External> and fonts from Google. As with any
              website, each of them receives your IP address and basic browser details when it answers.
            </p>
          </Section>

          <Section title="Your location">
            <p>
              If you let the site use your location, it is used in your browser to center the map. We don't
              send it to our database or save it.
            </p>
          </Section>

          <Section title="What stays in your browser">
            <p>We keep these in your browser's local storage:</p>
            <ul className="space-y-1 list-disc list-inside">
              <li>The shows you've saved without signing in</li>
              <li>The last 20 shows you opened, used only to suggest others on your Picks page</li>
              <li>Whether you chose the light or dark theme</li>
              <li>Which shows you've opened or voted on, so we don't count you twice</li>
              <li>The first and last day we counted you, and which actions we counted on the last one</li>
              <li>What you chose about cookies and recordings</li>
              <li>In this tab, consented analytics campaign and time of first meaningful action, without account identifiers</li>
              <li>That you asked not to be counted, if you did</li>
              <li>Your sign-in, if you have an account</li>
            </ul>
            <p>Clearing your browser's data for this site removes them.</p>
          </Section>

          <Section title="Corrections, removals and questions">
            <p>
              To see, correct or delete a message you sent us, to have a listing corrected or removed, or to ask
              about this policy, <Link to="/?contact=listing" className="underline">send us a request</Link>.
            </p>
          </Section>
        </div>
      </div>
    </>
  );
}
