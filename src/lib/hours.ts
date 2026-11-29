import type { Place } from '../../shared/types';

type OH = typeof import('opening_hours');
let lib: OH | null = null;
let loading: Promise<void> | null = null;

export function loadHoursLib(): Promise<void> {
  if (lib) return Promise.resolve();
  loading ??= import('opening_hours').then((m: any) => {
    lib = (m.default ?? m) as OH;
  });
  return loading;
}

/** Open-now status: Google's live flag wins, otherwise evaluate the OSM opening_hours string locally. */
export function isOpen(p: Place): boolean | undefined {
  if (p.openingHours?.openNow != null) return p.openingHours.openNow;
  const s = p.openingHours?.osm;
  if (!s || !lib) return undefined;
  try {
    const oh = new (lib as any)(s, { lat: p.lat, lon: p.lon, address: { country_code: 'de', state: '' } }, 0);
    return oh.getState() as boolean;
  } catch {
    return undefined;
  }
}

const DAYS: Record<string, string> = { Mo: 'Mo', Tu: 'Di', We: 'Mi', Th: 'Do', Fr: 'Fr', Sa: 'Sa', Su: 'So', PH: 'Feiertag', off: 'geschlossen' };

export function hoursLines(p: Place): string[] {
  if (p.openingHours?.lines?.length) return p.openingHours.lines;
  const s = p.openingHours?.osm;
  if (!s) return [];
  if (s.trim() === '24/7') return ['Rund um die Uhr geöffnet'];
  return s.split(';').map((part) => part.trim().replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off)\b/g, (d) => DAYS[d] ?? d)).filter(Boolean);
}
