// Nutzungsstatistik für den Wochenbericht (Supabase-Funktion nutzung_melden, Migration im Repo essensapp:
// supabase/migrations/20261204200000_nutzungsstatistik.sql). Ohne IP, ohne Cookie: die Besuchs-ID ist eine
// Zufallszahl, die nur im Speicher lebt. Gemeldet wird beim Öffnen, bei jedem Ansichtswechsel und etwa jede
// Minute, solange die Seite sichtbar ist. Fehler werden verschluckt: die Statistik darf die App nie stören.
import { useEffect } from 'react';
import { supabase } from './supabase';
import { isNative } from './platform';

const zufallsId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

function geraet(): 'handy' | 'tablet' | 'pc' {
  const ua = navigator.userAgent;
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'handy';
  return 'pc';
}

let besuchId = zufallsId();
let letzteSeite: string | null = null;

async function melden(seite: string | null = null) {
  if (!supabase) return;
  try {
    const p = { p_id: besuchId, p_app: 'bock', p_art: isNative ? 'app' : 'web', p_seite: seite, p_geraet: geraet() };
    const { data, error } = await supabase.rpc('nutzung_melden', p);
    if (!error && data === false) {
      besuchId = zufallsId();
      await supabase.rpc('nutzung_melden', { ...p, p_id: besuchId, p_seite: seite ?? letzteSeite });
    }
  } catch {
    /* Statistik darf nie stören */
  }
}

/** In App aufrufen, mit einem Namen für die aktuelle Ansicht (z. B. "/suche/karte"). */
export function useNutzung(seite: string) {
  useEffect(() => {
    if (seite === letzteSeite) return;
    letzteSeite = seite;
    melden(seite);
  }, [seite]);

  useEffect(() => {
    const takt = setInterval(() => {
      if (document.visibilityState === 'visible') melden();
    }, 60_000);
    const sichtbar = () => {
      if (document.visibilityState === 'visible') melden(letzteSeite);
    };
    document.addEventListener('visibilitychange', sichtbar);
    return () => {
      clearInterval(takt);
      document.removeEventListener('visibilitychange', sichtbar);
    };
  }, []);
}
