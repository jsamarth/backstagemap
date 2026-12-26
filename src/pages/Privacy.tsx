import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { RecordingChoice } from "@/components/RecordingChoice";
import { PageHead } from "@/components/PageHead";
import { usePageTitle } from "@/hooks/usePageTitle";
import { H2 } from "@/lib/ui";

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
      <PageHead title="Privacy" lead="Last updated: December 26, 2026" />
      <div className="px-4 pb-9 md:px-7 md:pb-12">
        <div className="max-w-[700px] space-y-8 text-lg leading-[1.55]">
          <p>
            BackstageMap is a free map of live music in New York City. This page explains what the site
            collects when you use it, and why. You don't need an account, and we don't sell your data.
          </p>

          <Section title="What you send us">
            <p>
              The feedback and listing request forms ask for your name, your email address and a message.
              We store them in our database, hosted by <External href="https://supabase.com/privacy">Supabase</External>,
              and use them only to read your message, act on it and reply. We don't publish them.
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
              To leave your browser out of these daily totals and out of Google Analytics,{" "}
              <Link to="/?count=off" className="underline">open this link</Link>.
            </p>
          </Section>

          <Section title="Analytics">
            <p>
              <External href="https://policies.google.com/technologies/partner-sites">Google Analytics 4</External> tells
              us which pages are visited, roughly where visitors are, how long visits last and which devices people
              use. We also send it what people do here, such as opening a show, changing a filter, saving or sharing,
              the words typed into search, and when a page has nothing to show. That tells us where the site is hard
              to use. We never send it what you write in our forms. It sets cookies to tell visitors and visits apart. You can block it with
              the <External href="https://tools.google.com/dlpage/gaoptout">Google Analytics opt-out add-on</External>.
            </p>
            <p>
              <External href="https://vercel.com/docs/analytics/privacy-policy">Vercel Web Analytics</External> counts
              page views, and <External href="https://vercel.com/docs/speed-insights/privacy-policy">Vercel Speed Insights</External> measures
              how fast pages load. Vercel says neither uses cookies.
            </p>
          </Section>

          <Section title="Screen recordings, only if you say yes">
            <p>
              We may ask to record how you use the site: which pages you see, and where you tap, move and scroll. If
              you say yes, <External href="https://clarity.microsoft.com">Microsoft Clarity</External> makes the
              recording, sets a cookie to join up your visits, and keeps most recordings for 30 days and some for up
              to nine months. What you type is hidden. We use recordings to find out where the site is hard to use.
              Microsoft handles this data under
              its <External href="https://www.microsoft.com/privacy/privacystatement">privacy statement</External>.
            </p>
            <p>
              Until you say yes, nothing goes to Clarity. We don't ask browsers that send the Global Privacy Control
              signal.
            </p>
            <RecordingChoice />
          </Section>

          <Section title="Services that load the site">
            <p>
              Your browser gets the site from Vercel, listings from Supabase, map images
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
              <li>Whether you've seen the welcome screen</li>
              <li>The shows you've saved</li>
              <li>The last 20 shows you opened, used only to suggest others on your Picks page</li>
              <li>Whether you chose the light or dark theme</li>
              <li>Which shows you've opened or voted on, so we don't count you twice</li>
              <li>The first and last day we counted you, and which actions we counted on the last one</li>
              <li>Whether you said yes or no to recording</li>
              <li>That you asked not to be counted, if you did</li>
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
