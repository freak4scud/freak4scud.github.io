import { useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { loginRedirect } from '../lib/platform';
import { Icon } from './Icon';

type Mode = 'login' | 'register' | 'link' | 'forgot';

/** Supabase-Fehler auf verständliches Deutsch. */
export function authMessage(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-Mail oder Passwort stimmt nicht.';
  if (m.includes('email not confirmed')) return 'Bitte bestätige zuerst deine E-Mail-Adresse (Link in der Bestätigungs-Mail).';
  if (m.includes('already registered') || m.includes('already been registered')) return 'Diese E-Mail ist schon registriert. Melde dich an oder nutze „Passwort vergessen“.';
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes')) return 'Zu viele Versuche in kurzer Zeit. Warte bitte etwas oder melde dich mit Passwort an.';
  if (m.includes('password') && (m.includes('at least') || m.includes('should be'))) return 'Das Passwort muss mindestens 8 Zeichen haben.';
  if (m.includes('same as the old') || m.includes('different from the old')) return 'Das neue Passwort muss sich vom alten unterscheiden.';
  if (m.includes('invalid') && m.includes('email')) return 'Bitte gib eine gültige E-Mail-Adresse ein.';
  if (m.includes('expired') || m.includes('otp')) return 'Der Link ist abgelaufen oder wurde schon benutzt. Fordere bitte einen neuen an.';
  if (m.includes('fetch') || m.includes('network')) return 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es nochmal.';
  return msg;
}

interface Props {
  session: Session | null;
  /** Nach „Passwort vergessen“-Link: neues Passwort festlegen. */
  recovery?: boolean;
  onRecoveryDone?: () => void;
  initialError?: string;
}

export function AuthBox({ session, recovery, onRecoveryDone, initialError = '' }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(initialError);
  const [info, setInfo] = useState('');
  const [newPw, setNewPw] = useState('');
  const [showPwForm, setShowPwForm] = useState(false);

  if (!supabase) return <p className="muted">Login ist in dieser Version noch nicht eingerichtet. Deine Vorlieben werden auf diesem Gerät gespeichert.</p>;
  const sb = supabase;

  async function act(fn: () => Promise<{ error: { message: string } | null } | void>, ok?: string) {
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const r = await fn();
      if (r && r.error) setErr(authMessage(r.error.message));
      else if (ok) setInfo(ok);
    } catch (e: any) {
      setErr(authMessage(e?.message ?? 'Unbekannter Fehler'));
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'login') await act(() => sb.auth.signInWithPassword({ email, password: pw }));
    else if (mode === 'register')
      await act(async () => {
        const r = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: loginRedirect } });
        if (!r.error && !r.data.session) setInfo('Fast geschafft: Wir haben dir eine E-Mail geschickt. Tippe auf den Link darin, um dein Konto zu bestätigen.');
        return r;
      });
    else if (mode === 'link') await act(() => sb.auth.signInWithOtp({ email, options: { emailRedirectTo: loginRedirect, shouldCreateUser: true } }), 'Prüfe dein Postfach und tippe auf den Link in der E-Mail. Er ist eine Stunde gültig.');
    else await act(() => sb.auth.resetPasswordForEmail(email, { redirectTo: loginRedirect }), 'Wir haben dir einen Link geschickt, mit dem du ein neues Passwort festlegen kannst.');
  }

  async function setPassword(e: React.FormEvent) {
    e.preventDefault();
    await act(async () => {
      const r = await sb.auth.updateUser({ password: newPw });
      if (!r.error) {
        setNewPw('');
        setShowPwForm(false);
        onRecoveryDone?.();
      }
      return r;
    }, 'Passwort gespeichert. Du kannst dich ab jetzt auch mit E-Mail und Passwort anmelden.');
  }

  if (session) {
    return (
      <div className="auth">
        <p>Angemeldet als <b>{session.user.email}</b>. Deine Vorlieben, Favoriten und gespeicherten Orte werden mit deinem Konto synchronisiert.</p>
        {(recovery || showPwForm) ? (
          <form onSubmit={setPassword} className="auth-form">
            <label>{recovery ? 'Neues Passwort festlegen' : 'Passwort festlegen oder ändern'}
              <input type="password" autoComplete="new-password" minLength={8} required value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="mindestens 8 Zeichen" />
            </label>
            <button className="btn primary" disabled={busy}>Passwort speichern</button>
          </form>
        ) : (
          <div className="row">
            <button className="btn" onClick={() => setShowPwForm(true)}>Passwort festlegen oder ändern</button>
            <button className="btn" onClick={() => act(() => sb.auth.signOut())}>Abmelden</button>
          </div>
        )}
        {err && <p className="error">{err}</p>}
        {info && <p className="ok-msg"><Icon name="check" size={16} /> {info}</p>}
      </div>
    );
  }

  const needsPw = mode === 'login' || mode === 'register';
  return (
    <div className="auth">
      <div className="seg auth-tabs" role="tablist">
        <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setErr(''); setInfo(''); }}>Anmelden</button>
        <button type="button" className={mode === 'register' ? 'on' : ''} onClick={() => { setMode('register'); setErr(''); setInfo(''); }}>Registrieren</button>
        <button type="button" className={mode === 'link' ? 'on' : ''} onClick={() => { setMode('link'); setErr(''); setInfo(''); }}>Per E-Mail-Link</button>
      </div>
      <form onSubmit={submit} className="auth-form">
        {mode === 'forgot' && <p className="small">Gib deine E-Mail ein. Du bekommst einen Link, mit dem du ein neues Passwort festlegst.</p>}
        {mode === 'link' && <p className="small">Ohne Passwort: Du bekommst einen Anmelde-Link per E-Mail. Funktioniert auch, wenn du noch kein Konto hast.</p>}
        <label>E-Mail
          <input type="email" autoComplete="email" required placeholder="deine@email.de" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {needsPw && (
          <label>Passwort
            <input type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 8 : undefined} required value={pw} onChange={(e) => setPw(e.target.value)} placeholder={mode === 'register' ? 'mindestens 8 Zeichen' : ''} />
          </label>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Moment…' : mode === 'login' ? 'Anmelden' : mode === 'register' ? 'Konto erstellen' : mode === 'link' ? 'Login-Link senden' : 'Link zum Zurücksetzen senden'}
        </button>
        {mode === 'login' && <button type="button" className="link left" onClick={() => { setMode('forgot'); setErr(''); setInfo(''); }}>Passwort vergessen?</button>}
        {mode === 'forgot' && <button type="button" className="link left" onClick={() => setMode('login')}>Zurück zur Anmeldung</button>}
      </form>
      {err && <p className="error">{err}</p>}
      {info && <p className="ok-msg"><Icon name="mail" size={16} /> {info}</p>}
      <p className="muted small">Die App funktioniert auch komplett ohne Anmeldung. Mit Konto werden deine Vorlieben auf allen Geräten synchronisiert und du kannst Erfahrungen teilen.</p>
    </div>
  );
}
