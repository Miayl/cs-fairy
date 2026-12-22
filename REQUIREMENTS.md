# Anforderungen – cs-fairy

## Ziel

Browserbasierte Anwendung zur Digitalisierung von Papier-Stickmustern
(Cross-Stitch-Charts). Nutzung am PC und am Tablet; primärer Fokus liegt
zunächst auf Firefox.

## Grundmodell

- Nutzer können **Projekte** anlegen.
- Ein Projekt durchläuft die Schritte **Bilder → Gridding → Tracing → Marking**.
- Jeder Prozessschritt ist wiederholbar (Schritte können erneut ausgeführt
  bzw. wieder betreten werden).
- Papiercharts können aus **mehreren Bildern** bestehen.

## Speicherung & Bearbeitung

- **Jede Eingabe wird gespeichert.**
- **Undo und Redo:** Für jede Eingabe gibt es Undo- und Redo-Buttons.
- **Synchronisation:** Projekte sollen über mehrere Geräte synchronisiert
  werden können.

## 1. Bilder

- Lokale Bilddateien auswählen und dem Projekt hinzufügen.
- Bilder werden in zwei Typen unterschieden:
  - **Chart-Bilder:** Werden durch Gridding, Tracing und Marking bearbeitet und
    markiert.
  - **Key-Bilder:** Dienen ausschließlich als Referenz (z. B. die
    Originallegende) zum Nachschauen. Sie werden weder markiert noch bearbeitet.

## 2. Gridding

Das Gridding besteht aus mehreren Teilschritten:

1. **Grid-Ecken wählen:** Die Ecken des Grids auf einem Bild auswählen.
2. **Grid anlegen:** Zeilen- und Spaltenanzahl angeben. Die Bilderkennung
   liefert einen Initialvorschlag, der angepasst werden kann.
3. **Dicke Linien verschieben:** Charts bestehen aus 10×10-Blöcken, die durch
   dicke Linien getrennt sind. Die dicken Linien des Vorschlags können
   verschoben werden.
4. **Linien wellen:** Da Bilder gewellt sein können, können die Linien
   gebogen/gewellt werden.

Begradigung: Je nach Bildqualität ist eine Begradigung des Bildes in mehreren
Schritten nötig. Nach Schritt 1, 3 und 4 wird das Bild begradigt (nicht nach
Schritt 2).

## 3. Tracing

- **Threads (Fäden) anlegen:** Ein Thread wird einem Kästchen zugeordnet,
  indem ein Symbol auf einem Kästchen angeklickt wird.
- **Thread-Angaben:**
  - Stichart: Cross (Standard), Half, 3/4 sowie weitere existierende
    Sticharten (erweiterbar).
  - Optional: Thread-Nummer.
- **Symbolerkennung:** Automatisch laufende Bilderkennung markiert ähnliche
  Symbole und zeigt sie als Kandidaten an.
  - Der Threshold ist einstellbar und liegt standardmäßig bei **80 %**.
  - Änderungen am Threshold werden gespeichert.
  - Falsche Kandidaten können entfernt werden.
  - Akzeptierte Kandidaten werden als zugehörige Kästchen markiert.
- **Manuelle Zuordnung:** Kästchen können auch manuell hinzugefügt werden.
- **Seitenleiste:** Zeigt die bisher benutzten Threads. Das Icon eines Threads
  ist das zuerst angeklickte Kästchen. Stichart und optionale Thread-Nummer
  sind dort auf einen Blick sichtbar.

## 4. Marking

- Nach dem Tracing kann in den Marking-Schritt gewechselt werden.
- Klick auf einen Thread in der Seitenleiste hebt die zugehörigen Kästchen
  hervor.
- Klick auf ein Kästchen markiert es farbig als „fertig gestitcht“.
- **Flächenmodus:** Es gibt einen Modus, um eine Fläche einzuzeichnen; die
  überstrichenen Kästchen werden als fertig markiert.

## Offene Punkte

- **Speicherung & Sync:** Technische Umsetzung der geräteübergreifenden
  Synchronisation und des Speicherorts.
