# Architektur & Stack – cs-fairy

## Rahmenbedingungen

- Browserbasierte, plattformagnostische und leichtgewichtige Anwendung.
- Nutzung am PC und Tablet; primärer Fokus zunächst auf Firefox.
- Modular und maintainable aufgebaut.

## Stack

| Bereich | Entscheidung |
|---|---|
| Sprache | TypeScript (strict) |
| Build | Vite |
| UI | Svelte 5 |
| Styling | CSS mit Custom Properties (responsiv, touch-freundlich) |
| Canvas/Interaktion | SVG/DOM für Raster, Overlay und Pointer Events; Canvas 2D für nicht-destruktive Bildbegradigung |
| Schwere Berechnung | Aktuell Canvas-2D-Pixelabbildung im Browser; Web Worker / OffscreenCanvas als Optimierung vorgesehen |
| Bilderkennung | Komplett im Browser, hinter einer austauschbaren Schnittstelle |
| OCR Legende | Tesseract.js lazy im Web Worker, Vorverarbeitung per Canvas 2D |
| Zustand & Undo/Redo | Eigene Domänenmodule + Command-/History-Pattern |
| Lokale Persistenz | IndexedDB (Bilder als Blobs) |
| Projekt-Transfer | `.csfairy`-ZIP (manifest.json, project.json, images/, optional rectified/) mit `fflate` |
| Cloud-Sync | Supabase Free (Auth, Postgres, Storage) |
| PWA | Manifest + Service Worker |
| Tests | Vitest (Unit), Playwright mit Firefox (E2E), optionaler Waterfox-Smoke-Test |
| Qualität | TypeScript strict, Lint/Format-Tool |

## Sync & Speicherung

- **Lokalisierung:** `src/lib/i18n.svelte.ts` hält die aktive Sprache als
  Svelte-Rune (`en` als Standard, `de` optional, persistiert in
  `localStorage` unter `cs-fairy.language`). `t('deutscher Schlüssel')` liest
  die aktive Sprache reaktiv und liefert die englische Übersetzung aus der
  zentralen Tabelle bzw. den deutschen Quelltext; Domänen-Labels
  (`getProjectStepLabel`, `getFlossBrandLabel`,
  `formatFlossStrandCount`) nutzen denselben Mechanismus.
  `LanguageControl.svelte` steht in den Headern von Projektübersicht und
  Editor.
- **Local-first:** IndexedDB ist die lokale Quelle. Jede Eingabe wird sofort
  lokal gespeichert. Reines Wechseln der Prozessschritte ist davon ausgenommen:
  `EditorView` hält den aktiven Schritt als lokalen UI-Zustand
  (`cs-fairy.active-step:<projectId>` in `localStorage`) und dispatcht keine
  `setActiveStep`-Aktion; dadurch bleiben `updatedAt`/`revision`, Undo-Verlauf,
  Outbox und Supabase-Sync unberührt. Das historische Feld
  `Project.activeStep` bleibt für alte Projekte/Archive erhalten, wird in der
  Oberfläche aber nicht mehr fortgeschrieben.
- **Synchronisation:** Optionaler Hintergrund-Sync mit Supabase Cloud (Free);
  der Client `@supabase/supabase-js` wird nur bei gespeicherter Konfiguration
  dynamisch nachgeladen (eigener Chunk). Ohne Konfiguration bleibt die App rein
  lokal.
- **Auth:** Supabase Auth mit E-Mail/Passwort (Anmeldung und Registrierung);
  spätere OAuth-Provider sind über dieselbe Supabase-Client-Session
  erweiterbar. Jeder Nutzer sieht über RLS nur seine eigenen Projekte.
- **Datenaufteilung:** Projektzustand (ohne Undo-/Redo-Verlauf) in Postgres
  (`public.projects`), Bilder im privaten Storage-Bucket `project-images` plus
  Metadaten in `public.project_images`; der Undo-/Redo-Verlauf bleibt lokal in
  IndexedDB.
- **Payload-Leitlinien:** Große oder abgeleitete Daten gehören in Blob-/
  Storage-Speicher statt ins Projekt-JSON; Listenabfragen laden nur Metadaten,
  große JSONB-Payloads werden komprimiert übertragen und pro Projekt
  nachgeladen. Die verbindlichen Prüfpunkte stehen in `AGENTS.md` unter
  „Datenmengen & Sync-Performance“.
- **Konfliktbehandlung:** Einzelnutzer-Szenario mit
  Last-Write-Wins anhand `updatedAt`, Tombstones für Löschungen und lokal
  eindeutigen Namen; bei Bedarf später durch Konfliktkopien/CRDTs ersetzbar.
- **Grenzen des Free-Tarifs:** 1 GB Dateispeicher, 500 MB Datenbank,
  max. 50 MB pro Datei; Pause nach ca. 7 Tagen geringer Aktivität mit
  Wiederherstellung im Dashboard (aktuell 1 Jahr Fenster). `.csfairy` bleibt
  unabhängiges Backup. Details unter „Supabase-Cloud-Sync“.

## Supabase-Cloud-Sync (optional)

- **Schema (`supabase/schema.sql`):**
  - `public.projects`: `user_id`, `project_id`, `name`, `revision`,
    `updated_at`, `deleted_at` (Tombstone), `project_json` (JSONB); Unique
    `(user_id, project_id)`, RLS `auth.uid() = user_id`. Die frühere Spalte
    `history_json` wird per `alter table … drop column if exists` entfernt;
    der Undo-/Redo-Verlauf bleibt rein lokal.
  - `public.project_images`: `user_id`, `project_id`, `image_id`, `mime_type`,
    `size`, `sha256`, `storage_path`; Unique `(user_id, image_id)`, RLS wie
    oben.
  - Privater Bucket `project-images` mit Storage-Policies auf
    `storage.foldername(name)[1] = auth.uid()`; Ablage unter
    `<userId>/<imageId>.<ext>` sowie komprimierten, inhaltsadressierten
    Symbol-/Vorschau-Assets unter
    `<userId>/project-assets/<projectId>/<sha256>.json.gz`.
  - `schema.sql` erhöht zusätzlich `statement_timeout` der Rolle
    `authenticated` auf 60 s (Supabase-Standard 8 s) und lädt die
    PostgREST-Konfiguration neu.
- **Konfiguration (`src/lib/sync/supabase-config.ts`):** URL + Anon-Key in
  `localStorage` (`cs-fairy.supabase-sync`) oder optional per
  `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`; Validierung von URL/Key,
  Ablehnung von `sb_secret_`- und Service-Role-JWTs; `null`-Marker für
  explizites Entfernen.
- **Outbox (`syncOutbox` in `database.ts`, Version 3):** Persistente
  Datensätze `project:<id>`, `image:<imageId>`, `delete:<projectId>` mit
  `token`, `attempts`, `lastError`, Index `by-projectId`. Speichern desselben
  Projekts/Bilds wird zusammengefasst; `enqueueDelete` entfernt offene
  Projekt-/Bildarbeit und legt einen Tombstone-Auftrag an; `removeIfCurrent`/
  `markAttempt` prüfen das Token, damit während eines laufenden Syncs neu
  gespeicherte Änderungen nicht verloren gehen; `clearProject` entfernt
  Aufträge nach Remote-Löschung.
- **Repository-Decorator (`synced-project-repository.ts`):** Umschließt das
  lokale IndexedDB-Repository; Schreiboperationen (`saveEditorState`,
  `importProject`, `putImageBlob`, `deleteProject`) speichern zuerst lokal und
  reihen danach Outbox-Einträge ein. Der Sync-Manager selbst schreibt per
  Roh-Repository zurück, damit Pulls keine neuen Aufträge erzeugen.
- **Sync-Service (`supabase-sync-service.svelte.ts`):**
  - **Speichermodus:** `mode: 'local' | 'supabase'` wird in
    `localStorage` (`cs-fairy.sync-mode`) persistiert; Standard ist Supabase,
    sobald eine Konfiguration vorhanden ist, sonst lokal. `setMode('local')`
    beendet Retries/Poll-Sync (Status `local-only`), behält Session und Outbox
    und sammelt weiter lokale Änderungen; `setMode('supabase')` stößt sofort
    einen Sync an. `saveConfig` aktiviert Supabase, `clearConfig` schaltet auf
    lokal. `requestSync`/`queueChanged`/`runSync`/`syncNow` respektieren den
    Modus.
  - Reaktiver Status (`local-only`, `connecting`, `signed-out`, `syncing`,
    `synced`, `pending`, `offline`, `error`), `pendingCount`, `lastSyncAt`,
    `lastError`, `dataVersion`.
  - Lazy-Import von `@supabase/supabase-js`; Auth-Session überwacht;
    E-Mail/Passwort-Login, Registrierung, Logout.
  - Zeitlimits (15 s für Abfragen, 60 s für Projekt-/Bildtransfers),
    Retry-Backoff (2 s → 30 s), Events `online`/`visibilitychange`,
    60-s-Poll nur bei sichtbarem Tab und manuelles `syncNow`; Offline-Fehler
    setzen `offline` und lassen die App lokal weiterarbeiten. Lokale
    Änderungen (`queueChanged`) werden 1 s entprellt, sodass schnelle
    Bearbeitungsfolgen nur einen Projekt-Upsert auslösen; Änderungen während
    eines laufenden Syncs werden danach ebenfalls entprellt nachgezogen.
  - `pushProject` prüft vor dem Upload `updated_at` und `revision` der
    Remote-Zeile: Ist der Remote-Stand neuer oder exakt gleich (Zeitstempel +
    Revision, z. B. nach einem Retry eines bereits committeten Upserts), wird
    der Upsert übersprungen. Hochgeladene Asset-Refs werden pro Nutzer/Projekt
    in `localStorage` (`cs-fairy.sync-asset:<userId>:<projectId>`) gemerkt;
    ist derselbe inhaltsadressierte Asset-Blob bereits hochgeladen, entfällt
    der erneute Storage-Upsert.
  - `sync-json.ts` extrahiert eingebettete `data:image/...`-Data-URLs
    (extrahierte Symbol-Icons, Legenden-Vorschauen) rekursiv aus dem
    Projektzustand, ersetzt sie durch `__csFairyAsset:<sha256>`-Sentinels und legt
    die eindeutigen Assets gzip-komprimiert als eigenen Storage-Blob unter
    `<userId>/project-assets/<projectId>/<assetSha256>.json.gz` ab.
    `project_json` wird anschließend per gzip+Base64 zu
    `{ \"__csFairyGzip\": \"…\", \"__csFairyAssets\": \"<sha256>\" }`
    komprimiert (weiterhin JSONB); beim Lesen werden die Assets aus Storage
    geladen und die Sentinels wieder durch die Data-URLs ersetzt.
    Unkomprimierte Altzeilen bleiben lesbar; der lokale Undo-/Redo-Verlauf
    wird weder hoch- noch heruntergeladen. Das verhindert große JSONB-Payloads
    und Postgres-Statement-Timeouts (`57014`) beim Projekt-Upsert.
  - `performSync`: Outbox leeren (Delete-Tombstone, Bild-Upload in Storage +
    `project_images`-Upsert, Projekt-Upsert mit Konfliktprüfung gegen remote
    `updated_at`), Remote-Zustand paginiert laden (500er-Seiten), lokale
    Projekte/Bilder abgleichen (fehlende/neuere einreihen), Remote-Zustand
    pullen: Zuerst wird nur die leichte Projekt-Metadatenliste
    (`project_id`, `name`, `revision`, `updated_at`, `deleted_at`) geladen;
    `project_json` wird erst pro Projekt einzeln nachgeladen,
    wenn es lokal fehlt oder remote neuer ist (verhindert Statement-Timeouts
    durch große JSONB-Spalten in Listenabfragen). Tombstones löschen lokale
    Projekte (älter als Tombstone) und räumen die Outbox auf; aktivere
    Remote-Projekte gewinnen per `updatedAt`; referenzierte Symbol-Assets
    werden vor dem Speichern aus Storage geladen und rehydriert;
    Namenskollisionen werden über `makeUniqueProjectName` aufgelöst; fehlende Bilder werden heruntergeladen
    und mit dem Projekt-MIME-Typ normalisiert. Bilder, die noch nicht in den
    Projektmetadaten stehen (Race zwischen `putImageBlob` und `addImage`),
    bleiben in der Outbox (`pushImage` gibt `false` zurück) und werden beim
    nächsten Lauf hochgeladen.
  - `dataVersion` löst in `ProjectsView` ein Neuladen der Projektliste aus.
- **UI (`src/features/sync/SyncControl.svelte`):** Status-Button in
  Projektübersicht und Editor-Header; modaler Dialog mit
  Umschalter **Lokal / Supabase** (persistiert, Supabase ohne Konfiguration
  deaktiviert), Status, ausstehenden Änderungen, letztem Sync,
  Supabase-Konfiguration, E-Mail/Passwort-Anmeldung, Registrierung, Abmelden,
  „Jetzt synchronisieren“ und „Konfiguration entfernen“. URL und
  Anon-/Publishable-Key sind standardmäßig maskiert und werden nur über ein
  gemeinsames Augensymbol im Klartext angezeigt (auch die URL in der
  Statuszeile); browser-eigene Augensymbole in Passwortfeldern sind per CSS
  ausgeblendet. Fehlermeldungen und Erfolgsstatus werden direkt im Dialog
  angezeigt; bei lokalem Modus erklärt ein Hinweis, dass ausstehende
  Änderungen beim Wechsel zu Supabase übertragen werden.
- **Tests:** Unit-Tests für Outbox, Konfigurationsprüfung und Repository-
  Decorator; Playwright-E2E mit gemockter Supabase-API (Auth, PostgREST,
  Storage) für Konfiguration/Login, Offline-Warteschlange mit Backoff-Fallback,
  Pull/Push von Projekten und Bildern.
- **Grenzen:** Konflikte sind Last-Write-Wins; ein gerade geöffneter Editor
  übernimmt Remote-Änderungen am selben Projekt nicht live in den lokalen
  Speicher, sondern beim nächsten Laden. Pausierte Free-Projekte erfordern
  „Resume project“ im Dashboard; die App arbeitet bis dahin lokal weiter.

## Projekt-Export & -Import (`.csfairy`)

- **Format (`src/lib/project-transfer/project-archive.ts`):** ZIP-Container mit
  `manifest.json`, `project.json`, `images/<nummer>-<imageId>.<ext>`
  und optional `rectified/<nummer>-<imageId>.<ext>` für zwischengespeicherte
  begradigte PNGs. Der lokale Undo-/Redo-Verlauf ist nicht Teil des Archivs;
  alte Archive mit `history.json` bleiben lesbar und werden ohne Verlauf
  importiert. Das Manifest trägt `format: "cs-fairy-project"`,
  `formatVersion: 1`, `exportedAt`, `appVersion`, eine Projekthülle (`id`,
  `name`, `schemaVersion`, `revision`) sowie `entries` mit den Pfaden zu
  Projekt, Bildern und optional `rectifiedImages` (Bild-ID,
  `gridKey`, MIME-Typ, Größe, optionale SHA-256-Prüfsumme über WebCrypto).
  Bilder werden mit Kompressionsstufe 0 als Rohbytes abgelegt; JSON-Dateien
  werden normal komprimiert. Archive ohne `rectifiedImages` bleiben lesbar;
  ältere Reader ignorieren die optionalen Zusatzdateien.
- **Versionierung & Erweiterbarkeit:** `formatVersion` versioniert den
  Container, `Project.schemaVersion` den Projektzustand. Der Decoder prüft den
  Container zuerst, lehnt neuere Formatversionen ab und wendet danach die
  Projekt-Schema-Prüfung an. Optional hinzugefügte Manifest-Felder oder
  zusätzliche Einträge dürfen von älteren Readern ignoriert werden; Breaking
  Changes erhöhen `formatVersion`. Die Validierung prüft sichere relative Pfade,
  doppelte Einträge, Größenlimits (512 MiB Archiv, 1 GiB entpackt, max. 2048
  Bilder), JSON-Größen, eindeutige Bild-IDs und die Übereinstimmung von
  Manifest, Projektzustand und Bilddateien; der Import startet immer mit
  leerem lokalem Verlauf.
- **Export (`project-export.ts`):** `exportProjectToArchive` lädt die
  Bildblobs und optional die zwischengespeicherten begradigten Bilder über das
  Repository und baut das Archiv; `downloadProjectArchive` löst den Browser-Download mit
  bereinigtem Dateinamen (`<Projekt>-<Datum>.csfairy`) aus.
- **Import (`project-import.ts`):** `decodeProjectArchiveFile` liest und
  validiert die Datei. `importProjectArchive` schreibt im Modus `new`/`replace`
  die Original-IDs, im Modus `copy` eine über `createProjectCopy` erzeugte
  Kopie: neue Projekt-ID, neue Bild-IDs und umgeschriebene Referenzen in
  Rastern, Zuordnungen, Kandidaten/Verwürfen (`<imageId>:legend-…`-Präfixe);
  Zeitstempel/Revision werden neu gesetzt, der lokale Verlauf startet leer.
- **Repository (`src/lib/storage`):** `ProjectRepository.importProject` schreibt
  Projekt, leeren lokalen Verlauf und Bildblobs in einer IndexedDB-Transaktion. Ohne
  `replaceExisting` wirft es `ProjectAlreadyExistsError`; mit
  `replaceExisting` werden zuerst alle alten Bildblobs des Projekts (inkl.
  Waisen), Verlauf und Projekt gelöscht. Bild-IDs, die bereits einem anderen
  Projekt gehören, werden abgelehnt. `getHistory`/`saveEditorState` schneiden
  Verläufe auf 30 Einträge zu.
- **Undo-/Redo-Limit (`src/lib/history/project-history.ts`):**
  `MAX_HISTORY_ENTRIES = 30`; `recordHistoryEntry`, `undoProject`, `redoProject`
  und `limitHistory` halten `past` und `future` auf maximal 30 Einträge. Der
  Controller speichert den Verlauf nur lokal; Export/Import und Supabase-Sync
  enthalten keine Verlaufseinträge.
- **UI (`ProjectsView.svelte`):** Export-Button pro Projektkarte, Import-Button
  mit verstecktem Datei-Input (`.csfairy`) in der Kopfzeile. Bei
  ID-Kollision öffnet ein modales `<dialog>` den Konfliktdialog mit **Als Kopie
  importieren**, **Ersetzen** und **Abbrechen**; **Ersetzen** wechselt zu einer
  zweiten Warnstufe (**Ja, endgültig ersetzen** / **Zurück**), die auf die
  dauerhafte Löschung des lokalen Projekts samt Bildern und lokalem Verlauf
  hinweist.
- **Eindeutige Projektnamen (`src/domain/project/project-name.ts`):**
  `projectNameKey` normalisiert getrimmt und kleingeschrieben;
  `isProjectNameTaken` prüft auf Kollisionen (optional mit ausgeschlossener
  Projekt-ID) und wird beim Anlegen (`ProjectsView`) sowie Umbenennen
  (`EditorView`) genutzt. `makeUniqueProjectName` ermittelt bei kollidierenden
  Importnamen die nächste freie Kopie (`Name (2)`, `Name (3)`, …; vorhandene
  `(n)`-Suffixe werden fortgeführt statt verschachtelt). `importProjectArchive`
  passt den Namen vor dem Schreiben an; beim Ersetzen wird die eigene Projekt-ID
  von der Kollisionsprüfung ausgenommen.

## Bilderkennung

- Läuft vollständig im Browser (Web Worker), keine Serverabhängigkeit.
- Austauschbare Erkennungs-Schnittstelle; initial Ähnlichkeitsvergleich
  normierter Kästchen-Ausschnitte.
- Threshold standardmäßig 80 %, einstellbar und gespeichert.
- Symbolzuordnung (`src/lib/image/symbol-recognition.ts`): Das begradigte Bild
  wird in einheitliche Kästchen zerlegt, der Innenbereich jedes Kästchens auf
  ein 12×12-Graustufenmerkmal normiert (Mittelwertabzug, L2-Normalisierung) und
  per Kosinus-Ähnlichkeit mit den Referenzkästchen des aktiven Flosses
  verglichen. Für 3/4-Stiche extrahiert die Analyse zusätzlich vier maskierte
  Dreiecksmerkmale je Kästchen (mit Abstand zur Diagonale); eine Teilzelle
  (`GridCellRef.part`: `topLeft`/`topRight`/`bottomLeft`/`bottomRight`)
  vergleicht nur dieselbe Dreiecksposition. `gridCellKey` enthält die
  Dreiecksangabe, `gridCellRefsConflict` erlaubt nur die komplementären Hälften
  derselben Diagonale und schließt volle Kästchen sowie wechselnde Diagonalen
  aus. Jedes manuell angeklickte Kästchen bzw. Dreieck wird in
  `referenceCells` als eigene Referenz gespeichert; die Kandidaten werden über
  alle Referenzen vereinigt (höchste Ähnlichkeit je Kästchen/Teil).
  Kandidaten oberhalb der
  gespeicherten Schwelle werden ausgeschlossen, sobald sie zugeordnet oder
  verworfen wurden; das Icon eines Flosses ist ein PNG-Ausschnitt des zuerst
  zugeordneten Kästchens (bei Teilzellen auf das Dreieck geclippt). `EditorView` summiert die `cells` je Floss über alle
  `assignments` und reicht die Zuordnungszahlen an `FlossSidebar` weiter, die
  bei Werten > 0 „N Kästchen“ im Floss-Eintrag anzeigt.
  `flossIdentityKey` (`src/domain/project/model.ts`) normalisiert Stichart,
  Fadenanzahl, Marke, Nummer und Blend-Nummer; `addFloss`,
  `acceptKeyFlossCandidates` und `assignGridCells` lehnen doppelte Identitäten
  ab bzw. verwenden beim automatischen Anlegen aus einem Kästchen das
  vorhandene Garn. `FlossSidebar` zeigt bei doppelter Eingabe „Ein Garn mit
  diesen Angaben existiert bereits.“ und legt keinen Eintrag an. Neu angelegte
  Garne (manuell in `EditorView.addFloss` oder per
  `acceptKeyFlossCandidates`) werden sofort als `activeFlossId` gesetzt. Vor dem
  Entfernen eines Garns fragt `FlossSidebar` per Bestätigungsdialog nach
  (inklusive Anzahl der zugeordneten Kästchen, die mit dem Garn entfernt
  werden).
  `FlossSidebar` ist sticky (`top: 1rem`) auf `calc(100vh - 2rem)` begrenzt;
  Kopf, Extraktions-Button und Formular bleiben stehen, während `.floss-list`
  mit `overflow-y: auto`, `min-height: 0` und `overscroll-behavior: contain`
  unabhängig scrollt (auf schmalen Viewports statisch mit `max-height: 70vh`).
  Die Filter-/Sortierlogik liegt in `src/domain/project/floss-list.ts`:
  `filterAndSortFlosses` filtert nach Stichart und Anzahl Fäden, bei
  `unassignedOnly` zusätzlich auf Garne ohne zugeordnete Kästchen (anhand der
  von `EditorView` durchgereichten `assignedCellCounts`), durchsucht Stichart,
  Marke, Nummer, Blend-Nummer und den Namen des gewählten Bibliotheks-Icons
  (groß-/kleinschreibungsunabhängig, alle
  Suchbegriffe müssen passen) und sortiert stabil nach Stichart
  (Reihenfolge aus `STITCH_TYPES`), Nummer (numerisch, Blend-Nummer als
  Tie-Breaker, Einträge ohne Nummer zuletzt) oder beidem. Die Seitenleiste hält
  Suche, Filter und Sortierung als lokalen Zustand; „Zurücksetzen“ stellt den
  Standard wieder her; das Anlegeformular ist zweispaltig (`Blend-Nummer` und
  Button über die volle Breite), damit die Liste trotz Filterwerkzeugen
  ausreichend Höhe behält; Anlegen und Bearbeiten teilen sich die Feldgruppe
  `FlossFormFields.svelte`. Die Kopfzahl zeigt bei aktiven Optionen
  `sichtbar / gesamt`.
  Icon-Bearbeitung (`FlossIconEditorDialog.svelte`): Die mitgelieferte
  Vektor-Symbolbibliothek `src/lib/symbols/stitch-symbols.ts` enthält 259 nach
  Kategorien gruppierte Kreuzstich-Symbole – darunter die Ziffern 0–9
  (`Zahlen`), Großbuchstaben A–Z, fette Großbuchstaben A–Z, ein schräges
  fettes H und ein Doppel-W (`Buchstaben`)
  sowie kurze Pfeile in acht Richtungen und Pfeile mit gefülltem Dreieck in acht
  Richtungen (`Pfeile`), gefüllte/leere schräge
  Kapseln, Ringe mit schrägem Stiel, schräge Abzweige (auch gespiegelt), einen
  gefüllten Kreis mit Schräglinie, einen Ring mit schrägem Balken, Dreistrahl,
  Dreieck-Stiel-Balken-Formen und ein gefülltes Doppeldreieck
  (`Geometrie & Formen`) sowie einen Hexenhut (`Wetter & Gegenstände`)
  als Chart-Symbole – mit
  stabilen IDs (`uXXXX`/`ueXXX`),
  Legacy-Zeichen-Mapping, Namen und normalisierten SVG-Pfaden in einer
  64×64-viewBox. Die Pfade wurden aus Noto Sans Symbols 2, Noto Sans Symbols,
  Noto Sans Math sowie Noto Sans / Noto Sans Bold (SIL Open Font License 1.1, siehe
  `src/lib/symbols/OFL.txt`) erzeugt; eine einheitliche Skalierung erhält
  relative Größenunterschiede. `StitchSymbolSvg.svelte` rendert sie als Inline-
  SVG. `stitch-symbol-matching.ts` zeichnet Pfade per `Path2D` auf ein
  64er-Canvas und vergleicht die mit `icon-matching.ts` inhaltsnormierten
  Merkmale – unabhängig von Systemschriften; die 5 ähnlichsten Vorschläge
  erscheinen neben der durchsuchbaren Übersicht. Auswahl/Aufheben laufen über
  `updateFloss` (`symbolId`), das ausschließlich das Anzeigefeld
  `Floss.symbolId` setzt oder löscht; `Floss.symbolIcon` bleibt als extrahiertes
  Icon für den Legendenabgleich unverändert erhalten. Die Repository-
  Normalisierung migriert ältere `unicodeSymbol`-Werte über das Zeichen-Mapping
  zu `symbolId` und entfernt das Legacy-Feld. Sidebar und aktives Garn
  bevorzugen `symbolId` nur bei der Darstellung.
  Entwicklungs-Workflow für eigene Vektorsymbole: Die Garnseitenleiste bietet
  „Extrahierte Icons exportieren“ (`src/lib/images/extracted-icons-export.ts`)
  und lädt alle Flosses mit `symbolIcon` als JSON (`cs-fairy-extracted-icons.json`,
  inkl. `flossId`, Name, Stichart, Marke, Nummern und Data-URL; auch wenn die
  Anzeige bereits `symbolId` nutzt). Potrace-Aufruf, SVG-Pfad-/Transform-Extraktion
  und ViewBox-Transformation bündelt `scripts/symbol_trace_common.py`.
  `scripts/vectorize-symbol-icons.py` nimmt dieses JSON oder Bildordner, schätzt den Papierhintergrund aus den
  Nicht-Tinten-Pixeln, glättet per Gauß-Blur (1.6 px), filtert kleine
  Störkomponenten relativ zur größten Symbolkomponente (Papierflecken
  verschwinden, gewollte Punkte bleiben), glättet die Binärmaske zusätzlich mit
  Median- und morphologischem Schließen/Öffnen (5er-Kernel), vektorisiert mit
  `potrace` (`--turdsize 24`, `--alphamax 1.34`, `--opttolerance 1.5`), normiert die Pfade in die
  64×64-ViewBox und schreibt Kandidaten nach `.symbol-review/review.json`.
  `scripts/symbol-review-server.mjs` serviert die lokale Review-Seite
  `scripts/symbol-review.html` (Akzeptieren/Verwerfen, Name bearbeiten,
  Kategorie-Auswahl aus den vorhandenen Bibliothekskategorien per
  `/api/categories` oder Anlage einer neuen Kategorie), liefert über
  `/api/library-symbols` die Pfade/Namen der bestehenden Bibliothek und zeigt
  je Kandidat einen per Vektorähnlichkeit berechneten Namensvorschlag
  (16×16-Merkmale wie im Icon-Matching, Schwellwert 45 %, ein Klick übernimmt
  den Namen), und einen manuellen Vektor-Editor: Der Kandidat wird auf ein 384er-Canvas (64-ViewBox × 6)
  gerendert; Werkzeuge „Entfernen“ (weißer Pinsel), „Zeichnen“ (schwarzer
  Freihandpinsel) und „Linie“ (gerade schwarze Linie) mit Pinselgröße,
  Rückgängig und Original-Reset bearbeiten die Rasterdarstellung. POST
  `/api/candidates/:id/retrace` schickt das Canvas als PNG an
  `scripts/retrace-symbol-icon.py`, das mit `potrace` ohne erneute
  Bounding-Box-Normierung im 64er-Koordinatensystem neu vektorisiert; der erste
  Pfad bleibt als `originalPath` erhalten (`/restore-original` stellt ihn
  wieder her). „Akzeptierte übernehmen“ schreibt die Auswahl in
  `src/lib/symbols/custom-symbols.ts`. Deren `CUSTOM_STITCH_SYMBOLS` werden in
  `STITCH_SYMBOLS` eingemischt und stehen damit Vorschlägen, Übersicht und
  Anzeige zur Verfügung. Der Review-Ordner ist gitignored.
  Das
  Kandidatenfenster zeigt die Kandidaten als Raster aus Symbolvorschauen (bei
  Teilzellen mit geclippter Dreiecksvorschau und Dreiecksangabe); Antippen
  markiert zum Verwerfen, der allgemeine Akzeptieren-Button (beim Öffnen
  fokussiert, im Dialog auch per Eingabetaste auslösbar) löst
  Übernehmen/Verwerfen in einer einzelnen Undo-fähigen `resolveSymbolCandidates`-
  Aktion auf; **Alle verwerfen** (Papierkorb-Icon) verwirft sämtliche Kandidaten
  in derselben Aktion. Übernehmen/Verwerfen ist nur im Kandidatenfenster verfügbar.
  Der Modus **3/4-Stich** in `AssignmentViewer` blendet eine Diagonalwahl
  (`\`/`/`) ein; `GriddingCanvas` liefert zur Klickposition die lokalen
  Kästchenkoordinaten, `cellPartFromPoint` bestimmt die Hälfte und
  `handleCellClick` ordnet nur diese Teilzelle zu. Im **Entfernen**-Modus
  entfernt ein Klick gezielt die angeklickte Hälfte (`isPointInCellPart`), die
  Overlay-Ebene zeichnet Dreiecke als `<polygon>`.
  Nach einem Referenz-Klick setzt `AssignmentViewer` ein Auto-Open-Flag; ein
  Effect öffnet das Dialog-Element per `showModal()`, sobald die Auswertung
  bereit ist und `candidateList.length > 0`. Bei leerer Kandidatenliste bleibt
  das Fenster geschlossen und die Hauptansicht zeigt „Keine Kandidaten
  gefunden.“ (`candidateEvaluationReady`). Der Modus **Entfernen** nutzt die Undo-fähige Aktion
  `unassignGridCells`, die Kästchen aus `cells` und `referenceCells` entfernt
  und leere Zuordnungen ohne Verwurfs-Historie bereinigt. Derselbe Effekt ist
  per Rechtsklick möglich: `ImageViewport` meldet `onstagerightclick` nur nach
  einem Pointerup ohne Bewegung (Rechtsklick-Ziehen bleibt Panning),
  `GriddingCanvas` reicht Zelle und lokalen Punkt an `handleCellRightClick`
  weiter, und `AssignmentViewer` sucht in allen Bildzuordnungen das passende
  volle Kästchen bzw. die getroffene Dreieckshälfte (`isPointInCellPart`) und
  entfernt sie über den zugehörigen Floss. In der Ansicht werden
  alle Zuordnungen des Bildes gerendert: aktives Garn blau
  (`cell-assigned`, #0072B2), andere Garne rotviolett (`cell-assigned-other`,
  #CC79A7) und Kandidaten gestrichelt zinnoberrot (`cell-candidate`, #D55E00)
  in einer farbenblindfreundlichen Okabe-Ito-basierten Palette; die
  Farblegende im Zuordnungsschritt erklärt sie. Kandidaten sind zusätzlich
  über den gestrichelten Rand von den durchgezogen umrandeten Zuordnungen
  unterscheidbar.
- **Markieren (`MarkingStep.svelte`, `ChartOverlayViewer.svelte`,
  `GriddingCanvas.svelte`):** Der Projektzustand speichert pro
  Stickvorlagenbild volle Kästchen in `Project.markings` (`ImageMarking[]`);
  `normalizeMarkings` bereinigt alte/ungültige Einträge beim Laden (Teile
  werden auf volle Kästchen reduziert, Duplikate/leere Bilder entfernt).
  Die Undo-fähigen Aktionen `toggleMarkedCell` (einzelnes Kästchen),
  `markGridCells` (Flächenzug) und `unmarkGridCells` (Entfernen-Modus oder
  Rechtsklick) pflegen die Markierungen; `removeImage` und `setImageKind` auf
  ein Nicht-Chart-Bild bereinigen sie. Die Ansicht nutzt
  `createChartImageView` wie Raster/Zuordnung und rendert die Kästchen über
  die neue Overlay-Schicht im `GriddingCanvas`: fertig markierte Kästchen blau
  schraffiert (`cell-marked`, #0072B2), die Kästchen des über `activeFlossId`
  gewählten Garns gestrichelt zinnoberrot umrandet (`cell-marking-highlight`,
  #D55E00, auch für Dreiecks-Teile). Die Seitenleiste bleibt für die Garnauswahl sichtbar; ein
  Klick auf ein Garn hebt dessen zugeordnete Kästchen hervor; in der
  Markieren-Ansicht wählt ein erneuter Klick das aktive Garn ab
  (`FlossSidebar`-Prop `allowDeselect`, `selectedFlossId` fällt dort nicht
  auf das erste Garn zurück, sodass `activeFlossId` null sein kann).
  `ChartOverlayViewer` kennt drei Werkzeuge: `toggle` (Klick schaltet die
  Markierung um), `area` (Flächenmodus) und `erase` (Entfernen-Modus). Die
  Markierungs-Schicht ist farbenblindfreundlich und zusätzlich über Muster
  unterscheidbar: fertige Kästchen nutzen ein blaues Schraffur-`<pattern>`
  (`#0072B2`, `cell-marked`), die Kästchen des aktiven Garns eine gestrichelte
  zinnoberrote Umrandung (`#D55E00`, `cell-marking-highlight`). Für
  beide Sweep-Werkzeuge liefert `GriddingCanvas` Pointer-Sweep-Callbacks
  (`onCellSweepStart`/`Move`/`End`, Abschluss über das Fenster-Pointerup);
  `ChartOverlayViewer` interpoliert zwischen den Zellpositionen per
  Bresenham-Linie, zeigt den Zug als Vorschau (bei `erase` werden getroffene
  Kästchen sofort ausgeblendet) und übernimmt ihn beim Loslassen als eine
  `markGridCells`- bzw. `unmarkGridCells`-Aktion. Rechtsklick auf dem PC wird
  von `ImageViewport` erst nach einem Pointerup ohne Bewegung als
  `onstagerightclick` gemeldet (Rechtsklick-Ziehen bleibt Panning) und
  entfernt die Markierung des getroffenen Kästchens. Die Markierungen sind
  Teil des normalen Projektzustands und werden daher über `.csfairy` und
  Supabase-Sync mitgeführt.
- Legenden-Referenz in Zuordnung/Markieren (`LegendImagesPanel.svelte`):
  EditorView schaltet im Header beider Arbeitsstufen eine optionale
  Seitenleiste mit den Key-Bildern frei (`cs-fairy.show-legend-images` in
  `localStorage`). Das Panel nutzt `ImageViewport`/`ZoomControls` für Zoom und
  Verschieben, lädt die Key-Bilder über die Repository-Blobs und bietet bei
  mehreren Legenden eine Auswahl.
- Legendenextraktion (`src/lib/image/key-legend-recognition.ts`):
  Der vom Nutzer markierte Legendenausschnitt wird auf ganze Quellpixel
  gerundet und (außer bei sehr großen Ausschnitten > 2200 px) ohne
  Herunterskalierung verwendet, per Otsu-Schwelle binarisiert, über eine
  Projektionsvarianz leicht entzerrt (ca. ±8°), Tabellenlinien werden über
  lange dunkle Zeilen-/Spaltenläufe entfernt und die OCR läuft über dynamisch
  geladenes Tesseract.js im Web Worker. Die Vorschau nutzt
  `ImageViewport`/`ZoomControls` mit Zoom und Verschieben; die
  Rechteck-Auswahl liegt als Overlay über der Bildbühne.
- Kastenbasierte Legenden: `detectSymbolBoxes` schließt kleine Lücken in der
  Binärmaske, extrahiert horizontale/vertikale Liniensegmente, clustert sie
  und findet rechteckige Symbolkästen über passende Seitenlinien. Kandidaten
  werden nach Seitenverhältnis gefiltert und nach ähnlicher Größe gruppiert;
  gewählt wird die Gruppe mit der größten Gesamtfläche, damit Text-/Ziffern-
  schleifen die echten (größeren) Symbolkästen nicht verdrängen. Die Kästen
  werden zeilenweise von links nach rechts sortiert (Lesereihenfolge), damit
  auch rechte Spalten/Seiten korrekt erfasst werden. Für jeden Kasten wird der
  Nummernbereich bis zum nächsten Kasten derselben Zeile (bzw. begrenzt)
  ausgeschnitten, kleine Rauschkomponenten werden entfernt, die Ziffern werden
  eng zugeschnitten und auf einem Nummern-Sheet gesammelt. Zwei OCR-Durchläufe
  (PSM 6 und 11, Whitelist `0-9+`) werden je Kasten abgeglichen (führende Null
  bzw. längere Ziffernfolge werden bevorzugt). Zusätzlich liest ein
  Einzelkasten-Durchlauf (PSM 13) jeden Ausschnitt separat; eine 0->6-
  Korrektur mit höherer Konfidenz fängt die typische 6/0-Verwechslung ab.
  Das Symbol-Icon wird aus dem
  Inneren des gefundenen Kastens geclippt. Kästen ohne lesbare Nummer werden
  mit Grund (`number-area-too-small`, `number-unreadable`,
  `no-number-recognized`), Symbol-Ausschnitt und einem breiteren
  Zeilen-Ausschnitt (`previewImage`, Symbol plus Nummernfeld) in `discarded`
  zurückgegeben und im Dialog unter „Automatisch verworfen“ als Karten mit
  Detailansicht (großes Bild, Grund, Angaben) gezeigt. Manuell verworfene
  Kandidaten erscheinen ebenfalls als Karten mit vergrößerbarer Vorschau und
  Metadaten; „Entfernen“ löscht den verworfenen Kandidaten (Aktion
  `removeDismissedKeyFlossCandidates`), sodass die Zeile bei einem erneuten
  Scan nicht mehr über die verworfene ID unterdrückt wird und wieder als
  Kandidat vorgeschlagen werden kann. Für Legenden ohne
  Symbolkästen bleibt der bisherige OCR-Zeilenparser als Fallback erhalten;
  jeder Modus nutzt einen eigenen OCR-Worker, damit Parameter sich nicht
  vermischen.
- Garnabgleich (`src/domain/project/floss-matching.ts`): Abgleich über
  Marke + normalisierte Nummernmenge sowie Symbol-Icon-Ähnlichkeit
  (`src/lib/image/icon-matching.ts`). Die Icon-Merkmale werden im 64er-
  Arbeitsbild auf den dunklen Tintenbereich zugeschnitten, auf 16×16
  resampelt und mean-centered normiert, sodass Versatz, Skalierung und
  Papier-/Zellhintergrund zwischen Stickvorlagen- und Legenden-Ausschnitt
  ausgeglichen werden. Zusätzlich wird ein Hintergrundwert als Median eines
  Rings um die grobe Tinten-Bounding-Box geschätzt und vor der Merkmalsbildung
  abgezogen; Papiertextur und leichte Schatten verfälschen die Symbolform
  dadurch deutlich weniger. Treffer
  werden im Dialog getrennt als „Bereits vorhanden“ angezeigt; fehlende
  Nummern/Marke werden per Merge-Plan ergänzt, ein fehlendes/abweichendes
  Symbol-Icon nur mit bestätigter Checkbox (`includeSymbolIcon`). Projektmodell:
  `Floss.number2`, `Project.keyFlossCandidates` (inkl. `dismissed`,
  Normalisierung/Migration) und `Project.keyFlossDiscards` (automatisch
  verworfene Kästen mit Grund, Symbol-Ausschnitt und Zeilen-Vorschau,
  Migration auf `[]`);
  Undo-fähige Aktionen `setKeyFlossCandidates` (setzt optional auch die
  Discards je Key-Bild), `updateKeyFlossCandidate`, `dismissKeyFlossCandidates`,
  `removeDismissedKeyFlossCandidates` (löscht verworfene Einträge, damit sie
  beim nächsten Scan wieder vorgeschlagen werden), `acceptKeyFlossCandidates`,
  `mergeKeyFlossCandidate`.
- Garnmodell: `Floss.count` ist eine positive ganze Zahl (Standard 2, 0 ist
  ungültig); `normalizeFlossCount` setzt fehlende/ungültige Werte beim Laden
  und in der Key-Extraktion auf 2, während `updateFloss`/`updateKeyFlossCandidate`
  ungültige Werte (0, negativ, nicht ganzzahlig) folgenlos ignorieren.
  Kandidaten zeigen und bearbeiten die Anzahl Fäden vor der Übernahme; akzeptierte
  Kandidaten übernehmen sie in das neue Garn. In Übersichtszeilen (Seitenleiste,
  bestehendes Garn, verworfener Kandidat) wird die Kurzform
  `formatFlossStrandCount` verwendet („1 Faden“ / „2 Fäden“), während die
  Formularfelder weiterhin „Anzahl Fäden“ heißen. In der Oberfläche heißen die
  Einträge durchgängig „Garn/Garne“; `Floss`/`flosses` bleiben interne
  Code-Bezeichner.
- Rastervorschlag (`src/lib/image/grid-detection.ts`): Der anhand der vier
  Raster-Ecken bilinear entzerrte Raster-Ausschnitt wird in Graustufen analysiert.
  Schmale dunkle Linien werden über Ridge-Profile (Kontrast zu den
  Quernachbarn) von breiten Symbolen/Füllflächen getrennt; nach
  Quadrat-Detrending liefert eine DFT mit harmonischer Summenbildung die
  Zellanzahl, wobei Teiler gegenüber Oberwellen bevorzugt werden. Der
  Vorschlag wird nur auf ein unberührtes 10×10-Standardraster automatisch
  angewendet und bleibt manuell anpassbar.

## Rastergeometrie & Bildbegradigung

- Die Rasterdomäne (`src/domain/gridding`) modelliert Ecken, Spalten/Zeilen,
  dicke 10er-Linien mit aus der Position abgeleiteten nominalen Zellgrenzen
  (ganzzahlig gerundet; kleine systematische Drift wird auf übliche
  10er-Blockabstände gerundet, damit auch gemischte Blockgrößen wie 3 Zeilen
  gefolgt von 10 Zeilen konsistente dünne Linien und Beschriftungen erhalten),
  proportionale dünne Linien, lokale Wellen/Kurven, Kreuzungsverschiebungen,
  Randknoten/-wellen und das ältere 3×3-Warp-Mesh.
- Die Begradigung (`src/lib/image/rectify.ts`) ist nicht-destruktiv: Das
  Original-Bildblob bleibt unverändert. Für jeden Ausgabepixel wird über die
  aktuelle Rastergeometrie (inklusive Wellen/Kurven/Kreuzungen/Rand und Mesh)
  auf das Quellbild abgebildet und bilinear gesampelt. Bildblobs werden in den
  Ansichten über die gemeinsame Ressource `image-blob-resource.svelte.ts`
  geladen (Object-URL, Lade-/Fehlerzustand, Cleanup); Raster-, Overlay- und
  Zuordnungsansicht nutzen den gemeinsamen Controller
  `chart-image-view.svelte.ts` für Auswahl, Laden und Begradigungs-Cache.
  `src/lib/image/image-loading.ts` bündelt das Laden von Bild-URLs und -Blobs.
- Die begradigte Ansicht wird mit einem einheitlichen Raster dargestellt und
  in Raster, Zuordnung und Markieren weiterverwendet. Ergebnisse werden über
  `primeRectifiedImageCache`/`renderRectifiedImageCached` in einem
  speicherinternen LRU-Cache nach Bild-ID + kompletter Rastergeometrie
  vorgehalten und zusätzlich im IndexedDB-Store `rectifiedImages` (Key
  `imageId`, Felder `gridKey`, `blob`, `createdAt`) persistiert.
  `chart-image-view.svelte.ts` prüft beim Bedarf zuerst den Speicher-Cache,
  lädt dann einen passenden persistenten Eintrag (`gridKey` == aktueller
  `getRectificationKey`) und berechnet erst bei fehlendem/veraltetem Eintrag
  neu; das Ergebnis wird asynchron gespeichert. `importProject` schreibt
  mitgelieferte `rectifiedImages` in derselben Transaktion, `deleteProject`/
  `deleteImageBlob` entfernen sie; der Projekt-Export nimmt nur passende
  Einträge (aktueller `gridKey`, vollständige Ecken) mit ins `.csfairy`-Archiv
  auf. Supabase synchronisiert diese abgeleiteten Bilder bewusst nicht.
- Die Rasteransicht merkt sich lokal, ob Original- oder begradigte Ansicht
  aktiv ist; die Begradigung selbst wird im Projektstand persistiert und ist
  undo-/redo-fähig.

## Farbkodierung & Barrierefreiheit

- UI-Markierungen verwenden eine farbenblindfreundliche Okabe-Ito-basierte
  Palette und unterscheiden sich zusätzlich über Form/Randstil.
- Raster: lokale Wellenpunkte blau (`#0072B2`, beim Ziehen `#005A8E`),
  Kreuzungen/Randknoten zinnoberrot (`#D55E00`, beim Ziehen `#B34700`) mit
  weißem Ring/Punkt; die Ebenen-Schalter zeigen dieselben Farben.
- Zuordnung: aktives Garn blau (`#0072B2`), andere Garne rotviolett
  (`#CC79A7`) mit durchgezogenem Rand, Kandidaten zinnoberrot (`#D55E00`) mit
  gestricheltem Rand; die Farblegende zeigt die Symbole.
- Die verbindlichen Regeln für neue/geänderte Farben stehen in `AGENTS.md`.

## Vorgesehene Modulstruktur

- `src/domain` – reine Domänenmodelle und -logik (Projekte, Raster, Garne/`Floss`)
- `src/features` – Fachmodule (Bilder, Raster, Zuordnung, Markieren)
- `src/lib` – Infrastruktur (Persistenz, Projekt-Transfer, Sync, Bilderkennung, Geometrie/Bild)
- `src/ui` – wiederverwendbare UI-Komponenten
