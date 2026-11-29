import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface Prefs {
  displayName: string;
  diets: string[]; // labels like "Glutenfrei"
  radius: number;
  favoriteSearches: string[];
  favoritePlaces: { key: string; name: string }[];
  recent: string[];
  savedPlaces: { name: string; lat: number; lon: number; label: string }[];
}

export const DEFAULT_PREFS: Prefs = { displayName: '', diets: [], radius: 2000, favoriteSearches: [], favoritePlaces: [], recent: [], savedPlaces: [] };

const LS = 'bock.prefs.v1';

function readLocal(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(LS) ?? '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writeLocal(p: Prefs) {
  try {
    localStorage.setItem(LS, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

/** Preferences live on the device; when logged in they are also synced to the account. */
export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(readLocal);
  const [session, setSession] = useState<Session | null>(null);
  // Nach Klick auf „Passwort vergessen“-Link: Formular für neues Passwort zeigen.
  const [recovery, setRecovery] = useState(() => typeof window !== 'undefined' && /type=recovery/.test(window.location.hash));
  // Fehler aus dem Login-Link (z. B. abgelaufen) aus der Adresse lesen.
  const [authError] = useState(() => readAuthError());

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s);
      if (e === 'PASSWORD_RECOVERY') setRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session) return;
    supabase
      .from('bock_preferences')
      .select('data')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.data) {
          const merged = { ...readLocal(), ...(data.data as Partial<Prefs>) };
          setPrefs(merged);
          writeLocal(merged);
        }
      });
  }, [session]);

  const update = useCallback(
    (patch: Partial<Prefs> | ((p: Prefs) => Partial<Prefs>)) => {
      setPrefs((old) => {
        const next = { ...old, ...(typeof patch === 'function' ? patch(old) : patch) };
        writeLocal(next);
        if (supabase && session) {
          supabase.from('bock_preferences').upsert({ user_id: session.user.id, data: next, updated_at: new Date().toISOString() }).then(() => {});
        }
        return next;
      });
    },
    [session],
  );

  return { prefs, update, session, recovery, endRecovery: () => setRecovery(false), authError };
}

function readAuthError(): string {
  if (typeof window === 'undefined') return '';
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const q = new URLSearchParams(window.location.search);
  const code = h.get('error_code') ?? q.get('error_code');
  const desc = h.get('error_description') ?? q.get('error_description');
  if (!code && !desc) return '';
  window.history.replaceState(null, '', window.location.pathname);
  if (code === 'otp_expired') return 'Der Login-Link ist abgelaufen oder wurde schon benutzt. Fordere bitte einen neuen an oder melde dich mit Passwort an.';
  return `Anmeldung fehlgeschlagen: ${desc ?? code}. Versuche es bitte nochmal.`;
}
