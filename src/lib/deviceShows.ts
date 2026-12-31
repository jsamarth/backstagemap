// The shows a visitor without an account has saved, kept in this browser. Shared by the app and the plain pages.

import type { EventWithVenue } from "@/types";

const STORAGE_KEY = "backstagemap_bookmarks";

export function loadSaved(): EventWithVenue[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/** False when storage is full or blocked. */
export function storeSaved(shows: EventWithVenue[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shows));
    return true;
  } catch {
    return false;
  }
}
