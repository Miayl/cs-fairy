# Arbeitsregeln für dieses Projekt

## Git

- Niemals selbstständig committen, pushen oder andere schreibende
  Git-Operationen (`merge`, `rebase`, `reset`, `checkout`, `clean` …)
  ausführen.
- Solche Aktionen nur auf ausdrückliche Anforderung durch den Nutzer.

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
