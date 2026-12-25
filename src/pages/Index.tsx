import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useEventDeepLink } from "@/hooks/useEventDeepLink";
import { slugify } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { MapView } from "@/components/MapView";
import { FilterBar } from "@/components/FilterBar";
import { EventDetailPanel } from "@/components/EventDetailPanel";
import { VenueEventsPanel } from "@/components/VenueEventsPanel";
import { EventLegend } from "@/components/EventLegend";
import { LogoMark } from "@/components/LogoMark";
import { SavedEventsPanel } from "@/components/SavedEventsPanel";
import { WelcomeModal } from "@/components/WelcomeModal";
import { FeedbackModal } from "@/components/FeedbackModal";
import { VenueSearchBar } from "@/components/VenueSearchBar";
import { DateChips, ListMapSwitch } from "@/components/DateChips";
import { QuickFilters } from "@/components/QuickFilters";
import { EmptyState, EventListPanel, LoadError } from "@/components/EventListPanel";
import { activePreset, nycTonight, presetRange, weekendLabel, type DatePreset } from "@/lib/dates";
import { countHumanAction, setCounted } from "@/lib/humanVisits";
import { useEvents } from "@/hooks/useEvents";
import { useBookmarks } from "@/hooks/useBookmarks";
import type { FilterState, EventWithVenue } from "@/types";

// Opens on tonight's shows: the question most visitors arrive with.
const defaultFilters = (): FilterState => ({
  date: nycTonight(),
  dateEnd: null,
  neighborhoods: [],
  eventTypes: [],
  priceTypes: [],
  timeOfDay: [],
  genres: [],
  venueIds: [],
});

export default function Index() {
  // slugs are cosmetic in the URL; only IDs are used for lookups
  const { eventId, venueId } = useParams<{
    eventId?: string;
    venueId?: string;
  }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const flyToKeyRef = useRef<string | null>(null);
  // A shared link opened on first load sets the date filter to match it; later in-app
  // navigation (tapping pins, which also changes the URL) must not.
  const initialLinkRef = useRef({ eventId, venueId, handled: false });

  const today = nycTonight();
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [listOpen, setListOpen] = useState(true);
  const [selectedVenueEvents, setSelectedVenueEvents] = useState<EventWithVenue[] | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventWithVenue | null>(null);
  const [savedOpen, setSavedOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // Set when the form asks to correct or remove a listing: the show it is about, or "".
  const [listingRequest, setListingRequest] = useState<string | null>(null);
  const [flyToVenue, setFlyToVenue] = useState<{ lng: number; lat: number } | null>(null);

  const { data: events = [], isLoading, isLoadingError, isPaused, isPending, refetch } = useEvents(filters);
  // Nothing could be loaded: the database failed, or the visitor is offline. Not the same as no shows.
  const loadFailed = isLoadingError || (isPending && isPaused);
  const { bookmarks, isBookmarked, addBookmark, removeBookmark } = useBookmarks();

  // Genres are matched here, not in useEvents, so the list can offer every genre these shows have.
  const eventsAtVenues = filters.venueIds.length > 0
    ? events.filter((e) => filters.venueIds.includes(e.venue_id))
    : events;
  const filteredEvents = filters.genres.length > 0
    ? eventsAtVenues.filter((e) => e.genres?.some((g) => filters.genres.includes(g)))
    : eventsAtVenues;

  const {
    event: deepLinkedEvent,
    venueEvents: deepLinkedVenueEvents,
    isLoading: deepLinkLoading,
    eventNotFound,
  } = useEventDeepLink(eventId ?? null, venueId ?? null);

  // Open EventDetailPanel when deep link resolves
  useEffect(() => {
    if (!deepLinkedEvent) return;
    const initial = initialLinkRef.current;
    if (!initial.handled && initial.eventId === deepLinkedEvent.id) {
      initial.handled = true;
      setFilters((f) => ({ ...f, date: deepLinkedEvent.date, dateEnd: null }));
      setListOpen(false);
    }
    setSelectedEvent(deepLinkedEvent);
    // Guard: only fly once per unique event (prevents re-fire on background refetches)
    if (flyToKeyRef.current !== deepLinkedEvent.id) {
      flyToKeyRef.current = deepLinkedEvent.id;
      setFlyToVenue({
        lng: deepLinkedEvent.venues.longitude,
        lat: deepLinkedEvent.venues.latitude,
      });
    }
  }, [deepLinkedEvent]);

  // Open VenueEventsPanel when deep link resolves
  useEffect(() => {
    if (!deepLinkedVenueEvents?.length) return;
    const initial = initialLinkRef.current;
    if (!initial.handled && initial.venueId === deepLinkedVenueEvents[0].venue_id) {
      initial.handled = true;
      setFilters((f) => ({ ...f, date: null, dateEnd: null }));
      setListOpen(false);
    }
    setSelectedVenueEvents(deepLinkedVenueEvents);
    // Guard: only fly once per unique venue (prevents re-fire on background refetches)
    const venueId = deepLinkedVenueEvents[0].venue_id;
    if (flyToKeyRef.current !== venueId) {
      flyToKeyRef.current = venueId;
      setFlyToVenue({
        lng: deepLinkedVenueEvents[0].venues.longitude,
        lat: deepLinkedVenueEvents[0].venues.latitude,
      });
    }
  }, [deepLinkedVenueEvents]);

  // "/?contact=listing" opens the correct-or-remove form
  useEffect(() => {
    if (searchParams.get("contact") !== "listing") return;
    setListingRequest("");
    setFeedbackOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  // "/?count=off" leaves this browser out of the visit totals, "/?count=on" puts it back
  useEffect(() => {
    const count = searchParams.get("count");
    if (count !== "off" && count !== "on") return;
    setCounted(count === "on");
    toast({
      title: count === "on" ? "Visits from this browser are counted" : "Visits from this browser aren't counted",
    });
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, toast]);

  // Redirect on stale/invalid deep links
  useEffect(() => {
    if (eventId && eventNotFound) {
      navigate("/");
      toast({ title: "Event not found", description: "This event may have been removed." });
    }
  }, [eventId, eventNotFound, navigate, toast]);

  // Sync panel close when URL params cleared (e.g. browser back button)
  useEffect(() => {
    if (!eventId && !venueId) {
      setSelectedEvent(null);
      setSelectedVenueEvents(null);
    }
  }, [eventId, venueId]);

  const changeFilters: typeof setFilters = (next) => {
    countHumanAction("filter");
    setFilters(next);
  };

  const handleSelectVenue = (venueEvents: EventWithVenue[]) => {
    countHumanAction("show");
    if (venueEvents.length === 1) {
      const e = venueEvents[0];
      navigate(`/event/${e.id}/${slugify(e.event_name)}`);
      setSelectedVenueEvents(null);
      setSelectedEvent(e);
    } else {
      const v = venueEvents[0].venues;
      navigate(`/venue/${v.id}/${slugify(v.name)}`);
      setSelectedVenueEvents(venueEvents);
      setSelectedEvent(null);
    }
  };

  const handleCloseAll = () => {
    navigate("/");
    setSelectedVenueEvents(null);
    setSelectedEvent(null);
    setFlyToVenue(null);
  };

  const handleSelectEvent = (event: EventWithVenue) => {
    countHumanAction("show");
    navigate(`/event/${event.id}/${slugify(event.event_name)}`);
    setSelectedEvent(event);
  };

  const preset = activePreset(filters.date, filters.dateEnd, today);
  const weekendName = weekendLabel(today);
  const hasOtherFilters =
    filters.neighborhoods.length + filters.eventTypes.length + filters.priceTypes.length + filters.timeOfDay.length + filters.genres.length + filters.venueIds.length > 0;
  const handlePreset = (p: DatePreset) => changeFilters((f) => ({ ...f, ...presetRange(p, today) }));
  const handleClearFilters = () =>
    changeFilters((f) => ({ ...f, neighborhoods: [], eventTypes: [], priceTypes: [], timeOfDay: [], genres: [], venueIds: [] }));
  const showMapEmptyState = !listOpen && !isLoading && !loadFailed && filteredEvents.length === 0;

  const handleBackToVenue = () => {
    if (!selectedVenueEvents) return;
    const v = selectedVenueEvents[0].venues;
    navigate(`/venue/${v.id}/${slugify(v.name)}`);
    setSelectedEvent(null);
  };

  return (
    <div className="h-[100dvh] w-screen overflow-hidden relative">
      {/* Map fills entire viewport */}
      <MapView
        events={filteredEvents}
        selectedVenueId={selectedVenueEvents?.[0]?.venue_id ?? selectedEvent?.venue_id ?? null}
        onSelectVenue={handleSelectVenue}
        flyToVenue={flyToVenue}
      />

      {/* Logo */}
      <LogoMark />

      {/* Venue search (on phones it sits over the map, so it hides while the list is open) */}
      <div className={listOpen ? "hidden sm:block" : undefined}>
        <VenueSearchBar
          events={events}
          selectedIds={filters.venueIds}
          onChange={(ids) => changeFilters((f) => ({ ...f, venueIds: ids }))}
        />
      </div>

      {/* Filter bar */}
      <FilterBar
        filters={filters}
        onChange={changeFilters}
        onSavedClick={() => setSavedOpen(true)}
        savedCount={bookmarks.length}
        onFeedbackClick={() => {
          setListingRequest(null);
          setFeedbackOpen(true);
        }}
      />

      {/* Tonight / Tomorrow / Weekend / Any date, and the list-or-map toggle */}
      <DateChips
        filters={filters}
        onChange={changeFilters}
        today={today}
        listOpen={listOpen}
        onToggleList={() => setListOpen((o) => !o)}
        count={filteredEvents.length}
        hideCount={isLoading || loadFailed}
      />

      <ListMapSwitch
        listOpen={listOpen}
        onToggleList={() => setListOpen((o) => !o)}
        count={filteredEvents.length}
        hideCount={isLoading || loadFailed}
      />

      {/* Legend */}
      {!listOpen && <EventLegend />}

      {/* List of shows, sorted by start time */}
      {listOpen && (
        <EventListPanel
          events={filteredEvents}
          isLoading={isLoading}
          loadFailed={loadFailed}
          onRetry={() => refetch()}
          date={filters.date}
          preset={preset}
          weekendName={weekendName}
          hasOtherFilters={hasOtherFilters}
          onPreset={handlePreset}
          onClearFilters={handleClearFilters}
          quickFilters={<QuickFilters filters={filters} onChange={changeFilters} events={eventsAtVenues} />}
          onSelectEvent={(e) => {
            handleSelectEvent(e);
            setFlyToVenue({ lng: e.venues.longitude, lat: e.venues.latitude });
          }}
        />
      )}

      {/* Nothing matches on the map */}
      {showMapEmptyState && (
        <div className="absolute top-[8.5rem] left-1/2 -translate-x-1/2 z-10 w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-border bg-card/95 backdrop-blur-md shadow-lg">
          <EmptyState
            preset={preset}
            weekendName={weekendName}
            hasOtherFilters={hasOtherFilters}
            onPreset={handlePreset}
            onClearFilters={handleClearFilters}
          />
        </div>
      )}

      {!listOpen && loadFailed && (
        <div className="absolute top-[8.5rem] left-1/2 -translate-x-1/2 z-10 w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-border bg-card/95 backdrop-blur-md shadow-lg">
          <LoadError onRetry={() => refetch()} />
        </div>
      )}

      {/* Venue events list panel */}
      {selectedVenueEvents && !selectedEvent && (
        <VenueEventsPanel
          events={selectedVenueEvents}
          onClose={handleCloseAll}
          onSelectEvent={handleSelectEvent}
        />
      )}

      {/* Event detail panel */}
      {selectedEvent && (
        <EventDetailPanel
          event={selectedEvent}
          onClose={handleCloseAll}
          onBack={selectedVenueEvents ? handleBackToVenue : undefined}
          isBookmarked={isBookmarked(selectedEvent.id)}
          onToggleBookmark={() => {
            if (isBookmarked(selectedEvent.id)) {
              removeBookmark(selectedEvent.id);
            } else {
              addBookmark(selectedEvent);
            }
          }}
          onReportListing={() => {
            setListingRequest(`${selectedEvent.event_name} at ${selectedEvent.venues.name}, ${selectedEvent.date}`);
            setFeedbackOpen(true);
          }}
        />
      )}

      {/* Saved events panel */}
      {savedOpen && (
        <SavedEventsPanel
          bookmarks={bookmarks}
          onClose={() => setSavedOpen(false)}
          onSelectEvent={(e) => {
            handleSelectEvent(e);
            setSavedOpen(false);
          }}
          onRemoveBookmark={(id) => removeBookmark(id)}
        />
      )}

      {/* Welcome modal */}
      <WelcomeModal />

      {/* Feedback modal */}
      <FeedbackModal open={feedbackOpen} onOpenChange={setFeedbackOpen} listing={listingRequest} />

      {/* Loading state */}
      {!listOpen && (isLoading || deepLinkLoading) && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-10 bg-card/90 backdrop-blur-md rounded-full px-4 py-2 border border-border">
          <p className="text-xs text-muted-foreground font-body animate-pulse">Loading events…</p>
        </div>
      )}
    </div>
  );
}
