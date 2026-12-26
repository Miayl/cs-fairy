import { readLocalStorage, writeLocalStorage } from './storage/local-storage';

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
  Filter: 'Filter',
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
  Chartfarben: 'Chart colors',
  Schwarzweiß: 'Black and white',
  Bunt: 'Colored',
  Nummer: 'Number',
  'Stichart & Nummer': 'Stitch type & number',
  Zurücksetzen: 'Reset',
  'Noch kein Garn.': 'No floss yet.',
  'Keine Garne für die aktuellen Filter.': 'No flosses match the current filters.',
  'Garn auswählen': 'Select floss',
  'Garn abwählen': 'Deselect floss',
  'Garn hinzufügen': 'Add floss',
  'Garn anlegen': 'Add floss',
  'Garn wechseln': 'Switch floss',
  'Aktives Garn wechseln': 'Switch active floss',
  'Nummer, Stichart oder Marke': 'Number, stitch type or brand',
  'Keine passenden Garne.': 'No matching flosses.',
  'Weiter zum Raster': 'Continue to grid',
  'Weiter zur Zuordnung': 'Continue to assignment',
  'Weiter zum Markieren': 'Continue to marking',
  Optionen: 'Options',
  'Auf Automatik zurücksetzen': 'Reset to automatic',
  'Automatik wird geprüft …': 'Checking automatic mode …',
  'Automatisch erkannt': 'Detected automatically',
  'Noch keine Stickvorlage – Chartfarben werden nach dem ersten Import automatisch erkannt.':
    'No chart yet – chart colors will be detected automatically after the first import.',
  'Manuell gewählt': 'Manually selected',
  'Automatische Erkennung der Chartfarben erneut ausführen':
    'Run automatic chart color detection again',
  'Steuert die Kandidatensuche und die farbige Hervorhebung in Zuordnung und Markieren.':
    'Controls candidate search and colored highlighting in assignment and marking.',
  'Schritte der Legendenextraktion': 'Legend extraction steps',
  'Bereich wählen & scannen': 'Select area & scan',
  'Kandidaten prüfen': 'Review candidates',
  'Weiter zu Kandidaten prüfen': 'Continue to candidate review',
  'Zurück zum Scannen': 'Back to scanning',
  'Gesamte Legende ausgewählt': 'Full legend selected',
  'Bereich markiert': 'Area marked',
  'Bereich zurücksetzen': 'Reset area',
  'Kandidaten-Seiten': 'Candidate pages',
  'Vorherige Seite': 'Previous page',
  'Nächste Seite': 'Next page',
  'Seite {page} von {pages}': 'Page {page} of {pages}',
  'Anzahl Fäden': 'Strand count',
  'Anzahl Fäden (Blend-Nummer)': 'Strand count (blend number)',
  Marke: 'Brand',
  'Nummer (optional)': 'Number (optional)',
  'Blend-Nummer (optional)': 'Blend number (optional)',
  'Stichart (Standard)': 'Stitch type (default)',
  Kreuz: 'Cross',
  Halb: 'Half',
  Rückstich: 'Backstitch',
  'Französischer Knoten': 'French Knot',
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
  'Zuordnung entfernen': 'Remove assignment',
  'Markierung entfernen': 'Remove marking',
  'Garn entfernen': 'Remove floss',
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
  Papierkorb: 'Trash',
  'Keine gelöschten Projekte.': 'No deleted projects.',
  'Die zuletzt gelöschten Projekte können wiederhergestellt werden (maximal 3).':
    'The most recently deleted projects can be restored (maximum 3).',
  'Gelöscht am': 'Deleted on',
  'Auf anderem Gerät gelöscht': 'Deleted on another device',
  'Lokal gelöscht': 'Deleted locally',
  Wiederherstellen: 'Restore',
  'Wird wiederhergestellt …': 'Restoring …',
  'Projekt „{name}“ wurde wiederhergestellt.': 'Project “{name}” was restored.',
  'Projekt konnte nicht wiederhergestellt werden.': 'Project could not be restored.',
  'Projekt existiert bereits.': 'Project already exists.',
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
  Tastaturkürzel: 'Keyboard shortcuts',
  'Tastaturkürzel anzeigen': 'Show keyboard shortcuts',
  'Tastaturkürzel (?)': 'Keyboard shortcuts (?)',
  Kürzel: 'Shortcuts',
  'Projekt und Verlauf': 'Project and history',
  'Strg/⌘ + Z': 'Ctrl/⌘ + Z',
  'Strg/⌘ + Umschalt + Z': 'Ctrl/⌘ + Shift + Z',
  'Strg/⌘ + Y': 'Ctrl/⌘ + Y',
  'Kürzel-Hilfe öffnen': 'Open shortcut help',
  'Dialog oder aktiven Modus schließen': 'Close dialog or active mode',
  'Ausgewählte dicke Linie oder Ecke verschieben': 'Move selected thick line or corner',
  Pfeiltasten: 'Arrow keys',
  'Umschalt + Pfeiltasten': 'Shift + arrow keys',
  'Ausgewählte dicke Linie oder Wellenpunkt löschen': 'Delete selected thick line or wave point',
  'Entf / Rücktaste': 'Delete / Backspace',
  oder: 'or',
  'Diese Kürzel stehen im Editor zur Verfügung. In Eingabefeldern sind sie deaktiviert.':
    'These shortcuts are available in the editor. They are disabled while typing in input fields.',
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
  'Bereiche der Icon-Bearbeitung': 'Icon editor sections',
  Symbole: 'Symbols',
  'Entweder Farbe oder Symbol – die Auswahl des einen entfernt das andere.':
    'Either color or symbol – choosing one replaces the other.',
  'Extrahiertes Symbol-Icon': 'Extracted symbol icon',
  Vorschau: 'Preview',
  Symbol: 'Symbol',
  'Extrahiertes Icon': 'Extracted icon',
  'Noch kein Icon vorhanden': 'No icon yet',
  'Für dieses Garn ist noch kein extrahiertes Icon gespeichert. Die Vorschläge orientieren sich daher am aktuell gewählten Symbol.':
    'No extracted icon is stored for this floss yet. Suggestions are based on the currently selected symbol.',
  'Ähnliche Symbol-Vorschläge': 'Similar symbol suggestions',
  'Vorschläge werden berechnet …': 'Calculating suggestions …',
  'Kein extrahiertes Icon für den Abgleich vorhanden – wähle ein Symbol aus der Übersicht.':
    'No extracted icon available for matching – choose a symbol from the overview.',
  'Keine ähnlichen Symbole gefunden.': 'No similar symbols found.',
  'Symbol-Übersicht': 'Symbol overview',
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
  'Garn löschen?': 'Delete floss?',
  'Garn „{summary}“ wurde gelöscht.': 'Floss “{summary}” was deleted.',
  'Weitere Aktionen für {name}': 'More actions for {name}',
  'Weitere Aktionen': 'More actions',
  Garne: 'Flosses',
  'Garn-Seitenleiste ausblenden': 'Hide floss sidebar',
  'Garn-Seitenleiste einblenden': 'Show floss sidebar',
  'Garn-Seitenleiste einklappen': 'Collapse floss sidebar',
  Einklappen: 'Collapse',
  Hinweis: 'Hint',
  Anzeige: 'Display',
  'Sprache und Farbschema': 'Language and color scheme',
  Anlegen: 'Create',
  'Wird angelegt …': 'Creating …',
  'Projekt {name} öffnen': 'Open project {name}',
  'Projekt löschen?': 'Delete project?',
  'Das Projekt „{name}“ wird in den Papierkorb verschoben und kann dort wiederhergestellt werden (die letzten 3 gelöschten Projekte bleiben erhalten).':
    'The project “{name}” will be moved to the trash and can be restored there (the last 3 deleted projects are kept).',
  'Wird gelöscht …': 'Deleting …',
  'Projekt „{name}“ wurde in den Papierkorb verschoben.':
    'Project “{name}” was moved to the trash.',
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
  'Oben (Nummern darunter)': 'Above (numbers below)',
  'Ziehe mit der Maus ein Rechteck um die Legendenzeilen. Die Marke gilt für den gesamten Scan; Stichart, Anzahl Fäden, Nummern und Blend-Nummern lassen sich anschließend pro Kandidat vor der Übernahme anpassen. Bei übereinanderliegenden Legenden (A Symbol, B Sticktechnik, C Farbnummer, D Anzahl Fäden) „Oben (Nummern darunter)“ wählen.':
    'Drag a rectangle around the legend rows with the mouse. The brand applies to the whole scan; stitch type, strand count, numbers and blend numbers can be adjusted per candidate before accepting. For vertically stacked legends (A symbol, B stitch technique, C color number, D strand count), choose “Above (numbers below)”.',
  'Legenden-Vorschau': 'Legend preview',
  'Legende wird geladen …': 'Loading legend …',
  'Legendenbereich in der Legende markieren': 'Mark legend region in the legend',
  'Erkannte Garne': 'Detected flosses',
  'Keine offenen Kandidaten für diese Legende.': 'No open candidates for this legend.',
  'Neue Garne': 'New flosses',
  'Alle neuen übernehmen': 'Accept all new',
  'Alle entfernen': 'Remove all',
  'Alle verworfenen Kandidaten entfernen': 'Remove all dismissed candidates',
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
  'Verbinde …': 'Connecting …',
  'Cloud: abgemeldet': 'Cloud: signed out',
  Abgemeldet: 'Signed out',
  'Läuft …': 'Running …',
  'Offline · {count} ausstehend': 'Offline · {count} pending',
  'Offline · {count}': 'Offline · {count}',
  Offline: 'Offline',
  'Sync-Fehler': 'Sync error',
  '{count} ausstehend': '{count} pending',
  Aktuell: 'Up to date',
  Synchronisiert: 'Synchronized',
  Konflikt: 'Conflict',
  Fehler: 'Error',
  Bildübertragungen: 'Image transfers',
  'Bild wird hochgeladen': 'Uploading image',
  'Bild wird heruntergeladen': 'Downloading image',
  Upload: 'Upload',
  Download: 'Download',
  'noch nie': 'never',
  'Lokaler Modus aktiv – Änderungen werden nur lokal gespeichert.':
    'Local mode active – changes are stored locally only.',
  'Cloud-Sync aktiviert.': 'Cloud sync enabled.',
  'Modus konnte nicht gewechselt werden.': 'Could not switch mode.',
  'Angemeldet und synchronisiert.': 'Signed in and synchronized.',
  'Anmeldung fehlgeschlagen.': 'Sign-in failed.',
  'Registrierung fehlgeschlagen.': 'Sign-up failed.',
  'Abgemeldet. Es wird bis zur nächsten Anmeldung nur lokal gespeichert.':
    'Signed out. Changes are stored locally only until the next sign-in.',
  'Abmeldung fehlgeschlagen.': 'Sign-out failed.',
  'Synchronisierung abgeschlossen.': 'Synchronization complete.',
  'Synchronisierung fehlgeschlagen.': 'Synchronization failed.',
  'Synchronisation: {status}': 'Synchronization: {status}',
  'Cloud-Synchronisation und Einstellungen': 'Cloud synchronization and settings',
  'Cloud-Synchronisation': 'Cloud synchronization',
  'Optionaler Cloud-Sync zwischen Geräten.': 'Optional cloud sync between devices.',
  'Synchronisations-Einstellungen schließen': 'Close synchronization settings',
  'Letzter Sync-Fehler': 'Last sync error',
  Status: 'Status',
  Speichermodus: 'Storage mode',
  'Mit Cloud synchronisieren': 'Synchronize with Cloud',
  'Cloud ist nicht konfiguriert (siehe .env.local).': 'Cloud is not configured (see .env.local).',
  'Bild bearbeiten': 'Edit image',
  'Originaldatei: {name}': 'Original file: {name}',
  'Anzeigename (optional)': 'Display name (optional)',
  'Beschreibung / Kommentar (optional)': 'Description / comment (optional)',
  'Cloud-Sync wird auf GitHub Pages nicht unterstützt.':
    'Cloud sync is not supported on GitHub Pages.',
  'Quellcode auf GitHub': 'Source code on GitHub',
  'Auf GitHub Pages werden Projekte nur lokal in diesem Browser gespeichert.':
    'On GitHub Pages, projects are stored only locally in this browser.',
  'Lokale Daten sichern': 'Keep local data safe',
  'Projekte liegen nur in diesem Browserprofil auf dieser Adresse. Durch Löschen der Browserdaten, private Fenster, einen anderen Browser, ein anderes Gerät oder eine andere Adresse gehen sie verloren. Exportiere Projekte regelmäßig als .csfairy-Datei (Projektliste → Exportieren) und bewahre die Datei außerhalb des Browsers auf; importieren kannst du sie über „Projekt importieren“.':
    'Projects live only in this browser profile at this address. Clearing browser data, private windows, another browser, another device or a different address loses access. Export projects regularly as .csfairy files (project list → Export) and keep the file outside the browser; restore it via “Import project”.',
  'Cloud ist nicht konfiguriert. Setze VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY in .env.local und starte die App neu.':
    'Cloud is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local and restart the app.',
  'Angemeldet als': 'Signed in as',
  'Ausstehende Änderungen': 'Pending changes',
  'Letzter Sync': 'Last sync',
  'Im lokalen Modus werden Änderungen nur lokal gespeichert und vorgemerkt. Beim Wechsel zu Cloud werden sie übertragen.':
    'In local mode changes are stored and queued locally. They are transferred when switching to Cloud.',
  'Ausstehende Änderungen werden automatisch nachgeholt, sobald Cloud erreichbar ist.':
    'Pending changes are retried automatically once Cloud is reachable.',
  Synchronisieren: 'Sync',
  Abmelden: 'Sign out',
  Anmeldung: 'Sign in',
  'Du bist als': 'You are signed in as',
  'angemeldet.': '.',
  'E-Mail': 'Email',
  Passwort: 'Password',
  Anmelden: 'Sign in',
  Registrieren: 'Sign up',
  'Neu hier? Registriere dich mit E-Mail und Passwort. Je nach Cloud-Einstellung musst du die E-Mail-Adresse zuerst bestätigen.':
    'New here? Sign up with email and password. Depending on your Cloud settings you may need to confirm your email address first.',
  unbekannt: 'unknown',
  'Konflikt ({count})': 'Conflict ({count})',
  'Sync-Konflikte: {count}': 'Sync conflicts: {count}',
  'Konflikt auflösen': 'Resolve conflict',
  'Lokale und Cloud-Änderungen weichen voneinander ab': 'Local and cloud changes have diverged',
  'Das Projekt „{name}“ wurde auf einem anderen Gerät gelöscht. Hier gibt es noch nicht hochgeladene Änderungen.':
    'Project “{name}” was deleted on another device. There are local changes that have not been uploaded yet.',
  'Das Projekt „{name}“ wurde auf einem anderen Gerät geändert. Hier gibt es noch nicht hochgeladene Änderungen.':
    'Project “{name}” was changed on another device. There are local changes that have not been uploaded yet.',
  'Lokal geändert': 'Local change',
  'Cloud gelöscht': 'Cloud deletion',
  'Cloud geändert': 'Cloud change',
  '„Beide behalten“ übernimmt den Cloud-Stand und speichert deine lokale Fassung als Kopie.':
    '“Keep both” adopts the cloud version and saves your local version as a copy.',
  'Cloud-Löschung übernehmen': 'Accept cloud deletion',
  'Cloud-Stand übernehmen': 'Use cloud version',
  'Lokalen Stand hochladen': 'Upload local version',
  'Beide behalten': 'Keep both',
  Später: 'Later',
  'Auflösung läuft …': 'Resolving …',
  'Konflikt konnte nicht aufgelöst werden.': 'Conflict could not be resolved.',
  'Während der Synchronisierung kann kein Konflikt aufgelöst werden.':
    'A conflict cannot be resolved while syncing.',
  'Der Konflikt wurde nicht gefunden.': 'The conflict was not found.',
  'Das lokale Projekt wurde nicht gefunden.': 'The local project was not found.',
  'Lokale Bilddatei für „{name}“ wurde nicht gefunden.':
    'Local image file for “{name}” was not found.',
  'Neuere Version von einem anderen Gerät verfügbar': 'Newer version available from another device',
  'Dieses Projekt wurde auf einem anderen Gerät gelöscht.':
    'This project was deleted on another device.',
  'Der Editor ist gesperrt, bis du die neuere Version lädst oder deinen Stand als Kopie speicherst.':
    'The editor is locked until you reload the newer version or save your version as a copy.',
  'Der Editor ist gesperrt, damit keine Änderungen überschrieben werden.':
    'The editor is locked to prevent changes from being overwritten.',
  'Neu laden': 'Reload',
  'Als Kopie speichern': 'Save as copy',
  'Wird geladen …': 'Loading …',
  'Wird gespeichert …': 'Saving …',
  'Als Kopie „{name}“ gespeichert.': 'Saved as copy “{name}”.',
  'Kopie konnte nicht gespeichert werden.': 'Could not save copy.',
  'Vollbildansicht: {title}': 'Fullscreen view: {title}',
  'Doppelklick zum Zoomen · Rechtsklick-Ziehen oder zwei Finger zum Verschieben':
    'Double-click to zoom · right-click drag or two fingers to pan',
  'Rasterhilfe ist ausgeblendet.': 'Grid overlay is hidden.',
  'Kreuzungen verschieben: Punkt auswählen, dann ziehen (Esc beendet).':
    'Move intersections: select a point, then drag (Esc exits).',
  'Wellenmodus · dicke Linie oder Rahmen anklicken, um einen blauen Punkt zu setzen; Punkt auswählen, dann ziehen (Doppelklick löscht, Esc beendet).':
    'Wave mode · click a thick line or border to add a blue point; select the point, then drag (double-click deletes, Esc exits).',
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
  'Ecke {index} von 4': 'Corner {index} of 4',
  'Ecke {index} von 4 · Jetzt: {corner}': 'Corner {index} of 4 · now: {corner}',
  Jetzt: 'Now',
  'Nächste Ecke: {corner} · Ecke {index} von 4 im Bild anklicken.':
    'Next corner: {corner} · click corner {index} of 4 in the image.',
  'Bild und Rastergröße': 'Image and grid size',
  'Ansicht und Begradigung': 'View and straightening',
  'Raster zurücksetzen': 'Reset grid',
  'Mit „Begradigen“ wird das Bild anhand des Rasters nicht-destruktiv ausgerichtet; das Originalbild bleibt erhalten.':
    '“Straighten” aligns the image non-destructively using the grid; the original image is preserved.',
  'Bild ist begradigt. „Originalansicht“ zeigt das bearbeitbare Rasterbild; „Begradigung zurücksetzen“ stellt das Original wieder her.':
    'Image is straightened. “Original view” shows the editable grid image; “Reset straightening” restores the original.',
  'Bild ist begradigt. „Begradigte Ansicht“ zeigt das Ergebnis; „Begradigung zurücksetzen“ stellt das Original wieder her.':
    'Image is straightened. “Straightened view” shows the result; “Reset straightening” restores the original.',
  Feinjustierung: 'Fine adjustment',
  'Raster-Phasen': 'Grid phases',
  '1 Ecken setzen': '1 Set corners',
  '2 Dicke Linien': '2 Bold lines',
  '3 Kreuzungen': '3 Intersections',
  '4 Wellenpunkte': '4 Wave points',
  '5 Begradigen': '5 Straighten',
  'Ecken setzen oder verschieben': 'Set or move corners',
  'Dicke Linien verschieben, hinzufügen oder löschen': 'Move, add or remove bold lines',
  'Zuerst alle 4 Ecken setzen': 'Set all 4 corners first',
  'Ecken verschieben: Ecke antippen/anklicken, dann ziehen (Esc beendet).':
    'Move corners: tap/click a corner, then drag (Esc exits).',
  'Alle 4 Ecken gesetzt – Ecke oder dicke Linie antippen/anklicken, um sie auszuwählen.':
    'All 4 corners set – tap/click a corner or bold line to select it.',
  'Alle 4 Ecken gesetzt – zum Verschieben „Verschieben“ aktivieren.':
    'All 4 corners set – activate “Move” to move corners or thick lines.',
  Verschieben: 'Move',
  'Ecken und dicke Linien auswählen und verschieben': 'Select and move corners and thick lines',
  'Ecke oder dicke Linie antippen/anklicken, um sie auszuwählen.':
    'Tap or click a corner or thick line to select it.',
  'Ecke ausgewählt – ziehen zum Verschieben (Esc beendet).':
    'Corner selected – drag to move (Esc exits).',
  'Dicke Linie ausgewählt – ziehen oder Pfeiltasten zum Verschieben (Esc beendet).':
    'Thick line selected – drag or use arrow keys to move (Esc exits).',
  'Ecke {index} ({corner}) auswählen': 'Select corner {index} ({corner})',
  'Ecke {index} auswählen': 'Select corner {index}',
  'Ecke {index} ({corner}) verschieben': 'Move corner {index} ({corner})',
  'Ecke {index} verschieben': 'Move corner {index}',
  'Horizontale dicke Linie hinzufügen': 'Add horizontal thick line',
  Horizontal: 'Horizontal',
  'Vertikale dicke Linie hinzufügen': 'Add vertical thick line',
  Vertikal: 'Vertical',
  'Dicke Linie löschen': 'Delete thick line',
  'Linien wellen': 'Wave lines',
  Wellenmodus: 'Wave mode',
  'Kreuzungen verschieben': 'Move intersections',
  'Wellen zurücksetzen': 'Reset waves',
  'Rasterhilfe ausblenden': 'Hide grid overlay',
  'Rasterhilfe einblenden': 'Show grid overlay',
  Ausblenden: 'Hide',
  Einblenden: 'Show',
  Kreuzungen: 'Intersections',
  '1 Bild importiert.': '1 image imported.',
  '{count} Bilder importiert.': '{count} images imported.',
  '{name} konnte nicht importiert werden.': '{name} could not be imported.',
  'Bilder konnten nicht importiert werden.': 'Images could not be imported.',
  'Bilder importieren': 'Import images',
  'Stickvorlage auswählen, Kästchen einem Garn zuordnen und Kandidaten prüfen.':
    'Select a chart image, assign cells to a floss and review candidates.',
  'Fertige Kästchen markieren, 3/4-Stiche setzen und den Fortschritt im Blick behalten.':
    'Mark finished cells, place 3/4 stitches and keep track of progress.',
  'Fortschritt, Aktivität und verbleibende Stiche im Überblick.':
    'Progress, activity and remaining stitches at a glance.',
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
  'Noch kein Garn ausgewählt – bereits zugeordnete Kästchen oder Dreiecke aktivieren ihr Garn, andere Klicks in eine Ecke legen ein neues Garn an.':
    'No floss selected – clicking an assigned cell or triangle activates its floss; other corner clicks create a new floss.',
  'Noch kein Garn ausgewählt – bereits zugeordnete Kästchen aktivieren ihr Garn, andere Klicks legen ein neues Garn an.':
    'No floss selected – clicking an assigned cell activates its floss; other clicks create a new floss.',
  'Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen. Rechtsklick entfernt eine Zuordnung.':
    'Click assigned cells or triangles in the image to remove them from the active floss. Right-click removes an assignment.',
  'In die Ecke des Kästchens klicken (z. B. oben links), um das Dreieck an dieser Ecke dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.':
    'Click the corner area of a cell (e.g. top left) to assign the triangle at that corner to the active floss. Right-click removes an assignment.',
  'Kästchen anklicken, um es dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.':
    'Click a cell to assign it to the active floss. Right-click removes an assignment.',
  '{count} Kandidaten': '{count} candidates',
  'Kandidaten ansehen': 'Review candidates',
  'Keine Kandidaten gefunden.': 'No candidates found.',
  'Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen':
    'Click assigned cells or triangles in the image to remove them from the active floss',
  Zuordnungsmodus: 'Assignment mode',
  '3/4-Stiche als geteilte Dreiecke an der angeklickten Kästchenecke zuordnen':
    'Assign 3/4 stitches as split triangles at the clicked cell corner',
  '3/4-Stich': '3/4 stitch',
  Farblegende: 'Color legend',
  'Aktives Garn': 'Active floss',
  'Andere Garne': 'Other flosses',
  Kandidaten: 'Candidates',
  'Nicht zugeordnet': 'Unassigned',
  'Noch nicht zugeordnet: {count} von {total} Kästchen':
    'Not yet assigned: {count} of {total} cells',
  'Nicht zugeordnete hervorheben': 'Highlight unassigned',
  'Hervorhebung ausblenden': 'Hide highlight',
  'Kästchen ohne Zuordnung im Bild hervorheben': 'Highlight cells without assignment in the image',
  'Aktuelle XSD-Anordnung: {summary}': 'Current XSD layout: {summary}',
  'Bild wird geladen …': 'Loading image …',
  'Bild wird begradigt …': 'Straightening image …',
  'Symbole werden analysiert …': 'Analyzing symbols …',
  'Für die Zuordnung wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.':
    'A complete grid is required in the “Grid” step first for assignment.',
  'Kandidaten ({count})': 'Candidates ({count})',
  'Kandidatenfenster schließen': 'Close candidate window',
  'Kandidaten antippen, um sie zum Verwerfen zu markieren. Nicht markierte Kandidaten werden übernommen; Eingabetaste bestätigt.':
    'Tap candidates to mark them for dismissal. Unmarked candidates are accepted; Enter confirms.',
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
  'Alle übernehmen ({count})': 'Accept all ({count})',
  'Restliche übernehmen ({count})': 'Accept remaining ({count})',
  'Alle Kandidaten übernehmen (Eingabetaste)': 'Accept all candidates (Enter)',
  'Restliche Kandidaten übernehmen (Eingabetaste)': 'Accept remaining candidates (Enter)',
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
  '3/4-Stiche als geteilte Dreiecke an der angeklickten Kästchenecke markieren':
    'Mark 3/4 stitches as split triangles at the clicked cell corner',
  'In die Ecke des Kästchens klicken (z. B. oben links), um das Dreieck an dieser Ecke als fertig zu markieren oder die Markierung aufzuheben. Rechtsklick entfernt ein markiertes Dreieck.':
    'Click the corner area of a cell (e.g. top left) to mark the triangle at that corner finished or toggle the mark. Right-click removes a marked triangle.',
  'fertig markiert': 'finished',
  'Kästchen des aktiven Garns': 'Cells of the active floss',
  'Kein Garn aktiv': 'No active floss',
  'Kein Garn aktiv – Garn auswählen, um Kästchen hervorzuheben':
    'No active floss – select a floss to highlight cells',
  'Für das Markieren wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.':
    'A complete grid is required in the “Grid” step first for marking.',
  'Vier Raster-Ecken im Uhrzeigersinn ab oben links setzen und Zeilen sowie Spalten festlegen. Dicke Linien lassen sich im Raster verschieben und bei Bedarf hinzufügen.':
    'Place four grid corners clockwise starting top-left and set rows and columns. Thick lines can be moved or added as needed.',
  'Für das Raster wird zuerst eine Stickvorlage benötigt.':
    'A chart image is required for the grid first.',
  'Zu den Bildern': 'Go to Images',
  'Zum Raster': 'Go to grid',
  'Spalten: Anzahl der senkrechten Reihen': 'Columns: number of vertical lines',
  Spalten: 'Columns',
  'Zeilen: Anzahl der waagerechten Reihen': 'Rows: number of horizontal lines',
  Zeilen: 'Rows',
  'Begradigung zurücksetzen (Originalbild bleibt erhalten)':
    'Reset straightening (original image is preserved)',
  'Bild anhand des Rasters nicht-destruktiv begradigen':
    'Straighten image non-destructively using the grid',
  'Begradigung zurücksetzen': 'Reset straightening',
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
  'Nach links drehen': 'Rotate left',
  'Nach rechts drehen': 'Rotate right',
  '{name} nach links drehen': 'Rotate {name} left',
  '{name} nach rechts drehen': 'Rotate {name} right',
  'Bild nach links drehen': 'Rotate image left',
  'Bild nach rechts drehen': 'Rotate image right',
  'Bitte eine Cloud-URL angeben.': 'Please enter a Cloud URL.',
  'Die Cloud-URL ist ungültig.': 'The Cloud URL is invalid.',
  'Die Cloud-URL muss mit http:// oder https:// beginnen.':
    'The Cloud URL must start with http:// or https://.',
  'Die Cloud-URL muss mit https:// beginnen (http:// nur für localhost).':
    'The Cloud URL must start with https:// (http:// only for localhost).',
  'Die Cloud-URL darf keine Zugangsdaten, Parameter oder Fragmente enthalten.':
    'The Cloud URL must not contain credentials, query parameters or fragments.',
  'Bitte den Cloud-Anon-Key angeben.': 'Please enter the Cloud anon key.',
  'Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.':
    'Please use the anon/publishable key, never the service-role/secret key.',
  'Symbol-Assets konnten nicht gehasht werden (Web Crypto fehlt).':
    'Symbol assets could not be hashed (Web Crypto unavailable).',
  'Verknüpftes Symbol-Asset fehlt in Cloud.': 'Linked symbol asset is missing in Cloud.',
  'Symbol-Assets von Cloud konnten nicht gelesen werden.':
    'Symbol assets from Cloud could not be read.',
  'Komprimierte Projektdaten von Cloud konnten nicht gelesen werden.':
    'Compressed project data from Cloud could not be read.',
  'Bitte zuerst die E-Mail-Adresse bestätigen oder im Cloud-Projekt die Bestätigung deaktivieren.':
    'Please confirm your email address first or disable confirmation in the Cloud project.',
  'E-Mail-Adresse oder Passwort ist falsch.': 'Email address or password is incorrect.',
  'Diese E-Mail-Adresse ist bereits registriert.': 'This email address is already registered.',
  'Das Passwort ist zu kurz (mindestens 6 Zeichen).':
    'The password is too short (at least 6 characters).',
  'Registrierungen sind in diesem Cloud-Projekt deaktiviert.':
    'Sign-ups are disabled in this Cloud project.',
  'Ungültige Projektdaten von Cloud erhalten.': 'Invalid project data received from Cloud.',
  'Ungültige Projekt-ID von Cloud erhalten.': 'Invalid project ID received from Cloud.',
  'Ungültiger Zeitstempel von Cloud erhalten.': 'Invalid timestamp received from Cloud.',
  'Ungültige Bilddaten von Cloud erhalten.': 'Invalid image data received from Cloud.',
  'Verknüpfte Symbol-Assets von Cloud fehlen (Asset-Referenz fehlt).':
    'Linked symbol assets from Cloud are missing (asset reference missing).',
  'Symbol-Assets von Cloud sind unvollständig.': 'Symbol assets from Cloud are incomplete.',
  'Ungültiger Projektzustand von Cloud erhalten.': 'Invalid project state received from Cloud.',
  'Der Cloud-Sync ist im lokalen Modus deaktiviert.': 'Cloud sync is disabled in local mode.',
  'Bitte zuerst bei Cloud anmelden.': 'Please sign in to Cloud first.',
  'Konto erstellt und angemeldet.': 'Account created and signed in.',
  'Konto erstellt. Bitte bestätige die E-Mail-Adresse und melde dich danach an.':
    'Account created. Please confirm your email address and sign in afterwards.',
  'Cloud-Client konnte nicht geladen werden.': 'Cloud client could not be loaded.',
  'Die Anmeldung dauert zu lange.': 'Sign-in takes too long.',
  'Cloud-Löschung dauert zu lange.': 'Cloud deletion takes too long.',
  'Bild-Upload zu Cloud dauert zu lange.': 'Image upload to Cloud takes too long.',
  'Bild-Metadaten konnten nicht zu Cloud übertragen werden.':
    'Image metadata could not be transferred to Cloud.',
  'Cloud-Abfrage dauert zu lange.': 'Cloud query takes too long.',
  'Symbol-Assets-Upload zu Cloud dauert zu lange.': 'Symbol assets upload to Cloud takes too long.',
  'Symbol-Assets konnten nicht vorbereitet werden.': 'Symbol assets could not be prepared.',
  'Projekt konnte nicht zu Cloud übertragen werden.': 'Project could not be transferred to Cloud.',
  'Nicht bei Cloud angemeldet.': 'Not signed in to Cloud.',
  'Symbol-Assets von Cloud konnten nicht geladen werden.':
    'Symbol assets could not be loaded from Cloud.',
  'Symbol-Assets konnten nicht von Cloud geladen werden.':
    'Symbol assets could not be loaded from Cloud.',
  'Projektliste von Cloud konnte nicht geladen werden.':
    'Project list could not be loaded from Cloud.',
  'Projektinhalt von Cloud konnte nicht geladen werden.':
    'Project content could not be loaded from Cloud.',
  '{message} (Zeitüberschreitung nach {seconds} s)': '{message} (timeout after {seconds} s)',
  'Bilddatei für „{name}“ konnte nicht heruntergeladen werden.':
    'Image file for “{name}” could not be downloaded.',
  'Bilddatei für „{name}“ ist zu groß.': 'Image file for “{name}” is too large.',
  'Symbol-Assets von Cloud sind zu groß.': 'Symbol assets from cloud are too large.',
  'Ungültige Cloud-Speicher-ID.': 'Invalid cloud storage ID.',
  'Ungültiger Cloud-Speicherpfad.': 'Invalid cloud storage path.',
  'Ungültiger Bildtyp für Cloud-Speicher.': 'Invalid image type for cloud storage.',
  'Cloud-Anmeldung fehlgeschlagen: {message}': 'Cloud sign-in failed: {message}',
  '{count} Kästchen von links': '{count} cells from left',
  '{count} Kästchen von oben': '{count} cells from top',
  'OCR läuft': 'OCR running',
  'Keine Garnnummern erkannt. Automatisch verworfene Symbolkästen werden unten angezeigt.':
    'No floss numbers recognized. Automatically discarded symbol boxes are shown below.',
  'Keine Garnnummern erkannt. Bitte den Bereich enger um die Legende wählen, die Symbolspalte prüfen und erneut scannen.':
    'No floss numbers recognized. Choose a tighter region around the legend, check the symbol column and scan again.',
  'Legende konnte nicht gelesen werden. Bitte Bereich prüfen und erneut versuchen.':
    'Legend could not be read. Check the region and try again.',
  'Im Bild zoomen mit den Zoom-Buttons, Mausrad, Doppelklick oder zwei Fingern; mit der rechten Maustaste oder einem Finger verschieben. Am PC den Legendenbereich mit der linken Maustaste aufziehen; auf Touch-Geräten „Bereich markieren“ aktivieren und mit einem Finger aufziehen.':
    'Zoom with the zoom buttons, mouse wheel, double-click or two fingers; pan with the right mouse button or one finger. On desktop, drag with the left mouse button to select the legend region; on touch devices, enable “Mark region” and drag with one finger.',
  'Bereich markieren': 'Mark region',
  'Mit einem Finger den Scanbereich aufziehen; danach wieder verschieben und zoomen':
    'Drag with one finger to draw the scan region; then pan and zoom again',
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
  Farbschema: 'Color scheme',
  Hell: 'Light',
  Dunkel: 'Dark',
  Statistiken: 'Statistics',
  'Für die Statistiken wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.':
    'Statistics require a complete grid in the “Grid” step first.',
  Gesamtfortschritt: 'Overall progress',
  'Fortschritt über alle Stickvorlagen mit vollständigem Raster.':
    'Progress across all charts with a complete grid.',
  'Diagramm horizontal scrollen oder die Pfeile verwenden, um alle Zeiträume zu sehen.':
    'Scroll the chart horizontally or use the arrows to see all periods.',
  'Markierte Stiche': 'Marked stitches',
  'Übrige Stiche': 'Remaining stitches',
  Gesamtstiche: 'Total stitches',
  'Heute markiert': 'Marked today',
  'Noch keine Aktivität': 'No activity yet',
  'Markierte Stiche pro Tag': 'Marked stitches per day',
  'Markierte Stiche pro Monat': 'Marked stitches per month',
  'Markierte Stiche pro Jahr': 'Marked stitches per year',
  'Markierte und entfernte Stiche je Zeitraum; darunter alle erfassten Tageswerte.':
    'Marked and removed stitches per period; all recorded daily values are listed below.',
  'Zeitraum der Balkenanzeige': 'Bar chart period',
  Heute: 'Today',
  Gesamt: 'All time',
  'Schnellwahl Zeitraum': 'Quick range selection',
  'Diagramm nach links scrollen': 'Scroll chart left',
  'Diagramm nach rechts scrollen': 'Scroll chart right',
  Tage: 'Days',
  Monate: 'Months',
  Jahre: 'Years',
  Von: 'From',
  Bis: 'To',
  'Fortschritt von {start} bis {end}': 'Progress from {start} to {end}',
  'Erfasste Tageswerte': 'Recorded daily values',
  'Noch keine Tageswerte erfasst.': 'No daily values recorded yet.',
  'Weitere Kennzahlen': 'More metrics',
  'Aktive Tage': 'Active days',
  'Ø pro aktivem Tag': 'Average per active day',
  'Aktuelle Serie': 'Current streak',
  'Längste Serie: {value}': 'Longest streak: {value}',
  'Bester Tag': 'Best day',
  'Fortschritt pro Stickvorlage': 'Progress per chart',
  'Fortschritt für {name}': 'Progress for {name}',
  '{marked} von {total} Stichen': '{marked} of {total} stitches',
  '{count} markiert': '{count} marked',
  '{count} entfernt': '{count} removed',
  '0 Stiche': '0 stitches',
  '1 Tag': '1 day',
  '{count} Tage': '{count} days',
  'Alle Stiche sind markiert – geschafft!': 'All stitches are marked – well done!',
  'Markiere Stiche, um eine Hochrechnung zu erhalten.': 'Mark stitches to see an estimate.',
  'Bei deinem Durchschnitt noch ca. 1 aktiven Tag.':
    'About 1 more active day at your current average.',
  'Bei deinem Durchschnitt noch ca. {count} aktive Tage.':
    'About {count} more active days at your current average.',
  'PDF-Export': 'PDF export',
  Export: 'Export',
  'Alle Stickvorlagen kommen in eine PDF. Passen Legende und erstes Chart gemeinsam auf Seite 1, teilen sie sich diese; sonst bleibt die Legende allein. Vollständig zugeordnete Charts werden als sauberes Symbolraster exportiert, sonst als begradigtes Bild.':
    'All chart images are combined into one PDF. If the legend and first chart fit together on page 1, they share it; otherwise the legend stays on its own. Fully assigned charts are exported as a clean symbol grid, otherwise as the straightened image.',
  'Export-Übersicht': 'Export summary',
  'Alle Stickvorlagen werden als eine PDF exportiert; die XSD fasst alle Charts in einer Datei zusammen.':
    'All chart images are exported as one PDF; the XSD combines all charts into one file.',
  'Export-Aktionen': 'Export actions',
  '1 Stickvorlage': '1 chart',
  '{count} Stickvorlagen': '{count} charts',
  '{count} als Raster': '{count} as grid',
  '{count} als Bild': '{count} as image',
  '{count} ohne vollständiges Raster': '{count} without a complete grid',
  'Keine exportierbaren Stickvorlagen': 'No exportable charts',
  'PDF nicht verfügbar – kein vollständiges Raster': 'PDF unavailable – no complete grid',
  'PDF bereit für alle {count} Stickvorlagen': 'PDF ready for all {count} charts',
  'PDF bereit für {ready} von {total} Stickvorlagen': 'PDF ready for {ready} of {total} charts',
  'XSD benötigt mindestens eine Zuordnung': 'XSD needs at least one assignment',
  'XSD unvollständig – {count} ohne vollständiges Raster':
    'XSD incomplete – {count} without a complete grid',
  'XSD unvollständig – {count} mit offenen Kästchen': 'XSD incomplete – {count} with open cells',
  'XSD vollständig': 'XSD complete',
  'PDF mit allen Chartbildern exportieren': 'Export PDF with all chart images',
  'Darstellung für {name}': 'Display for {name}',
  'Exportieren als:': 'Export as:',
  'Für den Export wird zuerst eine Stickvorlage benötigt.':
    'A chart image is required for export first.',
  '{columns} × {rows} Kästchen': '{columns} × {rows} cells',
  'Raster unvollständig': 'Grid incomplete',
  'Für den PDF-Export wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt; dieses Bild wird nicht exportiert und die XSD bleibt unvollständig.':
    'PDF export requires a complete grid in the “Grid” step first; this image is not exported and the XSD remains incomplete.',
  'Sauberes Raster': 'Clean grid',
  'Alle Kästchen sind zugeordnet – das PDF enthält ein erzeugtes Raster mit Symbolen.':
    'All cells are assigned – the PDF contains a generated grid with symbols.',
  'Alle Kästchen sind zugeordnet – das PDF enthält das begradigte Bild.':
    'All cells are assigned – the PDF contains the straightened image.',
  'Begradigtes Bild': 'Straightened image',
  'Noch {unassigned} von {total} Kästchen sind nicht zugeordnet – das PDF enthält das begradigte Bild und die XSD ist unvollständig.':
    '{unassigned} of {total} cells are not assigned yet – the PDF contains the straightened image and the XSD is incomplete.',
  'PDF wird erstellt …': 'Creating PDF …',
  'PDF exportieren': 'Export PDF',
  'PDF „{name}“ wurde exportiert.': 'PDF “{name}” was exported.',
  'PDF konnte nicht erstellt werden.': 'PDF could not be created.',
  'Die XSD fasst alle Chartbilder des Projekts in einer Datei zusammen.':
    'The XSD combines all chart images of the project into one file.',
  'XSD-Anordnung': 'XSD layout',
  'Bestimmt die Anordnung der Stickvorlagen in der exportierten XSD.':
    'Determines how the chart images are arranged in the exported XSD.',
  'Layout ändern': 'Change layout',
  'XSD-Layout': 'XSD layout',
  'Tippe ein Bild an und danach auf ein Kästchen, um es zu verschieben. Tippst du auf ein belegtes Kästchen, werden die Plätze getauscht.':
    'Tap an image and then a cell to move it. Tapping another occupied cell swaps their positions.',
  'Spalte hinzufügen': 'Add column',
  'Zeile hinzufügen': 'Add row',
  '{name}, Zeile {row}, Spalte {column}': '{name}, row {row}, column {column}',
  'Leeres Kästchen, Zeile {row}, Spalte {column}': 'Empty cell, row {row}, column {column}',
  'Ausgewählt: {name}. Jetzt ein Zielkästchen antippen.':
    'Selected: {name}. Now tap a target cell.',
  'XSD mit allen Chartbildern exportieren': 'Export XSD with all chart images',
  'Für den XSD-Export muss zuerst mindestens ein Kästchen zugeordnet werden.':
    'At least one cell must be assigned before exporting XSD.',
  'XSD exportieren': 'Export XSD',
  'XSD wird erstellt …': 'Creating XSD …',
  'XSD „{name}“ wurde exportiert.': 'XSD “{name}” was exported.',
  'XSD konnte nicht erstellt werden.': 'XSD could not be created.',
  'Bilddatei für „{name}“ wurde nicht gefunden.': 'Image file for “{name}” was not found.',
  'Farbe als Icon': 'Color as icon',
  'Farb-Presets': 'Color presets',
  'Farbe {name}': 'Color {name}',
  'Freie Farbe': 'Custom color',
  'Hex-Farbe': 'Hex color',
  Farbe: 'Color',
  'Ungültiger Hex-Wert (z. B. #D32F2F)': 'Invalid hex value (e.g. #D32F2F)',
  Schwarz: 'Black',
  Grau: 'Gray',
  Weiß: 'White',
  Braun: 'Brown',
  Beige: 'Beige',
  Rot: 'Red',
  Lachs: 'Salmon',
  Orange: 'Orange',
  Gelb: 'Yellow',
  Oliv: 'Olive',
  Grün: 'Green',
  Türkis: 'Teal',
  Hellblau: 'Light blue',
  Blau: 'Blue',
  Violett: 'Purple',
  Pink: 'Pink',
};

function isLocale(value: string | null): value is Locale {
  return value === 'en' || value === 'de';
}

function loadLocale(): Locale {
  const stored = readLocalStorage(STORAGE_KEY);
  return isLocale(stored) ? stored : DEFAULT_LOCALE;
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

export function getIntlLocale(): string {
  return getLocale() === 'de' ? 'de-DE' : 'en-US';
}

function initDocumentLocale(): void {
  applyDocumentLocale(getLocale());
}

initDocumentLocale();

export function setLocale(next: Locale, persist = true): void {
  if (!isLocale(next)) return;
  currentLocale = next;
  applyDocumentLocale(next);
  if (persist) writeLocalStorage(STORAGE_KEY, next);
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const template = currentLocale === 'de' ? key : (EN[key] ?? key);
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
    name in vars ? String(vars[name]) : `{${name}}`,
  );
}
