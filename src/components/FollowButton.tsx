import { useFollows } from "@/hooks/useFollows";
import { toast } from "@/hooks/use-toast";
import { toggleFollow, type FollowedVenue } from "@/lib/follows";
import { countHumanAction } from "@/lib/humanVisits";
import { button } from "@/lib/ui";

/** Puts a venue's next show first on the home screen, on this device. */
export function FollowButton({ venue, small }: { venue: FollowedVenue; small?: boolean }) {
  const isOn = useFollows().some((v) => v.id === venue.id);
  const press = () => {
    try {
      countHumanAction(toggleFollow(venue) ? "follow_venue" : "unfollow_venue", { venue_id: venue.id });
    } catch {
      toast({ title: "The venue wasn't followed", description: "This browser doesn't let us remember venues.", variant: "destructive" });
    }
  };
  return (
    <button type="button" aria-pressed={isOn} aria-label={`Follow ${venue.name}`} onClick={press} className={button("outline", small ? "min-h-11 flex-none px-4" : undefined)}>
      {isOn ? "Following" : "Follow"}
    </button>
  );
}
