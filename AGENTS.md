# Arbeitsregeln für dieses Projekt

## Git

- Commits dürfen jederzeit gesetzt werden, wenn es sinnvoll ist (z. B. nach
  abgeschlossenen, geprüften Änderungen).
- Pushen nur auf ausdrückliche Anweisung durch den Nutzer.
- Andere schreibende Git-Operationen (`merge`, `rebase`, `reset`, `checkout`,
  `clean` …) nur auf ausdrückliche Anforderung durch den Nutzer.

## Sprache

- Code-Kommentare und `README.md` sind auf Englisch.
- Alle anderen `.md`-Dokumente (z. B. `REQUIREMENTS.md`, `ARCHITECTURE.md`)
  bleiben auf Deutsch.

## Architektur & Technik

- Die Anwendung ist plattformagnostisch, leichtgewichtig und läuft im Browser.
- Es gelten hohe, sinnvolle Software-Engineering-Standards (Lesbarkeit,
  Tests, Typisierung, klare Schnittstellen, angemessene Abhängigkeiten).
- Modularer Aufbau: Domäne, Anwendungslogik und UI sind getrennt und einzelne
  Module sind einfach austauschbar oder erweiterbar.
- Code muss maintainable sein: einfache Lösungen bevorzugen, keine
  unnötige Komplexität, konsistente Struktur und Benennung.
- Code-Kommentare nur dort, wo sie Zweck, Annahmen oder nicht offensichtliche
  Entscheidungen erklären – nicht übertreiben und nicht den Code wiederholen.

## Datenmengen & Sync-Performance

- Große oder abgeleitete Daten (Bildbytes, gerenderte/begradigte Bilder,
  Vorschauen, Icons) nicht unnötig in `project_json`/`history_json` einbetten;
  sie gehören in IndexedDB-Blobs bzw. Supabase Storage, im Projekt-JSON nur
  IDs/Metadaten. Bei neuen Features prüfen, ob Data-URLs ausgelagert oder
  referenziert werden können.
- Verlauf klein halten: maximal 30 Aktionen pro Richtung, keine vollständigen
  Projekt-Snapshots oder großen Data-URLs pro Patch, wenn eine kompakte
  Patch-/Referenzlösung möglich ist.
- Supabase-Abfragen schlank halten: Listenabfragen nur mit Metadaten und
  benötigten Spalten, große JSONB-Spalten erst pro Projekt nachladen,
  paginieren und große Payloads vor dem Upload komprimieren.
- Neue Sync-Operationen brauchen ein angemessenes Timeout, verständliche
  Fehlermeldungen, Wiederholung über Outbox/Backoff und dürfen die lokale
  Arbeit nie blockieren (local-first).
- Storage-/Sync-/Export-Änderungen mit großen Payloads und langen Historien
  testen; Kompatibilität mit unkomprimierten Altzeilen und älteren Archiven
  erhalten.
- `.csfairy`-Archive als unabhängiges Backup nicht unnötig aufblähen;
  abgeleitete Caches optional halten.
- Bei jedem neuen Feature prüfen: Vergrößert es Projekt-JSON, Verlauf oder
  Supabase-Payloads? Gehört es stattdessen in Blob-/Storage-Speicher? Braucht
  es Kompression, Paginierung, Timeout oder Aufräumlogik?

## UI

- Für Buttons Icons nutzen, wo es verbreitet und sinnvoll ist (z. B. Schließen,
  Löschen, Umbenennen, Vollbild).
- Icon-only-Buttons brauchen `aria-label` und `title`, damit der ursprüngliche
  Text als Tooltip und für Screenreader erhalten bleibt.
- Farben müssen farbenblindfreundlich gewählt werden (z. B. Okabe-Ito-Palette)
  und ausreichend Kontrast zum Hintergrund bieten.
- Neue Symbolformen für die Vektor-Symbolbibliothek: zuerst eine Vorschau
  zeigen und erst nach ausdrücklicher Bestätigung anlegen.
- Zustände und Markierungen nicht nur über Farbe unterscheiden, sondern
  zusätzlich über Form, Randstil (durchgezogen/gestrichelt), Muster oder
  Beschriftung.
- Bei neuen oder geänderten Farbcodierungen die zugehörige Legende bzw.
  Hinweistexte mit aktualisieren.
