import { useEffect, useState } from 'react';
import { Icon as LineIcon, type IconName } from './Icon';
import { LocationPicker } from './LocationPicker';
import { AuthBox } from './AuthBox';
import { usePrefs } from '../lib/prefs';
import { readStoredLocation, storeLocation, type Loc, type LocMode } from '../lib/location';

const SUGGESTIONS = ['Guinness', 'Glutenfrei', 'Pizza', 'Vegan', 'Kaffee', 'Cocktails'];
const APK_URL = '/downloads/heute-hab-ich-bock-auf.apk';

const FEATURES = [
  { icon: 'search', title: 'Nach dem suchen, worauf du Bock hast', text: 'Ein Produkt wie „Guinness“, ein Gericht wie „Pizza“ oder eine Ernährung wie „glutenfrei“ – die App findet passende Orte in deiner Nähe.' },
  { icon: 'check', title: 'Gesichert oder „könnte es geben“', text: 'Wir zeigen ehrlich, ob es dort wirklich eingetragen ist oder ob es nur üblich wäre. Gesicherte Treffer stehen oben.' },
  { icon: 'star', title: 'Bewertungen zusammengeführt', text: 'Bewertungen aus mehreren Quellen und von der Community werden fair nach Anzahl gewichtet zu einer Note.' },
  { icon: 'map', title: 'Karte & Umkreis', text: 'Von 50 m bis 20 km: Umkreis einstellen, auf der Karte verschieben und „Hier suchen“ tippen.' },
  { icon: 'clock', title: 'Jetzt geöffnet?', text: 'Öffnungszeiten auf einen Blick, auf Wunsch nur Orte, die gerade offen haben.' },
  { icon: 'heart', title: 'Deine Favoriten & Erfahrungen', text: 'Lieblingsorte und -suchen merken, eigene Erfahrungen mit Fotos teilen. Mit Login auf allen Geräten.' },
];

const CATS: { icon: IconName; label: string }[] = [
  { icon: 'beer', label: 'Kneipen & Bars' },
  { icon: 'restaurant', label: 'Restaurants' },
  { icon: 'cafe', label: 'Cafés & Bäckereien' },
  { icon: 'cart', label: 'Einkaufen' },
];

const PATHS: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  phone: 'M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM11 18.5h2',
  laptop: 'M5 5h14v10H5zM2.5 19h19',
  arrow: 'M5 12h14M13 6l6 6-6 6',
};

function Icon({ name }: { name: string }) {
  return (
    <svg className="lico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Landing() {
  const [q, setQ] = useState('');
  const { prefs, update, session } = usePrefs();
  const [locState, setLocState] = useState(readStoredLocation);
  const [showLoc, setShowLoc] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const pick = (l: Loc, mode: LocMode) => {
    storeLocation(mode, mode === 'fixed' ? l : null);
    setLocState({ mode, loc: mode === 'fixed' ? l : null });
    setShowLoc(false);
  };
  const [apk, setApk] = useState(false);
  const [apkDate, setApkDate] = useState('');
  const [installEvt, setInstallEvt] = useState<any>(null);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    document.title = 'Heute hab ich Bock auf! – Finde in deiner Nähe, worauf du Lust hast';
    fetch(APK_URL, { method: 'HEAD' })
      .then((r) => {
        setApk(r.ok && !(r.headers.get('content-type') ?? '').includes('text/html'));
        const lm = r.headers.get('last-modified');
        if (lm) setApkDate(new Date(lm).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }));
      })
      .catch(() => {});
    const on = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener('beforeinstallprompt', on);
    return () => window.removeEventListener('beforeinstallprompt', on);
  }, []);

  const go = (term: string) => {
    window.location.href = term.trim() ? `/app?q=${encodeURIComponent(term.trim())}` : '/app';
  };

  return (
    <div className="site">
      <header className="site-top">
        <div className="site-inner site-bar">
          <a className="brand" href="/">
            <img className="logo" src="/icon.svg" alt="" width="40" height="40" />
            <span className="site-name">Heute hab ich Bock auf!</span>
          </a>
          <nav className="site-nav" aria-label="Seiten">
            <a href="#funktionen">Funktionen</a>
            <a href="#so-gehts">So geht's</a>
            <a href="#app">App holen</a>
            <button className="site-login" onClick={() => setShowAuth(true)}>
              <svg className="lico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
              <span>{session ? 'Mein Konto' : 'Anmelden'}</span>
            </button>
            <a className="btn primary" href="/app">Jetzt suchen</a>
          </nav>
        </div>
      </header>

      <main>
        <section className="site-hero">
          <div className="site-inner hero-grid">
            <div>
              <p className="eyebrow">Für Köln, Berlin, dein Dorf – überall</p>
              <h1 className="hero-title">Worauf hast du heute Bock?</h1>
              <p className="hero-lead">Tipp ein, worauf du Lust hast, und sieh sofort, wo es das in deiner Nähe gibt – mit Bewertungen, Entfernung und Öffnungszeiten. Kostenlos, ohne Anmeldung.</p>
              <form className="search hero-search" onSubmit={(e) => { e.preventDefault(); go(q); }}>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="z. B. Guinness, glutenfrei, Pizza …" aria-label="Suchbegriff" enterKeyHint="search" />
                <button className="btn primary">Los</button>
              </form>
              {apk && (
                <a className="btn primary hero-apk" href={APK_URL} download>
                  <Icon name="phone" /> Android-App herunterladen
                </a>
              )}
              <div className="hero-loc">
                <span className="muted">In der Nähe von</span>
                <button className="loc-chip" onClick={() => setShowLoc(true)}>
                  <LineIcon name="pin" size={16} /> {locState.mode === 'fixed' && locState.loc ? locState.loc.label : 'meinem Standort (GPS)'}
                </button>
                <button className="link" onClick={() => setShowLoc(true)}>ändern</button>
              </div>
              <div className="chips">
                {SUGGESTIONS.map((s) => <button key={s} className="chip toggle" onClick={() => go(s)}>{s}</button>)}
              </div>
            </div>
            <div className="phone" aria-hidden="true">
              <img src="/screens/suche.png" alt="" width="390" height="844" />
            </div>
          </div>
        </section>

        <section className="site-cats">
          <div className="site-inner cats-row">
            {CATS.map((c) => <div key={c.label} className="cat-pill"><LineIcon name={c.icon} size={18} />{c.label}</div>)}
          </div>
        </section>

        <section id="funktionen" className="site-section">
          <div className="site-inner">
            <h2 className="site-h2">Was die App kann</h2>
            <div className="feature-grid">
              {FEATURES.map((f) => (
                <article key={f.title} className="feature">
                  <div className="feature-icon"><Icon name={f.icon} /></div>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="so-gehts" className="site-section alt">
          <div className="site-inner how-one">
            <div>
              <h2 className="site-h2">So geht's</h2>
              <ol className="steps">
                <li><b>Standort wählen:</b> per GPS freigeben, eine Adresse eingeben, auf der Karte tippen oder einen gespeicherten Ort wie „Zuhause“ nehmen. <button className="link inline" onClick={() => setShowLoc(true)}>Standort wählen</button></li>
                <li><b>Eintippen, worauf du Bock hast</b> – Produkt, Gericht oder Ernährung.</li>
                <li><b>Aussuchen:</b> nach Kategorie, Bewertung oder Entfernung sortiert, mit Karte und Route.</li>
                <li><b>Unterwegs?</b> „Entlang der Strecke“ wählen, Start und Ziel eingeben: du siehst alles, was höchstens 30 Minuten Umweg kostet, dazu Staus, Sperrungen und Unwetter auf der Strecke.</li>
              </ol>
              <p className="legend">
                <span className="chip confirmed">Gesichert</span> dort wirklich eingetragen &nbsp;
                <span className="chip likely">Könnte es geben</span> dort üblich
              </p>
              <a className="btn primary" href="/app">Jetzt ausprobieren <Icon name="arrow" /></a>
            </div>
          </div>
        </section>

        <section id="app" className="site-section">
          <div className="site-inner">
            <h2 className="site-h2">Die App für dein Handy</h2>
            <p className="site-sub">Als eigenständige App für Android zum Herunterladen – oder direkt im Browser.</p>
            <div className="get-grid">
              <article className="get-card">
                <div className="feature-icon"><Icon name="phone" /></div>
                <h3>Android-App</h3>
                {apk ? (
                  <>
                    <p>Eigenständige App zum Installieren. So geht's:</p>
                    <ol className="install-steps">
                      <li>Auf <b>„App herunterladen“</b> tippen.</li>
                      <li>Die Datei öffnen. Android fragt einmal, ob du Apps aus dieser Quelle (z. B. Chrome) erlauben willst – <b>„Zulassen“</b>.</li>
                      <li><b>„Installieren“</b> tippen. Die App erscheint auf dem Startbildschirm.</li>
                    </ol>
                    <a className="btn primary" href={APK_URL} download>App herunterladen</a>
                    <p className="muted small apk-note">{apkDate ? `Stand: ${apkDate}. ` : ''}Schon installiert? Einfach neu herunterladen und installieren – deine Daten bleiben erhalten.</p>
                  </>
                ) : (
                  <p>Die Android-App wird gerade gebaut und erscheint hier in wenigen Minuten zum Herunterladen.</p>
                )}
              </article>
              <article className="get-card">
                <div className="feature-icon"><Icon name="phone" /></div>
                <h3>iPhone & iPad</h3>
                <p>In Safari öffnen, auf <b>Teilen</b> tippen und <b>„Zum Home-Bildschirm“</b> wählen. Die App startet dann wie eine normale App im Vollbild.</p>
              </article>
              <article className="get-card">
                <div className="feature-icon"><Icon name="laptop" /></div>
                <h3>Am Computer</h3>
                <p>Einfach im Browser nutzen – mit großer Karte neben der Liste.</p>
                <a className="btn" href="/app">Im Browser öffnen</a>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-foot">
        <div className="site-inner foot-row">
          <span>© {new Date().getFullYear()} Heute hab ich Bock auf!</span>
          <span>Ortsdaten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap-Mitwirkende</a></span>
          <a href="/app">Zur Suche</a>
        </div>
      </footer>

      {showLoc && (
        <LocationPicker current={locState.loc} mode={locState.mode} prefs={prefs} update={update} onPick={pick} onClose={() => setShowLoc(false)} />
      )}
      {showAuth && (
        <div className="sheet-backdrop" onClick={() => setShowAuth(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Anmelden" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <h2>{session ? 'Mein Konto' : 'Anmelden'}</h2>
              <button className="icon-btn" onClick={() => setShowAuth(false)} aria-label="Schließen"><LineIcon name="close" /></button>
            </div>
            <AuthBox session={session} />
            {session && <a className="btn primary" href="/app">Zur Suche</a>}
          </div>
        </div>
      )}
    </div>
  );
}
