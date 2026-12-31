// The venues a visitor follows. Their next shows come first on the home screen. Kept in this browser only, with or
// without an account. Shared by the app and the plain venue pages.

export interface FollowedVenue {
  id: string;
  name: string;
}

const STORAGE_KEY = "backstagemap_follows";
/** Each one is a request on the home screen. */
const MOST = 20;
const NONE: FollowedVenue[] = [];

let read: { raw: string | null; venues: FollowedVenue[] } = { raw: null, venues: NONE };
const listeners = new Set<() => void>();

/** Newest first. The same list object until something changes, as React's store needs. */
export function followedVenues(): FollowedVenue[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return NONE;
  }
  if (raw === read.raw) return read.venues;
  let venues = NONE;
  try {
    const list = JSON.parse(raw ?? "[]");
    if (Array.isArray(list)) venues = list.filter((v) => typeof v?.id === "string" && typeof v?.name === "string").slice(0, MOST);
  } catch {
    // Not ours, or cut short: start again.
  }
  read = { raw, venues };
  return venues;
}

export const isFollowed = (id: string) => followedVenues().some((v) => v.id === id);

/** Follows or stops following, and says which. Throws when storage is full or blocked. */
export function toggleFollow({ id, name }: FollowedVenue): boolean {
  const before = followedVenues();
  const follow = !before.some((v) => v.id === id);
  const others = before.filter((v) => v.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(follow ? [{ id, name }, ...others].slice(0, MOST) : others));
  listeners.forEach((tell) => tell());
  return follow;
}

export function onFollowsChange(listener: () => void) {
  listeners.add(listener);
  // Another tab, such as a plain venue page next to the app.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
