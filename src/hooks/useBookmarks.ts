import { createElement, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount } from "@/hooks/useAccount";
import { ToastAction, type ToastActionElement } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { countHumanAction, screenAnalytics, showAnalytics } from "@/lib/humanVisits";
import { readAccountShows, saveToAccount, unsaveFromAccount } from "@/lib/accountShows";
import type { EventWithVenue } from "@/types";

const STORAGE_KEY = "backstagemap_bookmarks";
const NONE: EventWithVenue[] = [];

function load(): EventWithVenue[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function store(shows: EventWithVenue[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shows));
  } catch {
    // Storage is full or blocked: the show stays saved until the page closes.
  }
}

const without = (shows: EventWithVenue[], ids: string[]) => shows.filter((e) => !ids.includes(e.id));

/**
 * Saved shows: on this device for a visitor without an account, in the account for someone signed in.
 * Signing in moves the device's shows into the account, so the next person on a shared computer
 * doesn't get them.
 */
export function useBookmarks() {
  const userId = useAccount()?.id;
  const queryClient = useQueryClient();
  const [onDevice, setOnDevice] = useState<EventWithVenue[]>(load);

  const lastChange = useRef(Promise.resolve());

  const updateDevice = useCallback((change: (prev: EventWithVenue[]) => EventWithVenue[]) => {
    setOnDevice((prev) => {
      const next = change(prev);
      store(next);
      return next;
    });
  }, []);

  const inAccount = useQuery({
    queryKey: ["saved", userId],
    enabled: !!userId,
    queryFn: async () => {
      const waiting = load().map((e) => e.id);
      if (waiting.length > 0) {
        const moved = await saveToAccount(userId!, waiting);
        updateDevice((prev) => without(prev, moved));
      }
      return readAccountShows(userId!);
    },
  });
  const saved = userId ? (inAccount.data ?? NONE) : onDevice;

  const isSaved = useCallback((id: string) => saved.some((e) => e.id === id), [saved]);

  // Undo is pressed later, when the list it was made with is out of date.
  const latest = useRef<(show: EventWithVenue, keep?: boolean) => Promise<void>>(async () => {});
  const setSaved = useCallback(
    async (show: EventWithVenue, keep = false) => {
      const remove = saved.some((e) => e.id === show.id);
      if (remove && keep) return;
      const change = (prev: EventWithVenue[]) => (remove ? without(prev, [show.id]) : [...without(prev, [show.id]), show]);
      // The Saved page drops the row at once, so a slip of the thumb needs a way back.
      if (remove) {
        toast({
          title: "Removed from saved",
          description: show.event_name,
          duration: 8000,
          action: createElement(ToastAction, { altText: "Save it again", onClick: () => latest.current(show, true) }, "Undo") as unknown as ToastActionElement,
        });
      }
      const analytics = { ...screenAnalytics(), ...showAnalytics(show), auth_state: userId ? "signed_in" as const : "guest" as const };
      if (!userId) {
        updateDevice(change);
        countHumanAction(remove ? "unsave_show" : "save_show", analytics);
        return;
      }

      const key = ["saved", userId];
      // An answer already on its way would undo what the visitor just did. The first one still has to come.
      const isFirst = !queryClient.getQueryData(key);
      if (!isFirst) void queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<EventWithVenue[]>(key, (prev) => prev && change(prev));
      // One at a time, so saving and quickly unsaving a show arrive in that order.
      const before = lastChange.current;
      let finish = () => {};
      const mine = new Promise<void>((done) => (finish = done));
      lastChange.current = mine;
      await before;
      try {
        if (remove) await unsaveFromAccount(userId, show.id);
        else if ((await saveToAccount(userId, [show.id])).length === 0) throw new Error("The show is no longer listed");
        countHumanAction(remove ? "unsave_show" : "save_show", analytics);
      } catch (err) {
        console.error(err);
        toast({ title: remove ? "The show is still saved" : "The show wasn't saved", description: "Please try again.", variant: "destructive" });
      }
      finish();
      if (lastChange.current !== mine) return;
      // The first answer may have been read before this change, and asking again only waits for it.
      if (isFirst) await queryClient.invalidateQueries({ queryKey: key });
      await queryClient.invalidateQueries({ queryKey: key });
    },
    [saved, userId, updateDevice, queryClient],
  );
  useLayoutEffect(() => {
    latest.current = setSaved;
  }, [setSaved]);
  const toggleSaved = useCallback((show: EventWithVenue) => setSaved(show), [setSaved]);

  return {
    saved,
    isSaved,
    toggleSaved,
    isLoadingSaved: !!userId && inAccount.isLoading && !inAccount.isPaused,
    savedFailed: !!userId && (inAccount.isLoadingError || (inAccount.isPending && inAccount.isPaused)),
    retrySaved: () => void inAccount.refetch(),
  };
}
