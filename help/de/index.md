# Spotify

Zeige, was auf Spotify läuft, steuere die Wiedergabe über Aktionen und Graphen
und lass Zuschauer Songs wünschen.

## Konto verbinden {#account}

Öffne **Konten** und füge **Spotify** hinzu. Spotify lässt Apps nur über eine
selbst registrierte App auf Konten zugreifen:

1. Gehe auf developer.spotify.com/dashboard und lege eine App an (beliebiger
   Name).
2. Trage die im Dialog angezeigte Redirect-URI unter **Redirect URIs** ein. Sie
   beginnt mit `http://127.0.0.1:` – `localhost` akzeptiert Spotify nicht.
3. Kopiere die **Client-ID** in den Dialog und klicke auf **Verbinden**.

Den aktuellen Song anzeigen geht mit jedem Konto. Wiedergabesteuerung und
Songwünsche brauchen **Spotify Premium**, und Spotify muss auf einem Gerät
geöffnet sein.

Konten gehören zu einem Projekt, wie Twitch-Konten. Jedes Projekt nutzt ein
Spotify-Konto.

## Ebenen {#layers}

Aus der Ebenen-Palette:

- **Läuft gerade** – Cover, Titel, Künstler, Fortschrittsbalken und wer den
  Song gewünscht hat.
- **Song-Cover** – nur das Albumcover.
- **Songtitel** – nur der Titel, wahlweise mit Künstler.
- **Songwünsche** – die nächsten Wünsche in der Warteschlange.

Alle können bei pausierter Wiedergabe ausgeblendet werden (**Deckkraft bei
Pause**; 0 blendet sie aus).

## Wiedergabe steuern {#control}

Jede Aktion mit Reaktion (Hotkey, Chat-Stichwort, Stichwort-Combo, Einlösung,
Benannter Trigger) bietet Spotify-Reaktionen an: Wiedergabe / Pause, nächster
und vorheriger Titel, Lautstärke, Liken, zur Playlist hinzufügen, Überspringen
und Wünsche leeren. In Graphen gibt es dasselbe als **Spotify**-Knoten.

## Songwünsche {#requests}

Lege eine Aktion **Songwunsch** an. Sie kann durch einen Chat-Befehl (`!sr
Songname` oder ein Spotify-Link), eine Kanalpunkte-Belohnung (die Nachricht des
Zuschauers ist der Song) oder einen benannten Trigger ausgelöst werden.

Wünsche warten in vsparks eigener Warteschlange, und der nächste ist immer
schon an Spotify übergeben, damit er direkt nach dem aktuellen Song läuft.
Spotify kann keine Songs aus seiner Warteschlange entfernen, deshalb wird immer
nur ein Wunsch übergeben; alle anderen lassen sich frei entfernen und umsortieren.

Wird der Wunsch entfernt, der schon in Spotifys Warteschlange steht
(`!wrongsong`, ein Mod oder „Wünsche leeren“), überspringt vspark ihn, sobald er
startet – er ist dann etwa eine Sekunde zu hören – und der Wunsch danach läuft
stattdessen. Leerst oder änderst du Spotifys Warteschlange in der Spotify-App,
merkt vspark das beim nächsten Songwechsel und übergibt den nächsten Wunsch.

Einstellbare Regeln: Wünsche pro Zuschauer, maximale Songlänge, Länge der
Warteschlange, explizite Songs, eine Sperrliste, eine Abklingzeit für alle und
eine pro Zuschauer sowie wer den Befehl nutzen darf.

## Chat-Befehle {#chat-commands}

Jeder Befehl ist eine eigene Aktion – füge die gewünschten über den Tab
**Spotify** im Aktionsbereich hinzu:

| Aktion | Befehl (Standard) | Was er tut |
|---|---|---|
| **Aktueller Song** | `!song` | Antwortet mit dem aktuellen Song |
| **Falscher Song** | `!wrongsong` | Entfernt den letzten Wunsch des Zuschauers |
| **Wunsch entfernen** | `!srremove 3` | Entfernt Wunsch Nummer 3 (Mods) |
| **Warteschlange zeigen** | `!queue` | Listet die nächsten Wünsche |
| **Song überspringen** | `!skip` | Überspringt den aktuellen Song (Mods) |

## Fehlerbehebung {#troubleshooting}

- **„Spotify Premium is required"** – die Wiedergabesteuerung braucht Premium.
- **„Spotify is not playing on any device"** – öffne Spotify, starte einmal
  die Wiedergabe und versuche es erneut.
- **Konto zeigt „Neu anmelden"** – klicke in den Konten auf **Neu verbinden**.
