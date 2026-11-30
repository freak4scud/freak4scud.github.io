/**
 * Kleiner Zwischenspeicher auf dem Gerät (localStorage). Fehlt der Speicher (privates Fenster, voll),
 * läuft die App einfach ohne. Es werden höchstens MAX Einträge behalten, die ältesten fliegen raus.
 */
const PREFIX = 'bock-cache:v1:';
const MAX = 40;

export function cacheGet<T>(key: string, maxAgeMs: number): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const { at, v } = JSON.parse(raw) as { at: number; v: T };
    if (Date.now() - at > maxAgeMs) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    return v;
  } catch {
    return null;
  }
}

export function cachePut(key: string, v: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v }));
    prune();
  } catch {
    // Speicher voll: alles Eigene löschen und einmal neu versuchen.
    try {
      clearCache();
      localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v }));
    } catch {
      /* ohne Speicher weiter */
    }
  }
}

function prune() {
  const items: [string, number][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(PREFIX)) continue;
    try {
      items.push([k, (JSON.parse(localStorage.getItem(k) ?? '{}') as { at?: number }).at ?? 0]);
    } catch {
      items.push([k, 0]);
    }
  }
  if (items.length <= MAX) return;
  items.sort((a, b) => a[1] - b[1]).slice(0, items.length - MAX).forEach(([k]) => localStorage.removeItem(k));
}

export function clearCache(): void {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
  } catch {
    /* nichts */
  }
}
