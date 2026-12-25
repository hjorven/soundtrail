<p align="center">
  <img src="docs/banner.svg" alt="Soundtrail: Deine Hörstatistik aus stats.fm, Last.fm, ListenBrainz oder einem Spotify-Export." width="100%">
</p>

<p align="center">
  <a href="https://soundtrail.jorven.de/"><b>App öffnen</b></a> ·
  <a href="https://jorven.de">jorven.de</a> ·
  <a href="#lokal-starten">Lokal starten</a>
</p>

<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

Deine Hörstatistik aus stats.fm, Last.fm, ListenBrainz oder einem Spotify-Export, im Browser. Ohne Konto, ohne Installation.

Soundtrail ist eine Beta (v0.1.0-beta.1). Es baut auf [Listening Stats](https://github.com/Xndr2/listening-stats) von Xndr auf, mit eigener Oberfläche für den Browser und ListenBrainz als zusätzlicher Quelle. Fehler gefunden? [Lege ein Issue an](https://github.com/hjorven/soundtrail/issues/new/choose) und schreib dazu, welche Quelle und welchen Browser du benutzt hast.

<p align="center">
  <img src="docs/screenshots/home-de.webp" alt="Die Startseite von Soundtrail mit Beispieldaten: das Zeitlineal, der Top-Künstler der letzten 4 Wochen, zwei Sätze zum Zeitraum, jeder Play als Punkt nach Datum und Kacheln für Hörzeit, Plays, Künstler, Songs, aktive Tage, aktuelle Serie, stärkste Stunde, Top-Genre und Übersprungen" width="100%">
</p>

## Quellen

- **Spotify-Export:** Spotifys „Erweiterter Streamingverlauf“, im Browser gelesen, als Zip-Datei oder als deren JSON-Dateien (Safari entpackt die Zip von selbst). Zieh die Dateien oder den entpackten Ordner einfach irgendwo ins Fenster. Er enthält deinen ganzen Verlauf und ist damit die vollständigste Quelle.
- **ListenBrainz:** nur ein Benutzername, kostenlos. Verbinde Spotify einmal mit ListenBrainz, dann zeichnet es ab da jeden Play auf. Bis 10.000 Plays im Zeitraum zählt Soundtrail jeden einzeln, bis jetzt und in deiner Zeitzone. Darüber zeigt es die Statistik von ListenBrainz und sagt, von wann sie ist und ob Plays aus einem Import noch fehlen oder gelöschte noch mitzählen; deren Tage beginnen um Mitternacht UTC.
- **Spotify-Export und ListenBrainz zusammen:** Ein Schalter unter Quellen nimmt die Plays, die nur ListenBrainz hat, zu deinem Export dazu, und jeder Play zählt einmal. ListenBrainz zeichnet keine Hörzeit auf, deshalb zählt der gemeinsame Verlauf nur Plays; ausgeschaltet ist die Zeit aus deinem Export wieder da.
- **stats.fm:** ein öffentliches Profil.
- **Last.fm:** Benutzername und API-Key. Last.fm gibt API-Keys nur noch an Last.fm-Pro-Konten.
- **Beispieldaten:** erfundene Musik, um dich umzusehen, bevor du etwas verbindest. Sie stehen still, bis du die Seite neu lädst, und bleiben später einen Klick entfernt.

Soundtrails eigenes Backup (JSON) und die Tabelle (CSV) lassen sich wieder importieren, ebenso eine Sicherung aus Listening Stats. Soundtrail zeigt immer nur eine Quelle, es führt keine zusammen.

## Was du siehst

- **Acht Zeiträume,** von Heute bis Gesamte Zeit, auf jeder Seite mit Zeitraum. ListenBrainz bietet sieben, weil es dort keinen gleitenden 6-Monats-Zeitraum gibt. Mit einem Spotify-Export, Last.fm oder den Beispieldaten kannst du auch beliebige Tage wählen: Zieh über das **Zeitlineal**, eine Linie deines ganzen Verlaufs oben auf der Seite. Der gewählte Zeitraum bleibt im Link erhalten.
- **Start:** dein Top-Künstler, ein paar Sätze zum Zeitraum, die beim Aufklappen ihre Zahlen zeigen, dein Hörstil und Kacheln für Hörzeit, Plays, Künstler, Songs, aktive Tage, aktuelle Serie, stärkste Stunde, Top-Genre und Übersprungen. Mit einem Spotify-Export oder den Beispieldaten ist **jeder Play ein Punkt**, den du nach Datum, Uhrzeit oder Künstler ordnen kannst. „An diesem Tag“ zeigt bis zu drei frühere Jahre, in denen du am heutigen Datum etwas gehört hast (Spotify-Export, Last.fm und Beispieldaten; ListenBrainz schaut auf die letzten fünf Jahre), und ab und zu einen Meilenstein (Spotify-Export und Beispieldaten). Jeder dieser Tage lässt sich als Karte teilen.
- **Songs, Künstler und Alben,** sortiert nach Plays oder, wenn die Quelle sie erfasst, nach Zeit, mit Pfeilen für die Veränderung gegenüber dem Zeitraum davor. Jeder Song, jeder Künstler und jedes Album hat eine eigene Seite. Mit einem Spotify-Export oder den Beispieldaten zeigt die Künstlerseite eure Spur, vom ersten Play bis jetzt. Deine zehn Top-Künstler kreisen um dich: je näher, desto mehr hörst du sie. Bei den Songs kannst du nur die neuen oder nur die Aufsteiger zeigen (Spotify-Export, stats.fm und Beispieldaten, wenn es einen Zeitraum davor gibt).
- **Genres** lassen sich mischen: Zieh zwei zusammen, um ihren gemeinsamen Anteil zu sehen. Der Anteil eines Genres ist sein Teil aller Plays, und ein Künstler kann mehrere Genres haben. Zusammen können es deshalb mehr als 100 % sein. stats.fm ohne Plus nennt nur die Reihenfolge, dort zeigen die Kacheln den Platz. Jedes Genre hat eine eigene Seite mit Anteil, Songs und Künstlern, mit einem Spotify-Export oder den Beispieldaten auch mit einer Linie seiner Monate.
- **Hörzeiten:** der Tag als Ring aus 24 Stunden, ein Schnitt je Wochentag, ein Kalender über 26 Wochen und dieselben Wochen als Trail-Linie, jeweils mit einer Tabelle der genauen Zahlen. Unter zwei Wochen ist ein Zeitraum zu kurz für ein Muster. Ring und Wochentage messen dann die 28 Tage, die mit ihm enden, und nennen sie. Mit einem Spotify-Export oder den Beispieldaten zeigt ein Knopf den Zeitraum davor.
- **Verlauf:** deine letzten Plays, bis zu 500, als Spur. Mit einem Spotify-Export oder den Beispieldaten zeigt sie auch die Pausen dazwischen, bei den anderen Quellen, wie weit zwei Plays auseinanderliegen.
- **Dein Jahr:** das Jahr als Geschichte: Hörzeit und wie sie zum Vorjahr steht, Top-Künstler, Top fünf, wer neu war, Top-Song, Genres, deine stärkste Stunde, der Year Trail mit zwölf Monaten auf einer Linie, deine stärksten Tage und, mit einem Spotify-Export oder den Beispieldaten, dein Hörstil Monat für Monat. Tippen, wischen oder Pfeiltasten. Hat die Quelle für eine Folie nichts, fällt sie weg. Du kannst auf jedes Jahr mit Plays umschalten (Spotify-Export, Last.fm und Beispieldaten), und im Januar öffnet die Seite mit dem gerade beendeten Jahr.
- **Welt-Charts:** was die Menschen auf stats.fm am meisten hören, mit deinen eigenen Plays neben jedem Eintrag. Ein Konto dort brauchst du nicht. Gezählt werden nur dessen Nutzerinnen und Nutzer, nicht die ganze Welt.
- **Liste kopieren:** Songs, Künstler, Alben, Genres und Welt-Charts als Text, für eine Nachricht oder Notiz.
- **Vergleichen:** wie nah dein Musikgeschmack dem einer Freundin oder eines Freundes ist, über einen Link oder einen ListenBrainz-Namen, oder deinem eigenen in einem anderen Zeitraum. Verglichen wird immer nach Plays, nicht nach Hörzeit. Eine Linie je gemeinsamem Künstler zeigt beide Plätze. Sind die beiden Zeiträume verschieden, steht das dabei.
- **Datenspur:** was Spotifys Export außerdem zu jedem Play festhält. Ein Play Feld für Feld, die Monate, in denen du jedes Gerät benutzt hast, die Länder, aus denen du gehört hast, auf einer Karte, Aufenthalte außerhalb des Heimatlandes, IP-Adressen (gekürzt angezeigt), warum Plays begonnen und geendet haben, Shuffle, Offline und Private Sessions.
- **Teilen:** Karten für deine Künstler, alles auf einen Blick, ein Festival-Lineup, ein Kassenbon deiner Top-Songs, der Zeile für Zeile druckt, eine Tour durch die Monate eines Jahres (Spotify-Export, Last.fm und Beispieldaten), dein Hörstil als Figur aus deinen Zahlen, ein Tag aus einem früheren Jahr, Songs, Alben, Genres oder Zahlen. Drei Formate (1080x1920, 1080x1080, 1600x900) und drei Farbthemen, als Bild oder als 5-Sekunden-Video (MP4, wo der Browser es kodieren kann, sonst das Format, das er aufnehmen kann). Bild und Text lassen sich auch kopieren.

Diagramme liest du mit der Maus, dem Finger oder den Pfeiltasten.

<p align="center">
  <img src="docs/screenshots/datatrail-map-de.webp" alt="Datenspur, Kasten Länder mit Beispieldaten: eine Europakarte mit den Niederlanden in Mint, den anderen Ländern, aus denen gehört wurde, in Grau und einer Liste mit den Niederlanden bei 94 Prozent" width="100%">
</p>

### So werden Plays gezählt

Im Spotify-Export ist ein Play alles, was du 30 Sekunden oder länger gehört hast. stats.fm, Last.fm und ListenBrainz zählen Plays nach ihren eigenen Regeln. Kürzere Einträge werden als übersprungen gespeichert und getrennt gezählt. Ein Import mit 43.000 Einträgen kann deshalb weniger Plays zeigen als Einträge; der Bericht nach dem Import und die Seite Quellen nennen die Zahl der übersprungenen. Die Hörzeit zählt die Plays zusammen. Podcast-Folgen, Musikvideos und andere Einträge ohne Songnamen lässt der Import weg. Ein Song zählt nach Titel und Künstler, Single und Albumversion sind also ein Song. Endet ein Export mitten am Tag, zählt auch der Zeitraum davor nur bis zu diesem Punkt, damit die fehlenden Stunden nicht wie ein Rückgang aussehen. Plays aus Private Sessions zählen mit, außer du schaltest das in den Einstellungen ab.

## Einstellungen

Unter „Optionen“: Sprache (folgt dem Browser: Deutsch, Englisch, Spanisch, Französisch, Italienisch, Niederländisch, Polnisch oder Portugiesisch), 24-Stunden-Uhr, erster Tag der Woche, Animationen (schaltet auch das kurze Vibrieren am Handy ab), Ton (standardmäßig aus: Diagramme spielen einen leisen gezupften Ton, während du sie liest) und ob Private Sessions mitzählen. „Was ist neu“ nennt die neuesten Funktionen. „Was dieses Gerät verlässt“ zählt jeden Dienst auf und was er bekommt; dort sind auch die Schalter für Genres sowie für Cover und Künstlerfotos. Unter „Deine Daten“: ein Backup (JSON) oder eine Tabelle (CSV) deiner importierten Plays, das Löschen des Spotify-Exports und das Zurücksetzen von allem, was Soundtrail im Browser speichert.

Bedienbar mit Tastatur und Screenreader, und die Systemeinstellung für reduzierte Bewegung wird beachtet. Nach dem ersten Besuch startet die App auch ohne Netz.

## Datenschutz

Soundtrail hat keinen eigenen Server und kein Konto. Deine Plays, Verbindungen und Einstellungen bleiben in deinem Browser (IndexedDB und `localStorage`). Ein Spotify-Export wird im Browser gelesen und nie hochgeladen.

Der Browser spricht aber direkt mit anderen Diensten:

- **Deine Quelle:** stats.fm, Last.fm oder ListenBrainz, mit dem Benutzernamen (und bei Last.fm dem API-Key), den du eingegeben hast, und dem Zeitraum, den du ansiehst. stats.fm bekommt auch deine Zeitzone, damit Stunden und Tage zu deiner Uhr passen. Nimmst du ListenBrainz zu einem Spotify-Export dazu, wird es nach allen deinen Plays dort gefragt; sie werden in diesen Browser kopiert und gelöscht, wenn du das ausschaltest, ListenBrainz trennst oder den Export löschst.
- **Cover und Künstlerfotos** (standardmäßig an): Spotify-Export, Last.fm und ListenBrainz bringen wenige oder keine Bilder mit, deshalb schlägt Soundtrail sie für die Einträge auf dem Bildschirm nach. Dafür gehen Song-, Album- und Künstlernamen an MusicBrainz und die dort gefundenen IDs und Dateinamen an das Cover Art Archive, Wikidata und Wikimedia Commons; Spotify-Song-IDs gehen an Spotifys oEmbed-Dienst. Ist stats.fm verbunden oder die Genre-Abfrage über stats.fm an, werden Künstlerfotos zuerst dort gesucht. Heißen mehrere Künstler gleich, gehen auch bis zu fünf ihrer Albumnamen an MusicBrainz. Nie dein Konto, nie dein Verlauf als Ganzes. Die Ergebnisse bleiben im Browser, und was nicht gefunden wurde, wird frühestens nach einem Monat wieder abgefragt, außer du drückst „Nochmal suchen“. Abschalten: **Einstellungen, Was dieses Gerät verlässt, Cover und Künstlerfotos laden**. Dann stoppen laufende Abfragen und keine neue startet; schon gefundene Bilder bleiben und laden weiter von ihren Servern.
- **Genres für den Spotify-Export** (aus, außer stats.fm ist verbunden): die Namen der Künstler, die du gehört hast, gehen an die öffentliche Suche von stats.fm. Schalter: **Einstellungen, Was dieses Gerät verlässt, Genres für deinen Spotify-Export nachschlagen**.
- **Bilder:** Jedes Bild auf einer Seite lädt von dem Server, auf dem es liegt (Spotify, stats.fm, Last.fm, Cover Art Archive oder Wikimedia). Der sieht deine IP-Adresse, wie jede Website.
- **Welt-Charts:** Öffnest du die Seite, fragt der Browser stats.fm nach der gezeigten Liste (Art und Zeitraum), ohne Konto. Was du davon kennst, rechnet dein Browser selbst aus.
- **Vergleichen:** Der Link, den du teilst, enthält deine Top-50-Künstler und Top-10-Genres mit ihren Zahlen (beim Spotify-Export die Genres erst, wenn alle Künstler nachgeschlagen sind), den Zeitraum mit erstem und letztem Tag (bei stats.fm ohne Plus die Reihenfolge der Künstler statt der Zahlen), den Namen, den du eingetragen hast, und, wenn es zutrifft, den Hinweis, dass es Beispieldaten sind oder dass ListenBrainz noch nicht fertig gezählt hat. Wer den Link hat, kann das lesen. Beim Vergleich mit einem ListenBrainz-Namen fragt der Browser ListenBrainz nach dessen Statistik, bei jedem Zeitraumwechsel neu; der Name bleibt in deinem Browser gemerkt. Öffnest du einen Link, bevor du eigene Plays hast, bleibt der Name daraus gemerkt, bis du den Vergleich gesehen hast.

Ergebnisse von stats.fm, Last.fm und ListenBrainz bleiben als Kopie im Browser (höchstens 150), damit du den letzten Stand auch offline lesen kannst.

Die Datenspur speichert im Browser jeden Eintrag deines Spotify-Exports in Kurzform: wann und wie lange er lief, Titel, Gerät, Land, warum er begann und endete, und ob Shuffle, Überspringen, Offline oder Private Session dabeistand. Das gilt auch für Podcasts und Private Sessions; Titel aus Private Sessions zeigt die Seite nur auf Klick. So zählen nacheinander importierte Dateien zusammen und nichts doppelt. IP-Adressen werden gekürzt, bevor etwas gespeichert wird; statt der ganzen Adresse zeigt ein verschlüsselter Code nur, ob dieselbe wieder vorkommt. Auch die Backup-Datei (JSON) aus den Einstellungen enthält das alles, mit genauso gekürzten Adressen, und dazu, mit wem du dich zuletzt verglichen hast (Name oder Link). Heb sie also sicher auf. Löschst du in den Einstellungen den Spotify-Export, verschwinden die Plays, die Datenspur und die dafür nachgeschlagenen Genres und Cover. Mit wem du dich zuletzt verglichen hast, bleibt gemerkt, bis du „Mit jemand anderem vergleichen“ drückst oder Soundtrail zurücksetzt.

## Das Schwierige

<p align="center">
  <img src="docs/hero.webp" alt="Zeichnung: Vier Quellen schicken Punkte über Linien in eine Schallplatte, um die 24 Balken für die Stunden des Tages stehen" width="100%">
</p>

Vier APIs dazu zu bringen, dasselbe Dashboard zu füllen. Jede scheitert anders. Last.fm meldet Rate-Limits als HTTP 200 mit Fehlercode 29. Früher zählten sie deshalb als Erfolg, während die Widgets für Stunde, Wochentag und Kalender rund 45 Anfragen gleichzeitig abschickten. Jetzt laufen höchstens 4 Last.fm-Anfragen zugleich, und die Widgets für Stunde und Wochentag teilen sich einen Durchlauf durch die Scrobbles ([`lastfm/client.ts`](src/shared/providers/lastfm/client.ts)). ListenBrainz antwortet mit 204, solange es die Statistik einer Person noch nicht berechnet hat, und seine Statistik für „diese Woche“ kann noch etwa einen Tag lang die Vorwoche beschreiben. Deshalb zählt [`listenbrainz-provider.ts`](src/shared/providers/listenbrainz/listenbrainz-provider.ts) die rohen Listens selbst, bis zu 10 Seiten mit je 1.000. Erst darüber nimmt es die Statistik, und nur, wenn ihr Zeitraum am selben Tag beginnt wie der gewählte. Die Seite sagt dann, von wann sie ist. Jede Quelle setzt dieselbe kleine Schnittstelle in [`types.ts`](src/shared/providers/types.ts) um, eine Methode pro Widget. Kann eine Quelle eine Frage nicht beantworten, lässt sie die Methode weg, und die Seite zeigt an dieser Stelle ein anderes Widget.

## Technik

- TypeScript und React 18, gebündelt mit esbuild ([`build.mjs`](build.mjs))
- Reines CSS mit selbst gehosteter Schrift (Figtree, OFL)
- Kein Backend: IndexedDB und `localStorage` im Browser
- Hosting: statische Dateien auf Cloudflare Workers unter soundtrail.jorven.de, dazu eine Kopie auf GitHub Pages unter [hjorven.github.io/soundtrail](https://hjorven.github.io/soundtrail/)
- Biome fürs Linting, `tsc` für die Typprüfung

## Lokal starten

Voraussetzungen: Node.js 22 und pnpm. Die genauen Versionen stehen in `.node-version` und in `package.json` unter `packageManager`.

```bash
git clone https://github.com/hjorven/soundtrail.git
cd soundtrail
pnpm install
pnpm build:web
python3 -m http.server 8000 -d dist-web
```

Dann http://localhost:8000 öffnen. `pnpm dev:web` erzeugt einen Entwicklungs-Build ohne Minifizierung. Vor einem Pull Request die Prüfungen laufen lassen:

```bash
pnpm check
pnpm build:web
pnpm check:size
```

`pnpm check` führt Linting, Typprüfung, die Prüfung der Übersetzungen (`pnpm check:i18n`, jeder Text der Oberfläche braucht eine Zeile in jeder Sprachdatei unter `src/shared/i18n/`), die Kerntests (`pnpm test`) und den Spicetify-Build aus. `pnpm check:size` schlägt fehl, wenn ein erster Besuch zu viel laden müsste. Die CI macht dieselben Schritte.

## Aufbau

```text
soundtrail/
├── src/web/             Soundtrail selbst: Einstiegspunkt, HTML-Gerüst, Browser-Oberfläche in ui/
├── src/web/shim.ts      Ersatz für das globale Spicetify-Objekt, damit der geteilte Code im Browser läuft
├── src/shared/          Datenschicht aus Listening Stats: Provider, Speicher, Import, Zeiträume
├── src/app/             Das Desktop-Dashboard von Listening Stats; die Web-Oberfläche nutzt dessen State und Query-Cache
├── src/extension/       Spicetify-Tracker aus Listening Stats, nicht Teil des Web-Builds
├── test/                Kerntests, laufen in vier Zeitzonen, auf Englisch und Deutsch, ein kurzer Teil in jeder Sprache
├── scripts/             Prüfung der Übersetzungen, Größenprüfung, Gegenprobe der Kerntests (check-mutations.mjs) und der Generator für die Daten der Weltkarte
├── docs/                Entwicklernotizen, Brand Book, Bilder für die README
├── build.mjs            esbuild-Skript; --web schreibt die Seite nach dist-web/
└── install.sh, .ps1     Altlast aus Listening Stats: sie installieren die Spicetify-App Listening Stats, nicht Soundtrail
```

Mehr zum Datenfluss und zu jeder Quelle steht in [docs/README.md](docs/README.md) (englisch).

## Vorbilder

Soundtrail begann als Fork von [Listening Stats](https://github.com/Xndr2/listening-stats) von [Xndr](https://github.com/Xndr2), einer Spicetify-App für den Spotify-Desktop-Client. Die Provider für stats.fm und Last.fm, der lokale Speicher, der Verlaufs-Import und der größte Teil von `src/shared/` und `src/app/` stammen von dort. Soundtrail ergänzt die Browser-Oberfläche in `src/web/`, den ListenBrainz-Provider und die Korrekturen aus dem [Changelog](CHANGELOG.md) (englisch). Keine Verbindung zu Spotify, stats.fm, Last.fm oder ListenBrainz.

## Lizenz

Veröffentlicht unter der [MIT-Lizenz](LICENSE), Copyright Xndr, übernommen von Listening Stats.

---

<p align="center"><sub>Gemacht in Berlin von <a href="https://jorven.de">Jorven</a></sub></p>
