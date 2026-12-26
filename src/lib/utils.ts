import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const showPath = (e: { id: string; event_name: string }) => `/event/${e.id}/${slugify(e.event_name) || "show"}`;
export const venuePath = (v: { id: string; name: string }) => `/venue/${v.id}/${slugify(v.name) || "venue"}`;
export const directionsUrl = (v: { name: string; address: string }) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.name}, ${v.address}`)}`;
