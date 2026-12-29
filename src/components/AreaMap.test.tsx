import { render, screen, act, fireEvent } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { forwardRef, type ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AreaMap } from "@/components/AreaMap";
// The map loads these when it opens. Loading them first keeps the tests from waiting on the file.
import "@/data/areas.json";

const mockToast = vi.fn();
vi.mock("@/lib/humanVisits", () => ({ countHumanAction: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mockToast }) }));

// Mock react-map-gl/maplibre — MapLibre requires WebGL which doesn't exist in jsdom
const mockFlyTo = vi.fn();
vi.mock("react-map-gl/maplibre", () => ({
  default: forwardRef(({ children }: { children: React.ReactNode }, ref: React.Ref<unknown>) => {
    if (ref && typeof ref === "object") {
      (ref as React.MutableRefObject<unknown>).current = { flyTo: mockFlyTo };
    }
    return <div data-testid="map">{children}</div>;
  }),
  Marker: ({ children }: { children: React.ReactNode }) => <div data-testid="marker">{children}</div>,
}));

vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

// Minimal event fixture
const makeEvent = (overrides = {}) => ({
  id: "evt-1",
  venue_id: "venue-1",
  date: "2026-04-01",
  time_start: "20:00",
  event_type: "live_band",
  price_type: "free",
  venues: { id: "venue-1", latitude: 40.714, longitude: -74.006, name: "Test Venue", neighborhood: "east_village", address: "1 Test St, New York, NY" },
  ...overrides,
});

type MapProps = ComponentProps<typeof AreaMap>;
const renderMap = (shows: unknown[] = [], props: Partial<MapProps> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AreaMap
        shows={shows as MapProps["shows"]}
        quietVenues={[]}
        areas={[]}
        onPickArea={vi.fn()}
        venueId={null}
        onPickVenue={vi.fn()}
        {...props}
      />
    </QueryClientProvider>,
  );

describe("AreaMap pins", () => {
  it("counts a neighborhood's shows, and opens it", async () => {
    const onPickArea = vi.fn();
    renderMap([makeEvent(), makeEvent({ id: "evt-2" })], { onPickArea });
    fireEvent.click(await screen.findByRole("button", { name: "East Village, 2 shows" }));
    expect(onPickArea).toHaveBeenCalledWith("East Village");
    expect(screen.queryByRole("button", { name: /Test Venue/ })).not.toBeInTheDocument();
  });

  it("shows each venue of a picked neighborhood", async () => {
    const onPickVenue = vi.fn();
    const quiet = { ...makeEvent().venues, id: "venue-2", name: "Quiet Room" } as MapProps["quietVenues"][number];
    renderMap([makeEvent()], { areas: ["East Village"], quietVenues: [quiet], onPickVenue });
    fireEvent.click(await screen.findByRole("button", { name: "Test Venue, 1 show" }));
    expect(onPickVenue).toHaveBeenCalledWith("venue-1");
    expect(screen.getByRole("button", { name: "Quiet Room, nothing listed this night" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^East Village/ })).not.toBeInTheDocument();
  });
});

describe("AreaMap user location", () => {
  beforeEach(() => {
    mockFlyTo.mockClear();
    mockToast.mockClear();
    // Default: geolocation exists but permission is "prompt"
    Object.defineProperty(navigator, "geolocation", {
      writable: true,
      value: {
        getCurrentPosition: vi.fn(),
      },
    });
    Object.defineProperty(navigator, "permissions", {
      writable: true,
      value: {
        query: vi.fn().mockResolvedValue({ state: "prompt" }),
      },
    });
  });

  it("renders location button when geolocation is available", () => {
    renderMap([makeEvent()]);
    expect(screen.getByRole("button", { name: /center on my location/i })).toBeInTheDocument();
  });

  it("hides location button when geolocation is unavailable", () => {
    Object.defineProperty(navigator, "geolocation", { writable: true, value: undefined });
    renderMap([]);
    expect(screen.queryByRole("button", { name: /center on my location/i })).not.toBeInTheDocument();
  });

  it("does NOT call getCurrentPosition on mount when permission is 'prompt'", async () => {
    renderMap([]);
    await act(async () => {});
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("calls getCurrentPosition on mount when permission is already 'granted'", async () => {
    (navigator.permissions.query as ReturnType<typeof vi.fn>).mockResolvedValue({ state: "granted" });
    renderMap([]);
    await act(async () => {});
    expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it("calls getCurrentPosition when button is clicked and location is unknown", async () => {
    renderMap([]);
    fireEvent.click(screen.getByRole("button", { name: /center on my location/i }));
    expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it("does not render user location marker initially", () => {
    renderMap([makeEvent()]);
    // venue marker exists, but no user-location marker
    // Note: Marker mock renders {children}, so data-testid="user-location-marker" on a child div will propagate
    expect(screen.queryByTestId("user-location-marker")).not.toBeInTheDocument();
  });

  it("calls flyTo when button is clicked and location is already known", async () => {
    // Simulate permission already granted + position received on mount
    (navigator.permissions.query as ReturnType<typeof vi.fn>).mockResolvedValue({ state: "granted" });
    const mockPosition = { coords: { latitude: 40.7128, longitude: -73.97 } } as GeolocationPosition;
    (navigator.geolocation.getCurrentPosition as ReturnType<typeof vi.fn>).mockImplementation(
      (success: PositionCallback) => success(mockPosition),
    );

    renderMap([]);
    await act(async () => {});

    await screen.findByTestId("map");

    // Now userLocation should be set — clicking should flyTo
    fireEvent.click(screen.getByRole("button", { name: /center on my location/i }));
    expect(mockFlyTo).toHaveBeenCalledWith({
      center: [-73.97, 40.7128],
      zoom: 14,
    });
  });

  it("only passes accepted coordinates to discovery; a denial or timeout leaves it unchanged", () => {
    const onLocationSelect = vi.fn();
    const getPosition = navigator.geolocation.getCurrentPosition as ReturnType<typeof vi.fn>;
    getPosition.mockImplementation((_success: PositionCallback, error: PositionErrorCallback) =>
      error({ code: 1, message: "denied" } as GeolocationPositionError));
    renderMap([makeEvent()], { areas: ["East Village"], venueId: "venue-1", onLocationSelect });
    const locate = screen.getByRole("button", { name: /center on my location/i });
    fireEvent.click(locate);
    expect(onLocationSelect).not.toHaveBeenCalled();
    getPosition.mockImplementation((_success: PositionCallback, error: PositionErrorCallback) =>
      error({ code: 3, message: "timeout" } as GeolocationPositionError));
    fireEvent.click(locate);
    expect(onLocationSelect).not.toHaveBeenCalled();
    getPosition.mockImplementation((success: PositionCallback) =>
      success({ coords: { latitude: 40.71, longitude: -73.96 } } as GeolocationPosition));
    fireEvent.click(locate);
    expect(onLocationSelect).toHaveBeenCalledExactlyOnceWith({ latitude: 40.71, longitude: -73.96 });
  });

  it("shows toast when getCurrentPosition fails on button click", async () => {
    (navigator.geolocation.getCurrentPosition as ReturnType<typeof vi.fn>).mockImplementation(
      (_success: PositionCallback, error: PositionErrorCallback) =>
        error({ code: 1, message: "denied" } as GeolocationPositionError),
    );

    renderMap([]);
    fireEvent.click(screen.getByRole("button", { name: /center on my location/i }));

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });
});
