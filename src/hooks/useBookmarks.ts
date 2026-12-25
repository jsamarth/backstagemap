import { useCallback, useState } from "react";
import type { EventWithVenue } from "@/types";

const STORAGE_KEY = "backstagemap_bookmarks";

function load(): EventWithVenue[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/** Shows saved on this device. */
export function useBookmarks() {
  const [saved, setSaved] = useState<EventWithVenue[]>(load);

  const update = useCallback((change: (prev: EventWithVenue[]) => EventWithVenue[]) => {
    setSaved((prev) => {
      const next = change(prev);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage is full or blocked: the show stays saved until the page closes.
      }
      return next;
    });
  }, []);

  const isSaved = useCallback((id: string) => saved.some((e) => e.id === id), [saved]);
  const toggleSaved = useCallback(
    (show: EventWithVenue) =>
      update((prev) => (prev.some((e) => e.id === show.id) ? prev.filter((e) => e.id !== show.id) : [...prev, show])),
    [update],
  );

  return { saved, isSaved, toggleSaved };
}
