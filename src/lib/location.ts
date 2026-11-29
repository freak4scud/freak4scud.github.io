/** Standort: GPS, Adresse, Karte oder gespeicherter Ort. Die Wahl wird auf dem Gerät gemerkt. */
export type Loc = { lat: number; lon: number; label: string };
export type LocMode = 'gps' | 'fixed';

const LS = 'bock.location.v1';

export function readStoredLocation(): { mode: LocMode; loc: Loc | null } {
  try {
    const v = JSON.parse(localStorage.getItem(LS) ?? 'null');
    if (v && (v.mode === 'gps' || v.mode === 'fixed')) return { mode: v.mode, loc: v.loc ?? null };
  } catch {
    /* private mode */
  }
  return { mode: 'gps', loc: null };
}

export function storeLocation(mode: LocMode, loc: Loc | null) {
  try {
    localStorage.setItem(LS, JSON.stringify({ mode, loc }));
  } catch {
    /* private mode */
  }
}

export type GpsState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export async function gpsPermission(): Promise<GpsState> {
  if (!('geolocation' in navigator)) return 'unsupported';
  try {
    const s = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    return (s?.state as GpsState) ?? 'prompt';
  } catch {
    return 'prompt';
  }
}

export function gpsLocation(): Promise<Loc> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Dein Gerät bzw. Browser kann keinen Standort bestimmen. Gib bitte einen Ort ein.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, label: 'Mein Standort' }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Standort ist blockiert. Erlaube ihn in den Browser-Einstellungen (Schloss-Symbol neben der Adresse → Standort → Zulassen) oder gib einen Ort ein.'
              : e.code === e.TIMEOUT
                ? 'Standort wurde nicht rechtzeitig gefunden. Versuche es nochmal oder gib einen Ort ein.'
                : 'Standort konnte nicht bestimmt werden. Gib bitte einen Ort ein.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 120000 },
    );
  });
}

function shortLabel(display: string) {
  return display.split(',').slice(0, 3).map((s) => s.trim()).join(', ');
}

/** Address → up to 5 matches via OpenStreetMap Nominatim. */
export async function searchAddress(text: string): Promise<Loc[]> {
  const p = new URLSearchParams({ q: text, format: 'json', limit: '5', 'accept-language': 'de', countrycodes: 'de,at,ch' });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${p}`);
  if (!r.ok) throw new Error('Ortssuche gerade nicht erreichbar. Versuche es später nochmal.');
  const hits = (await r.json()) as { lat: string; lon: string; display_name: string }[];
  return hits.map((h) => ({ lat: Number(h.lat), lon: Number(h.lon), label: shortLabel(h.display_name) }));
}

/** Coordinates → short address (for points picked on the map). */
export async function reverseLabel(lat: number, lon: number): Promise<string> {
  try {
    const p = new URLSearchParams({ lat: String(lat), lon: String(lon), format: 'json', zoom: '16', 'accept-language': 'de' });
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${p}`);
    const j = await r.json();
    return j?.display_name ? shortLabel(j.display_name) : 'Punkt auf der Karte';
  } catch {
    return 'Punkt auf der Karte';
  }
}
