<p align="center">
  <img src="docs/banner.svg" alt="Soundtrail: Deine Hörstatistik aus stats.fm, Last.fm, ListenBrainz oder einem Spotify-Export." width="100%">
</p>

<p align="center">
  <a href="https://soundtrail.jorven.de/"><b>App öffnen</b></a> ·
  <a href="https://jorven.de">jorven.de</a> ·
  <a href="#lokal-starten">Lokal starten</a>
</p>

<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

Deine Hörstatistik aus stats.fm, Last.fm, ListenBrainz oder einem Spotify-Export.

Soundtrail ist eine Beta (v0.1.0-beta.1). Es baut auf [Listening Stats](https://github.com/Xndr2/listening-stats) von Xndr auf, mit eigener Oberfläche für den Browser und ListenBrainz als zusätzlicher Quelle. Die Oberfläche gibt es auf Deutsch und Englisch: Sie folgt der Sprache des Browsers und lässt sich unter Quellen, Optionen, Sprache umstellen. Fehler gefunden? [Lege ein Issue an](https://github.com/hjorven/soundtrail/issues/new/choose) und schreib dazu, welche Quelle und welchen Browser du benutzt hast.

<p align="center">
  <img src="docs/hero.webp" alt="Zeichnung: Vier Quellen schicken Punkte über Linien in eine Schallplatte, um die 24 Balken für die Stunden des Tages stehen" width="100%">
</p>

## Was die App kann

- Vier Quellen: ListenBrainz (nur Benutzername), stats.fm (öffentliches Profil), Last.fm (Benutzername und API-Schlüssel) und die ZIP-Datei von Spotifys „Erweitertem Streaming-Verlauf“, die im Browser gelesen wird. Auch eine JSON-Sicherung aus Listening Stats lässt sich importieren. Mit Beispieldaten kannst du dich umsehen, bevor du etwas verbindest.
- Acht Zeiträume, von Heute bis Gesamte Zeit. ListenBrainz bietet sieben, weil es dort keinen gleitenden 6-Monats-Zeitraum gibt.
- Zwölf Seiten: Start, Dein Jahr, Songs, Künstler, Alben, Genres, Hörzeiten, Verlauf, Vergleichen, Teilen, Quellen und Datenspur, dazu eine eigene Seite für jeden Künstler.
- Dein Jahr: das laufende Jahr als Geschichte in zehn Folien, am Ende der Year Trail, zwölf Monate auf einer Linie.
- Datenspur: was Spotifys Export außerdem zu jeder Wiedergabe festhält. Geräte im Lauf der Zeit, Länder und Aufenthalte außerhalb des Heimatlandes, IP-Adressen (gekürzt angezeigt), warum Wiedergaben begonnen und geendet haben, Shuffle, Offline und Private Sessions. Gespeichert werden nur Summen, im Browser.
- Vergleichen: wie nah dein Musikgeschmack dem einer Freundin oder eines Freundes ist, über einen Link mit deinen Top-Künstlern oder einen ListenBrainz-Namen. Nichts läuft über einen Server.
- Platzierungsänderungen gegenüber dem Zeitraum davor, „An diesem Tag“ und dein Hörertyp mit kurzen Sätzen auf der Startseite.
- Hörzeiten nach Stunde und Wochentag ein Kalender der letzten 26 Wochen und dieselben Wochen als Trail-Linie (Punkte vor dem gewählten Zeitraum, eine durchgezogene Linie für ihn), jeweils mit einer Tabelle der genauen Zahlen.
- Karten zum Teilen für Künstler, ein Festival-Lineup, einen Kassenbon deiner Top-Songs, der Zeile für Zeile druckt, deinen Hörstil, Songs, Alben, Genres oder Gesamtwerte in drei Formaten (1080x1920, 1080x1080, 1600x900) und drei Farbthemen, als Bild oder als 5-Sekunden-Video (MP4 oder WebM, wenn der Browser es aufnehmen kann).
- Als App installierbar, startet nach dem ersten Laden auch ohne Netz, und der gewählte Zeitraum bleibt im Link erhalten.
- Kein Konto und kein eigener Server. Verbindungen liegen im `localStorage`, importierte Wiedergaben in IndexedDB, und Anfragen gehen direkt vom Browser an die Quelle.
- Bedienbar mit Tastatur und Screenreader, dazu ein Schalter „Animationen“, der jede Bewegung abstellt.
- Ein optionaler Schalter „Ton“ (standardmäßig aus): Balken spielen einen leisen gezupften Ton, wenn du auf sie zeigst, höhere Balken klingen höher.

## Das Schwierige

Vier APIs dazu zu bringen, dasselbe Dashboard zu füllen. Jede scheitert anders. Last.fm meldet Rate-Limits als HTTP 200 mit Fehlercode 29. Früher zählten sie deshalb als Erfolg, während die Widgets für Stunde, Wochentag und Kalender rund 45 Anfragen gleichzeitig abschickten. Jetzt laufen höchstens 4 Last.fm-Anfragen zugleich, und die Widgets für Stunde und Wochentag teilen sich einen Durchlauf durch die Scrobbles ([`lastfm/client.ts`](src/shared/providers/lastfm/client.ts)). ListenBrainz antwortet mit 204, solange es die Statistik einer Person noch nicht berechnet hat, und seine Statistik für „diese Woche“ kann noch etwa einen Tag lang die Vorwoche beschreiben. Deshalb prüft [`listenbrainz-provider.ts`](src/shared/providers/listenbrainz/listenbrainz-provider.ts), wo jeder Statistik-Zeitraum beginnt. Passt er nicht zum gewählten Zeitraum, zählt es die Wiedergaben stattdessen aus den rohen Listens (bis zu 10 Seiten mit je 1.000, darüber als unvollständig markiert). Jede Quelle setzt dieselbe kleine Schnittstelle in [`types.ts`](src/shared/providers/types.ts) um, eine Methode pro Widget. Kann eine Quelle eine Frage nicht beantworten, lässt sie die Methode weg, und die Seite zeigt an dieser Stelle ein anderes Widget.

## Technik

- TypeScript und React 18, gebündelt mit esbuild ([`build.mjs`](build.mjs))
- Reines CSS mit selbst gehosteter Schrift (Figtree, OFL)
- Kein Backend: IndexedDB und `localStorage` im Browser
- Hosting: statische Dateien auf Cloudflare Workers unter soundtrail.jorven.de, dazu eine Kopie auf GitHub Pages unter [hjorven.github.io/soundtrail](https://hjorven.github.io/soundtrail/)
- Biome fürs Linting, `tsc` für die Typprüfung

## Lokal starten

Voraussetzungen: Node.js 22 und pnpm.

```bash
git clone https://github.com/hjorven/soundtrail.git
cd soundtrail
pnpm install
pnpm build:web
python3 -m http.server 8000 -d dist-web
```

Dann http://localhost:8000 öffnen. `pnpm dev:web` erzeugt einen Entwicklungs-Build ohne Minifizierung. Vor einem Pull Request die Prüfungen laufen lassen:

```bash
pnpm lint
pnpm typecheck
```

## Aufbau

```text
soundtrail/
├── src/web/             Soundtrail selbst: Einstiegspunkt, HTML-Gerüst, Browser-Oberfläche in ui/
├── src/web/shim.ts      Ersatz für das globale Spicetify-Objekt, damit der geteilte Code im Browser läuft
├── src/shared/          Datenschicht aus Listening Stats: Provider, Speicher, Import, Zeiträume
├── src/app/             Das Desktop-Dashboard von Listening Stats; die Web-Oberfläche nutzt dessen State und Query-Cache
├── src/extension/       Spicetify-Wiedergabe-Tracker aus Listening Stats, nicht Teil des Web-Builds
├── docs/                Entwicklernotizen, Brand Book, Banner
└── build.mjs            esbuild-Skript; --web schreibt die Seite nach dist-web/
```

Mehr zum Datenfluss und zu jeder Quelle steht in [docs/README.md](docs/README.md) (englisch).

## Vorbilder

Soundtrail begann als Fork von [Listening Stats](https://github.com/Xndr2/listening-stats) von [Xndr](https://github.com/Xndr2), einer Spicetify-App für den Spotify-Desktop-Client. Die Provider für stats.fm und Last.fm, der lokale Speicher, der Verlaufs-Import und der größte Teil von `src/shared/` und `src/app/` stammen von dort. Soundtrail ergänzt die Browser-Oberfläche in `src/web/`, den ListenBrainz-Provider und die Korrekturen aus dem [Changelog](CHANGELOG.md) (englisch). Keine Verbindung zu Spotify, stats.fm, Last.fm oder ListenBrainz.

## Lizenz

Veröffentlicht unter der [MIT-Lizenz](LICENSE), Copyright Xndr, übernommen von Listening Stats.

---

<p align="center"><sub>Gemacht in Berlin von <a href="https://jorven.de">Jorven</a></sub></p>
