# Anforderungen – cs-fairy

## Ziel

Browserbasierte Anwendung zur Digitalisierung von Papier-Stickmustern
(Kreuzstichvorlagen bzw. Stickvorlagen). Nutzung am PC und am Tablet; primärer Fokus liegt
zunächst auf Firefox.

## Grundmodell

- Nutzer können **Projekte** anlegen.
- Ein Projekt durchläuft die Schritte **Bilder → Raster → Zuordnung → Markieren**.
- Jeder Prozessschritt ist wiederholbar (Schritte können erneut ausgeführt
  bzw. wieder betreten werden). Das Wechseln zwischen den Schritten ist reine
  lokale Navigation: Es erzeugt keine Undo-Aktion, ändert weder `updatedAt`
  noch `revision`, wird nicht in die Sync-Outbox eingereiht und löst keinen
  Supabase-Sync aus; der zuletzt gewählte Schritt wird lokal unter
  `cs-fairy.active-step:<projectId>` gemerkt.
- Papiercharts können aus **mehreren Bildern** bestehen.

## Speicherung & Bearbeitung

- **Sprache:** Die Oberfläche unterstützt **Englisch** (Standard) und
  **Deutsch**. Im Header der Projektübersicht und des Editors kann jederzeit
  umgeschaltet werden; die Auswahl wird lokal unter `cs-fairy.language`
  gespeichert und beim nächsten Start wiederhergestellt.
- **Jede Eingabe wird gespeichert.**
- **Eindeutige Projektnamen:** Projektnamen werden getrimmt und
  groß-/kleinschreibungsunabhängig verglichen. Anlegen oder Umbenennen auf
  einen bereits vergebenen Namen wird mit einer Fehlermeldung abgelehnt.
  Kollidiert der Name eines importierten Projekts mit einem bestehenden Namen,
  wird er automatisch mit einem Zusatz `(2)`, `(3)` usw. versehen – abhängig
  von den bereits vorhandenen Kopien (auch bei „Als Kopie importieren“).
- **Undo und Redo:** Für jede Eingabe gibt es Undo- und Redo-Buttons.
  Der Verlauf ist auf die **letzten 30 Aktionen** je Projekt begrenzt
  (Undo- und Redo-Stapel); ältere Einträge werden verworfen bzw. beim Laden
  bestehender Projekte abgeschnitten. Der Verlauf bleibt ausschließlich lokal
  und ist nicht Teil von Export/Import oder Supabase-Sync.
- **Projekt-Export/Import:** Projekte können in der Projektübersicht als
  einzelne `.csfairy`-Datei exportiert und auf einem anderen Gerät ohne Sync
  wieder importiert werden.
  - **Format:** ZIP-Container mit `manifest.json` (`format: "cs-fairy-project"`,
    `formatVersion`, Exportzeitpunkt, App-Version, Projektübersicht,
    Eintragsverzeichnis mit Bildpfaden, MIME-Typ, Größe und optionaler
    SHA-256-Prüfsumme), `project.json` (vollständiger Projektzustand mit
    bestehendem `schemaVersion`) und `images/` (Original-Bildblobs ohne
    Base64-Umweg). Der lokale Undo-/Redo-Verlauf wird nicht exportiert; alte
    Archive mit `history.json` bleiben lesbar, der Verlauf wird dabei ignoriert.
    Neue optionale Felder/Einträge sind ohne Versionserhöhung ergänzbar;
    inkompatible Änderungen erhöhen `formatVersion`. Archive mit neuerer
    Format- oder Projektversion werden mit klarer Meldung abgelehnt.
  - **Import:** prüft Format, Version, sichere Pfade, Größenlimits,
    Prüfsummen und Bildbezüge und schreibt Projekt, leeren lokalen Verlauf und
    Bilder atomar in IndexedDB. Importierte Projekte beginnen ohne Undo-Verlauf.
  - **ID-Konflikt:** Existiert die Projekt-ID bereits, erscheint ein Dialog mit
    **Als Kopie importieren** (neue Projekt- und Bild-IDs inklusive
    umgeschriebener Referenzen; Verlauf startet leer) und **Ersetzen**.
    **Ersetzen** erfordert eine zweite ausdrückliche Bestätigung mit Hinweis,
    dass das lokale Projekt samt Bildern und lokalem Verlauf dauerhaft gelöscht
    wird.
- **Synchronisation (optional):** Projekte können über **Supabase Cloud**
  (Free-Tier) zwischen Geräten synchronisiert werden. Dazu werden im
  Sync-Dialog Supabase-URL und Anon-/Publishable-Key hinterlegt und die
  Anmeldung per E-Mail/Passwort (inkl. Registrierung) genutzt; der
  Service-Role-/Secret-Key ist nicht zulässig. URL und Key sind maskiert und
  werden nur nach Klick auf das Augensymbol gemeinsam im Klartext angezeigt.
  - **Local-first & Warteschlange:** IndexedDB bleibt die lokale Quelle; jede
    Eingabe wird sofort lokal gespeichert und zusätzlich in einer persistenten
    Outbox (`syncOutbox`) vorgemerkt. Wiederholte Speicherungen desselben
    Projekts werden zusammengefasst, Bilder einmalig vorgemerkt. Ist Supabase
    nicht erreichbar oder pausiert, arbeitet die App lokal weiter; der
    Sync-Status zeigt die ausstehenden Änderungen, Wiederholversuche laufen mit
    Backoff (zusätzlich bei Online-/Sichtbarkeitswechsel, 60-s-Poll nur bei
    sichtbarem Tab und „Jetzt synchronisieren“). Kurz aufeinanderfolgende
    lokale Änderungen werden über eine 1-s-Entprellung gebündelt, bevor
    geschrieben wird.
  - **Übertragung:** Nur der Projektzustand (ohne lokalen Undo-/Redo-Verlauf)
    wird in `public.projects` gespiegelt; eingebettete Data-URL-Assets (Symbol-Icons,
    Legenden-Vorschauen) werden vorher extrahiert und als eigener
    komprimierter, inhaltsadressierter Storage-Blob unter
    `<userId>/project-assets/<projectId>/<sha256>.json.gz` abgelegt; bereits
    erfolgreich hochgeladene Asset-Hashes werden lokal gemerkt und nicht
    erneut in Storage geschrieben. Die JSONB-Spalten selbst werden
    gzip-komprimiert/Base64 als Wrapper mit optionaler Asset-Referenz
    gespeichert (unkomprimierte Altzeilen bleiben lesbar). Ein Projekt-Upsert
    wird übersprungen, wenn der Remote-Stand bereits denselben Zeitstempel und
    dieselbe Revision trägt (kein unnötiger No-op-Schreibvorgang). Originalbilder liegen im privaten Storage-Bucket
    `project-images` unter `<userId>/<imageId>.<ext>` mit Metadaten in
    `public.project_images`. Beim Anmelden/Start/Aktualisieren werden
    Remote-Änderungen samt referenzierter Assets geladen, fehlende Bilder
    heruntergeladen und lokal fehlende oder neuere Projekte hochgeladen.
    `supabase/schema.sql` erhöht zudem das `statement_timeout` der Rolle
    `authenticated` auf 60 s (Standard 8 s) und lädt PostgREST neu; die alte
    `history_json`-Spalte wird entfernt, damit der Projekt-Upsert keine großen
    Verlaufswerte mehr umschreibt.
  - **Konflikte/Löschungen:** Last-Write-Wins anhand `updatedAt`; Tombstones
    (`deleted_at`) verbreiten Löschungen. Kollidierende Remote-Namen werden mit
    `(2)`, `(3)` usw. lokal eindeutig gemacht. Gelöschte lokale Projekte werden
    remote als Tombstone markiert.
  - **Free-Tier-Hinweis:** Supabase pausiert Free-Projekte nach ca. 7 Tagen
    geringer Aktivität (Warnmails; Daten bleiben erhalten und können im
    Dashboard innerhalb des Wiederherstellungsfensters – derzeit 1 Jahr –
    fortgesetzt werden). `.csfairy`-Exporte bleiben unabhängige Backups.
  - **Konfiguration/Geheimnisse:** URL und Anon-Key werden lokal gespeichert
    (`localStorage`) bzw. optional per `VITE_SUPABASE_URL` /
    `VITE_SUPABASE_ANON_KEY` vorbelegt; der Client wird nur bei vorhandener
    Konfiguration dynamisch nachgeladen.
  - **Speichermodus umschaltbar:** Im Sync-Dialog kann zwischen **Lokal** und
    **Supabase** gewechselt werden. Der Modus wird lokal persistiert
    (`cs-fairy.sync-mode`); bei vorhandener Konfiguration ist Supabase
    Standard, ohne Konfiguration lokal. Im lokalen Modus bleiben Zugangsdaten,
    Anmeldung und ausstehende Outbox-Einträge erhalten, es wird aber nicht
    synchronisiert; lokale Änderungen werden weiter vorgemerkt und beim
    Zurückwechseln zu Supabase automatisch übertragen. „Konfiguration
    speichern“ aktiviert den Supabase-Modus, „Konfiguration entfernen“ schaltet
    auf lokal.

## 1. Bilder

- Lokale Bilddateien auswählen und dem Projekt hinzufügen.
- Bilder werden in zwei Typen unterschieden:
  - **Stickvorlagen:** Dienen als Grundlage für Raster, Zuordnung und Markieren.
  - **Legenden:** Dienen als Referenz (z. B. die Originallegende) und zur
    Extraktion von Garnen aus der Legende. Sie werden weder markiert noch
    bearbeitet.

## 2. Raster

Das Raster besteht aus mehreren Teilschritten:

1. **Raster-Ecken wählen:** Die Ecken des Rasters auf einem Bild auswählen.
2. **Raster anlegen:** Zeilen- und Spaltenanzahl angeben. Die Bilderkennung
   liefert einen Initialvorschlag, der angepasst werden kann.
3. **Dicke Linien verschieben:** Stickvorlagen bestehen aus 10×10-Blöcken, die durch
   dicke Linien getrennt sind. Die dicken Linien des Vorschlags können
   verschoben werden.
4. **Linien wellen:** Da Bilder gewellt sein können, können die Linien
   gebogen/gewellt werden.

Begradigung: Je nach Bildqualität ist eine Begradigung des Bildes in mehreren
Schritten nötig. Nach Schritt 1, 3 und 4 wird das Bild begradigt (nicht nach
Schritt 2).

## 3. Zuordnung

- **Garn anlegen:** Ein Garn wird einem Kästchen zugeordnet,
  indem ein Symbol auf einem Kästchen angeklickt wird.
- **Garn-Angaben:**
  - Stichart: Cross (Standard), Half, 3/4 sowie weitere existierende
    Sticharten (erweiterbar).
  - Optional: Nummer und optionale zweite Nummer für Blends (z. B. 310 + 379).
  - **Anzahl Fäden:** Ganze positive Zahl, Standard **2**; **0** ist nicht erlaubt.
  - **Eindeutigkeit:** Sind Stichart, Anzahl Fäden, Marke, Nummer und
    Blend-Nummer gleich, wird kein neues Garn angelegt; die Anlage wird mit
    einem Hinweis abgelehnt.
- **Symbolerkennung:** Automatisch laufende Bilderkennung markiert ähnliche
  Symbole und zeigt sie als Kandidaten an.
  - Der Threshold ist einstellbar und liegt standardmäßig bei **80 %**.
  - Änderungen am Threshold werden gespeichert.
  - Falsche Kandidaten können entfernt werden.
  - Akzeptierte Kandidaten werden als zugehörige Kästchen markiert.
- **Manuelle Zuordnung:** Kästchen können auch manuell hinzugefügt werden.
- **3/4-Stiche (geteilte Kästchen):** Eigener Modus **3/4-Stich** mit wählbarer
  Diagonale (von oben links nach unten rechts bzw. von oben rechts nach unten
  links). Ein Klick ordnet die angeklickte Dreieckshälfte dem aktiven Garn zu;
  die komplementäre Hälfte bleibt für ein anderes Garn frei. Volle Kästchen und
  Teilzellen schließen sich gegenseitig aus, und eine andere Diagonale ersetzt
  bestehende Zuordnungen der Zelle. Die Symbolerkennung nutzt den jeweiligen
  Dreiecksausschnitt und zeigt Kandidaten mit Dreiecksangabe; **Entfernen**
  entfernt angeklickte Hälften einzeln.
- **Entfernen-Modus:** Es gibt einen Modus, um zugeordnete Kästchen per Klick
  wieder vom aktiven Garn zu entfernen. Auf dem PC entfernt ein Rechtsklick
  auf ein zugeordnetes Kästchen oder Dreieck die Zuordnung direkt (auch bei
  einem anderen Garn); Rechtsklick-Ziehen verschiebt weiterhin die Ansicht.
- **Garne aus Legende extrahieren:** In der Garn-Seitenleiste öffnet ein
  Button ein Dialogfenster für Legenden.
  - Legendenbereich in der Legende als Rechteck aufziehen (auch für abfotografierte,
    leicht schräge Legenden; automatische Schräglagenkorrektur und
    Tabellenlinien-Entfernung vor der Erkennung). Legenden-Vorschau mit Zoom
    (Buttons, Mausrad, Doppelklick) und Verschieben (Rechtsklick-Ziehen bzw.
    zwei Finger).
  - Pro Scan eine Marke; Stichart standardmäßig Cross und vor der Übernahme
    pro Kandidat editierbar. Symbolspalte links oder rechts wählbar.
  - OCR läuft lokal im Browser in einem Web Worker; die Bibliothek wird lazy
    geladen, das Erkennungsmodell beim ersten Scan.
  - Pro erkannter Zeile werden Nummer, optionale Blend-Nummer und ein
    Symbol-Ausschnitt als Kandidat vorgeschlagen. Auch abfotografierte
    Legenden mit mehreren Spalten/Kästen und eingerahmten Symbolen werden
    erkannt: Symbolkästen werden als Rechtecke gefunden, die Nummernfelder
    daneben einzeln gelesen (numerische OCR-Durchläufe mit Ziffern-Whitelist,
    inklusive Einzelkasten-Prüfung gegen 6/0-Verwechslung) und
    zusammengeführt. Die Kandidaten erscheinen zeilenweise von links nach
    rechts und dann von oben nach unten, sodass auch die rechte Spalte bzw.
    rechte Seite vollständig erfasst wird. Legenden ohne Symbolkästen nutzen
    den bisherigen Zeilenparser als Fallback.
  - Kandidaten können übernommen oder verworfen werden (verworfene bleiben bei
    erneutem Scan ausgeblendet und erscheinen als Karten mit Vorschau und
    Angaben). Verworfene Kandidaten lassen sich aus der Liste entfernen; damit
    wird die Unterdrückung aufgehoben und der Eintrag bekommt beim nächsten
    Scan wieder eine Chance als Kandidat.
  - Automatisch verworfene Einträge: Findet die kastenbasierte Erkennung einen
    Symbolkasten, kann aber keine Nummer lesen (zu schmales Nummernfeld, keine
    Ziffern im Ausschnitt oder OCR ohne Nummer), wird der Eintrag im Abschnitt
    **Automatisch verworfen** mit Zeilen-Vorschau (Symbol und Nummernfeld) und
    Grund angezeigt, statt stillschweigend zu verschwinden. Verworfene
    Kandidaten und automatisch verworfene Einträge lassen sich per Klick auf
    die Vorschau in einer Detailansicht mit großem Bild und allen Angaben
    ansehen; die Listen bleiben mit dem Projekt gespeichert und sind
    undo-/redo-fähig.
  - Abgleich mit bestehenden Garnen über Marke + Nummern und/oder Symbolbild;
    bestehende Treffer erscheinen separat. Der Symbolbild-Vergleich schneidet
    die Symbole vor dem Vergleich auf ihren Tintenbereich zu, sodass dasselbe
    Symbol aus Stickvorlage (Kästchenausschnitt) und Legende trotz
    abweichendem Rand, Maßstab oder Versatz als Treffer erkannt wird – auch
    wenn das bestehende Garn noch keine Nummer hat. Beim Zusammenführen werden
    fehlende Nummern/Marke ergänzt; ein fehlendes oder abweichendes Symbol-Icon
    wird nur nach ausdrücklicher Bestätigung übernommen bzw. ersetzt.
  - **Legenden einblenden:** In Zuordnung und Markieren kann eine
    Referenzleiste mit den Legenden neben der Arbeitsansicht ein- und
    ausgeblendet werden (mehrere Bilder auswählbar, Zoom per Buttons/Mausrad/
    Doppelklick, Verschieben per Rechtsklick-Ziehen); die Sichtbarkeit wird
    lokal gemerkt.
  - Kandidaten, Bearbeitungen, Übernahmen, Zusammenführungen und Verwürfe sind
    undo-/redo-fähig und werden lokal gespeichert.
- **Seitenleiste:** Zeigt die bisher benutzten Garne. Das Löschen eines Garns
  wird vorher bestätigt; sind dem Garn Kästchen zugeordnet, nennt der Dialog
  auch deren Anzahl und dass sie mit entfernt werden. Das Icon eines
  Garns ist das zuerst angeklickte Kästchen. Stichart, Fädenanzahl in Kurzform
  (z. B. „Cross · 2 Fäden“) und optionale Nummer sind dort auf einen Blick
  sichtbar; die Formularfelder heißen weiterhin „Anzahl Fäden“. Oberhalb der
  Liste stehen eine Suche über Stichart, Marke, Nummer, Blend-Nummer und
  Icon-Name,
  kategorische Filter nach Stichart und Anzahl Fäden, die Option
  „Nur ohne Kästchen“ für Garne ohne zugeordnete Kästchen sowie eine
  Sortierung (Standard, Stichart, Nummer, Stichart & Nummer; Nummern
  numerisch, Einträge ohne Nummer zuletzt) mit Zurücksetzen; das Anlegeformular
  ist zweispaltig kompakt. Sobald dem Garn Kästchen zugeordnet
  sind, zeigt der Eintrag zusätzlich die Anzahl der zugeordneten Kästchen
  (z. B. „3 Kästchen“); bei 0 Zuordnungen bleibt die Zeile aus.
  Neu angelegte Garne (manuell oder per Legenden-Übernahme) werden automatisch
  zum aktiven Garn. Die Seitenleiste bleibt innerhalb der Viewport-Höhe
  (sticky) und nur die Garnliste scrollt bei vielen Garnen eigenständig; das
  Rad-Scrolling am Listenende springt nicht auf die ganze Seite über.
- **Icon bearbeiten:** Über die Schaltfläche „Icon bearbeiten“ am Garneintrag
  lässt sich das angezeigte Symbol ersetzen. Ein Dialog zeigt die 5 ähnlichsten
  Symbol-Vorschläge aus einer mitgelieferten Vektor-Symbolbibliothek mit 259
  Symbolen (häufige Kreuzstich-Zeichen sowie Ziffern 0–9, Großbuchstaben A–Z
  und fette Großbuchstaben als Chart-Symbole; Abgleich mit dem extrahierten Icon, inklusive Ähnlichkeitswert) und eine durchsuchbare, nach Kategorien gruppierte
  Symbol-Übersicht. Die Symbole werden als eigene SVG-Pfade gerendert und sind
  unabhängig von installierten Systemschriften. Ein ausgewähltes Symbol wird als
  Anzeige-Icon (`symbolId`) verwendet; das extrahierte Icon bleibt intern
  unverändert in `symbolIcon` gespeichert und wird weiterhin für den Abgleich
  bei der Extraktion aus der Legende genutzt. „Extrahiertes Icon verwenden“ stellt die
  ursprüngliche Anzeige wieder her. Über „Extrahierte Icons exportieren“ lassen
  sich alle gespeicherten extrahierten Icons als JSON für den
  Entwicklungs-Workflow zur Vektorisierung und Bibliothekspflege herunterladen.
  Ältere gespeicherte Unicode-Zeichen werden beim Laden automatisch auf die
  passende Symbol-ID migriert.

## 4. Markieren

- Nach der Zuordnung kann in den Schritt Markieren gewechselt werden.
- Klick auf einen Garn-Eintrag in der Seitenleiste hebt die zugehörigen
  Kästchen hervor; ein erneuter Klick auf das aktive Garn wählt es ab, sodass
  beim Markieren auch kein Garn aktiv sein kann.
- Klick auf ein Kästchen markiert es farbig als „fertig gestitcht“; ein
  erneuter Klick hebt die Markierung wieder auf. Auf dem PC entfernt ein
  Rechtsklick auf ein Kästchen dessen Markierung (Rechtsklick-Ziehen bleibt
  weiterhin Verschieben).
- **Entfernen-Modus:** Es gibt einen Modus, um Markierungen per Klick oder
  gezogenem Strich über mehrere Kästchen zu entfernen.
- **Flächenmodus:** Es gibt einen Modus, um eine Fläche einzuzeichnen; die
  überstrichenen Kästchen werden als fertig markiert (Ziehen mit gedrückter
  Maustaste).

## Offene Punkte

- **Raster:** Behandlung abgeschnittener Randkästchen/Teilzellen.
- **Speicherung & Sync:** PWA/Offline-Unterstützung; der optionale
  geräteübergreifende Sync über Supabase Cloud ist umgesetzt, Konfliktkopien
  statt Last-Write-Wins bleiben eine mögliche spätere Verbesserung.

## Aktueller Umsetzungsstand

### Umgesetzt

- **Projekte & Speicherung:** Anlegen, Öffnen, Umbenennen, Löschen mit
  eindeutigen, getrimmten und groß-/kleinschreibungsunabhängig verglichenen
  Projektnamen (Duplikate beim Anlegen/Umbenennen werden abgelehnt); lokale
  Speicherung in IndexedDB inklusive Historie; Undo/Redo per Button und
  Tastatur (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`), begrenzt auf die letzten 30
  Aktionen. Export als `.csfairy`-Datei (versioniertes Manifest, Projektzustand,
  Originalbilder; ohne Verlauf) und Import mit Prüfungen, atomarem Schreiben
  sowie Konfliktdialog (**Als Kopie importieren** mit neu vergebenen IDs oder
  **Ersetzen** mit zweiter Sicherheitsabfrage); importierte Projekte starten
  mit leerem lokalem Verlauf. Kollidierende Importnamen erhalten automatisch
  `(2)`, `(3)` usw.
  - **Supabase-Cloud-Sync (optional):** Einstellungen/Dialog mit maskierter
    URL und maskiertem Anon-/Publishable-Key (Secret-/Service-Role-Keys werden
    abgelehnt; ein Augensymbol zeigt beides gemeinsam im Klartext),
    E-Mail/Passwort-Anmeldung und Registrierung; Statusanzeige in
    Projektübersicht und Editor; lokale IndexedDB + persistente Outbox mit
    Zusammenfassung und Backoff; Push/Pull von Projektzustand (ohne Verlauf)
    und Bildern über `public.projects`, `public.project_images` und den
    privaten Bucket `project-images`; RLS-Policies und Schema in
    `supabase/schema.sql`; Last-Write-Wins, Tombstones, eindeutige Namen;
    `.csfairy` bleibt unabhängiges Backup.
- **Bilder:** Import per Dateiauswahl oder Drag & Drop, Stickvorlagen-/Legendentyp,
  Sortieren, Entfernen, Vollbildansicht mit Zoom und Pan, Overlay,
  HEIC/HEIF-Konvertierung zu PNG, Legenden als Referenz und Extraktionsquelle.
- **Raster:**
  - Raster-Ecken setzen/verschieben/zurücksetzen, Lupe und ein-/ausblendbares
    Overlay.
  - Spalten-/Zeilenanzahl (Spalten zuerst) mit Spalten-/Zeilen-Icons und
    Tooltips; Standardwerte und 10er-Rasterlinien.
  - Automatischer Initialvorschlag für Spalten/Zeilen aus dem anhand der
    Raster-Ecken entzerrten Stickvorlagen-Ausschnitt (Linienanalyse trotz Symbolen);
    Anzeige mit Übernehmen-Button, automatische Übernahme nur bei unberührtem
    10×10-Standardraster, manuelle Anpassung jederzeit möglich.
  - Dicke 10er-Linien verschieben, hinzufügen, löschen; ganze
    Kästchen-Beschriftungen außerhalb des Rasters (über vertikalen, links von
    horizontalen Linien); dünne Linien proportional zwischen Rahmen und
    verschobenen dicken Linien verteilt, mit aus der Position abgeleiteten
    ganzzahligen Zellgrenzen pro Block (auch für gemischte Blockgrößen wie
    3 Zeilen gefolgt von 10 Zeilen; kleine systematische Drift wird auf
    10er-Schritte gerundet) und am verformten Rahmen geclippt.
  - Zwei Ebenen in farbenblindfreundlichen Okabe-Ito-Farben: blaue lokale
    Wellenpunkte auf dicken Linien und Rahmenblöcken (Doppelklick löscht)
    sowie zinnoberrote Kreuzungen und freie Randknoten; lokaler Reset.
  - Nicht-destruktive Bildbegradigung per Canvas aus Ecken/Perspektive,
    verschobenen dicken Linien, lokalen Wellen/Kurven, Kreuzungen,
    Randverschiebungen/-wellen und Warp-Mesh. Umschaltbare bearbeitbare
    Originalansicht und schreibgeschützte begradigte Ansicht; das begradigte
    PNG wird in IndexedDB (`rectifiedImages`) passend zur Rastergeometrie
    gespeichert, im Arbeitsspeicher (LRU) vorgehalten und in Raster,
    Zuordnung und Markieren ohne Neuberechnung wiederverwendet. Optional wird
    es im `.csfairy`-Archiv mit exportiert/importiert; nur geänderte
    Geometrie oder fehlender Cache löst eine neue Berechnung aus.
  - Kompatibilität mit älteren gespeicherten 3×3-Mesh-/Kurvendaten
    (Normalisierung beim Laden, gemeinsames Zurücksetzen).
- **Zuordnung:**
  - Ansicht der Stickvorlage mit begradigtem, einheitlichem Kästchenraster;
    Klick auf ein Kästchen ordnet es dem aktiven Garn zu (ohne Garn wird
    automatisch ein neues Garn angelegt); der Symbol-Ausschnitt des ersten
    Kästchens wird als Garn-Icon gespeichert. Manuelles Hinzufügen weiterer
    Kästchen zum aktiven Garn ist möglich.
  - **3/4-Stiche:** Eigener Modus **3/4-Stich** mit zwei Diagonalen; Klicks
    ordnen nur die angeklickte Dreieckshälfte zu (`GridCellRef.part`), die
    Gegenhälfte derselben Diagonale bleibt für ein anderes Garn verfügbar,
    volle Kästchen und andere Diagonalen ersetzen bestehende Zuordnungen der
    Zelle. Overlay zeichnet Dreieckspolygone, die Erkennung extrahiert separate
    12×12-Merkmale je Dreieck (mit Diagonalabstand) und vergleicht nur dieselbe
    Dreiecksposition; Kandidaten zeigen Dreiecksangabe und zugeschnittene
    Vorschau, **Entfernen** trifft die angeklickte Hälfte.
  - **Symbolerkennung & Kandidaten:** Jedes manuell angeklickte Kästchen löst
    die Symbolerkennung als eigene Referenz aus; die Kandidaten sind die
    Vereinigung der Treffer aller manuell angeklickten Referenzen.
    Symbolerkennung im Browser über normierte Zellbild-Vergleiche,
    einstellbare gespeicherte Schwelle (Standard 80 %), gestrichelte
    Kandidaten und separates Kandidatenfenster mit Symbolvorschauen,
    Koordinaten und Ähnlichkeit. Antippen markiert einen Kandidaten zum
    Verwerfen, ein allgemeiner Akzeptieren-Button (beim Öffnen fokussiert,
    auch per Eingabetaste auslösbar) übernimmt alle nicht markierten und
    verwirft die markierten; zusätzlich verwirft **Alle verwerfen** sämtliche
    Kandidaten auf einmal. Nach dem Anklicken eines
    Referenzkästchens öffnet sich das Kandidatenfenster automatisch, sobald
    Kandidaten gefunden wurden; werden keine Kandidaten gefunden, bleibt es
    geschlossen und in der Hauptansicht erscheint der Hinweis „Keine
    Kandidaten gefunden.“. Übernehmen/Verwerfen ist ausschließlich im
    Kandidatenfenster möglich; die Hauptansicht bietet nur „Kandidaten
    ansehen“ (zum erneuten Öffnen) und den Entfernen-Modus.
  - **Farben & Entfernen-Modus:** Alle zugeordneten Kästchen anderer Garne
    bleiben sichtbar (rotviolett), während das aktive Garn blau und Kandidaten
    gestrichelt zinnoberrot markiert werden (farbenblindfreundliche
    Okabe-Ito-basierte Palette); eine Farblegende erklärt die Farben. Der
    Modus **Entfernen** entfernt zugeordnete Kästchen per Klick wieder vom
    aktiven Garn (inklusive Erkennungsreferenz; verbleibende Kästchen können
    erneut als Kandidaten erscheinen). Ein Rechtsklick auf ein zugeordnetes
    Kästchen oder Dreieck entfernt die Zuordnung direkt (über den jeweiligen
    Floss, auch ohne aktiven Modus und bei anderem Garn) in einer Undo-fähigen
    Aktion.
  - **Garne & Seitenleiste:** Anlegen, Bearbeiten und Löschen (mit vorheriger
    Bestätigung, inklusive Hinweis auf mitgelöschte zugeordnete Kästchen) mit Stichart,
    Anzahl Fäden (Standard 2, nur ganze Zahlen ≥ 1, 0 nicht erlaubt), Marke
    sowie optionaler Nummer und optionaler Blend-Nummer. Einträge zeigen
    Stichart, Fädenanzahl in Kurzform (z. B. „Cross · 2 Fäden“), Marke/Nummern
    und – sofern zugeordnet – die Anzahl zugeordneter Kästchen („N Kästchen
    zugeordnet“). Oberhalb der Liste stehen eine Suche über Stichart, Marke,
    Nummer, Blend-Nummer und Icon-Name, Filter nach Stichart und Anzahl Fäden, die Option
    „Nur ohne Kästchen“ sowie eine Sortierung (Standard, Stichart, Nummer,
    Stichart & Nummer; Nummern numerisch, Einträge ohne Nummer zuletzt) mit
    Zurücksetzen; die Kopfzahl zeigt bei aktiven Optionen `sichtbar / gesamt`.
    Das Anlegeformular ist zweispaltig kompakt; die Liste scrollt bei vielen
    Garnen eigenständig innerhalb der sticky Seitenleiste. Doppelte Garne mit
    identischer Stichart, Fadenanzahl, Marke, Nummer und Blend-Nummer werden
    nicht angelegt; das Anlegeformular zeigt dann einen Hinweis. Auch beim
    automatischen Anlegen aus einem Kästchen oder bei der Legenden-Extraktion
    wird stattdessen ein vorhandenes passendes Garn verwendet bzw. kein Duplikat
    erzeugt.
  - **Icon-Bearbeitung & Vektorbibliothek:** „Icon bearbeiten“ zeigt die 5
    ähnlichsten Vorschläge aus der mitgelieferten Vektor-Symbolbibliothek (259
    Symbole, inkl. Ziffern 0–9, Großbuchstaben A–Z und fetter Großbuchstaben)
    und eine durchsuchbare,
    nach Kategorien gruppierte Übersicht; die Symbole werden als eigene
    SVG-Pfade gerendert und sind unabhängig von Systemschriften. Ein gewähltes
    Symbol wird als Anzeige-Icon (`symbolId`) verwendet, das extrahierte Icon
    bleibt in `symbolIcon` für den Legendenabgleich erhalten; „Extrahiertes
    Icon verwenden“ stellt die ursprüngliche Anzeige wieder her. „Extrahierte
    Icons exportieren“ lädt alle extrahierten Icons als JSON für den
    Entwicklungs-Workflow herunter.
  - **Begradigte Bilder:** Persistenter Cache in IndexedDB
    (`rectifiedImages`: Bild-ID, Raster-Schlüssel, PNG-Blob), Wiederverwendung
    in Raster/Zuordnung/Markieren, optionaler Export/Import als
    `rectified/…`-Einträge inkl. `entries.rectifiedImages` im `.csfairy`-Archiv
    (alte Archive bleiben lesbar, alte Reader ignorieren die Zusatzdateien).
  - **Legenden-Extraktion:** Dialog aus der Seitenleiste mit
    Legenden-Auswahl, Rechteck-Auswahl der Legende, einer Marke pro Scan,
    Standard-Stichart (editierbar pro Kandidat) und Symbolspalten-Option;
    Vorverarbeitung mit Schräglagenkorrektur und Tabellenlinien-Entfernung,
    lazy geladene Tesseract.js-OCR im Web Worker, Zeilenparser für
    Nummern/Blend-Nummern und Symbol-Ausschnitte; Kandidaten mit Bearbeiten,
    Übernehmen, Verwerfen, separatem Abgleich (Marke + Nummern und/oder
    Symbolähnlichkeit) und Zusammenführen mit bestätigter Icon-Übernahme.
    Verworfene und automatisch verworfene Einträge bleiben mit Vorschau, Grund
    und Detailansicht einsehbar; verworfene Kandidaten lassen sich für einen
    erneuten Scan wieder freigeben.
  - **Entwicklungs-Workflow Vektorsymbole:** Exportierte Icons werden per
    Python/potrace vektorisiert und in einer lokalen Review-Seite (Name,
    Kategorie, Akzeptieren/Verwerfen, Namensvorschläge per Vektorähnlichkeit)
    geprüft; ein manueller Editor erlaubt Entfernen, Zeichnen und Linien,
    erneute Vektorisierung des bearbeiteten Canvas sowie Wiederherstellen des
    Originalpfads. Akzeptierte Symbole landen in `custom-symbols.ts` und stehen
    der App als eigene Bibliothek zur Verfügung.

- **Markieren:** Pro Stickvorlagenbild werden die fertig markierten Kästchen
  in `Project.markings` gespeichert (volle Kästchen, normalisiert und
  dedupliziert). Ein Klick auf ein Kästchen schaltet die Markierung um; im
  **Flächenmodus** werden die überstrichenen Kästchen beim Ziehen mit
  interpolierter Linie als fertig markiert und in einer Undo-fähigen Aktion
  übernommen; im **Entfernen-Modus** werden Markierungen per Klick oder
  gezogenem Strich in einer Undo-fähigen Aktion entfernt, ebenso per
  Rechtsklick auf ein Kästchen (Rechtsklick-Ziehen verschiebt weiterhin die
  Ansicht). Farbenblindfreundlich und zusätzlich ohne Farbinformation
  unterscheidbar: fertige Kästchen werden blau schraffiert (`#0072B2`),
  die Kästchen des in der Seitenleiste gewählten Garns gestrichelt
  zinnoberrot umrandet (`#D55E00`); die Farblegende erklärt beides. In der Markieren-Ansicht kann
  das aktive Garn durch erneuten Klick abgewählt werden (kein Garn aktiv
  möglich), in der Zuordnung bleibt das bisherige Auswahlverhalten erhalten.
  Markierungen werden lokal
  gespeichert, sind undo-/redo-fähig und werden über `.csfairy` sowie Supabase
  mit dem Projektzustand übertragen. Beim Entfernen oder Umwandeln eines
  Stickvorlagenbilds werden die zugehörigen Markierungen bereinigt.

### Noch offen

- Ausschnitt aus der Anforderungsliste „Offene Punkte“ oben sowie die noch
  nicht implementierten Bereiche PWA/Offline und Konfliktkopien beim Sync.
  Der Offline-Transfer per `.csfairy`-Datei und der optionale
  Supabase-Cloud-Sync sind umgesetzt.
