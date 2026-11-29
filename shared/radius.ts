/** Radius steps: 50 m steps to 500 m, 100 m to 1 km, 500 m to 5 km, then 1 km steps up to 20 km. */
export const RADIUS_STEPS: number[] = (() => {
  const s: number[] = [];
  for (let r = 50; r <= 500; r += 50) s.push(r);
  for (let r = 600; r <= 1000; r += 100) s.push(r);
  for (let r = 1500; r <= 5000; r += 500) s.push(r);
  for (let r = 6000; r <= 20000; r += 1000) s.push(r);
  return s;
})();

export const MIN_RADIUS = RADIUS_STEPS[0];
export const MAX_RADIUS = RADIUS_STEPS[RADIUS_STEPS.length - 1];

/** Index of the step closest to a radius (used to snap map zoom to the slider). */
export function radiusIndex(m: number): number {
  let best = 0;
  RADIUS_STEPS.forEach((r, i) => {
    if (Math.abs(r - m) < Math.abs(RADIUS_STEPS[best] - m)) best = i;
  });
  return best;
}

export const snapRadius = (m: number) => RADIUS_STEPS[radiusIndex(m)];

export function formatRadius(m: number): string {
  return m < 1000 ? `${m} m` : `${(m / 1000).toString().replace('.', ',')} km`;
}
