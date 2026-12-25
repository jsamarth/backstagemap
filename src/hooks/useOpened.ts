import { useCallback, useState } from "react";
import { seedFrom, type Seed } from "@/lib/shows";
import type { EventWithVenue } from "@/types";

const STORAGE_KEY = "backstagemap_opened";
const REMEMBERED = 20;

function load(): Seed[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/** The last shows opened on this device, newest first. Only used to suggest others, never sent anywhere. */
export function useOpened() {
  const [opened, setOpened] = useState<Seed[]>(load);

  const save = (next: Seed[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage is blocked: suggestions last until the page closes.
    }
    return next;
  };
  const rememberOpened = useCallback(
    (show: EventWithVenue) =>
      setOpened((prev) => save([seedFrom(show, "opened"), ...prev.filter((s) => s.id !== show.id)].slice(0, REMEMBERED))),
    [],
  );
  const forgetOpened = useCallback(() => setOpened(save([])), []);

  return { opened, rememberOpened, forgetOpened };
}
