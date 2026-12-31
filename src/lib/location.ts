import type { Coordinates } from "@/lib/distances";

/** Where the visitor is. The browser asks them first, so call it only when they want it. */
export const findPosition = () =>
  new Promise<Coordinates>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      reject,
      { timeout: 10_000, maximumAge: 30_000 },
    ),
  );

/** What to tell someone when that didn't work. */
export function locationProblem(error: unknown) {
  const denied = (error as GeolocationPositionError | null)?.code === 1;
  return {
    title: denied ? "Location access denied" : "Couldn't find your location",
    description: denied ? "Enable location access in your browser settings." : "Try again when your location is available.",
    variant: "destructive" as const,
  };
}
