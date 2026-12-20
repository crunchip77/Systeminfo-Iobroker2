# Changelog

## v4.7.6 (20.12.2026) — Adapter-Update-Ruhe

- Alarmruhe bei Adapter-Install/Upgrade: `system.adapter.*.upload` ≠ 0 plus Nachlauf
- `CONFIG.ADAPTERUPDATEQUIETMINUTES` (Standard 10 Min), Skript bleibt aktiv
- keine Restart-Logs, kein Flaky/Telegram/Glocke in dem Fenster
- HTML-Banner „ADAPTER-UPDATE“, States `AdapterUpdateQuiet` / `AdapterUpdateQuietUntil` / `AdapterUpdateQuietAdapters`
- js-controller-Update / Docker-Recreate: weiter Warmup bzw. manueller `MaintenanceMode`
- Zeit vor dem Upload (Instanz schon gestoppt, Upload noch 0) ist nicht abgedeckt

## v4.7.5 (20.12.2026) — Adapter-Loglevel

- Live-Loglevel: `system.adapter.*.*.logLevel` (Admin-Spalte, nicht nur `common.loglevel`)
- nur Abweichungen: debug/silly (zu ausführlich) und error/off (zu still)
- `warn` zählt nicht — bei vielen Adaptern Absicht; per `CONFIG.ADAPTERLOGLEVELQUIET` erweiterbar
- States: `AdapterLogLevels` (JSON), `LogLevelVerboseCount`, `LogLevelQuietCount`
- HTML: Banner, Chips, zwei Kacheln
- Telegram/Admin-Glocke nur bei debug/silly (Cooldown 60 Min)
- Grafana: zwei Stats + Infinity-Tabelle „Loglevel-Abweichungen“

## v4.7.4 (11.12.2026)

- `RestartCount24hUnplanned`: ungeplante Restarts (ohne Cron; viele Adapter gleichzeitig = 1 Host-Welle)
- `RestartCount24h` bleibt die Roh-Summe (Influx-History unverändert)
- HTML-Kachel und Grafana-Stat nutzen Unplanned; Unterzeile zeigt die Summe
- `CONFIG.INFLUXINSTANCE`: eigene Influx-Adapter-Instanz, kein festes `influxdb.1`

## v4.7.0–4.7.3 (11.12.2026)

- js-controller 8 / javascript 10 / admin 8.3
- Admin-Glocke: `registerNotification()` bei Health/Disk/Flaky/Deadlock/Leak
- Controller-Notifications als Tabelle
- Disk-Telegram nicht doppelt bei Controller-`diskSpaceIssues`
- Restarts zusätzlich per `on(alive)`
- Compact-Mode: RAM=0 nicht als Leak; `HostControllerRamMB`
- Adapter-Updates aus `admin.0.info.updatesJson`
- Audit-Log (`system.auditLog`)
- Prefetch: kein `getState` mehr auf Objekte ohne State (keine Warnflut)
- Alive-Selector einmal pro Zyklus, Runtime gebündelt, Disabled über `getObjectView`
- Grafana 10.4 InfluxQL + Flux; HTML-Dashboard um neue Kacheln / Audit ergänzt
