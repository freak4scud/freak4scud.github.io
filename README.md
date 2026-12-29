# Heute hab ich Bock auf! 😋

Handy-App (PWA): Begriff eingeben („Guinness“, „glutenfrei“, „Pizza“ …) und sehen, wo es das in der Nähe gibt –
gruppiert nach Kneipen & Bars, Restaurants, Cafés & Bäckereien, Einkaufen. Mit zusammengeführten Bewertungen,
Entfernung, Öffnungszeiten, Fotos und eigenen Erfahrungen. Ohne Login nutzbar, mit Login werden Vorlieben gespeichert.

## Aufbau
- `src/` – App (React + Vite, Leaflet-Karte, installierbar als PWA)
- `shared/` – Logik für Client und Server: Suchbegriffe → Suchplan (`intents.ts`), Kategorien, Bewertungs-Zusammenführung (`rank.ts`)
- `netlify/functions/` – `/api/search`, `/api/photo` (Google-Foto-Proxy), `/api/sources`, `weekly-refresh` (läuft wöchentlich)
- `netlify/lib/providers/` – Datenquellen. Neue Quelle = neue Datei, die `Provider` implementiert, + Eintrag in `index.ts`
- `supabase/migrations/001_init.sql` – Tabellen für Vorlieben und Erfahrungen + Foto-Bucket (Präfix `bock_`, liegt im Supabase-Projekt „Essensapp“)
- Such-Cache: Netlify Blobs (kein geheimer Schlüssel nötig)

## Suche entlang der Strecke
Start und Ziel eingeben, die App zeigt Orte mit höchstens 30 Minuten Umweg (`shared/route.ts`, `src/lib/route.ts`).
- Umweg = Fahrzeit Start → Ort → Ziel minus schnellste Route Start → Ziel, ohne Verkehrslage
- Route und Fahrzeiten: kostenlose OSRM-Server (routing.openstreetmap.de, Ersatz router.project-osrm.org), je Suche 2 Anfragen.
  Die Server sind für sparsame Nutzung gedacht; bei vielen Nutzern einen eigenen OSRM-Server oder einen bezahlten Dienst eintragen (`ROUTERS`)
- Orte: OpenStreetMap in einem Streifen um die Strecke, höchstens 4 Abfragen über `bock-osm`. Bei 30 Minuten 15 km je Seite, ab etwa 160 km Strecke schmaler
- Genau berechnet werden bis zu 90 Orte, gleichmäßig über die Strecke verteilt. Ergebnis 1 Tag, Route 7 Tage auf dem Gerät

Zur Strecke kommen Meldungen dazu (`shared/alerts.ts`, `src/lib/routeAlerts.ts`), alle kostenlos und ohne Schlüssel:
- Verkehr: Autobahn GmbH (Staus, Gefahren, Sperrungen, Baustellen), nur deutsche Autobahnen, nur die eigene Fahrtrichtung
- Unwetter: Deutscher Wetterdienst über Bright Sky
- Blitzer: OpenStreetMap, Stadt Bottrop (dl-zero-de/2.0), TechnologieRegion Karlsruhe (CC BY 4.0). Weitere Städte in `CAMERA_FEEDS` ergänzen.
  Bewusst nur auf Knopfdruck, mit Hinweis und ohne Warnung während der Fahrt (§ 23 Abs. 1c StVO); nicht für die Schweiz, dort ist die Weitergabe verboten

## Datenquellen
| Quelle | Schlüssel | Liefert |
|---|---|---|
| OpenStreetMap (Overpass) | keiner | Orte, Öffnungszeiten, Ernährungs-Tags (`diet:gluten_free` …) |
| Google Places API (New) | `GOOGLE_PLACES_API_KEY` | Bewertungen, Fotos, Rezensionen, Live-Öffnungsstatus |
| Yelp Places API | `YELP_API_KEY` | Bewertungen, Foto |
| Eigene Erfahrungen | Supabase | Sterne, Text, Fotos der App-Nutzer |

Bewertungen werden nach Anzahl gewichtet zusammengeführt (Bayes-Mittel), Ranking = Bewertung + wie sicher das Angebot bestätigt ist + Entfernung.
Ergebnisse werden je ~1-km-Zelle 7 Tage gecacht und wöchentlich automatisch neu abgefragt (Google erlaubt max. 30 Tage Cache).

## Lokal starten
```
npm install
npm run dev     # App + API unter http://localhost:5173
npm test
```
Umgebungsvariablen: siehe `.env.example`.

## Webseite
- `/` – Startseite (`src/components/Landing.tsx`): Funktionen, So geht's, App holen
- `/app` – die Such-App. Ab 1024 px Breite: Liste links, Karte immer rechts
- `/app?q=Guinness` startet direkt eine Suche (von der Startseite aus)
- Installierte Web-App und native App starten immer direkt in der Suche

## Native App (Capacitor, Android & iOS)
Gleicher Code wie die Webseite, die Dateien liegen in der App, die Suche läuft über `https://heute-hab-ich-bock-auf.netlify.app/api` (`.env.app`).
```
npm run build:app   # Web-Teil bauen und in android/ + ios/ kopieren
npm run android     # öffnet Android Studio (dort: Run oder Build > APK)
npm run ios         # öffnet Xcode (nur auf dem Mac)
```
- App-ID `de.heutehabichbockauf.app`, Icons/Splash aus `assets/` (`npx capacitor-assets generate`)
- `.github/workflows/android-apk.yml` baut bei jedem Push auf `main` automatisch eine APK (Ergebnis unter „Actions“ → Artefakte)
- APK auf der Webseite anbieten: Datei als `public/downloads/heute-hab-ich-bock-auf.apk` ablegen, der Download-Button erscheint dann automatisch
