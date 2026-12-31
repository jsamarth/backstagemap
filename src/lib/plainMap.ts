// The streets around a venue on its plain page, with tonight's other shows nearby. It doesn't move, so it
// never catches a scroll: the link on top of it opens the real map.

import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { mapStyle, type Theme } from "@/lib/mapStyle";

interface Pin {
  name: string;
  at: [longitude: number, latitude: number];
  /** When its show starts. */
  note?: string;
  here?: true;
}
type Box = [left: number, top: number, right: number, bottom: number];

const LAND = { light: "#e6e6e6", dark: "#232322" };
const WATER = { light: "#ffffff", dark: "#0d0d0d" };
const NO_SHAPES = { type: "FeatureCollection" as const, features: [] };

/** The app's map without its neighborhoods: their shapes are large, and one venue needs only streets. */
function streets(theme: Theme) {
  const style = mapStyle(theme, NO_SHAPES, new Map(), []);
  const [ground, , ...rest] = style.layers;
  return {
    ...style,
    layers: [
      { ...ground, paint: { "background-color": LAND[theme] } },
      { id: "water", type: "fill", source: "streets", "source-layer": "water", paint: { "fill-color": WATER[theme] } },
      ...rest,
    ] as typeof style.layers,
  };
}

const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function drawVenueMap(el: HTMLElement) {
  const pins = JSON.parse(el.dataset.venueMap!) as Pin[];
  const here = pins.find((p) => p.here)!;
  const theme: Theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
  const isSmall = el.clientHeight < 350;
  // Its own element, because MapLibre's styles would change how `el` is placed.
  const container = document.createElement("div");
  container.className = "size-full";
  container.setAttribute("aria-hidden", "true");
  el.append(container);
  const map = new maplibregl.Map({
    container,
    style: streets(theme),
    center: here.at,
    zoom: isSmall ? 14.4 : 15,
    interactive: false,
    attributionControl: false,
  });
  map.getCanvas().tabIndex = -1;
  const layer = document.createElement("div");
  layer.className = "absolute inset-0 z-[1]";
  layer.setAttribute("aria-hidden", "true");
  el.append(layer);

  // Labels go where there is room. The shows are all listed below, so one without room keeps only its square.
  const place = () => {
    layer.replaceChildren();
    const { clientWidth: width, clientHeight: height } = el;
    const spot = (p: Pin) => map.project(p.at);
    const own = spot(here);
    const others = pins.filter((p) => !p.here).map((p) => ({ p, ...spot(p) })).filter(({ x, y }) => x > 10 && y > 10 && x < width - 10 && y < height - 10);
    const taken: Box[] = [
      [own.x - 25, own.y - 62, own.x + 25, own.y + 4],
      ...others.map(({ x, y }): Box => [x - 10, y - 10, x + 10, y + 10]),
      // The map's credit.
      [width - 290, height - 22, width, height],
    ];
    for (const { p, x, y } of others) {
      const square = document.createElement("span");
      square.className = "absolute size-3.5 -translate-x-1/2 -translate-y-1/2 bg-foreground ring-[3px] ring-background";
      Object.assign(square.style, { left: `${x}px`, top: `${y}px` });
      const label = document.createElement("span");
      label.className = "absolute whitespace-nowrap bg-background px-2 py-1 text-[13px] font-bold leading-tight text-foreground md:text-[15px]";
      label.append(p.name);
      const time = document.createElement("span");
      time.className = "font-medium";
      time.textContent = ` ${p.note}`;
      label.append(time);
      layer.append(square, label);
      const w = label.offsetWidth;
      const h = label.offsetHeight;
      const spots: [number, number][] = [[x + 13, y - h / 2], [x - 13 - w, y - h / 2], [x - w / 2, y + 13], [x - w / 2, y - 13 - h]];
      const free = spots.find(([left, top]) => {
        const box: Box = [left - 3, top - 3, left + w + 3, top + h + 3];
        // Its own square is next to the label, never under it.
        return left > 4 && top > 4 && left + w < width - 4 && top + h < height - 4 && !taken.some((t) => overlaps(box, t));
      });
      if (!free) {
        label.remove();
        continue;
      }
      Object.assign(label.style, { left: `${free[0]}px`, top: `${free[1]}px` });
      taken.push([free[0], free[1], free[0] + w, free[1] + h]);
    }
    layer.insertAdjacentHTML(
      "beforeend",
      `<svg width="50" height="64" viewBox="0 0 44 56" class="absolute" style="left:${own.x - 25}px;top:${own.y - 62}px"><path d="M22 54S42 34 42 21A20 20 0 0 0 2 21C2 34 22 54 22 54Z" fill="#8ccbff" stroke="#0b0b0b" stroke-width="3"/><circle cx="22" cy="21" r="7" fill="#0b0b0b"/></svg>`,
    );
  };
  place();
  map.on("resize", place);
  void document.fonts?.ready.then(place);
}
