# ioBroker Prozess-Monitor (Systeminfo-Iobroker2)

Skript für Langzeit-Gesundheitsmonitoring von ioBroker (js-controller 8 / javascript 10 / admin 8.3), plus Grafana 10.4 (InfluxQL **und** Flux) und HTML-Dashboard im State `DashboardHTML`.

Forum: [Prozess-Monitor Thread](https://forum.iobroker.net/topic/84053)

Aktuelle Version: **v4.7.6**

## Screenshots

HTML-Dashboard (`DashboardHTML`):

![HTML-Dashboard](docs/screenshots/html-dashboard.png)

Grafana — Systemübersicht:

![Grafana Übersicht](docs/screenshots/grafana-uebersicht.png)

Grafana — CPU / Host / Restarts:

![Grafana CPU Host](docs/screenshots/grafana-cpu-host.png)

Grafana — Adapter-Health:

![Grafana Adapter](docs/screenshots/grafana-adapter.png)

Weitere Grafiken: [`docs/screenshots/`](docs/screenshots/).

## Dateien

| Datei | Inhalt |
| --- | --- |
| [`Systeminfo-Iobroker2.js`](Systeminfo-Iobroker2.js) | JavaScript-Adapter-Skript (öffentliche Defaults, ohne Haus-CONFIG) |
| [`grafana/iobroker-prozessmonitor-v4.7.2-komplett.json`](grafana/iobroker-prozessmonitor-v4.7.2-komplett.json) | Grafana 10.4, InfluxDB 1.x (InfluxQL) |
| [`grafana/iobroker-prozessmonitor-v4.7.2-flux.json`](grafana/iobroker-prozessmonitor-v4.7.2-flux.json) | Grafana 10.4, InfluxDB 2.x (Flux) |
| [`FORUM.md`](FORUM.md) | Bedienung, Influx-Logging, Datenpunkte, Copy-Paste fürs Forum |
| [`docs/screenshots/`](docs/screenshots/) | HTML- und Grafana-Grafiken |
| [`CHANGELOG.md`](CHANGELOG.md) | Versionshistorie |

HTML ist **kein** Extra-File: das Skript schreibt `0_userdata.0.Systeminfos.ioBroker.Prozesse.DashboardHTML` (VIS / Jarvis / iQontrol).

Einstellungen, Influx je Datenpunkttyp, neue DPs und die Forum-Beschreibung stehen in [`FORUM.md`](FORUM.md) — diese README nur Installation und Dateien.

## Installation

1. JavaScript-Adapter, neues Skript, Inhalt von `Systeminfo-Iobroker2.js` einfügen.
2. In `CONFIG` mindestens setzen:
   - `INFLUXINSTANCE` — deine Instanz, z. B. `'influxdb.0'` (leer = Script setzt keine Influx-custom-Settings)
   - `TELEGRAMENABLED` / `TELEGRAMUSER` — nur wenn Telegram gewünscht
   - Schwellen (CPU/RAM/Disk) an die eigene Hardware anpassen
3. Speichern und starten. States unter `0_userdata.0.Systeminfos.ioBroker.Prozesse.*`.
4. `onLog()` im JavaScript-Adapter muss aktiv sein (Log-Tracking / Degraded).

## Grafana

Nach dem Import **oben in der Variablenleiste** wählen:

1. `DS_INFLUXDB`
2. `DS_INFINITY` (Plugin [Yesoreyeram Infinity](https://grafana.com/grafana/plugins/yesoreyeram-infinity-datasource/))
3. `iobroker_url` — REST, z. B. `http://192.168.1.10:8093` (Platzhalter im JSON: `http://IOBROKER-IP:8093`)

Measurement (Flux) = State-ID, Field `value`. JSON-Tabellen **nicht** historisieren — die kommen per Infinity/REST.

Influx 1.x **und** 2.x: `CONFIG.INFLUXINSTANCE` ist die **Adapter-Instanz**, nicht die Server-Version. Grafana: InfluxQL-JSON bei 1.x, Flux-JSON bei 2.x.

Welche DPs historisieren, Pulse vs. JSON/REST: siehe [`FORUM.md`](FORUM.md).

## Hinweis zur öffentlichen Kopie

Diese Dateien sind bewusst **ohne** persönliche Werte (`TELEGRAMUSER`, LAN-IP, konkrete Influx-Instanz). Die produktive Haus-Kopie bleibt im privaten Skript-Repo.
