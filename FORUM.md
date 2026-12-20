ioBroker Prozess-Monitor v4.7.6 — Langzeit-Gesundheitsmonitoring

Ich stelle hier mein Script für ein erweitertes Prozess- und Gesundheitsmonitoring von ioBroker vor, inklusive passendem Grafana-Dashboard für InfluxDB v1 (InfluxQL) und InfluxDB v2 (Flux). Grafana **10.4** (getestet 10.4.10). Zusätzlich gibt es weiterhin das HTML-Dashboard (`DashboardHTML`) für VIS / Jarvis / iQontrol.

Aktuelle Dateien (GitHub, ohne persönliche CONFIG):

- Skript: https://github.com/crunchip77/Systeminfo-Iobroker2/blob/main/Systeminfo-Iobroker2.js
- Grafana InfluxQL: https://github.com/crunchip77/Systeminfo-Iobroker2/blob/main/grafana/iobroker-prozessmonitor-v4.7.2-komplett.json
- Grafana Flux: https://github.com/crunchip77/Systeminfo-Iobroker2/blob/main/grafana/iobroker-prozessmonitor-v4.7.2-flux.json
- Changelog: https://github.com/crunchip77/Systeminfo-Iobroker2/blob/main/CHANGELOG.md
- Release v4.7.6: https://github.com/crunchip77/Systeminfo-Iobroker2/releases/tag/v4.7.6

Screenshots (HTML + Grafana): https://github.com/crunchip77/Systeminfo-Iobroker2/tree/main/docs/screenshots

Nach dem Kopieren in den JavaScript-Adapter: `CONFIG.INFLUXINSTANCE` auf **deine** Instanz setzen, Telegram nur bei Bedarf einschalten. Grafana: nach Import `DS_INFLUXDB`, `DS_INFINITY` und `iobroker_url` in der Variablenleiste wählen.

Das Script nutzt Standard-States wie `system.adapter.*` und `system.host.*` und benötigt keinen zusätzlichen eigenen Adapter. Für Log-Tracking und die Erkennung degradierter Adapter wird `onLog` des JavaScript-Adapters benötigt.

Enthalten sind unter anderem:

- CPU-/RAM-Monitoring aller laufenden Adapter
- Restart-Tracking für Flaky-Adapter und Cron-Restarts
- Memory-Leak- und Deadlock-Erkennung
- Log-Error-/Warn-Tracking und Degraded-Adapter-Bewertung
- Host-, Disk- und Health-Score-Monitoring
- Optionale Telegram-Alarme und REST-Auswertung
- Übersicht über deaktivierte Adapter
- Controller-Meldungen (js-controller 8 / Admin-Glocke)
- Adapter-Updates aus admin.0.info
- Compact-Mode-Zähler und js-controller-RAM
- Audit-Log (letzte Instanz-Änderungen)
- Adapter-Loglevel (debug/silly vergessen, error/off zu still)
- Alarmruhe bei Adapter-Install/Upgrade (Skript bleibt an, keine Fehl-Flaky)

Getestet auf Raspberry Pi, VM, LXC, Docker und Unraid; produktiv läuft es aktuell auf Docker/Unraid. Ziel ist die Früherkennung schleichender Probleme in produktiven ioBroker-Systemen.

**Wichtig:** Nach dem Import des Dashboards bitte zuerst `DS_INFLUXDB`, `DS_INFINITY` und `iobroker_url` oben in der Variablenleiste auswählen. Erst danach liefern alle Panels und REST-Tabellen Daten.

Im Beitrag / Repo:

1. Script v4.7.6
2. Grafana-Dashboard InfluxDB v1 (InfluxQL) — `iobroker-prozessmonitor-v4.7.2-komplett.json`
3. Grafana-Dashboard InfluxDB v2 (Flux) — `iobroker-prozessmonitor-v4.7.2-flux.json`
   Measurement = State-ID, Field `value`, Datasource im Flux-Modus
4. Die für InfluxDB benötigten Datenpunkte; Tabellen und JSON kommen per Infinity über die REST-API
5. Variablen anlegen siehe https://forum.iobroker.net/post/1330170
6. Für Dashboard und Ressourcen die Influx-Einstellungen **je Datenpunkttyp** setzen – nicht global alles gleich

---

### Neu in v4.7.x

- Admin-Glocke: `registerNotification` bei Health/Disk/Flaky/Deadlock/Leak
  Telegram bleibt parallel. `ADMINNOTIFICATIONSKIPTELEGRAM` nur auf `true`, wenn notification-manager die Glocke schon nach Telegram weiterleitet
- Controller-Meldungen als Tabelle; Disk-Telegram nicht doppelt, wenn der Controller bereits `diskSpaceIssues` hat
- Restarts zusätzlich per `on(alive)` (Uptime-Diff bleibt Fallback)
- Compact: RAM=0 nicht als Leak/Top-RAM; extra `HostControllerRamMB`
- `RestartCount24hUnplanned` für Kachel/Grafana (ohne Cron, Host-Welle = 1). `RestartCount24h` bleibt die Roh-Summe
- **Loglevel:** Live-State `system.adapter.*.*.logLevel` — nur debug/silly und error/off (warn zählt nicht, oft Absicht)
- **Adapter-Update:** `system.adapter.*.upload` plus Nachlauf (`CONFIG.ADAPTERUPDATEQUIETMINUTES`, Standard 10 Min) — keine Restart-/Flaky-Alarme, HTML-Banner, Skript nicht stoppen. js-controller/Docker weiter Warmup bzw. `MaintenanceMode`
- Performance: Alive-Selector einmal pro Zyklus, Runtime-States gebündelt, Disabled über `getObjectView`
- Grafana 10.4: InfluxQL- **und** Flux-Dashboard (gleiche Panels)

---

### Influx-Logging — Grundprinzip je Datenpunkttyp

Langsam ändernde Zustände (Booleans, Counts, Error-Flags, Health-Score, Event-Pulse):

- Nur Änderungen aufzeichnen: **an**
- Entprellzeit: 300–1000 ms
- Blockzeit: 0
- „Trotzdem gleiche Werte aufzeichnen“: 600–3600 s
- Minimale Differenz: 0 (bei Booleans / kleinen Zahlen)
- Ergebnis: wenige Punkte, alle Wechsel sauber im Dashboard

Kontinuierliche Messwerte mit Trend (CPU, RAM-MB, Disk-FreeMB, Health-Score):

- Nur Änderungen aufzeichnen: **an**
- Entprellzeit: 500 ms ist ok
- „Trotzdem gleiche Werte“: an den Script-Zyklus anpassen, z. B. 180–300 s
- Minimale Differenz: z. B. 1 % CPU, 5–10 MB RAM, 1 Punkt Health-Score
- Ignoriere 0/Nullwerte: **an**, falls der DP beim Start kurz 0/NULL ist

Pulse-Werte (RestartEventPulse, FlakyEventPulse, …):

- Nur Änderungen: **an**
- Trotzdem gleiche Werte: **0 s**
- Entprellzeit: 100–200 ms
- 0/Null ignorieren: **aus** (sonst siehst du nur die 1)

---

### Neue Datenpunkte v4.7.x — so loggen

Im Script `CONFIG.INFLUXINSTANCE` auf **deine** Influx-Adapter-Instanz setzen (`influxdb.0`, `influxdb.1`, …). Dann schreibt das Script die custom-Settings für die Zahlen-DPs (wie bei `AdapterAnzahl` / `FlakyAdaptersCount`). Leer lassen = Settings selbst im Objekt setzen.

Gilt für InfluxDB **1.x und 2.x** — das ist die Adapter-Instanz, nicht die Server-Version. Grafana: InfluxQL-JSON bei 1.x, Flux-JSON bei 2.x.

JSON-Tabellen **nicht** historisieren (Infinity / REST).

| DP | Typ | Influx? | Einstellung |
| --- | --- | --- | --- |
| `ControllerNotificationsCount` | langsam / Count | ja | Änderungen an, Entprell 500 ms, gleiche Werte 600 s, min. Diff. 1 |
| `AdapterUpdatesCount` | langsam / Count | ja | wie Count |
| `CompactAdapterCount` | langsam / Count | ja | wie Count |
| `RestartCount24hUnplanned` | langsam / Count | ja | wie Count — **Kachel / Grafana-Stat** |
| `RestartCount24h` | langsam / Count | ja (wie bisher) | Roh-Summe aller Restarts; History nicht umdeuten |
| `LogLevelVerboseCount` | langsam / Count | ja | wie Count — debug/silly |
| `LogLevelQuietCount` | langsam / Count | ja | wie Count — error/off (`warn` nicht) |
| `HostControllerRamMB` | kontinuierlich | ja | Änderungen an, Entprell 10 s, gleiche Werte 3600 s, min. Diff. 0 |
| `ControllerNotifications` | JSON | **nein** | Infinity / REST |
| `AdapterUpdates` | JSON | **nein** | Infinity / REST |
| `AuditLogRecent` | JSON | **nein** | Infinity / REST |
| `AdapterLogLevels` | JSON | **nein** | Infinity / REST — Name, Level, Hinweis |
| `AdapterUpdateQuiet` | Boolean | **nein** | nur Anzeige / HTML-Banner |
| `AdapterUpdateQuietAdapters` | JSON | **nein** | welcher Adapter gerade Upload hatte |

Feedback, Tests in anderen Umgebungen und Verbesserungsvorschläge willkommen! 🚀
