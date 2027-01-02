import classical from "@/assets/genres/classical.svg";
import dj from "@/assets/genres/dj.svg";
import hiphop from "@/assets/genres/hiphop.svg";
import indie from "@/assets/genres/indie.svg";
import jazz from "@/assets/genres/jazz.svg";
import metal from "@/assets/genres/metal.svg";
import pop from "@/assets/genres/pop.svg";
import roots from "@/assets/genres/roots.svg";
import unknown from "@/assets/genres/unknown.svg";
import world from "@/assets/genres/world.svg";
import { genreStyle, type GenreStyleKey } from "@/lib/shows";
import type { EventWithVenue } from "@/types";

interface GenreLook {
  picture: string;
  color: string;
  /** Text on top of `color`. */
  on: string;
  /** The color for large text on the light and the dark background, which needs more contrast. */
  text: [light: string, dark: string];
}

const WHITE = "#ffffff";
const BLACK = "#0b0b0b";

/** Drawn for this site. None of them is yellow, which marks free shows. */
const LOOKS: Record<GenreStyleKey, GenreLook> = {
  jazz: { picture: jazz, color: "#1d3fd1", on: WHITE, text: ["#1d3fd1", "#8aa0ff"] },
  indie: { picture: indie, color: "#e0351b", on: WHITE, text: ["#e0351b", "#ff6a52"] },
  metal: { picture: metal, color: "#66717d", on: WHITE, text: ["#5a6470", "#a9b4bf"] },
  pop: { picture: pop, color: "#ff5c9a", on: BLACK, text: ["#d81f6a", "#ff7db0"] },
  dj: { picture: dj, color: "#00a9ae", on: BLACK, text: ["#007f84", "#2bc4c9"] },
  roots: { picture: roots, color: "#a4541f", on: WHITE, text: ["#a4541f", "#d98d55"] },
  hiphop: { picture: hiphop, color: "#f07a13", on: BLACK, text: ["#c25700", "#f58b2e"] },
  world: { picture: world, color: "#0f8f50", on: WHITE, text: ["#0f8f50", "#35b873"] },
  classical: { picture: classical, color: "#7d2150", on: WHITE, text: ["#7d2150", "#d873a4"] },
};

/** When nothing shows the genre: an empty stage, and no color that could be read as one. */
const UNKNOWN: GenreLook = { picture: unknown, color: BLACK, on: WHITE, text: [BLACK, "#f4f4f1"] };

export function genreLook(show: EventWithVenue): GenreLook {
  const style = genreStyle(show);
  return style ? LOOKS[style] : UNKNOWN;
}
