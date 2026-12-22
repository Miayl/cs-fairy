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
| Canvas/Interaktion | HTML Canvas 2D + Pointer Events |
| Schwere Berechnung | Web Worker / OffscreenCanvas |
| Bilderkennung | Komplett im Browser, hinter einer austauschbaren Schnittstelle |
| Zustand & Undo/Redo | Eigene Domänenmodule + Command-/History-Pattern |
| Lokale Persistenz | IndexedDB (Bilder als Blobs) |
| Cloud-Sync | Supabase Free (Auth, Postgres, Storage) |
| PWA | Manifest + Service Worker |
| Tests | Vitest (Unit), Playwright mit Firefox (E2E) |
| Qualität | TypeScript strict, Lint/Format-Tool |

## Sync & Speicherung

- **Local-first:** IndexedDB ist die lokale Quelle. Jede Eingabe wird sofort
  lokal gespeichert.
- **Synchronisation:** Hintergrund-Sync mit Supabase Free; Zugriff über einen
  austauschbaren `SyncAdapter`, damit der Anbieter später wechselbar bleibt.
- **Auth:** Supabase Auth; jeder Nutzer sieht nur seine eigenen Projekte.
- **Datenaufteilung:** Projektmetadaten in Postgres, Bilder im Supabase
  Storage. Bilder werden zur Speicherersparnis sinnvoll komprimiert.
- **Konfliktbehandlung:** Einzelnutzer-Szenario mit einfacher
  Revisions-/Last-Write-Wins-Logik; bei Bedarf später durch CRDTs ersetzbar.
- **Grenzen des Free-Tarifs:** 1 GB Dateispeicher, max. 50 MB pro Datei,
  Pause nach 1 Woche Inaktivität (im Dashboard fortsetzbar).

## Bilderkennung

- Läuft vollständig im Browser (Web Worker), keine Serverabhängigkeit.
- Austauschbare Erkennungs-Schnittstelle; initial Ähnlichkeitsvergleich
  normierter Kästchen-Ausschnitte.
- Threshold standardmäßig 80 %, einstellbar und gespeichert.

## Vorgesehene Modulstruktur

- `src/domain` – reine Domänenmodelle und -logik (Projekte, Grid, Floss)
- `src/features` – Fachmodule (Bilder, Raster, Zuordnung, Markieren)
- `src/lib` – Infrastruktur (Persistenz, Sync, Bilderkennung, Geometrie)
- `src/ui` – wiederverwendbare UI-Komponenten
