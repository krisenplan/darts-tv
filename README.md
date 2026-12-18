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
| Zurück | – | Aufnahme zurücknehmen / Menü schließen |
| Menü | – | Spielmenü (Erkennung zurücksetzen, neues Match, Spiel beenden) |
| Menü lange drücken | Adresse von Home Assistant ändern | |
| Zurückspulen ⏪ | Seite neu laden | Seite neu laden |

Die App lädt die Seite außerdem von selbst neu, wenn sie länger als 30 Sekunden im Hintergrund war. Auf der Seite gibt es oben rechts den Knopf „↻ Neu laden“.
