# Kamin

Windows-App (Electron), die KI-Modelle lokal auf dem eigenen PC lädt und benutzt. Als Motor dient llama.cpp, die Modelle kommen von Hugging Face.

## Starten

```
npm install
npm start
```

Den Motor lädt Kamin beim ersten Start. Daten und Modelle liegen in `%USERPROFILE%\Kamin`, mit `KAMIN_HOME` lässt sich der Ordner ändern.

## Computer-Modus

Das Modell kann Dateien ändern, PowerShell-Befehle ausführen und Maus und Tastatur steuern. Lies jede Nachfrage, bevor du sie erlaubst. `Strg+Alt+K` hält das Modell an.

## Was hier fehlt

- Die Oberfläche in `ui/dist` liegt nur gebündelt vor, der ursprüngliche UI-Quellcode ist nicht dabei.
- `kamin-turbo.exe` (bremst andere Programme) und das App-Symbol fehlen. Kamin ist so geschrieben, dass es ohne Turbo läuft.

## Lizenz

Eigener Code: MIT, siehe `LICENSE`. Fremde Teile behalten ihre Lizenz, siehe `LIZENZEN.txt`. Denkzeile und Eingabeleiste basieren auf React Bits (MIT mit Commons Clause, schränkt den Verkauf ein).