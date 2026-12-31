import { useSyncExternalStore } from "react";
import { followedVenues, onFollowsChange } from "@/lib/follows";

export const useFollows = () => useSyncExternalStore(onFollowsChange, followedVenues);
