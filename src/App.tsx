import { useEffect, useMemo, useRef, useState } from 'react';
import type { Place, SearchResponse } from '../shared/types';
import { CATEGORIES } from '../shared/categories';
import { searchPlaces, geocode, addGoogleRatings, hasGoogle, CAN_ADD_GOOGLE } from './lib/api';
import { usePrefs } from './lib/prefs';
import { isOpen, loadHoursLib } from './lib/hours';
import { PlaceCard } from './components/PlaceCard';
import { PlaceDetail } from './components/PlaceDetail';
import { MapView } from './components/MapView';
import { Account } from './components/Account';
import { RadiusSlider } from './components/RadiusSlider';
import { RoutePlanner, resolveEnd, EMPTY_END, type RouteEnd } from './components/RoutePlanner';
import { searchAlongRoute } from './lib/route';
import { MAX_DETOUR_MIN, formatDuration } from '../shared/route';
import { formatDistance } from '../shared/geo';
import { RouteAlerts } from './components/RouteAlerts';
import { useRouteAlerts } from './lib/routeAlerts';
import { LocationPicker } from './components/LocationPicker';
import { gpsLocation, readStoredLocation, storeLocation, type LocMode } from './lib/location';
import { useMedia } from './lib/useMedia';
import { isNative } from './lib/platform';
import { useNutzung } from './lib/nutzung';
import { Icon, type IconName } from './components/Icon';

const SUGGESTIONS = ['Guinness', 'Glutenfrei', 'Pizza', 'Vegan', 'Kaffee', 'Eis', 'Cocktails', 'Laktosefrei'];
type Loc = { lat: number; lon: number; label: string };
const STORED_LOC = readStoredLocation();
type Sort = 'empfohlen' | 'bewertung' | 'entfernung' | 'strecke';

export default function App() {
  const { prefs, update, session, recovery, endRecovery, authError } = usePrefs();
  const [q, setQ] = useState('');
  const [loc, setLoc] = useState<Loc | null>(STORED_LOC.mode === 'fixed' ? STORED_LOC.loc : null);
  const [locMode, setLocMode] = useState<LocMode>(STORED_LOC.mode);
  const [showLoc, setShowLoc] = useState(false);
  const [locMsg, setLocMsg] = useState('');
  const [manualLoc, setManualLoc] = useState('');
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [mode, setMode] = useState<'umkreis' | 'strecke'>('umkreis');
  const [from, setFrom] = useState<RouteEnd>(EMPTY_END);
  const [to, setTo] = useState<RouteEnd>(EMPTY_END);
  const [maxDetour, setMaxDetour] = useState(MAX_DETOUR_MIN);
  const [progress, setProgress] = useState('');
  // Zählt Suchen hoch, damit eine überholte Suche ihr Ergebnis nicht mehr anzeigt.
  const runNo = useRef(0);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [gBusy, setGBusy] = useState(false);
  const [cat, setCat] = useState<string>('alle');
  const [view, setView] = useState<'liste' | 'karte'>('liste');
  const [sort, setSort] = useState<Sort>('empfohlen');
  const [onlyConfirmed, setOnlyConfirmed] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [selected, setSelected] = useState<Place | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [, setHoursReady] = useState(0);
  const [tab, setTab] = useState<'suche' | 'favoriten'>('suche');
  const [draftRadius, setDraftRadius] = useState(prefs.radius);
  useEffect(() => setDraftRadius(prefs.radius), [prefs.radius]);
  useNutzung(showAccount ? '/konto' : selected ? '/ort' : tab === 'favoriten' ? '/favoriten' : `/suche/${view}`);
  const searchInput = useRef<HTMLInputElement>(null);
  // Desktop: Liste links, Karte immer rechts daneben.
  const wide = useMedia('(min-width: 1024px)');
  // Suche aus der Webseite (/app?q=Guinness) übernehmen, sobald der Standort da ist.
  const pendingQ = useRef(new URLSearchParams(window.location.search).get('q') ?? '');
  useEffect(() => {
    if (loc && pendingQ.current) {
      const t = pendingQ.current;
      pendingQ.current = '';
      run(t);
    }
  }, [loc]);

  useEffect(() => {
    loadHoursLib().then(() => setHoursReady((n) => n + 1));
    // Fester Ort gewählt? Dann nicht nach GPS fragen.
    if (!(STORED_LOC.mode === 'fixed' && STORED_LOC.loc)) locate();
    const params = new URLSearchParams(window.location.search);
    if (params.get('login') === '1' || recovery || authError) setShowAccount(true);
    if (params.get('standort') === '1') setShowLoc(true);
  }, []);

  function pickLocation(l: Loc, mode: LocMode) {
    setLoc(l);
    setLocMode(mode);
    storeLocation(mode, mode === 'fixed' ? l : null);
    setLocMsg('');
    setShowLoc(false);
  }

  function locate() {
    setLocMsg('Suche deinen Standort …');
    gpsLocation()
      .then((l) => {
        setLoc(l);
        setLocMode('gps');
        storeLocation('gps', null);
        setLocMsg('');
      })
      .catch((e: Error) => setLocMsg(e.message));
  }

  async function setPlaceByText(e: React.FormEvent) {
    e.preventDefault();
    if (!manualLoc.trim()) return;
    const g = await geocode(manualLoc).catch(() => null);
    if (g) pickLocation(g, 'fixed');
    else setLocMsg('Ort nicht gefunden.');
  }

  function remember(t: string) {
    update((p) => ({ recent: [t, ...p.recent.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8) }));
  }

  async function runRoute(t: string, refresh: boolean, ends: { from: RouteEnd; to: RouteEnd; maxDetour: number }) {
    if (!ends.to.text.trim()) return setError('Bitte ein Ziel eingeben.');
    if (!ends.from.text.trim() && !loc) return setError('Bitte einen Start eingeben oder den Standort freigeben.');
    const no = ++runNo.current;
    const current = () => no === runNo.current;
    setQ(t);
    setLoading(true);
    setSlow(false);
    setError('');
    setProgress('Start und Ziel werden gesucht …');
    try {
      const a = ends.from.text.trim() ? await resolveEnd(ends.from, prefs.savedPlaces, 'Start') : null;
      if (!current()) return;
      if (a) setFrom(a);
      const b = await resolveEnd(ends.to, prefs.savedPlaces, 'Ziel');
      if (!current()) return;
      setTo(b);
      const r = await searchAlongRoute(t, a?.loc ?? loc!, b.loc!, ends.maxDetour, { refresh, onProgress: (p) => current() && setProgress(p) });
      if (!current()) return;
      setRes(r);
      setCat('alle');
      remember(t);
    } catch (e: any) {
      if (current()) setError(e?.message || 'Die Suche hat nicht geklappt. Versuche es später nochmal.');
    } finally {
      if (current()) {
        setLoading(false);
        setProgress('');
      }
    }
  }

  /** Neuer Start, neues Ziel oder andere Umweg-Grenze: angezeigte Ergebnisse gleich neu berechnen. */
  function changeRoute(next: { from?: RouteEnd; to?: RouteEnd; maxDetour?: number }) {
    const ends = { from, to, maxDetour, ...next };
    setFrom(ends.from);
    setTo(ends.to);
    setMaxDetour(ends.maxDetour);
    if (res && q.trim()) runRoute(q.trim(), false, ends);
  }

  function switchMode(m: 'umkreis' | 'strecke') {
    if (m === mode) return;
    runNo.current++;
    setMode(m);
    setRes(null);
    setLoading(false);
    setProgress('');
    setError('');
    setSort('empfohlen');
  }

  async function run(term = q, refresh = false) {
    const t = term.trim();
    if (!t) return;
    if (mode === 'strecke') return runRoute(t, refresh, { from, to, maxDetour });
    if (!loc) return setError('Bitte zuerst Standort freigeben oder einen Ort eingeben.');
    const no = ++runNo.current;
    setQ(t);
    setLoading(true);
    setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), 6000);
    setError('');
    try {
      const r = await searchPlaces(t, loc.lat, loc.lon, prefs.radius, refresh, (later) =>
        // Nachzügler (Google Maps über Apify) nur übernehmen, wenn noch dieselbe Suche angezeigt wird.
        setRes((cur) => (cur && !cur.route && cur.query === later.query && cur.center.lat === later.center.lat && cur.radiusM === later.radiusM ? later : cur)),
      );
      if (no !== runNo.current) return;
      setRes(r);
      setCat('alle');
      remember(t);
    } catch (e: any) {
      if (no === runNo.current) setError(e?.message || 'Die Suche hat nicht geklappt. Versuche es später nochmal.');
    } finally {
      clearTimeout(slowTimer);
      if (no === runNo.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (mode === 'umkreis' && loc && q && res) run(q);
  }, [loc?.lat, loc?.lon, prefs.radius]);

  const onRoute = useRouteAlerts(res?.route);
  const alertPins = onRoute.result?.alerts;
  const cameraPins = onRoute.cams && onRoute.cams !== 'laden' ? onRoute.cams.cameras : undefined;

  const favKeys = new Set(prefs.favoritePlaces.map((p) => p.key));

  const filtered = useMemo(() => {
    if (!res) return [];
    let list = res.places.map((p) => ({ ...p, dietHits: p.features.filter((f) => prefs.diets.includes(f)).length }));
    if (onlyConfirmed) list = list.filter((p) => p.match.level === 'confirmed');
    if (onlyOpen) list = list.filter((p) => isOpen(p) !== false);
    const level = (p: Place) => (p.match.level === 'confirmed' ? 0 : 1);
    const hinted = (p: Place) => (p.match.level === 'likely' && !p.match.reasons[0]?.includes('üblicherweise') ? 0 : 1);
    const rating = (p: Place) => p.combinedRating ?? -1;
    // Nähe: im Umkreis die Entfernung, auf der Strecke der Umweg.
    const near = (a: Place, b: Place) => (a.stop && b.stop ? a.stop.detourS - b.stop.detourS : (a.distanceM ?? 0) - (b.distanceM ?? 0));
    if (sort === 'bewertung') list.sort((a, b) => rating(b) - rating(a) || b.totalReviews - a.totalReviews || near(a, b));
    else if (sort === 'entfernung') list.sort(near);
    else if (sort === 'strecke') list.sort((a, b) => (a.stop?.alongM ?? 0) - (b.stop?.alongM ?? 0));
    else
      // Empfohlen: erst gesicherte Treffer, dann nach Bewertung; bei gleicher Bewertung Hinweise, Ernährung, Favoriten, Nähe.
      list.sort(
        (a, b) =>
          level(a) - level(b) ||
          rating(b) - rating(a) ||
          hinted(a) - hinted(b) ||
          b.dietHits - a.dietHits ||
          Number(favKeys.has(b.key)) - Number(favKeys.has(a.key)) ||
          b.totalReviews - a.totalReviews ||
          near(a, b),
      );
    return list;
  }, [res, onlyConfirmed, onlyOpen, sort, prefs.diets, prefs.favoritePlaces]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of filtered) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [filtered]);

  const shown = cat === 'alle' ? filtered : filtered.filter((p) => p.category === cat);
  const isFavSearch = res && prefs.favoriteSearches.some((s) => s.toLowerCase() === res.query.toLowerCase());

  /** Clears the search term, results and all filters, and puts the cursor back in the search field. */
  function resetSearch() {
    runNo.current++;
    setLoading(false);
    setProgress('');
    setQ('');
    setRes(null);
    setError('');
    setCat('alle');
    setSort('empfohlen');
    setOnlyConfirmed(false);
    setOnlyOpen(false);
    setSelected(null);
    window.scrollTo({ top: 0 });
    setTimeout(() => searchInput.current?.focus(), 50);
  }

  function toggleFavPlace(p: Place) {
    update((old) => ({
      favoritePlaces: old.favoritePlaces.some((x) => x.key === p.key) ? old.favoritePlaces.filter((x) => x.key !== p.key) : [...old.favoritePlaces, { key: p.key, name: p.name }],
    }));
  }

  return (
    <div className={wide ? 'app wide' : 'app'}>
      <header className="top">
        <div className="brand">
          <img className="logo" src="/icon.svg" alt="" width="40" height="40" />
          <div>
            <h1>Heute hab ich Bock auf!</h1>
            <button className="loc" onClick={() => setShowLoc(true)} title="Standort wählen"><Icon name="pin" size={14} /> {loc?.label ?? 'Standort…'}</button>
          </div>
        </div>
        {wide && (
          <nav className="top-nav" aria-label="Navigation">
            <button className={tab === 'suche' ? 'on' : ''} onClick={() => setTab('suche')}>Suche</button>
            <button className={tab === 'favoriten' ? 'on' : ''} onClick={() => setTab('favoriten')}>Favoriten</button>
            <button onClick={() => setShowAccount(true)}>Profil</button>
            {!isNative && <a href="/">Über die App</a>}
          </nav>
        )}
      </header>

      <div className="layout">
      <div className="col-list">

      <form className="search" onSubmit={(e) => { e.preventDefault(); run(); }}>
        <div className="search-field">
          <input ref={searchInput} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Worauf hast du Bock? z. B. Guinness, glutenfrei …" aria-label="Suchbegriff" enterKeyHint="search" />
          {(q || res) && (
            <button type="button" className="clear" onClick={resetSearch} aria-label="Suche zurücksetzen" title="Suche zurücksetzen">
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
        <button className="btn primary" disabled={loading}>{loading ? '…' : 'Los'}</button>
      </form>

      <div className="seg mode" role="group" aria-label="Wo suchen?">
        <button type="button" className={mode === 'umkreis' ? 'on' : ''} aria-pressed={mode === 'umkreis'} onClick={() => switchMode('umkreis')}>In der Nähe</button>
        <button type="button" className={mode === 'strecke' ? 'on' : ''} aria-pressed={mode === 'strecke'} onClick={() => switchMode('strecke')}>Entlang der Strecke</button>
      </div>

      {mode === 'umkreis' ? (
        <RadiusSlider value={draftRadius} onChange={setDraftRadius} onCommit={(r) => r !== prefs.radius && update({ radius: r })} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) run(); else searchInput.current?.focus(); }}>
          <RoutePlanner
            from={from}
            to={to}
            here={loc}
            maxDetour={maxDetour}
            savedPlaces={prefs.savedPlaces}
            onChange={(a, b) => { setFrom(a); setTo(b); }}
            onPick={(a, b) => changeRoute({ from: a, to: b })}
            onMaxDetour={(m) => changeRoute({ maxDetour: m })}
          />
          <button className="sr-submit" tabIndex={-1} aria-hidden="true">Suchen</button>
        </form>
      )}

      {locMsg && mode === 'umkreis' && (
        <form className="locbox" onSubmit={setPlaceByText}>
          <p className="muted small">{locMsg}</p>
          <div className="row">
            <input value={manualLoc} onChange={(e) => setManualLoc(e.target.value)} placeholder="Ort oder Adresse, z. B. Köln Ehrenfeld" aria-label="Ort" />
            <button className="btn">Übernehmen</button>
          </div>
          <button type="button" className="link left" onClick={() => setShowLoc(true)}>Weitere Möglichkeiten: GPS, Karte, gespeicherte Orte</button>
        </form>
      )}

      {tab === 'favoriten' && (
        <section className="favs">
          <h2 className="section-title"><Icon name="heart" /> Lieblingsorte</h2>
          {prefs.favoritePlaces.length === 0 && <p className="muted">Noch keine Lieblingsorte. Tippe in einem Ort auf das Herz.</p>}
          {prefs.favoritePlaces.map((f) => {
            const live = res?.places.find((p) => p.key === f.key);
            return live ? (
              <PlaceCard key={f.key} place={live} favorite highlight={prefs.diets} onOpen={() => setSelected(live)} />
            ) : (
              <div key={f.key} className="card"><div className="card-body"><strong>{f.name}</strong><span className="muted small">Taucht wieder auf, sobald er in einer Suche vorkommt.</span></div></div>
            );
          })}
          <h2 className="section-title"><Icon name="bookmark" /> Lieblingssuchen</h2>
          <div className="chips">
            {prefs.favoriteSearches.map((s) => <button key={s} className="chip toggle on" onClick={() => { setTab('suche'); run(s); }}>{s}</button>)}
            {prefs.favoriteSearches.length === 0 && <p className="muted">Merke dir eine Suche mit „Merken“.</p>}
          </div>
        </section>
      )}

      {tab === 'suche' && !res && !loading && (
        <section className="welcome">
          <img className="hero" src="/icon.svg" alt="" width="112" height="112" />
          <div className="claim">{mode === 'strecke' ? 'Start und Ziel eingeben, dann wählen, worauf du Bock hast' : 'Was in deiner Nähe gut ist – bewertet & geöffnet'}</div>
          <div className="chips">
            {SUGGESTIONS.map((s) => <button key={s} className="chip toggle" onClick={() => run(s)}>{s}</button>)}
          </div>
          {prefs.favoriteSearches.length > 0 && (
            <>
              <h3>Deine Lieblingssuchen</h3>
              <div className="chips">{prefs.favoriteSearches.map((s) => <button key={s} className="chip toggle on" onClick={() => run(s)}>{s}</button>)}</div>
            </>
          )}
          {prefs.recent.length > 0 && (
            <>
              <h3>Zuletzt gesucht</h3>
              <div className="chips">{prefs.recent.map((s) => <button key={s} className="chip toggle" onClick={() => run(s)}>{s}</button>)}</div>
            </>
          )}
          <p className="muted small">Wir suchen in OpenStreetMap, Google und weiteren Quellen und zeigen dir, wo es das in deiner Nähe gibt – sortiert nach Bewertung, Entfernung und wie sicher es dort angeboten wird.</p>
        </section>
      )}

      {error && (
        <div className="error notice-box" role="alert">
          <p>{error}</p>
          {q && (loc || mode === 'strecke') && <button className="btn small" onClick={() => run(q)}><Icon name="refresh" size={15} /> Neu versuchen</button>}
        </div>
      )}
      {loading && <div className="loading"><div className="spinner" /> Suche nach „{q}“ … <span className="muted small">{progress ? progress : slow ? 'Die Quellen antworten gerade langsam, einen Moment noch.' : ''}</span></div>}

      {tab === 'suche' && res && !loading && (
        <>
          <div className="result-head">
            <div>
              <b>{filtered.length} Orte</b> ({filtered.filter((p) => p.match.level === 'confirmed').length} gesichert) für „{res.intent.label}“
              <button className="link" onClick={() => update({ favoriteSearches: isFavSearch ? prefs.favoriteSearches.filter((s) => s.toLowerCase() !== res.query.toLowerCase()) : [...prefs.favoriteSearches, res.query] })}>
                <Icon name="bookmark" size={15} filled={!!isFavSearch} /> {isFavSearch ? 'Gemerkt' : 'Merken'}
              </button>
            </div>
            <button className="btn small reset" onClick={resetSearch}><Icon name="reset" size={16} /> Suche zurücksetzen</button>
          </div>

          {res.route && (
            <div className="route-sum">
              <b>{res.route.from.label} → {res.route.to.label}</b>
              <p className="muted">
                Schnellste Route: {formatDistance(res.route.distanceM)}, {formatDuration(res.route.durationS)} ohne Verkehr. Gesucht bis {formatDistance(res.route.corridorM)} neben der Strecke, höchstens {res.route.maxDetourMin} Min. Umweg.
                {res.route.selection && ' Es gibt sehr viele Treffer, du siehst eine Auswahl über die ganze Strecke.'}
              </p>
            </div>
          )}

          {res.route && <RouteAlerts {...onRoute} />}

          {CAN_ADD_GOOGLE && !res.route && !hasGoogle(res) && (
            <div className="google-cta">
              <button className="btn small" disabled={gBusy} onClick={async () => {
                setGBusy(true);
                const base = res;
                try {
                  const r2 = await addGoogleRatings(base);
                  setRes((cur) => (cur === base ? r2 : cur));
                } finally {
                  setGBusy(false);
                }
              }}>
                <Icon name="globe" size={15} /> {gBusy ? 'Google-Bewertungen werden geladen …' : 'Google-Bewertungen anzeigen'}
              </button>
              {(() => {
                const g = res.sources.find((s) => s.id === 'google' || s.id === 'apify');
                return g && !g.ok ? <span className="muted small">{g.skipped ? `Google gerade nicht verfügbar: ${g.skipped}.` : 'Google ist gerade nicht erreichbar.'}</span> : null;
              })()}
            </div>
          )}

          {res.notice && (
            <div className="notice-box" role="status">
              <p>{res.notice}</p>
              <button className="btn small" onClick={() => run(res.query, true)}><Icon name="refresh" size={15} /> Neu versuchen</button>
            </div>
          )}

          <nav className="tabs" aria-label="Kategorien">
            <button className={cat === 'alle' ? 'on' : ''} onClick={() => setCat('alle')}>Alle {filtered.length}</button>
            {CATEGORIES.filter((c) => counts[c.id]).map((c) => (
              <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}><Icon name={c.icon as IconName} size={16} /> {c.label} {counts[c.id]}</button>
            ))}
          </nav>

          <div className="filters">
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sortierung">
              <option value="empfohlen">Gesichert zuerst, dann Bewertung</option>
              <option value="bewertung">Beste Bewertung</option>
              <option value="entfernung">{res.route ? 'Kleinster Umweg zuerst' : 'Nächste zuerst'}</option>
              {res.route && <option value="strecke">Reihenfolge der Strecke</option>}
            </select>
            <label><input type="checkbox" checked={onlyConfirmed} onChange={(e) => setOnlyConfirmed(e.target.checked)} /> nur gesicherte</label>
            <label><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> jetzt offen</label>
          </div>

          <p className="legend small">
            <span className="chip confirmed"><Icon name="check" size={13} /> Gesichert</span> wirklich eingetragen · <span className="chip likely"><Icon name="maybe" size={13} /> Könnte es geben</span> dort üblich
          </p>

          {view === 'karte' && !wide ? (
            <MapView
              places={shown}
              center={res.center}
              radiusM={res.radiusM}
              route={res.route}
              alerts={alertPins}
              cameras={cameraPins}
              onOpen={setSelected}
              onSearchArea={(a) => {
                setLoc({ lat: a.lat, lon: a.lon, label: 'Kartenausschnitt' });
                if (a.radiusM !== prefs.radius) update({ radius: a.radiusM });
              }}
            />
          ) : cat === 'alle' ? (
            CATEGORIES.filter((c) => counts[c.id]).map((c) => (
              <section key={c.id} className="group">
                <h2><Icon name={c.icon as IconName} size={20} /> {c.label}</h2>
                {filtered.filter((p) => p.category === c.id).slice(0, 6).map((p) => (
                  <PlaceCard key={p.key} place={p} favorite={favKeys.has(p.key)} highlight={prefs.diets} onOpen={() => setSelected(p)} />
                ))}
                {counts[c.id] > 6 && <button className="link more" onClick={() => setCat(c.id)}>Alle {counts[c.id]} anzeigen <Icon name="arrowRight" size={15} /></button>}
              </section>
            ))
          ) : (
            shown.map((p) => <PlaceCard key={p.key} place={p} favorite={favKeys.has(p.key)} highlight={prefs.diets} onOpen={() => setSelected(p)} />)
          )}

          {!filtered.length && !res.notice && <p className="muted center">{res.route ? 'Auf dieser Strecke nichts gefunden. Erlaube mehr Umweg oder versuch es mit einem anderen Begriff.' : 'Nichts gefunden. Vergrößere den Umkreis oder versuch es mit einem anderen Begriff.'}</p>}

          <footer className="sources-foot">
            {res.sources.map((s) => (
              <span key={s.id} title={s.error ?? s.skipped ?? ''}><span className={`dot ${s.ok ? 'on' : ''}`} /> {({ osm: 'OpenStreetMap', google: 'Google', apify: 'Google Maps', yelp: 'Yelp', community: 'Community', foursquare: 'Foursquare', tripadvisor: 'Tripadvisor' } as Record<string, string>)[s.id]} {s.ok ? s.count : s.skipped === 'lädt noch …' ? '…' : ''}</span>
            ))}
            {res.route && <span>Route: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">OSRM/FOSSGIS</a></span>}
            <span>Stand: {new Date(res.fetchedAt).toLocaleDateString('de-DE')}</span>
            <button className="link" onClick={() => run(res.query, true)}><Icon name="refresh" size={13} /> Neu laden</button>
          </footer>
        </>
      )}
      </div>

      {wide && (
        <aside className="col-map">
          {loc || res ? (
            <MapView
              places={tab === 'suche' && res ? shown : []}
              center={res?.center ?? { lat: loc!.lat, lon: loc!.lon }}
              radiusM={res?.radiusM ?? prefs.radius}
              route={tab === 'suche' ? res?.route : undefined}
              alerts={tab === 'suche' ? alertPins : undefined}
              cameras={tab === 'suche' ? cameraPins : undefined}
              onOpen={setSelected}
              onSearchArea={(a) => {
                setLoc({ lat: a.lat, lon: a.lon, label: 'Kartenausschnitt' });
                if (a.radiusM !== prefs.radius) update({ radius: a.radiusM });
              }}
            />
          ) : (
            <div className="map-placeholder">Gib links einen Ort ein oder gib deinen Standort frei – dann siehst du hier die Karte.</div>
          )}
        </aside>
      )}
      </div>

      <nav className="bottom-nav" aria-label="Navigation">
        <div className="inner">
          <button className={tab === 'suche' && view === 'liste' ? 'on' : ''} onClick={() => { setTab('suche'); setView('liste'); }}>
            <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10" /></svg>Liste
          </button>
          <button className={tab === 'suche' && view === 'karte' ? 'on' : ''} onClick={() => { setTab('suche'); setView('karte'); }}>
            <svg viewBox="0 0 24 24"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" /></svg>Karte
          </button>
          <button onClick={() => { setTab('suche'); resetSearch(); }} aria-label="Neue Suche">
            <span className="plus"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg></span>
          </button>
          <button className={tab === 'favoriten' ? 'on' : ''} onClick={() => setTab('favoriten')}>
            <svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>Favoriten
          </button>
          <button onClick={() => setShowAccount(true)}>
            <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>Profil
          </button>
        </div>
      </nav>

      {selected && (
        <PlaceDetail
          place={selected}
          topic={res?.intent.label ?? q}
          route={res?.route}
          session={session}
          displayName={prefs.displayName}
          favorite={favKeys.has(selected.key)}
          onToggleFavorite={() => toggleFavPlace(selected)}
          onClose={() => setSelected(null)}
          onLogin={() => { setSelected(null); setShowAccount(true); }}
        />
      )}
      {showAccount && <Account prefs={prefs} update={update} session={session} recovery={recovery} onRecoveryDone={endRecovery} authError={authError} onClose={() => setShowAccount(false)} onSearch={(s) => run(s)} />}
      {showLoc && <LocationPicker current={loc} mode={locMode} prefs={prefs} update={update} onPick={pickLocation} onClose={() => setShowLoc(false)} />}
    </div>
  );
}
