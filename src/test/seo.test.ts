import { describe, expect, it } from "vitest";
import {
  buildEventMeta,
  buildSitemap,
  nycOffset,
  renderHtml,
  type SeoEvent,
  type SeoVenue,
} from "../../api/_lib/seo";

const template = `<!doctype html><html><head>
<title>BackstageMap: live music in NYC, on a map</title>
<meta name="description" content="Find live music in NYC tonight, from small rooms to big stages, on one free map." />
<meta property="og:title" content="BackstageMap: live music in NYC, on a map" />
<meta property="og:description" content="Find live music in NYC tonight, from small rooms to big stages, on one free map." />
</head><body class="dark"><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>`;

const venue: SeoVenue = {
  id: "62f70e65-1666-4bf6-83d6-519ac1410589",
  name: "Pete's Candy Store",
  address: "709 Lorimer St, Brooklyn, NY 11211",
  neighborhood: "williamsburg",
  latitude: 40.718,
  longitude: -73.95,
};

const event: SeoEvent = {
  id: "7ef3baf9-7ad0-4f5e-a987-d93c55a31d75",
  event_name: "Open Mic <Night>",
  artist_name: null,
  date: "2026-12-05",
  time_start: "19:30:00",
  time_end: null,
  event_type: "open_mic",
  price_type: "free",
  price_amount: null,
  source_url: null,
  venues: venue,
};

describe("buildEventMeta", () => {
  it("builds a unique title, description and canonical URL", () => {
    const meta = buildEventMeta(event);
    expect(meta.title).toContain("Open Mic <Night> at Pete's Candy Store");
    expect(meta.title).toContain("Sat, Dec 5, 2026");
    expect(meta.description).toContain("Open mic at Pete's Candy Store, Williamsburg");
    expect(meta.description).toContain("7:30 PM");
    expect(meta.canonical).toBe(
      "https://www.backstagemap.com/event/7ef3baf9-7ad0-4f5e-a987-d93c55a31d75/open-mic-night",
    );
    expect(meta.title.length).toBeLessThanOrEqual(70);
    expect(meta.description.length).toBeLessThanOrEqual(160);
  });

  it("emits MusicEvent structured data with a free offer and location", () => {
    const ld = buildEventMeta(event).jsonLd as Record<string, Record<string, unknown> & string>;
    expect(ld["@type"]).toBe("MusicEvent");
    expect(ld.startDate).toBe("2026-12-05T19:30-05:00");
    expect(ld.image).toEqual(["https://www.backstagemap.com/og-image.png"]);
    expect(ld.organizer.name).toBe("Pete's Candy Store");
    expect(ld.offers.price).toBe(0);
    expect(ld.location.name).toBe("Pete's Candy Store");
  });

  it("ends a show that runs past midnight on the next day", () => {
    const end = (time_start: string | null, time_end: string, date = event.date) =>
      (buildEventMeta({ ...event, date, time_start, time_end }).jsonLd as Record<string, unknown>).endDate;
    expect(end("20:00:00", "23:00:00")).toBe("2026-12-05T23:00-05:00");
    expect(end("20:00:00", "02:00:00")).toBe("2026-12-06T02:00-05:00");
    expect(end("22:00:00", "00:00:00", "2026-12-31")).toBe("2027-01-01T00:00-05:00");
    // Without a start, there's no telling which day the end is on.
    expect(end(null, "02:00:00")).toBeUndefined();
  });
});

describe("neighborhood names", () => {
  it("reads as words, not database keys", () => {
    const meta = buildEventMeta({ ...event, venues: { ...venue, neighborhood: "greenwich_village" } });
    expect(meta.description).toContain("Pete's Candy Store, Greenwich Village on");
  });
});

describe("nycOffset", () => {
  it("follows daylight saving time", () => {
    expect(nycOffset("2026-12-05")).toBe("-05:00");
    expect(nycOffset("2026-07-04")).toBe("-04:00");
  });
});

describe("renderHtml", () => {
  it("replaces head tags, adds canonical and JSON-LD, and fills #root", () => {
    const html = renderHtml(template, buildEventMeta(event));
    expect(html).toContain("<title>Open Mic &lt;Night&gt; at Pete&#39;s Candy Store");
    expect(html).not.toContain("on a map</title>");
    expect(html).toContain('<link rel="canonical" href="https://www.backstagemap.com/event/');
    expect(html).toContain('<script type="application/ld+json">');
    expect(html).toContain('<div id="root"><main><h1>Open Mic &lt;Night&gt;</h1>');
    // Script tags in data must never break out of the JSON-LD block.
    expect(html).not.toMatch(/<script type="application\/ld\+json">[^]*<Night>/);
    expect(html).toContain('<script type="module" src="/assets/index.js"></script>');
  });

  it("adds noindex when requested", () => {
    const html = renderHtml(template, {
      title: "Not found",
      description: "x",
      canonical: "https://www.backstagemap.com/",
      body: "",
      noindex: true,
    });
    expect(html).toContain('<meta name="robots" content="noindex" />');
  });
});

describe("buildSitemap", () => {
  it("produces a valid urlset with escaped locations", () => {
    const xml = buildSitemap([{ loc: "https://www.backstagemap.com/?a=1&b=2", lastmod: "2026-11-30" }]);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<loc>https://www.backstagemap.com/?a=1&amp;b=2</loc><lastmod>2026-11-30</lastmod>");
  });
});
