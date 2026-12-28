// Both the static map and POIs use GCJ-02. Web Mercator at 256 px per tile.
const rad = Math.PI / 180;
const world = (zoom) => 256 * 2 ** zoom;
export const located = (s) =>
  Number.isFinite(s?.lat) &&
  Number.isFinite(s?.lng) &&
  Math.abs(s.lat) <= 85 &&
  Math.abs(s.lng) <= 180;
function project({ lng, lat }) {
  return [
    (lng + 180) / 360,
    (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2,
  ];
}
function inverse(x, y) {
  return {
    lng: +(x * 360 - 180).toFixed(6),
    lat: +(Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / rad).toFixed(6),
  };
}
export function onMap(shop, view) {
  const [x, y] = project(shop),
    [cx, cy] = project(view);
  return {
    x: 0.5 + ((x - cx) * world(view.zoom)) / 640,
    y: 0.5 + ((y - cy) * world(view.zoom)) / 480,
  };
}
export function pointAt(view, x, y) {
  const [cx, cy] = project(view);
  return inverse(
    cx + ((x - 0.5) * 640) / world(view.zoom),
    cy + ((y - 0.5) * 480) / world(view.zoom),
  );
}
export function frame(shops, center) {
  const points = shops.filter(located).map(project);
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y);
  const [cx, cy] = located(center)
    ? project(center)
    : [
        (Math.min(...xs) + Math.max(...xs)) / 2,
        (Math.min(...ys) + Math.max(...ys)) / 2,
      ];
  const span = Math.max(
    ...points.map(([x, y]) =>
      Math.max(Math.abs(x - cx) / 270, Math.abs(y - cy) / 186),
    ),
    0,
  );
  return {
    ...inverse(cx, cy),
    zoom: Math.max(3, Math.min(16, Math.floor(Math.log2(1 / (span * 256))))),
  };
}
