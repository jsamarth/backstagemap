import { useSyncExternalStore } from "react";
import { currentAccount, onAccountChange } from "@/lib/account";

/** Who is signed in, null for nobody, or undefined for the moment before that is known. */
export const useAccount = () => useSyncExternalStore(onAccountChange, currentAccount);
