export type ChangelogLocale = 'en' | 'de';
export type ChangelogCategoryId = 'added' | 'improved' | 'fixed';
export type ChangelogChanges = Partial<Record<ChangelogCategoryId, readonly string[]>>;

export interface ChangelogRelease {
  version: string;
  date: string;
  changes: Record<ChangelogLocale, ChangelogChanges>;
}

export const CHANGELOG_CATEGORIES: readonly ChangelogCategoryId[] = ['added', 'improved', 'fixed'];

/** Newest release first. Keep the current package.json version at the top. */
export const CHANGELOG_RELEASES: readonly ChangelogRelease[] = [
  {
    version: '1.6.0',
    date: '2027-01-01',
    changes: {
      en: {
        added: [
          'Legend reference preview while reviewing scanned key-legend candidates, including zoom and visible scan-region boundaries.',
          'Loupe for selected corner, wave and intersection points, plus a show-password button in cloud sync sign-in.',
          'Parking flosses on unmarked cells that are not assigned to any floss.',
        ],
        improved: [
          'Grid editing and touch interactions are clearer and smoother, with reliable dragging and iOS gesture handling.',
          'Rectified chart images are sharper and larger, processed in bounded background tiles.',
          'The editor starts and renders faster through dynamic loading and leaner overlay, symbol-analysis and sync processing.',
        ],
        fixed: [
          'Legend previews stay sharp when zoomed, keep clipped scan-region boundaries visible and no longer let candidates peek through sticky headers.',
          'Cloud sync, project archives and image imports are better protected against corrupted data, oversized payloads and secret leakage.',
          'Copied XSD layouts keep their image references, and grid mode buttons preserve their active state.',
        ],
      },
      de: {
        added: [
          'Legenden-Referenz beim Prüfen gescannter Legenden-Kandidaten, inklusive Zoom und sichtbarer Grenzen des Scanbereichs.',
          'Lupe für ausgewählte Ecken-, Wellen- und Kreuzungspunkte sowie ein Passwort-Augensymbol bei der Cloud-Anmeldung.',
          'Garne können auch auf unmarkierten Kästchen geparkt werden, die keinem Garn zugeordnet sind.',
        ],
        improved: [
          'Rasterbearbeitung und Touch-Bedienung sind klarer und flüssiger, mit zuverlässigem Ziehen und iOS-Gestenerkennung.',
          'Begradigte Rasterbilder sind schärfer und höher aufgelöst und werden in begrenzten Kacheln im Hintergrund verarbeitet.',
          'Der Editor startet und rendert schneller durch dynamisches Laden sowie schlankere Overlay-, Symbolanalyse- und Sync-Verarbeitung.',
        ],
        fixed: [
          'Legendenvorschauen bleiben beim Zoomen scharf, zeigen abgeschnittene Bereichsgrenzen und lassen keine Kandidaten durch fixierte Kopfzeilen scheinen.',
          'Cloud-Sync, Projektarchive und Bildimporte sind besser gegen beschädigte Daten, übergroße Datenmengen und das Offenlegen von Zugangsdaten geschützt.',
          'Kopierte XSD-Layouts behalten ihre Bildverweise, und die Modus-Schaltflächen des Rasters behalten ihren aktiven Zustand.',
        ],
      },
    },
  },
  {
    version: '1.5.1',
    date: '2026-12-29',
    changes: {
      en: {
        added: [
          'In-app changelog: click the version in the footer to see bundled, bilingual release notes with a new-changes indicator.',
        ],
        fixed: [
          'Automatic parking advance now moves to the next unmarked assigned cell to the right first, then to the next row.',
        ],
      },
      de: {
        added: [
          'Changelog in der App: Klick im Footer auf die Version, um die mitgelieferten zweisprachigen Änderungen mit Hinweis auf neue Versionen zu sehen.',
        ],
        fixed: [
          'Das automatische Weiterrücken geparkter Garne springt jetzt zuerst nach rechts zum nächsten unmarkierten zugeordneten Kästchen und dann in die nächste Zeile.',
        ],
      },
    },
  },
  {
    version: '1.5.0',
    date: '2026-12-29',
    changes: {
      en: {
        added: [
          'Park flosses in Marking with a diamond marker, a Parked list in the sidebar and an optional automatic advance to the next unmarked assigned cell.',
        ],
        improved: [
          'Assignment starts without an active floss: clicking an assigned cell or triangle activates its floss, while clicking an unassigned cell creates one.',
          'Update checks now run while the app is open and after returning to the foreground or reconnecting; after Later, background checks pause until the next start or the project overview.',
        ],
        fixed: ['Removed assignment cells stay dismissed as candidates instead of reappearing.'],
      },
      de: {
        added: [
          'Garne im Bereich Markieren mit einer Raute parken, einer Parkliste in der Seitenleiste und optionalem automatischem Weiterrücken zum nächsten unmarkierten zugeordneten Kästchen.',
        ],
        improved: [
          'Die Zuordnung startet ohne aktives Garn: Ein Klick auf ein zugeordnetes Kästchen oder Dreieck aktiviert dessen Garn, ein Klick auf ein nicht zugeordnetes Kästchen legt eines an.',
          'Update-Prüfungen laufen jetzt, während die App geöffnet ist, sowie bei Rückkehr in den Vordergrund oder nach erneuter Verbindung; nach „Später“ pausieren die Hintergrundprüfungen bis zum nächsten Start oder zur Projektübersicht.',
        ],
        fixed: [
          'Entfernte Zuordnungen bleiben als Kandidaten verworfen und erscheinen nicht erneut.',
        ],
      },
    },
  },
  {
    version: '1.4.1',
    date: '2026-12-27',
    changes: {
      en: {
        added: ['Floating undo and redo controls on touch devices in the Assignment tab.'],
        improved: [
          'Grid line numbers stay visible while zooming, and the image viewport on iPad stays clear of sticky toolbars.',
          'Assignment and touch zoom controls are more stable and smoother.',
        ],
        fixed: ['Extracted floss icons are shown reliably on iPad.'],
      },
      de: {
        added: [
          'Schwebende Rückgängig-/Wiederholen-Schaltflächen für Touch-Geräte im Bereich Zuordnung.',
        ],
        improved: [
          'Zeilennummern im Raster bleiben beim Zoomen sichtbar, und die Bildansicht auf dem iPad bleibt frei von fixierten Werkzeugleisten.',
          'Der Bereich Zuordnung sowie die Touch-Zoomsteuerung sind stabiler und flüssiger.',
        ],
        fixed: ['Extrahierte Garn-Icons werden auf dem iPad zuverlässig angezeigt.'],
      },
    },
  },
  {
    version: '1.4.0',
    date: '2026-12-27',
    changes: {
      en: {
        added: [
          'Install cs-fairy as an app (PWA) in supported browsers, with an offline app shell and local editing, HEIC import, OCR legend extraction and exports.',
          'Separate Local and Cloud app variants with their own names, icons and storage.',
        ],
      },
      de: {
        added: [
          'cs-fairy in unterstützten Browsern als App (PWA) installieren – mit Offline-App-Shell sowie lokalem Bearbeiten, HEIC-Import, OCR-Legendenextraktion und Exporten.',
          'Getrennte Local- und Cloud-App-Varianten mit eigenen Namen, Icons und lokalem Speicher.',
        ],
      },
    },
  },
  {
    version: '1.3.0',
    date: '2026-12-27',
    changes: {
      en: {
        improved: [
          'Cloud backups are better protected by encryption at rest and a 30-day cleanup for deleted projects and their cloud files.',
          'The footer now shows the app version and links directly to the matching commit.',
        ],
      },
      de: {
        improved: [
          'Cloud-Sicherungen werden durch Verschlüsselung im Ruhezustand und eine 30-tägige Bereinigung gelöschter Projekte samt Cloud-Dateien besser geschützt.',
          'Der Footer zeigt jetzt die App-Version und verlinkt direkt auf den passenden Commit.',
        ],
      },
    },
  },
  {
    version: '1.2.2',
    date: '2026-12-27',
    changes: {
      en: {
        added: [
          'Context-aware help links open the matching wiki guide for the project overview or active editor step.',
        ],
        fixed: [
          'Missing English translations and several editor and end-to-end test issues were fixed.',
        ],
      },
      de: {
        added: [
          'Kontextbezogene Hilfe-Links öffnen den passenden Wiki-Leitfaden für die Projektübersicht oder den aktiven Editor-Schritt.',
        ],
        fixed: [
          'Fehlende englische Übersetzungen sowie mehrere Editor- und End-to-End-Testprobleme wurden behoben.',
        ],
      },
    },
  },
  {
    version: '1.2.0',
    date: '2026-12-26',
    changes: {
      en: {
        added: [
          'Colored chart mode with color-aware symbol candidate search.',
          'Support for stacked legend layouts and separate strand counts for blend flosses.',
          'Color swatch icons with presets and custom colors, plus more vector symbols.',
          'Image rotation in the Images tab.',
        ],
        improved: [
          'Grid editing, icon recognition and the floss sidebar received usability fixes; the active floss display is consistent in Assignment and Marking.',
        ],
      },
      de: {
        added: [
          'Farbiger Chartmodus mit farbbewusster Symbol-Kandidatensuche.',
          'Unterstützung für übereinanderliegende Legenden und separate Fadenzahlen für Blend-Garne.',
          'Farbfelder als Garn-Icons mit Presets und eigenen Farben sowie weitere Vektorsymbole.',
          'Bilder im Bereich Bilder drehen.',
        ],
        improved: [
          'Rasterbearbeitung, Symbolerkennung und Garn-Seitenleiste wurden verbessert; die Anzeige des aktiven Garns ist in Zuordnung und Markieren einheitlich.',
        ],
      },
    },
  },
  {
    version: '1.1.0',
    date: '2026-12-25',
    changes: {
      en: {
        added: ['HEIC/HEIF image import using a bundled offline decoder.'],
        improved: [
          'Clearer assignment actions, a collapsible floss sidebar, a sticky assignment legend and more reliable interaction on desktop, touch and iPad.',
          'Unified design tokens with improved keyboard and screen-reader accessibility.',
        ],
      },
      de: {
        added: ['HEIC-/HEIF-Import über einen mitgelieferten Offline-Decoder.'],
        improved: [
          'Klarere Zuordnungsaktionen, einklappbare Garn-Seitenleiste, fixierte Zuordnungslegende und zuverlässigere Bedienung auf Desktop, Touch und iPad.',
          'Einheitliche Design-Tokens sowie verbesserte Tastatur- und Screenreader-Bedienung.',
        ],
      },
    },
  },
  {
    version: '1.0.0',
    date: '2026-12-24',
    changes: {
      en: {
        added: [
          'Local-first project workflow with IndexedDB storage, image import, grid alignment, non-destructive straightening, floss assignment with 3/4 stitches, marking and statistics.',
          'PDF and Pattern Maker XSD export, .csfairy backup/import and optional Supabase cloud sync.',
          'German and English interface, dark and light themes, and keyboard shortcuts.',
        ],
      },
      de: {
        added: [
          'Lokaler Projekt-Workflow mit IndexedDB-Speicherung, Bildimport, Rasterausrichtung, nicht-destruktiver Begradigung, Garnzuordnung mit 3/4-Stichen, Markieren und Statistiken.',
          'PDF- und Pattern-Maker-XSD-Export, .csfairy-Sicherung/Import und optionaler Supabase-Cloud-Sync.',
          'Deutsche und englische Oberfläche, dunkles und helles Design sowie Tastaturkürzel.',
        ],
      },
    },
  },
];
