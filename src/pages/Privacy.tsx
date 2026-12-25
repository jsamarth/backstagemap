import type { ReactNode } from "react";
import { Link } from "react-router-dom";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="text-muted-foreground space-y-2">
      <h2 className="font-display font-semibold text-base text-foreground mb-3">{title}</h2>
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
      className="underline hover:text-foreground transition-colors"
    >
      {children}
    </a>
  );
}

export default function Privacy() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-2xl mx-auto px-6 py-12">
        <div className="mb-8">
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
            ← Back to map
          </Link>
        </div>

        <h1 className="font-display text-3xl font-bold mb-2">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground mb-8">Last updated: December 25, 2026</p>

        <div className="space-y-8 text-sm leading-relaxed">
          <p className="text-muted-foreground">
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
              total for that action. We don't store your name, your IP address or anything that connects one day's
              visit to another. To leave your browser out of these daily totals,{" "}
              <Link to="/?count=off" className="underline hover:text-foreground transition-colors">open this link</Link>.
            </p>
          </Section>

          <Section title="Analytics">
            <p>
              <External href="https://policies.google.com/technologies/partner-sites">Google Analytics 4</External> tells
              us which pages are visited, roughly where visitors are, how long visits last and which devices people
              use. It sets cookies to tell visitors and visits apart. You can block it with
              the <External href="https://tools.google.com/dlpage/gaoptout">Google Analytics opt-out add-on</External>.
            </p>
            <p>
              <External href="https://vercel.com/docs/analytics/privacy-policy">Vercel Web Analytics</External> counts
              page views, and <External href="https://vercel.com/docs/speed-insights/privacy-policy">Vercel Speed Insights</External> measures
              how fast pages load. Vercel says neither uses cookies.
            </p>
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
              <li>Which shows you've opened or voted on, so we don't count you twice</li>
              <li>Which actions we've already counted today, or that you asked not to be counted</li>
            </ul>
            <p>Clearing your browser's data for this site removes them.</p>
          </Section>

          <Section title="Corrections, removals and questions">
            <p>
              To see, correct or delete a message you sent us, to have a listing corrected or removed, or to ask
              about this policy, <Link to="/?contact=listing" className="underline hover:text-foreground transition-colors">send us a request</Link>.
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}
