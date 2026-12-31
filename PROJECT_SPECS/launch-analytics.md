# Product Hunt launch measurement (review build)

## Deployment and QA order

1. Apply `supabase/migrations/20261229223516_launch_campaign_activation.sql` to an isolated staging/test database first. It preserves the existing aggregate-only `ad_visits` table, RLS, and write-only RPC signature; adds `activated` and the `producthunt_launch` allowlist entry. It adds no visitor identifiers. Apply to production **before** releasing the matching client, only after approval. A frontend rollback works with this additive migration. If a DB rollback is required, restore the previous RPC definition from `20261226210000_ad_visits.sql`; leave the new aggregate column until its data is no longer needed.
2. Run Vitest, lint, sample preview, and desktop/mobile Playwright against a local isolated database (`bun run test:db`). Never exercise a real property or live DB with automated activity. Sample/preview origins, webdriver and browsers opted out via `?count=off` stay outside internal/GA/Clarity collection.
3. **Before shipping**, verify GA4 Web data stream Enhanced Measurement settings. Code now sends one explicit, sanitized `page_view` per distinct route (query-only changes do not produce views). In GA4 disable history-based page changes to avoid duplicates, plus automatic site-search/form-interaction events if they might collect typed input. Validate with [GA4 SPA guidance](https://developers.google.com/analytics/devguides/collection/ga4/single-page-applications) and [DebugView guidance](https://support.google.com/analytics/answer/7201382). These are dashboard tasks; no property or settings were changed in this branch.
4. Validate using a **separate authorized staging GA4 property/Clarity project**, configured for a staging origin with `VITE_COUNTED_HOSTS`, `VITE_GA_MEASUREMENT_ID` and `VITE_CLARITY_PROJECT` all pointed at isolated staging resources; don't enable production-property tracking on a Vercel preview. Optionally use a brief controlled production smoke test after deployment approval (separate debug/internal traffic or excluded reporting). Confirm initial and SPA screen views, no duplicates, gate view, preview action, signup, cancel/fail, successful save/unsave, share, source click, actual ticket link, directions, picks, zero-result/error paths, and campaign retention through OAuth. Check browser network payloads and Realtime/DebugView. Clarity is loaded only on opt-in and should show bounded action/tag metadata in approved test recordings. Repeat with rejected cookies, owner opt-out, private/blocked storage, and mobile. A preview with tracking disabled cannot validate actual vendor receipt.
5. Verify masking in a consented Clarity test recording: search fields, feedback forms, and signed-in email should not be visible. Never transmit actual search strings, authentication parameters, user IDs or emails as event parameters. Existing first-party anonymous counters intentionally remain separate from third-party cookie consent, subject to the global count opt-out. Vercel aggregate Web Analytics/Speed Insights are governed separately, as explained in Privacy.
6. Tag the launch link exactly: `https://www.backstagemap.com/?utm_source=producthunt&utm_medium=referral&utm_campaign=launch`. Review labeled GA acquisition and `ad_visits.campaign = 'producthunt_launch'`. Unknown incoming ad campaign names collapse to `other`; raw UTM terms and raw queries are not forwarded. The campaign state kept in the tab survives same-tab navigation and OAuth; it is not a durable cross-device identity.

No external dashboard configuration, production SQL writes, real analytics submissions or deployment are authorized by this document.

## Event contract

All custom client events include available allowlisted `origin_screen`, `auth_state`, and gate `experiment_variant` (from the persistent gate assignment). Event/listing interactions may also include public `event_id`, `venue_id`, NY-night-relative `day_offset`, known neighborhood `area`, known `genre`, `filter_category`, `result_count`, `preview_shown`, and `link_kind`. Unknown/unapproved metadata is dropped. `query_length` is a bounded count, never the query text. No private account identifiers or raw URLs are sent as custom event metadata. Clarity receives only broad action labels, safe screen/account-state/variant/campaign tags; it never receives the listing IDs or search length as custom fields.

| Event(s) | Trigger |
|---|---|
| `page_view` | First consented page, and each distinct screen/listing route (sanitized path and referrer origin). |
| `use_map`, `pick_venue`, `pick_area`, `change_date`, `change_time`, `change_filters` | User selection, not automatic map loading. |
| `results_presented`, `search`, `search_empty`, `no_matches`, `no_shows`, `load_error` | Result availability/friction with counts where applicable; no search text. |
| `open_show`, `view_show`, `open_venue`, `preview_interaction` | View intent for event or venue, including browsing previewed shows where applicable. |
| `sign_in_needed`, `gate_exposure`, `start_sign_in`, `finish_sign_in`, `sign_in_cancelled`, `sign_in_failed`, `account_created` | Gate/auth funnel. `account_created` is a best-effort classification of an auth user's creation timestamp during the OAuth attempt; the Supabase auth table is authoritative for new-account totals. |
| `save_show`, `unsave_show`, `share_show` | Guest bookmark updated locally or account bookmark RPC completed successfully; share API/copy success. |
| `get_directions`, `open_venue_listing`, `open_tickets` | Outbound click intent. Ticket clicks classified conservatively for direct event paths on known ticket providers; other links labeled event source or venue homepage. Does not measure actual ticket purchase/attendance. |
| `picks_impression`, `picks_click` | Loaded picks count; user opens a pick. |
| `listen`, `vote_right`, `vote_wrong`, `report_listing`, `send_feedback` | Existing listening and correction/feedback actions. |
| `meaningful_action` | Each successful save/share or click for directions, source or tickets. `action_type` identifies which. |
| `activated` | First meaningful action in each consented tab's measurement window (30-minute inactivity reset). Includes `activated_after_ms`, elapsed since first analytics consent/page view in that tab. GA and Clarity maintain distinct consented windows. |

Do not count a sign-in, pageview, empty search, or map movement as value activation. Repeating an activation in a new tab can produce another activation event. Report **distinct GA users with activated** divided by eligible GA users instead of event count as a proxy for user activation. Compare within matching consent and acquisition cohorts. Time-to-first is observed from first consented page/measurement window, not necessarily from arrival before an opt-in.

## GA4/Clarity dashboard checklist

- [ ] Register low-cardinality event-scoped custom dimensions `origin_screen`, `auth_state`, `experiment_variant`, `action_type`, `area`, `genre`, `filter_category`, and `link_kind`. Numeric custom metrics `activated_after_ms`, `result_count`, `preview_shown`, `day_offset` where useful; avoid registering high-cardinality event and venue IDs as dimensions. Keep GA automatic pageviews on history changes disabled.
- [ ] Mark `activated` and optionally `finish_sign_in` as key events. Funnel: eligible visitor -> event/listing open or preview interaction -> meaningful action. Gate-specific funnel: `gate_exposure` -> `preview_interaction` (optional) -> `start_sign_in` -> `finish_sign_in`, with `sign_in_cancelled` and `sign_in_failed` as separate friction metrics. Define exposure and eligibility before measuring tests. Avoid comparing solely among signed-in users; use randomized variant populations when enabled.
- [ ] Activation rate: distinct users with an `activated` event / distinct eligible users in the cohort. Examine time-to-first meaningful action, compare distributions by device and acquisition source, and inspect zero-results and errors. Cohort retention: first visit cohort and meaningful action recurrence in week/day 7 or 30 as appropriate. Clearly specify exact day versus return-within-window and only use matured cohorts. Follow [GA4 cohort exploration](https://support.google.com/analytics/answer/9670133).
- [ ] Meaningful WAU/MAU: count **distinct consenting GA users** with `meaningful_action` across trailing 7 and trailing 30 days. Numerator is the 7-day subset of the 30-day denominator. Report WAU, MAU and ratio. Use same reporting identity/filters for both. Do not sum daily counts or compare unique users across GA and anonymous counters. No unique first-party identifier is added in this release, so deduplication across independent browsers/devices is unavailable.
- [ ] Segment by NYC metropolitan region (GA approximate geography, not map coordinates), source/medium/campaign, device category, visitor type, and experiment variant. Suppress/avoid conclusions on tiny segments. Inspect Clarity custom events for `gate_exposure`, `search_empty`, `activated`, and `load_error`; filter by broad custom tags. [Clarity client API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api).
- [ ] Listing quality proxy: compare counts of successful `report_listing` or wrong-detail votes against listing views and review reports manually. Do not treat these as ground-truth inaccuracy rates.
- [ ] Check baseline metrics on staging and again post-launch. Verify scraper/inventory freshness and browser errors in first-party health reporting before blaming UX for friction.

## First-party aggregate dashboard (owner-only SQL, after migration approval)

```sql
select day, campaign, arrived, stayed_30s, stayed_2m, opened_show,
       opened_ticket_link, activated
from public.ad_visits
where campaign = 'producthunt_launch'
order by day desc;
```

Existing `daily_usage` measures active browser-days (not unique WAU/MAU), and its 7-day return field counts an anonymous first observed return within a week, not GA4 D7 retention. `ad_visits` is an anonymous client-reported tab-level count (not a fraud-proof funnel and not a distinct visitor count); later steps may land on different NYC dates. Use matured launch-window totals with explicit caveats, not same-day click-through ratios where arrival and subsequent actions straddle midnight. The legacy column `opened_ticket_link` counts both ticket and venue/source link clicks to preserve historical comparability; GA separates them.
