import { useQuery } from "@tanstack/react-query";
import { isNamedAct } from "@api/_lib/listingFacts";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type Performer = Tables<"performers">;

export interface PerformerLink {
  label: string;
  url: string;
}

/**
 * Links in the order people usually want them: listen first, then read. Without a known Spotify
 * page the name is searched there instead, which claims nothing about who the act is.
 */
export function performerLinks(p: Performer): PerformerLink[] {
  const links: [string, string | null][] = [
    ["Spotify", p.spotify_url],
    ["Apple Music", p.apple_music_url],
    ["Bandcamp", p.bandcamp_url],
    ["YouTube", p.youtube_url],
    ["SoundCloud", p.soundcloud_url],
    ["Wikipedia", p.wikipedia_url],
    ["Website", p.website_url],
  ];
  const known = links
    .filter((l): l is [string, string] => !!l[1] && /^https:\/\//.test(l[1]))
    .map(([label, url]) => ({ label, url }));
  if (known.some((l) => l.label === "Spotify")) return known;
  return [...known, { label: "Search Spotify", url: `https://open.spotify.com/search/${encodeURIComponent(p.name)}` }];
}

/** The acts on this show, leaving out anyone known not to be a musician, and names such as "Karaoke" that are nobody's. */
export function usePerformers(eventId: string | null) {
  return useQuery({
    queryKey: ["performers", eventId],
    enabled: !!eventId,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<Performer[]> => {
      const { data, error } = await supabase
        .from("event_performers")
        .select("position, performers(*)")
        .eq("event_id", eventId!)
        .order("position", { ascending: true });
      // Before the performers migration the table doesn't exist: show nothing.
      if (error || !data) return [];
      return data
        .map((row) => row.performers as Performer | null)
        .filter((p): p is Performer => !!p && p.kind !== "not_musician" && isNamedAct(p.name));
    },
  });
}
