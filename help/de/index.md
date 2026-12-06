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

Jede Ebene hat eine Einstellung **Design** mit mehreren Darstellungen: „Läuft
gerade“ als Karte, schmale Leiste oder nur Text; das Cover als Quadrat, gerahmt
oder als drehende Schallplatte; der Titel einzeilig, zweizeilig oder als Pille;
die Wünsche als nummerierte Liste, als Karten oder nur der nächste Song. Farben
und Schrift bleiben beim Wechseln erhalten. Mit **Code bearbeiten** änderst du
Template und CSS selbst (Details in der vspark-Hilfe zu Widgets).

## Wiedergabe steuern {#control}

Spotify bringt **Schritte** in den Bereich unten (**Schritte** → **Spotify**):
Wiedergabe / Pause, nächster und vorheriger Titel, Lautstärke, Liken, zur
Playlist hinzufügen, Überspringen und Wünsche leeren. Kombiniere sie mit jedem
Auslöser – einem Hotkey, einem Chat-Befehl, einer Kanalpunkte-Belohnung, einem
benannten Auslöser. In Graphen gibt es dasselbe als **Spotify**-Knoten.

## Songwünsche {#requests}

Füge die fertige Aktion **Songwünsche (!sr)** hinzu (Bereich unten: **Aktionen** →
**Spotify**) – Zuschauer tippen `!sr Songname` oder fügen einen Spotify-Link
ein. Für Kanalpunkte füge **Songwunsch-Belohnung** hinzu und trage den Namen
der Belohnung ein; der Text des Zuschauers ist der Song. Der Schritt
**Songwunsch** funktioniert mit jedem Auslöser. Sein *Song* wird mit
Platzhaltern für das geschrieben, was der Auslöser liefert: standardmäßig
`${message}`, ein fester Song bei einem Hotkey oder `${payload.song}` für einen
benannten Auslöser, der mit einem Feld `song` gesendet wurde. *Zuschauer*
funktioniert genauso (standardmäßig `${user}`).

Wünsche warten in vsparks eigener Warteschlange, und der nächste ist immer
schon an Spotify übergeben, damit er direkt nach dem aktuellen Song läuft.
Spotify kann keine Songs aus seiner Warteschlange entfernen, deshalb wird immer
nur ein Wunsch übergeben; alle anderen lassen sich frei entfernen und umsortieren.

Wird der Wunsch entfernt, der schon in Spotifys Warteschlange steht
(`!wrongsong`, ein Mod oder „Wünsche leeren“), überspringt vspark ihn, sobald er
startet – er ist dann etwa eine Sekunde zu hören – und der Wunsch danach läuft
stattdessen. Leerst oder änderst du Spotifys Warteschlange in der Spotify-App,
merkt vspark das beim nächsten Songwechsel und übergibt den nächsten Wunsch.

Regeln des Schritts: Wünsche pro Zuschauer, maximale Songlänge, Länge der
Warteschlange, explizite Songs und eine Sperrliste. Wer den Befehl nutzen darf
und die Abklingzeiten (für alle, pro Zuschauer) sind Optionen der Aktion. Die
fertigen Aktionen starten ohne Abklingzeit für alle, damit der Wunsch eines
Zuschauers nie den eines anderen blockiert.

## Chat-Befehle {#chat-commands}

Jeder Befehl ist eine eigene fertige Aktion – füge die gewünschten über den Tab
**Spotify** im Aktionsbereich hinzu. Jede besteht aus einem Chat-Befehl als
Auslöser und einem Spotify-Schritt; du kannst also den Befehl umbenennen oder
den Auslöser tauschen (etwa einen Hotkey für *Song überspringen*):

| Aktion | Befehl (Standard) | Was er tut |
|---|---|---|
| **Aktueller Song** | `!song` | Antwortet mit dem aktuellen Song |
| **Falscher Song** | `!wrongsong` | Entfernt den letzten Wunsch des Zuschauers |
| **Wunsch entfernen** | `!srremove 3` | Entfernt Wunsch Nummer 3 (Mods) |
| **Warteschlange zeigen** | `!queue` | Listet die nächsten Wünsche |
| **Song überspringen** | `!skip` | Überspringt den aktuellen Song (Mods) |

Aktionen aus früheren Spotify-Versionen werden beim Start von vspark umgewandelt;
die frühere Sammel-Aktion **Spotify-Chat-Befehl** wird entfernt – füge die
Befehle, die du genutzt hast, neu hinzu.

## Fehlerbehebung {#troubleshooting}

- **„Spotify Premium is required"** – die Wiedergabesteuerung braucht Premium.
- **„Spotify is not playing on any device"** – öffne Spotify, starte einmal
  die Wiedergabe und versuche es erneut.
- **Konto zeigt „Neu anmelden"** – klicke in den Konten auf **Neu verbinden**.
