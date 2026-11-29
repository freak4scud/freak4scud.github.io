import { describe, it, expect } from 'vitest';
import { RADIUS_STEPS, snapRadius, formatRadius } from '../shared/radius';

describe('radius steps', () => {
  it('follows 50 m / 100 m / 500 m / 1 km steps', () => {
    expect(RADIUS_STEPS.slice(0, 3)).toEqual([50, 100, 150]);
    expect(RADIUS_STEPS).toContain(500);
    expect(RADIUS_STEPS).not.toContain(550);
    expect(RADIUS_STEPS).toEqual(expect.arrayContaining([600, 1000, 1500, 5000, 6000, 20000]));
    expect(RADIUS_STEPS).not.toContain(5500);
    expect(snapRadius(1240)).toBe(1000);
    expect(formatRadius(2500)).toBe('2,5 km');
  });
});

import { resolveIntent } from '../shared/intents';
describe('guinness filters', () => {
  it('does not match every name containing "mc" or "o\'"', () => {
    const f = resolveIntent('Guinness').osmFilters.join(' ');
    expect(f).not.toMatch(/\|mc\|/);
    expect(f).not.toContain("o'|");
  });
});
