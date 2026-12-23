export type Locale = 'en' | 'de';

export const LOCALES: ReadonlyArray<{ id: Locale; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'de', label: 'Deutsch' },
];

const STORAGE_KEY = 'cs-fairy.language';
const DEFAULT_LOCALE: Locale = 'en';

// German source text is the translation key; this map holds English strings.
const EN: Record<string, string> = {
  Bilder: 'Images',
  Raster: 'Grid',
  Zuordnung: 'Assignment',
  Markieren: 'Marking',
  Sonstige: 'Other',
  Faden: 'strand',
  Fäden: 'strands',
  Extrahierte: 'Extracted',
  Icons: 'icons',
  'Extrahierte Icons exportieren': 'Export extracted icons',
  'Keine extrahierten Icons vorhanden': 'No extracted icons available',
  'Extrahierte Icons als JSON für den Vektor-Workflow exportieren':
    'Export extracted icons as JSON for the vector workflow',
  'Garne aus Legende extrahieren': 'Extract flosses from legend',
  Suche: 'Search',
  'Stichart, Nummer, Blend-Nr., Icon-Name': 'Stitch type, number, blend no., icon name',
  'Stichart filtern': 'Filter by stitch type',
  Alle: 'All',
  'Anzahl Fäden filtern': 'Filter by strand count',
  'Nur ohne Kästchen': 'Only without cells',
  'Nur Garne anzeigen, denen noch keine Kästchen zugeordnet sind':
    'Show only flosses without assigned cells',
  Sortierung: 'Sorting',
  Standard: 'Default',
  Stichart: 'Stitch type',
  Nummer: 'Number',
  'Stichart & Nummer': 'Stitch type & number',
  Zurücksetzen: 'Reset',
  'Noch kein Garn.': 'No floss yet.',
  'Keine Garne für die aktuellen Filter.': 'No flosses match the current filters.',
  'Garn auswählen': 'Select floss',
  'Garn abwählen': 'Deselect floss',
  'Garn hinzufügen': 'Add floss',
  'Anzahl Fäden': 'Strand count',
  Marke: 'Brand',
  'Nummer (optional)': 'Number (optional)',
  'Blend-Nummer (optional)': 'Blend number (optional)',
  'Stichart (Standard)': 'Stitch type (default)',
  'Ein Garn mit diesen Angaben existiert bereits.': 'A floss with these details already exists.',
  'Neues Projekt': 'New project',
  Projektname: 'Project name',
  'Projekt anlegen': 'Create project',
  Projekte: 'Projects',
  'Projekt importieren': 'Import project',
  Exportieren: 'Export',
  Öffnen: 'Open',
  'Noch keine Projekte. Lege oben dein erstes Projekt an.':
    'No projects yet. Create your first project above.',
  'Projekte werden geladen …': 'Loading projects …',
  'Projekt umbenennen': 'Rename project',
  'Projektdatei auswählen': 'Select project file',
  'Projekt bereits vorhanden': 'Project already exists',
  'Projekt wirklich ersetzen?': 'Really replace project?',
  'Ja, endgültig ersetzen': 'Yes, replace permanently',
  Zurück: 'Back',
  Ersetzen: 'Replace',
  'Als Kopie importieren': 'Import as copy',
  Löschen: 'Delete',
  Bearbeiten: 'Edit',
  Speichern: 'Save',
  Abbrechen: 'Cancel',
  Schließen: 'Close',
  Entfernen: 'Remove',
  'Zurück zu den Projekten': 'Back to projects',
  'Projekt konnte nicht geladen werden.': 'Project could not be loaded.',
  'Projekt konnte nicht angelegt werden.': 'Project could not be created.',
  'Projekt konnte nicht gelöscht werden.': 'Project could not be deleted.',
  'Projekt konnte nicht exportiert werden.': 'Project could not be exported.',
  'Projekt konnte nicht importiert werden.': 'Project could not be imported.',
  'Projekte konnten nicht geladen werden.': 'Projects could not be loaded.',
  'Der Projektname konnte nicht geprüft werden.': 'The project name could not be checked.',
  'Ein Projekt mit dem Namen „{name}“ existiert bereits.':
    'A project named “{name}” already exists.',
  'Projekt „{name}“ wirklich löschen?': 'Really delete project “{name}”?',
  'Projekt „{name}“ wurde exportiert.': 'Project “{name}” was exported.',
  'Projekt „{name}“ wurde importiert.': 'Project “{name}” was imported.',
  'Projekt „{name}“ wurde als Kopie importiert.': 'Project “{name}” was imported as a copy.',
  'Projekt wird angelegt': 'Creating project',
  'Wird importiert …': 'Importing …',
  'Wird exportiert …': 'Exporting …',
  Gespeichert: 'Saved',
  'Speichert …': 'Saving …',
  'Speichern fehlgeschlagen': 'Save failed',
  Rückgängig: 'Undo',
  Wiederholen: 'Redo',
  'Rückgängig (Strg+Z)': 'Undo (Ctrl+Z)',
  'Wiederholen (Strg+Umschalt+Z)': 'Redo (Ctrl+Shift+Z)',
  'Bilder hierher ziehen oder auswählen': 'Drag images here or choose files',
  'Dateien auswählen': 'Choose files',
  'Bilddateien auswählen': 'Choose image files',
  'Werden für Raster, Zuordnung und Markieren verwendet.': 'Used for Grid, Assignment and Marking.',
  Stickvorlage: 'Chart image',
  Legende: 'Legend',
  Legenden: 'Legends',
  'Legenden einblenden': 'Show legends',
  'Legenden ausblenden': 'Hide legends',
  'Legenden schließen': 'Close legends',
  'Keine Legenden vorhanden': 'No legends available',
  'Vorschau nicht verfügbar': 'Preview not available',
  'Vorschau lädt …': 'Loading preview …',
  Vergrößern: 'Zoom in',
  Verkleinern: 'Zoom out',
  Ansicht: 'Fit',
  'Zoom zurücksetzen und Bild wieder ganz anzeigen': 'Reset zoom and fit image',
  'Bild entfernen': 'Remove image',
  'Bild löschen': 'Delete image',
  Vollbildansicht: 'Fullscreen view',
  'Projekt wird geladen …': 'Loading project …',
  'Projekt nicht gefunden.': 'Project not found.',
  'Projekt konnte nicht geladen werden': 'Project could not be loaded',
  Umbenennen: 'Rename',
  'Wiederholen (Strg+Shift+Z)': 'Redo (Ctrl+Shift+Z)',
  Prozessschritte: 'Workflow steps',
  'Vorschläge konnten nicht berechnet werden.': 'Suggestions could not be calculated.',
  'Icon bearbeiten': 'Edit icon',
  'Icon-Bearbeitung schließen': 'Close icon editor',
  'Icon-Vorschau': 'Icon preview',
  'Extrahiertes Symbol-Icon': 'Extracted symbol icon',
  Vorschau: 'Preview',
  Symbol: 'Symbol',
  'Extrahiertes Icon': 'Extracted icon',
  'Noch kein Icon vorhanden': 'No icon yet',
  'Das extrahierte Icon bleibt intern für den Abgleich bei der Extraktion aus der Legende gespeichert und wird nur in der Anzeige ersetzt.':
    'The extracted icon stays stored internally for legend matching and is only replaced in the display.',
  'Für dieses Garn ist noch kein extrahiertes Icon gespeichert. Die Vorschläge orientieren sich daher am aktuell gewählten Symbol.':
    'No extracted icon is stored for this floss yet. Suggestions are based on the currently selected symbol.',
  'Ähnliche Symbol-Vorschläge': 'Similar symbol suggestions',
  'Abgleich mit dem extrahierten Symbol aus der mitgelieferten Vektor-Symbolbibliothek (unabhängig von Systemschriften); die ähnlichsten Symbole werden zuerst vorgeschlagen.':
    'Match against the extracted symbol from the bundled vector symbol library (independent of system fonts); the most similar symbols are suggested first.',
  'Vorschläge werden berechnet …': 'Calculating suggestions …',
  'Kein extrahiertes Icon für den Abgleich vorhanden – wähle ein Symbol aus der Übersicht.':
    'No extracted icon available for matching – choose a symbol from the overview.',
  'Keine ähnlichen Symbole gefunden.': 'No similar symbols found.',
  'Symbol-Übersicht': 'Symbol overview',
  'Häufige Symbole für Kreuzstich-Vorlagen, gruppiert nach Kategorien.':
    'Common symbols for cross-stitch charts, grouped by category.',
  'Name oder Zeichen …': 'Name or character …',
  'Keine Symbole gefunden.': 'No symbols found.',
  'Das extrahierte Symbol-Icon wieder anzeigen': 'Show extracted symbol icon again',
  'Das Symbol entfernen': 'Remove symbol',
  'Extrahiertes Icon verwenden': 'Use extracted icon',
  'Symbol entfernen': 'Remove symbol',
  Übernehmen: 'Apply',
  'z. B. 310': 'e.g. 310',
  'z. B. 379': 'e.g. 379',
  'Dabei wird auch 1 zugeordnetes Kästchen entfernt.': '1 assigned cell will also be removed.',
  'Dabei werden auch {count} zugeordnete Kästchen entfernt.':
    '{count} assigned cells will also be removed.',
  'Garn „{summary}“ wirklich löschen?': 'Really delete floss “{summary}”?',
  Garne: 'Flosses',
  '{count} Garne': '{count} flosses',
  '{visible} von {total} Garnen sichtbar': '{visible} of {total} flosses visible',
  'Garne aus einer Legende extrahieren': 'Extract flosses from a legend',
  'Garne filtern und sortieren': 'Filter and sort flosses',
  '{count} Kästchen': '{count} cells',
  'Icon von {floss} bearbeiten': 'Edit icon of {floss}',
  'Garn {floss} bearbeiten': 'Edit floss {floss}',
  'Garn {floss} entfernen': 'Remove floss {floss}',
  'Automatisch verworfen': 'Automatically discarded',
  'Erkannter Symbolkasten ohne lesbare Nummer': 'Detected symbol box without readable number',
  'Der Eintrag wird nicht als Kandidat übernommen.': 'The entry is not accepted as a candidate.',
  'Vergrößerte Vorschau des automatisch verworfenen Legendeneintrags':
    'Enlarged preview of the automatically discarded legend entry',
  Grund: 'Reason',
  'Symbol und Nummernfeld': 'Symbol and number field',
  'Nur Symbol': 'Symbol only',
  'Verworfener Kandidat': 'Dismissed candidate',
  'Ohne Nummer': 'Without number',
  'Dieser Kandidat wurde verworfen und bleibt bei erneutem Scan ausgeblendet.':
    'This candidate was dismissed and stays hidden on the next scan.',
  'Kein Platz für ein Nummernfeld neben dem Symbol':
    'No room for a number field next to the symbol',
  'Im Nummernfeld wurden keine Ziffern erkannt': 'No digits recognized in the number field',
  'OCR hat keine Nummer erkannt': 'OCR recognized no number',
  'Legendenextraktion schließen': 'Close legend extraction',
  'Legende scannen': 'Scan legend',
  'Links (Nummern rechts)': 'Left (numbers right)',
  'Rechts (Nummern links)': 'Right (numbers left)',
  'Legenden-Vorschau': 'Legend preview',
  'Legende wird geladen …': 'Loading legend …',
  'Legendenbereich in der Legende markieren': 'Mark legend region in the legend',
  'Erkannte Garne': 'Detected flosses',
  'Keine offenen Kandidaten für diese Legende.': 'No open candidates for this legend.',
  'Neue Garne': 'New flosses',
  'Alle neuen übernehmen': 'Accept all new',
  'Bereits vorhanden': 'Already present',
  'Groß ansehen': 'View larger',
  'Keine Vorschau': 'No preview',
  'Verworfene Kandidaten': 'Dismissed candidates',
  'Kein Symbol': 'No symbol',
  'Aus der Liste der verworfenen Kandidaten entfernen; bei erneutem Scan wieder berücksichtigen':
    'Remove from dismissed candidates so it is considered again on the next scan',
  'Detailansicht schließen': 'Close detail view',
  'Keine Bildvorschau vorhanden': 'No image preview available',
  optional: 'optional',
  'Nummer stimmt überein': 'Number matches',
  'Nummern passen teilweise': 'Numbers partially match',
  'Wird ergänzt:': 'Will be added:',
  'Keine fehlenden Nummern oder Marke.': 'No missing numbers or brand.',
  'Fehlende Angaben mit bestätigtem Icon in bestehendes Garn übernehmen':
    'Merge missing details with confirmed icon into existing floss',
  Zusammenführen: 'Merge',
  'Trotz Übereinstimmung als eigenes neues Garn anlegen': 'Create as own new floss despite match',
  'Als neues Garn': 'As new floss',
  Verwerfen: 'Dismiss',
  'Legendendatei wurde nicht gefunden.': 'Legend file was not found.',
  'Legende konnte nicht geladen werden.': 'Legend could not be loaded.',
  Bild: 'image',
  'Kein Bild': 'No image',
  'Legende als Referenz': 'Legend as reference',
  'Mit Mausrad, Doppelklick oder Zoom-Buttons vergrößern; mit Rechtsklick-Ziehen verschieben.':
    'Zoom with mouse wheel, double-click or buttons; pan by right-click dragging.',
  'Kreuzstichvorlagen digitalisieren': 'Digitize cross-stitch charts',
  'Zuletzt bearbeitet': 'Last edited',
  'Projekt als .csfairy-Datei exportieren': 'Export project as .csfairy file',
  'Exportiert …': 'Exporting …',
  'Projekt {name} löschen': 'Delete project {name}',
  'Das vorhandene Projekt „{name}“ wird dauerhaft mit allen Bildern und dem Undo-/Redo-Verlauf gelöscht und durch die importierte Datei ersetzt.':
    'The existing project “{name}” will be permanently deleted together with all images and the undo/redo history, and replaced by the imported file.',
  'Bist du dir wirklich sicher? Dies kann nicht rückgängig gemacht werden.':
    'Are you sure? This cannot be undone.',
  'Wird ersetzt …': 'Replacing …',
  'Das Projekt „{name}“ ist bereits auf diesem Gerät vorhanden. Du kannst es ersetzen oder als Kopie importieren.':
    'The project “{name}” already exists on this device. You can replace it or import it as a copy.',
  Lokal: 'Local',
  'Nur lokal': 'Local only',
  'Prüfe Anmeldung …': 'Checking sign-in …',
  'Supabase: abgemeldet': 'Supabase: signed out',
  'Läuft …': 'Running …',
  'Offline · {count} ausstehend': 'Offline · {count} pending',
  Offline: 'Offline',
  'Sync-Fehler': 'Sync error',
  '{count} ausstehend': '{count} pending',
  Aktuell: 'Up to date',
  'noch nie': 'never',
  'Lokaler Modus aktiv – Änderungen werden nur lokal gespeichert.':
    'Local mode active – changes are stored locally only.',
  'Supabase-Sync aktiviert.': 'Supabase sync enabled.',
  'Modus konnte nicht gewechselt werden.': 'Could not switch mode.',
  'Supabase-Konfiguration gespeichert.': 'Supabase configuration saved.',
  'Konfiguration konnte nicht gespeichert werden.': 'Configuration could not be saved.',
  'Supabase-Konfiguration wirklich entfernen? Die lokalen Projekte bleiben erhalten.':
    'Really remove the Supabase configuration? Local projects are kept.',
  'Supabase-Konfiguration entfernt. Es wird wieder nur lokal gespeichert.':
    'Supabase configuration removed. Changes are stored locally only again.',
  'Konfiguration konnte nicht entfernt werden.': 'Configuration could not be removed.',
  'Angemeldet und synchronisiert.': 'Signed in and synchronized.',
  'Anmeldung fehlgeschlagen.': 'Sign-in failed.',
  'Registrierung fehlgeschlagen.': 'Sign-up failed.',
  'Abgemeldet. Es wird bis zur nächsten Anmeldung nur lokal gespeichert.':
    'Signed out. Changes are stored locally only until the next sign-in.',
  'Abmeldung fehlgeschlagen.': 'Sign-out failed.',
  'Synchronisierung abgeschlossen.': 'Synchronization complete.',
  'Synchronisierung fehlgeschlagen.': 'Synchronization failed.',
  'Synchronisation: {status}': 'Synchronization: {status}',
  'Supabase-Synchronisation und Einstellungen': 'Supabase synchronization and settings',
  'Supabase-Synchronisation': 'Supabase synchronization',
  'Optionaler Cloud-Sync zwischen Geräten. Ohne Konfiguration bleiben alle Projekte lokal.':
    'Optional cloud sync between devices. Without configuration all projects stay local.',
  'Synchronisations-Einstellungen schließen': 'Close synchronization settings',
  'Letzter Sync-Fehler': 'Last sync error',
  Status: 'Status',
  Speichermodus: 'Storage mode',
  'Mit Supabase synchronisieren': 'Synchronize with Supabase',
  'Zuerst Supabase-Konfiguration speichern': 'Save Supabase configuration first',
  Projekt: 'Project',
  'Angemeldet als': 'Signed in as',
  'Ausstehende Änderungen': 'Pending changes',
  'Letzter Sync': 'Last sync',
  'Im lokalen Modus werden Änderungen nur lokal gespeichert und vorgemerkt. Beim Wechsel zu Supabase werden sie übertragen.':
    'In local mode changes are stored and queued locally. They are transferred when switching to Supabase.',
  'Ausstehende Änderungen werden automatisch nachgeholt, sobald Supabase erreichbar ist.':
    'Pending changes are retried automatically once Supabase is reachable.',
  'Jetzt synchronisieren': 'Sync now',
  Abmelden: 'Sign out',
  'Konfiguration entfernen': 'Remove configuration',
  'Supabase-Projekt': 'Supabase project',
  'URL und Key verbergen': 'Hide URL and key',
  'URL und Key anzeigen': 'Show URL and key',
  'Supabase-URL': 'Supabase URL',
  'Anon-/Publishable-Key': 'Anon/publishable key',
  'Konfiguration speichern': 'Save configuration',
  Anmeldung: 'Sign in',
  'Du bist als': 'You are signed in as',
  'angemeldet.': '.',
  'E-Mail': 'Email',
  Passwort: 'Password',
  Anmelden: 'Sign in',
  Registrieren: 'Sign up',
  'Neu hier? Registriere dich mit E-Mail und Passwort. Je nach Supabase-Einstellung musst du die E-Mail-Adresse zuerst bestätigen.':
    'New here? Sign up with email and password. Depending on your Supabase settings you may need to confirm your email address first.',
  'Vollbildansicht: {title}': 'Fullscreen view: {title}',
  'Doppelklick zum Zoomen · Rechtsklick-Ziehen oder zwei Finger zum Verschieben':
    'Double-click to zoom · right-click drag or two fingers to pan',
  'Overlay ist ausgeblendet.': 'Overlay is hidden.',
  'Wellenmodus · Kreuzungen: orange Knoten ziehen (Esc beendet).':
    'Wave mode · intersections: drag orange nodes (Esc exits).',
  'Wellenmodus · dicke Linie oder Rahmen anklicken, um einen blauen Punkt zu setzen; Punkte ziehen (Doppelklick löscht, Esc beendet).':
    'Wave mode · click a thick line or border to add a blue point; drag points (double-click deletes, Esc exits).',
  'Dicke Linie zum Löschen anklicken (Esc bricht ab).':
    'Click a thick line to delete it (Esc cancels).',
  '{axis} dicke Linie: Position im Bild anklicken (Esc bricht ab).':
    '{axis} thick line: click a position in the image (Esc cancels).',
  Vertikale: 'Vertical',
  Horizontale: 'Horizontal',
  'Raster: {columns} Spalten × {rows} Zeilen.': 'Grid: {columns} columns × {rows} rows.',
  'Für dieses Bild ist noch kein vollständiges Grid vorhanden.':
    'No complete grid exists for this image yet.',
  'Ecke {index} von 4: {corner} im Bild anklicken.':
    'Corner {index} of 4: click {corner} in the image.',
  'Alle 4 Ecken gesetzt – Ecken und dicke Linien können verschoben werden.':
    'All 4 corners set – corners and thick lines can be moved.',
  'Alle 4 Ecken gesetzt – Marker können verschoben werden.':
    'All 4 corners set – markers can be moved.',
  'Ecke {index} ({corner}) verschieben': 'Move corner {index} ({corner})',
  'Ecke {index} verschieben': 'Move corner {index}',
  'Horizontale dicke Linie hinzufügen': 'Add horizontal thick line',
  Horizontal: 'Horizontal',
  'Vertikale dicke Linie hinzufügen': 'Add vertical thick line',
  Vertikal: 'Vertical',
  'Dicke Linie löschen': 'Delete thick line',
  'Linien wellen': 'Wave lines',
  Wellenmodus: 'Wave mode',
  'Wellen zurücksetzen': 'Reset waves',
  'Overlay ausblenden': 'Hide overlay',
  'Overlay einblenden': 'Show overlay',
  Ausblenden: 'Hide',
  Einblenden: 'Show',
  'Ebenen der Linienbearbeitung': 'Line editing layers',
  'Ebenen:': 'Layers:',
  'Nur {label} anzeigen': 'Show only {label}',
  Wellen: 'Waves',
  Kreuzungen: 'Intersections',
  '1 Bild importiert.': '1 image imported.',
  '{count} Bilder importiert.': '{count} images imported.',
  '{name} konnte nicht importiert werden.': '{name} could not be imported.',
  'Bilder konnten nicht importiert werden.': 'Images could not be imported.',
  'Bilder importieren': 'Import images',
  'Stickvorlagen dienen als Grundlage für Raster, Zuordnung und Markieren. Legenden dienen als Referenz und zur Extraktion der Garne.':
    'Chart images are used for Grid, Assignment and Marking. Legends are references and used to extract flosses.',
  'Bilder per Drag and Drop importieren': 'Import images by drag and drop',
  Bildtyp: 'Image type',
  'Noch keine Bilder importiert.': 'No images imported yet.',
  Stickvorlagen: 'Chart images',
  'Keine Stickvorlagen vorhanden.': 'No chart images yet.',
  'Als Referenz und für die Legenden-Extraktion – werden weder markiert noch bearbeitet.':
    'Used as reference and for legend extraction – neither marked nor edited.',
  'Keine Legenden vorhanden.': 'No legends available.',
  'Symbole konnten nicht analysiert werden.': 'Symbols could not be analyzed.',
  'Für die Zuordnung wird zuerst eine Stickvorlage benötigt.':
    'A chart image is required for assignment first.',
  Erkennungsschwelle: 'Detection threshold',
  'Aktives Garn:': 'Active floss:',
  'Noch kein Garn ausgewählt – Klick auf ein Dreieck legt ein neues Garn an.':
    'No floss selected – click a triangle to create a new floss.',
  'Noch kein Garn ausgewählt – Klick auf ein Kästchen legt ein neues Garn an.':
    'No floss selected – click a cell to create a new floss.',
  'Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen. Rechtsklick entfernt eine Zuordnung.':
    'Click assigned cells or triangles in the image to remove them from the active floss. Right-click removes an assignment.',
  'Dreieck im Kästchen anklicken, um es dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.':
    'Click a triangle in a cell to assign it to the active floss. Right-click removes an assignment.',
  'Kästchen anklicken, um es dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.':
    'Click a cell to assign it to the active floss. Right-click removes an assignment.',
  '{count} Kandidaten': '{count} candidates',
  'Kandidaten ansehen': 'Review candidates',
  'Keine Kandidaten gefunden.': 'No candidates found.',
  'Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen':
    'Click assigned cells or triangles in the image to remove them from the active floss',
  Zuordnungsmodus: 'Assignment mode',
  '3/4-Stiche als geteilte Dreiecke zuordnen': 'Assign 3/4 stitches as split triangles',
  '3/4-Stich': '3/4 stitch',
  'Diagonale wählen': 'Choose diagonal',
  'Diagonale von oben links nach unten rechts': 'Diagonal from top-left to bottom-right',
  'Diagonale von oben rechts nach unten links': 'Diagonal from top-right to bottom-left',
  Farblegende: 'Color legend',
  'Aktives Garn': 'Active floss',
  'Andere Garne': 'Other flosses',
  Kandidaten: 'Candidates',
  'Bild wird geladen …': 'Loading image …',
  'Bild wird begradigt …': 'Straightening image …',
  'Symbole werden analysiert …': 'Analyzing symbols …',
  'Für die Zuordnung wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.':
    'A complete grid is required in the “Grid” step first for assignment.',
  'Kandidaten ({count})': 'Candidates ({count})',
  'Kandidatenfenster schließen': 'Close candidate window',
  'Kandidaten antippen, um sie zum Verwerfen zu markieren. Eingabetaste akzeptiert die Auswahl.':
    'Tap candidates to mark them for dismissal. Enter accepts the selection.',
  'Keine Kandidaten mehr vorhanden.': 'No candidates left.',
  'Kandidat Zeile {row}, Spalte {column}{part}{marked}':
    'Candidate row {row}, column {column}{part}{marked}',
  Dreieck: 'triangle',
  'zum Verwerfen markiert': 'marked for dismissal',
  'Zum Verwerfen markiert – erneut anklicken zum Aufheben':
    'Marked for dismissal – click again to undo',
  'Zum Verwerfen markieren': 'Mark for dismissal',
  'Zeile {row}': 'Row {row}',
  'Spalte {column}': 'Column {column}',
  'Dreieck {part}': 'Triangle {part}',
  '{count} zum Verwerfen markiert': '{count} marked for dismissal',
  'Alle Kandidaten verwerfen': 'Dismiss all candidates',
  'Alle verwerfen': 'Dismiss all',
  'Akzeptieren (Eingabetaste)': 'Accept (Enter)',
  Akzeptieren: 'Accept',
  'Für das Markieren wird zuerst eine Stickvorlage benötigt.':
    'A chart image is required for marking first.',
  'Flächenmodus: mit gedrückter Maustaste über Kästchen ziehen, um sie als fertig zu markieren':
    'Area mode: drag across cells with the mouse button held to mark them finished',
  Flächenmodus: 'Area mode',
  'Markierungen entfernen: Kästchen anklicken oder mit gedrückter Maustaste überstreichen; Rechtsklick entfernt eine Markierung':
    'Remove marks: click cells or drag across them; right-click removes a mark',
  '{marked} von {total} Kästchen markiert': '{marked} of {total} cells marked',
  'Mit gedrückter Maustaste über die Kästchen ziehen, um sie als fertig zu markieren.':
    'Drag across cells with the mouse button held to mark them finished.',
  'Kästchen anklicken oder mit gedrückter Maustaste überstreichen, um Markierungen zu entfernen. Rechtsklick entfernt eine Markierung.':
    'Click cells or drag across them to remove marks. Right-click removes a mark.',
  'Kästchen anklicken, um sie als fertig zu markieren oder die Markierung aufzuheben. Rechtsklick entfernt eine Markierung.':
    'Click cells to mark them finished or toggle the mark. Right-click removes a mark.',
  'fertig markiert': 'finished',
  'Kästchen des aktiven Garns (Garn erneut anklicken zum Abwählen)':
    'Cells of the active floss (click floss again to deselect)',
  'Kein Garn aktiv – Garn in der Seitenleiste anklicken zum Hervorheben':
    'No active floss – click a floss in the sidebar to highlight',
  'Für das Markieren wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.':
    'A complete grid is required in the “Grid” step first for marking.',
  'Vier Raster-Ecken im Uhrzeigersinn ab oben links setzen und Zeilen sowie Spalten festlegen. Dicke Linien lassen sich im Raster verschieben und bei Bedarf hinzufügen.':
    'Place four grid corners clockwise starting top-left and set rows and columns. Thick lines can be moved or added as needed.',
  'Für das Raster wird zuerst eine Stickvorlage benötigt.':
    'A chart image is required for the grid first.',
  'Zu den Bildern': 'Go to Images',
  'Spalten: Anzahl der senkrechten Reihen': 'Columns: number of vertical lines',
  Spalten: 'Columns',
  'Zeilen: Anzahl der waagerechten Reihen': 'Rows: number of horizontal lines',
  Zeilen: 'Rows',
  'Begradigung deaktivieren (Originalbild bleibt erhalten)':
    'Disable straightening (original image is preserved)',
  'Bild anhand des Rasters nicht-destruktiv begradigen':
    'Straighten image non-destructively using the grid',
  Begradigt: 'Straightened',
  Begradigen: 'Straighten',
  'Zur bearbeitbaren Originalansicht wechseln (Begradigung bleibt erhalten)':
    'Switch to editable original view (straightening is preserved)',
  'Bereits berechnete begradigte Ansicht anzeigen': 'Show previously computed straightened view',
  Originalansicht: 'Original view',
  'Begradigte Ansicht': 'Straightened view',
  'Ecken zurücksetzen': 'Reset corners',
  'Raster wird per Bilderkennung geprüft …': 'Checking grid with image detection …',
  'Vorschlag der Bilderkennung: {columns} Spalten × {rows} Zeilen':
    'Image detection suggestion: {columns} columns × {rows} rows',
  'Vorschlag übernehmen': 'Apply suggestion',
  übernommen: 'applied',
  'Kein Rastervorschlag erkannt – Spalten und Zeilen manuell einstellen.':
    'No grid suggestion found – set columns and rows manually.',
  '{name} im Vollbild ansehen': 'View {name} fullscreen',
  Vollbild: 'Fullscreen',
  '{name} nach oben verschieben': 'Move {name} up',
  'Nach oben': 'Move up',
  '{name} nach unten verschieben': 'Move {name} down',
  'Nach unten': 'Move down',
  '{name} entfernen': 'Remove {name}',
  'Bitte eine Supabase-URL angeben.': 'Please enter a Supabase URL.',
  'Die Supabase-URL ist ungültig.': 'The Supabase URL is invalid.',
  'Die Supabase-URL muss mit http:// oder https:// beginnen.':
    'The Supabase URL must start with http:// or https://.',
  'Bitte den Supabase-Anon-Key angeben.': 'Please enter the Supabase anon key.',
  'Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.':
    'Please use the anon/publishable key, never the service-role/secret key.',
  'Die Supabase-Konfiguration konnte nicht gespeichert werden.':
    'The Supabase configuration could not be saved.',
  'Symbol-Assets konnten nicht gehasht werden (Web Crypto fehlt).':
    'Symbol assets could not be hashed (Web Crypto unavailable).',
  'Verknüpftes Symbol-Asset fehlt in Supabase.': 'Linked symbol asset is missing in Supabase.',
  'Symbol-Assets von Supabase konnten nicht gelesen werden.':
    'Symbol assets from Supabase could not be read.',
  'Komprimierte Projektdaten von Supabase konnten nicht gelesen werden.':
    'Compressed project data from Supabase could not be read.',
  'Bitte zuerst die E-Mail-Adresse bestätigen oder im Supabase-Projekt die Bestätigung deaktivieren.':
    'Please confirm your email address first or disable confirmation in the Supabase project.',
  'E-Mail-Adresse oder Passwort ist falsch.': 'Email address or password is incorrect.',
  'Diese E-Mail-Adresse ist bereits registriert.': 'This email address is already registered.',
  'Das Passwort ist zu kurz (mindestens 6 Zeichen).':
    'The password is too short (at least 6 characters).',
  'Registrierungen sind in diesem Supabase-Projekt deaktiviert.':
    'Sign-ups are disabled in this Supabase project.',
  'Ungültige Projektdaten von Supabase erhalten.': 'Invalid project data received from Supabase.',
  'Ungültige Projekt-ID von Supabase erhalten.': 'Invalid project ID received from Supabase.',
  'Ungültiger Zeitstempel von Supabase erhalten.': 'Invalid timestamp received from Supabase.',
  'Ungültige Bilddaten von Supabase erhalten.': 'Invalid image data received from Supabase.',
  'Verknüpfte Symbol-Assets von Supabase fehlen (Asset-Referenz fehlt).':
    'Linked symbol assets from Supabase are missing (asset reference missing).',
  'Symbol-Assets von Supabase sind unvollständig.': 'Symbol assets from Supabase are incomplete.',
  'Ungültiger Projektzustand von Supabase erhalten.':
    'Invalid project state received from Supabase.',
  'Bitte zuerst die Supabase-Konfiguration speichern.':
    'Please save the Supabase configuration first.',
  'Keine Supabase-Konfiguration gespeichert.': 'No Supabase configuration saved.',
  'Der Supabase-Sync ist im lokalen Modus deaktiviert.': 'Supabase sync is disabled in local mode.',
  'Bitte zuerst bei Supabase anmelden.': 'Please sign in to Supabase first.',
  'Konto erstellt und angemeldet.': 'Account created and signed in.',
  'Konto erstellt. Bitte bestätige die E-Mail-Adresse und melde dich danach an.':
    'Account created. Please confirm your email address and sign in afterwards.',
  'Supabase-Client konnte nicht geladen werden.': 'Supabase client could not be loaded.',
  'Die Anmeldung dauert zu lange.': 'Sign-in takes too long.',
  'Supabase-Löschung dauert zu lange.': 'Supabase deletion takes too long.',
  'Bild-Upload zu Supabase dauert zu lange.': 'Image upload to Supabase takes too long.',
  'Bild-Metadaten konnten nicht zu Supabase übertragen werden.':
    'Image metadata could not be transferred to Supabase.',
  'Supabase-Abfrage dauert zu lange.': 'Supabase query takes too long.',
  'Symbol-Assets-Upload zu Supabase dauert zu lange.':
    'Symbol assets upload to Supabase takes too long.',
  'Symbol-Assets konnten nicht vorbereitet werden.': 'Symbol assets could not be prepared.',
  'Projekt konnte nicht zu Supabase übertragen werden.':
    'Project could not be transferred to Supabase.',
  'Nicht bei Supabase angemeldet.': 'Not signed in to Supabase.',
  'Symbol-Assets von Supabase konnten nicht geladen werden.':
    'Symbol assets could not be loaded from Supabase.',
  'Symbol-Assets konnten nicht von Supabase geladen werden.':
    'Symbol assets could not be loaded from Supabase.',
  'Projektliste von Supabase konnte nicht geladen werden.':
    'Project list could not be loaded from Supabase.',
  'Projektinhalt von Supabase konnte nicht geladen werden.':
    'Project content could not be loaded from Supabase.',
  '{message} (Zeitüberschreitung nach {seconds} s)': '{message} (timeout after {seconds} s)',
  'Bilddatei für „{name}“ konnte nicht heruntergeladen werden.':
    'Image file for “{name}” could not be downloaded.',
  'Supabase-Anmeldung fehlgeschlagen: {message}': 'Supabase sign-in failed: {message}',
  '{count} Kästchen von links': '{count} cells from left',
  '{count} Kästchen von oben': '{count} cells from top',
  'OCR läuft': 'OCR running',
  'Keine Garnnummern erkannt. Automatisch verworfene Symbolkästen werden unten angezeigt.':
    'No floss numbers recognized. Automatically discarded symbol boxes are shown below.',
  'Keine Garnnummern erkannt. Bitte den Bereich enger um die Legende wählen, die Symbolspalte prüfen und erneut scannen.':
    'No floss numbers recognized. Choose a tighter region around the legend, check the symbol column and scan again.',
  'Legende konnte nicht gelesen werden. Bitte Bereich prüfen und erneut versuchen.':
    'Legend could not be read. Check the region and try again.',
  'Im Bild zoomen mit den Zoom-Buttons, Mausrad oder Doppelklick; mit der rechten Maustaste bzw. zwei Fingern verschieben. Legendenbereich mit der linken Maustaste aufziehen.':
    'Zoom with the zoom buttons, mouse wheel or double-click; pan with the right mouse button or two fingers. Drag with the left mouse button to select the legend region.',
  'Noch keine Kandidaten für diese Legende. Markiere den Legendenbereich und starte „Legende scannen“.':
    'No candidates for this legend yet. Select the legend region and start “Scan legend”.',
  'Keinem bestehenden Garn zugeordnet. Nummern, Blend-Nummer und Stichart vor dem Übernehmen prüfen.':
    'Not matched to an existing floss. Check numbers, blend number and stitch type before accepting.',
  'Abgleich mit bestehenden Garnen über Marke + Nummern und/oder Symbolbild. Fehlende Angaben werden ergänzt; ein Icon wird nur nach Bestätigung übernommen.':
    'Match with existing flosses by brand + numbers and/or symbol image. Missing details are added; an icon is only applied after confirmation.',
  'Erkannte Symbolkästen, denen die automatische Erkennung keine Nummer zuordnen konnte. Sie werden nicht als Kandidat übernommen. Vorschau anklicken, um den Ausschnitt vergrößert anzusehen.':
    'Detected symbol boxes for which automatic recognition could not assign a number. They are not accepted as candidates. Click the preview to view the crop enlarged.',
  'Diese Kandidaten bleiben bei erneutem Scan ausgeblendet. Vorschau anklicken, um Symbol und Angaben vergrößert anzusehen. Mit „Entfernen“ verschwinden sie aus dieser Liste und bekommen beim nächsten Scan wieder eine Chance.':
    'These candidates stay hidden on the next scan. Click the preview to enlarge the symbol and details. Use “Remove” to remove them from this list so they get another chance on the next scan.',
  'Anmerkung: Zeilenweise Erkennung mit Marke': 'Note: row-wise detection with brand',
  'Bildansicht mit Zoom und Verschieben': 'Image view with zoom and pan',
  'oben links': 'top left',
  'oben rechts': 'top right',
  'unten links': 'bottom left',
  'unten rechts': 'bottom right',
  Sprache: 'Language',
};

function isLocale(value: string | null): value is Locale {
  return value === 'en' || value === 'de';
}

function loadLocale(): Locale {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (isLocale(stored)) return stored;
    }
  } catch {
    // Storage may be unavailable in restricted browser modes.
  }
  return DEFAULT_LOCALE;
}

let currentLocale = $state<Locale>(loadLocale());

function applyDocumentLocale(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

export function getLocale(): Locale {
  return currentLocale;
}

function initDocumentLocale(): void {
  applyDocumentLocale(getLocale());
}

initDocumentLocale();

export function setLocale(next: Locale, persist = true): void {
  if (!isLocale(next)) return;
  currentLocale = next;
  applyDocumentLocale(next);
  if (!persist) return;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Storage may be unavailable; keep the in-memory selection.
  }
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const template = currentLocale === 'de' ? key : (EN[key] ?? key);
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
    name in vars ? String(vars[name]) : `{${name}}`,
  );
}
