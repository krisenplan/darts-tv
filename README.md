# Darts TV

Vollbild-Darts für den Fire TV: zeigt die Darts-Seite aus Home Assistant (HomeDarts für Autodarts) und reicht die Tasten der Fernbedienung durch.

## Teile

- `ha/darts-tv-card.js`: die Home-Assistant-Karte (Spiel einrichten, Anzeigetafel, Fernbedienungs-Steuerung).
- `app/`: die Android-App für den Fire TV (WebView im Vollbild).
- `.github/workflows/build.yml`: baut bei jedem Push die APK und legt sie im Release „latest“ ab.

## Fernbedienung

| Taste | Einrichtung | Im Spiel |
|---|---|---|
| Steuerkreuz | zwischen Feldern springen, ◀ ▶ ändert Einstellungen | zwischen Knöpfen springen |
| OK | auswählen / starten | Knopf auslösen |
| Play/Pause | – | nächster Spieler |
| Zurück | – | Hauptmenü (Spiel läuft weiter) / Menü schließen; zweimal schnell hintereinander schließt die App |
| – | – | Nach dem 3. Dart sagt die App die Summe der Aufnahme auf Deutsch an („Sprache aus“ oben schaltet die Ansagen ab, die Töne bleiben) |
| – | – | Nach dem Ziehen der Pfeile sagt die App an, wer dran ist („Tom, du bist dran“). Kann er auschecken, sagt sie auch den Weg an („Kris, du brauchst noch 144 Punkte: Triple 20, Triple 20, Triple 8“). Die Karte rechnet den kürzesten Weg für den gespielten Out-Modus selbst (Straight bis 180, Double bis 170, Master bis 180). |
| – | – | Bei einem gewonnenen Leg und beim Spielgewinn gratuliert die Stimme („Glückwunsch, Kris! Spiel gewonnen mit 27 Darts“), einmal pro Sieg |
| Menü | – | Spielmenü (Erkennung zurücksetzen, neues Match, Spiel beenden) |
| Menü lange drücken | Adresse von Home Assistant ändern | |
| Zurückspulen ⏪ | Seite neu laden | Seite neu laden |

Die App lädt die Seite außerdem von selbst neu, wenn sie länger als 30 Sekunden im Hintergrund war. Auf der Seite gibt es oben rechts den Knopf „↻ Neu laden“. Die Statusanzeige oben (z. B. „Wirf!“) ist ein Knopf: OK darauf setzt die Erkennung zurück, löst eine hängende Pfeil-Entnahme oder startet die gestoppte Erkennung.


## Start und Anmeldung

Beim ersten Start sucht die App Home Assistant selbst im Heimnetz (Zeroconf). Ändert sich die IP-Adresse, sucht sie beim nächsten Start neu. Bei der Anmeldung „Angemeldet bleiben“ anhaken, dann bleibt die App eingeloggt. Ab Build 10 ist die App immer mit demselben Schlüssel signiert, Updates lassen sich deshalb einfach drüberinstallieren.

## Updates

Die App schaut beim Start nach, ob im Release „latest“ ein neuerer Build liegt, und fragt dann, ob sie ihn installieren soll. Von Hand geht das im Hauptmenü über „⬇ App-Update“. Beim ersten Update fragt der Fire TV einmal, ob Darts TV Apps installieren darf; die Installation selbst bestätigt man jedes Mal mit OK.
