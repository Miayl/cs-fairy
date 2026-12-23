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

## UI

- Für Buttons Icons nutzen, wo es verbreitet und sinnvoll ist (z. B. Schließen,
  Löschen, Umbenennen, Vollbild).
- Icon-only-Buttons brauchen `aria-label` und `title`, damit der ursprüngliche
  Text als Tooltip und für Screenreader erhalten bleibt.
- Farben müssen farbenblindfreundlich gewählt werden (z. B. Okabe-Ito-Palette)
  und ausreichend Kontrast zum Hintergrund bieten.
- Zustände und Markierungen nicht nur über Farbe unterscheiden, sondern
  zusätzlich über Form, Randstil (durchgezogen/gestrichelt), Muster oder
  Beschriftung.
- Bei neuen oder geänderten Farbcodierungen die zugehörige Legende bzw.
  Hinweistexte mit aktualisieren.
