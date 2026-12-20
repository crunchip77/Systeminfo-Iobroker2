/*
 * ioBroker-Skript: Systeminfo-Iobroker2
 * ID: script.js.System.Systeminfo-Iobroker2
 * Typ: Javascript/js | Engine: system.adapter.javascript.0
 * Status: aktiv
 */
// ============================================================
// ioBroker Prozess-Monitor / Langzeit-Gesundheitsmonitor
// ============================================================
// Dieses Script überwacht langfristige Stabilität und Gesundheit
// deiner ioBroker-Umgebung.
//
// VORAUSSETZUNGEN
// - Core: js-controller States + JavaScript-Adapter
// - Für Log-Tracking und degradierte Adapter-Erkennung ist onLog()
//   des JavaScript-Adapters erforderlich
// - Optional: Telegram, E-Mail, Pushover (Alarme), REST-API (externer Zugriff)
// - Dashboard: InfluxDB + Grafana empfohlen
//
// Überwacht werden:
// - CPU/RAM der laufenden Adapter
// - Deaktivierte Adapter (Anzahl + Liste)
// - Restarts / Flaky-Adapter / geplante Cron-Restarts
// - Deadlocks / Disconnected Adapter
// - Memory-Leaks
// - Log-Fehler / Warnungen
// - Degradierte Adapter (kritische Error-Rate + Laufzeitauffälligkeiten)
// - Host-System (CPU/RAM, Event Loop Lag)
// - Disk-Nutzung
//
// HINWEISE
// - Nach Deinstallation können vereinzelte States (z. B. *.alive)
//   kurz oder dauerhaft ohne zugehöriges Objekt existieren; das
//   Skript prüft per existsObject() und ruft getObject() nicht auf.
// - Akute Restart-Loops und harte Crashs erkennt primär der
//   js-controller (system.restartLoop / notification-manager)
// - Diese Fälle werden hier bewusst nicht doppelt nachgebaut,
//   um Ressourcen zu sparen
// - Getestet auf Raspberry Pi, VM, LXC, Docker und Unraid
// - Verwendet nur Standard-js-controller-States
//
// DATENPFAD
// - 0_userdata.0.Systeminfos.ioBroker.Prozesse.*
// ============================================================
//
// PLATTFORM: RPi, VM, LXC, Docker, Unraid
// LOG-TRACKING: JavaScript-Adapter mit onLog() erforderlich
// DATENPFAD: 0_userdata.0.Systeminfos.ioBroker.Prozesse.*
// ============================================================

const SCRIPT_VERSION = '4.7.6';

// ============================================================
// CHANGELOG v4.7.6 (20.12.2026)
// ============================================================
// ✅ Adapter-Update-Ruhe: system.adapter.*.upload != 0 + Nachlauf
//    → areAlarmsBlocked (kein Restart-Log, kein Flaky/Telegram)
//    → Dashboard läuft weiter; HTML-Banner „Adapter-Update“
//
// CHANGELOG v4.7.5 (20.12.2026)
// ============================================================
// ✅ Adapter-Loglevel: Live-State system.adapter.*.*.logLevel
//    → nur Abweichungen von CONFIG.ADAPTERLOGLEVELEXPECTED (Standard info)
//    → LogLevelVerboseCount (debug/silly), LogLevelQuietCount (warn/error/off)
//    → JSON AdapterLogLevels für HTML/Grafana; Telegram nur bei verbose
//
// CHANGELOG v4.7.4 (11.12.2026)
// ============================================================
// ✅ RestartCount24hUnplanned: ungeplante Restarts (ohne Cron, Host-Welle = 1)
//    → RestartCount24h bleibt die Roh-Summe (Influx-History unverändert)
//    → HTML/Grafana-Kachel nutzt Unplanned; Unterzeile zeigt die Summe
//
// CHANGELOG v4.7.1 (11.12.2026)
// ============================================================
// ✅ Prefetch: kein getState mehr auf Objekte ohne State-Wert
//    ($() findet z. B. *.eventLoopLag / *.compactMode, states[id]=null → Warnflut)
//    Nur noch alive=true Instanzen; Lag/Compact nicht per Wildcard
//    compactMode aus Instanz-Objekt (common.compact)
//
// CHANGELOG v4.7.0 (11.12.2026)
// ============================================================
// ✅ js-controller 8 / javascript 10:
//    - Admin-Glocke: registerNotification() bei Health/Disk/Flaky/Deadlock/Leak
//    - Controller-Notifications (system.host.*.notifications.*) als Tabelle
//    - Disk-Telegram nur, wenn der Controller keine diskSpaceIssues-Meldung hat
//    - Mode subscribe entfernt (seit Controller 7 tot)
//    - Alive-Selector einmal pro Zyklus
//    - Runtime-States gebündelt (getStates-Wildcard, sonst ein $() je Metrik)
//    - Disabled-Liste über getObjectView('system','instance')
//    - Restarts zusätzlich per on(alive) (Uptime-Diff bleibt Fallback)
//    - Compact-Mode: RAM=0 nicht als Leak/Top-RAM; Host-Controller-RAM extra
//    - Adapter-Updates aus admin.0.info.updatesJson
//    - Audit-Log (system.auditLog) letzte Instanz-Änderungen
//    - Bestehende Grafana-DPs unverändert (nur neue optionale States)
//
// CHANGELOG v4.6.14 (12.10.2026)
// ============================================================
// ✅ AURA Info-Tab: neuer State LastUpdateAnzeige (de-DE, ohne Sekunden)
//    → LastUpdate bleibt ISO für Logik/HTML; Anzeige-DP für Dashboard-Bindings
//    → formatLastUpdateAnzeige(); Sync beim Scriptstart aus bestehendem LastUpdate
//
// CHANGELOG v4.6.13 (05.10.2026)
// ============================================================
// ✅ Memory-Leak: MB/h aus RAM-History korrekt berechnet
//    → calculateGrowthRateAdvanced(): slope (MB/Messpunkt) × (n−1) / Fensterstunden
//    → vorher vertauschte Umrechnung → growthRate zu klein, Severity/Telegram oft leer
// ✅ growthRate für HealthScoresAll / Grafana nur bei isLinear wie Confidence (eff)
//    → max(Regressionsrate, currentCycleRate); ohne linearen Trend keine Peak-Rate
//    → keine neuen States/Schwellen; Telegram weiter nur bei Confidence „high“
//
// CHANGELOG v4.6.12 (03.10.2026)
// ============================================================
// ✅ generateDashboardHTML(): Aura-Platzhalterzeilen (z. B. „Keine Deadlocks“) nicht als Alarm zählen
//    → kein „[object Object]“ mehr im DEADLOCK-Banner
//
// CHANGELOG v4.6.11 (03.10.2026)
// ============================================================
// ✅ Aura jsontable: leere []-Listen zentral in setJsonState → Platzhalterzeile (alle Tabellen-States)
// ✅ ensureJsonStatesAuraCompatible(): migriert bestehendes [] beim Scriptstart
//
// CHANGELOG v4.6.10 (03.10.2026)
// ============================================================
// ✅ Aura jsontable: leeres Array [] gilt dort als „Ungültiges JSON“ → Platzhalterzeile
//    für FlakyAdapters (und leere Degraded/Deadlock/Disconnected-Listen)
//
// CHANGELOG v4.6.9 (03.10.2026)
// ============================================================
// ✅ Aura jsontable: JSON-Tabellen-States mit role:'text' statt 'json'
// ✅ ensureJsonStatesAuraCompatible(): Rolle + Wert als String normalisieren
//
// CHANGELOG v4.6.8 (03.10.2026)
// ============================================================
// ✅ setJsonState() für alle role:'json'-States (Aura jsontable / VIS)
//    → parsebarer JSON-String, role:'json', write:false; Fallback [] / {}
// ✅ initializeStates(): JSON-States starten mit '[]' / '{}' statt '' (Aura: ungültiges JSON)
// ✅ dashGetJSON(): bereits geparste Objekte aus getState().val
//
// CHANGELOG v4.6.7 (04.05.2026)
// ============================================================
// ✅ E-Mail-Benachrichtigung (email-Adapter): parallel zu Telegram/Pushover,
//   gleicher Cooldown, gleiche Alarmtyp-Schalter (EMAIL*ALERT)
//
// CHANGELOG v4.6.6 (20.04.2026)
// ============================================================
// ✅ RAM-Prozent: Bezugsgröße für Docker / Container
//    → RAMPERCENTBASIS: 'cgroup_or_host' | 'host' | 'cgroup' | 'manual'
//      Standard cgroup_or_host: Linux-Cgroup memory.max / limit_in_bytes, sonst
//      hardware totalmem (js-controller Host-Objekt) — vermeidet falsche % in Docker
//    → RAMPERCENTMANUALMB: feste Bezugsgröße in MB (z.B. Compose memory:)
// ✅ Telegram formatRAMAlertMessage: bei Prozent ohne Bezugsgröße Hinweis auf MB-Fallback
//
// CHANGELOG v4.6.5 (20.04.2026)
// ============================================================
// ✅ RAM-Schwellen wahlweise in Prozent oder MB
//    → IOBROKERRAMTHRESHOLDMODE: 'percent' | 'mb'
//    → HOSTRAMTHRESHOLDMODE: 'percent' | 'mb'
//    → Bisheriges Verhalten: beide MODE auf 'mb' setzen
//
// CHANGELOG v4.6.4 (17.04.2026)
// ============================================================
// ✅ HTML-Dashboard Generator (generateDashboardHTML())
//    → optionales Feature, CONFIG.DASHBOARDHTMLENABLED (Standard: true)
//    → State DashboardHTML mit role:'html' für VIS / Jarvis / iQontrol
//    → History-Adapter (influxdb/history/sql) für diesen State deaktiviert
//    → Dirty-Check: wird nur geschrieben wenn sich Inhalt geändert hat
//    → eigener Intervall CONFIG.DASHBOARDHTMLINTERVAL (Standard: 10 Min)
//    → SVG-Sparklines aus memoryHistoryCache (Downsampling auf max. 20 Punkte)
//    → zeigt: Health, CPU, RAM, Host, Disk, Errors, Restarts, Sparklines,
//             Top5-Tabellen, Schwächste Adapter, Alert-Banner, Disabled-Adapter
//
// CHANGELOG v4.6.3 (17.04.2026)
// ============================================================
// ✅ formatCPUAlertMessage() ergänzt → war nicht definiert, Runtime-Fehler bei CPU-Alarm
// ✅ Stats-Zyklus-Cache (statsCycleCache + invalidateStatsCache())
//    → getProcessStats() wird nicht mehr 4–5x pro Adapter pro Zyklus aufgerufen
//    → ~900 getState()-Aufrufe pro Zyklus auf ~225 reduziert
// ✅ $()-Selector einmalig pro updateMonitoring()-Zyklus
//    → aliveSelector wird an getDisabledAdapters() übergeben statt intern neu zu rufen
// ✅ logErrorHistory auf MAX_LOG_ENTRIES_PER_LEVEL = 500 pro Severity begrenzt
//    → verhindert unkontrolliertes RAM-Wachstum bei fehlerreichen Adaptern
// ✅ memoryHistoryCache auf MAX_MEMORY_HISTORY_ENTRIES = 500 Punkte begrenzt
//    → saveMemoryHistory() trimmt via slice(-500)
// ✅ Schedule-Syntax korrigiert: '*/60 * * *' → '*/60 * * * *' (4 → 5 Felder)
//    → cleanupAllLogErrors() wurde vorher nie getriggert
// ✅ purgeOrphanAdapterPersistentData() auf stündlich gedrosselt (war: jeden Zyklus)
//    → spart existsObject()-Aufrufe für alle Map-Keys alle 3 Min
// ✅ setTimeout → setStateDelayed(…, clearRunning=true) für RestartEventPulse + FlakyEventPulse
//    → verhindert Überschneidungen bei mehreren Events im selben Zyklus
//
// CHANGELOG v4.6.2 (14.04.2026)
// ============================================================
// ✅ Pushover-Unterstützung neben Telegram
//    → PUSHOVERENABLE, PUSHOVERINSTANCE, PUSHOVERDEVICE, PUSHOVERTITLE,
//      PUSHOVERPRIORITY; je Alarmtyp eigener Schalter (PUSHOVER*ALERT)
// ✅ Unified sendAlert(): gemeinsamer Cooldown für alle Kanäle
//    → ein Alarm feuert gleichzeitig auf Telegram UND Pushover
// ✅ Alarmtyp-Flags (TELEGRAM*ALERT / PUSHOVER*ALERT) jetzt inside der
//    Sendefunktionen – Call Sites bereinigt
//
// CHANGELOG v4.6.1 (13.04.2026)
// ============================================================
// ✅ Nach Adapter-Deinstallation: kein getObject mehr auf fehlende
//    system.adapter.* Objekte (verwaiste *.alive States)
//    → keine Minuten-Warnung „Object … does not exist"
// ✅ existsObject() des JavaScript-Adapters wird genutzt, falls vorhanden
// ✅ Persistente Maps (Uptime/Log/Memory-History) von gelöschten
//    Adapter-Instanzen bereinigen
//
// CHANGELOG v4.6.0 (20.03.2026)
// ============================================================
// ✅ Konfigurationsbereich komplett neu strukturiert
//    → Benutzerwerte, Schwellwerte und Expertenwerte klar getrennt
// ✅ Benutzer-Checkliste ergänzt
//    → schneller erkennbar, welche Werte angepasst werden sollen
// ✅ Kommentare und Abschnittsüberschriften vereinheitlicht
//    → forumtauglicher, übersichtlicher, leichter wartbar
// ✅ Keine funktionale Logikänderung im Monitoring-Kern
//    → bestehende States, Prüfungen und Features bleiben erhalten
// - Übersicht für deaktivierte Adapter ergänzt: DisabledAdaptersCount und DisabledAdapters
// - Header-Beschreibung entsprechend erweitert
//
// CHANGELOG v4.5.9 (18.03.2026)
// ✅ Persistenz behoben: saveUptimeHistory() jetzt in updateHealthScore()
//    → Letzter Restart-Zyklus wird nicht mehr bei Absturz verloren
// ✅ Schreiblast reduziert: MemoryHistoryAll nur noch gesammelt 1x pro Health-Zyklus
//    → Dirty-Flag + saveAllMemoryHistory() statt pro Adapter
// ✅ Schedule-Syntax korrigiert: Cron-Format + anonyme Funktionen
//    → "schedule callback missing" Errors behoben, 5 korrekte Schedules
// ✅ Cleanup: auditProcessMonitorStates() + setTimeout entfernt
// ✅ Encoding: State-Typ-Mismatch-Logs bereinigt
// ✅ Erste Ausführung sofort + alle Schedules direkt registriert
// ✅ Log-Tracking umgestellt: statt system.adapter.*.logMessage jetzt onLog()
// ✅ Degraded-Monitoring an Live-Log-Verfügbarkeit gekoppelt
// ✅ Kommentare und Header an neue Logquelle angepasst
// ============================================================


// ============================================================
// EMPFOHLENE PROFILE (Konfig-Vorschläge)
// ============================================================
//
// AKTIV: PRODUKTIV-PROFIL (Docker / VM / Unraid – aktueller Stand)
//   - UPDATEINTERVAL:                  180   // Haupt-Update alle 3 min
//   - HEALTHCHECKINTERVAL:              15   // Health / Restart alle 15 min
//   - MEMORYLEAKDETECTIONENABLED:     true
//   - LOGERRORTRACKINGENABLED:        true
//   - DEGRADEDMONITORINGENABLED:      true
//   - DEGRADEDERRORS:                 10
//   - DEGRADEDCPU:                    12
//   - DEGRADEDEVENTLOOPLAG:          100
//   - DISKMONITORINGENABLED:         true   (DISKCHECKINTERVAL: 300 s)
//   - HOSTMONITORINGENABLED:         true   (HOSTCHECKINTERVAL: 30 s)
//   - HEALTHSCOREWARNING:            65
//   - HEALTHSCORECRITICAL:           35
//   - HOSTCPUWARNING:               100
//   - HOSTCPUCRITICAL:              120
//   - IOBROKERRAMTHRESHOLDMODE:  'percent' | 'mb'
//   - RAMPERCENTBASIS / RAMPERCENTMANUALMB (Bezugsgröße für %, v.a. Docker)
//   - RAMWARNINGPCT / RAMCRITICALPCT  (nur percent)
//   - HOSTRAMTHRESHOLDMODE:    'percent' | 'mb'
//   - HOSTRAMFREEWARNINGPCT / HOSTRAMFREECRITICALPCT (nur percent)
//   - HOSTRAMFREEWARNINGMB / HOSTRAMFREECRITICALMB   (nur mb)
//   - DISKWARNINGFREEMB:           2048
//   - DISKCRITICALFREEMB:          1024
//   - TELEGRAMCOOLDOWN:              15
//   - TELEGRAMDEGRADEDCOOLDOWN:     120
//   - TELEGRAMMEMORYLEAKMINCONFIDENCE:'high'
//   - LOGERRORWARNING:                3
//   - LOGERRORCRITICAL:              20
//   - LOGWARNWARNING:                20
//   - LOGWARNCRITICAL:               40
//   - LOGERRORCOOLDOWN:              30
//   - TELEGRAMFLAKYCOOLDOWN:        120
//
// OPTIONAL: MINIMAL-PROFIL (Low-End / Raspi / nur Übersicht)
//   - UPDATEINTERVAL:                  300   // 5 min
//   - HEALTHCHECKINTERVAL:              30   // 30 min
//   - MEMORYLEAKDETECTIONENABLED:    false
//   - LOGERRORTRACKINGENABLED:       false
//   - DISKMONITORINGENABLED:         false
//   - HOSTMONITORINGENABLED:          true   (HOSTCHECKINTERVAL: 100 s)
//
// OPTIONAL: DETAIL-PROFIL (Monitoring-Fokus / starke Hardware)
//   - UPDATEINTERVAL:                   60   // 1 min
//   - HEALTHCHECKINTERVAL:              10
//   - MEMORYLEAKDETECTIONENABLED:     true
//   - LOGERRORTRACKINGENABLED:        true
//   - DISKMONITORINGENABLED:          true
//   - HOSTMONITORINGENABLED:          true   (HOSTCHECKINTERVAL: 30 s)
//   - TELEGRAMCOOLDOWN:                10
//
// HINWEIS
// - Die aktiven Werte stehen im CONFIG-Objekt direkt darunter
// - Zum Wechsel des Profils einfach die entsprechenden Werte
//   in CONFIG anpassen; es gibt keine automatische Umschaltung
// - Das aktive Profil oben soll immer den echten Ist-Stand spiegeln
// ============================================================


// ============================================================
// BENUTZER-CHECKLISTE
// ============================================================
// 1) BASEPATH setzen
// 2) Optional HOSTNAME setzen
// 2b) INFLUXINSTANCE auf deine Influx-Adapter-Instanz (z. B. influxdb.0)
// 3) Monitoring-Schalter prüfen:
//    LOGERRORTRACKINGENABLED, DEGRADEDMONITORINGENABLED,
//    DISKMONITORINGENABLED, HOSTMONITORINGENABLED
// 4) Haupt-Schwellwerte prüfen:
//    CPU/RAM, HOST, DISK, HEALTH, LOGERROR, DEGRADED
// 5) Telegram prüfen:
//    TELEGRAMENABLED, TELEGRAMINSTANCE, TELEGRAMUSER
// 6) Pushover prüfen (optional):
//    PUSHOVERENABLE, PUSHOVERINSTANCE, PUSHOVERDEVICE
// 7) E-Mail prüfen (optional): email-Adapter installieren
//    EMAILENABLED, EMAILINSTANCE, EMAILTO (Komma getrennt für mehrere Empfänger)
// 8) Quiet Hours / Wartungsmodus prüfen
// ============================================================


const CONFIG = {
    // =====================================================================
    // 1) BENUTZER-KONFIG – BASIS / INSTALLATION
    // Diese Werte sind die wichtigsten Einstiegspunkte.
    // =====================================================================
    BASEPATH: '0_userdata.0.Systeminfos.ioBroker.Prozesse',
    // Eigene Influx-Instanz für Grafana-Zahlen-DPs (nicht JSON-Tabellen).
    // Beispiel: 'influxdb.0' oder 'influxdb.1' — leer = Script setzt kein custom.
    INFLUXINSTANCE: '', // z. B. 'influxdb.0' — leer = Script setzt kein custom
    HOSTNAME: '', // Optional: fester Zielhost für Host-/Disk-Monitoring in Multi-Host-Setups
    ENABLEREGULARLOGGING: false, // Nur für Debug- und Detail-Logs aktivieren

    // =====================================================================
    // 2) BENUTZER-KONFIG – FUNKTIONEN AN / AUS
    // Hier schaltet man die großen Monitoring-Bausteine ein oder aus.
    // =====================================================================
    MEMORYLEAKDETECTIONENABLED: true,
    LOGERRORTRACKINGENABLED: true,
    DEGRADEDMONITORINGENABLED: true,
    DISKMONITORINGENABLED: true,
    HOSTMONITORINGENABLED: true,
    HEALTHSCOREENABLED: true,
    EVENTLOOPLAGENABLED: true,
    DASHBOARDHTMLENABLED: true,    // HTML-State für VIS / Jarvis / iQontrol (ohne Grafana)

    // Controller-8-Features (Admin-Glocke, Notifications, Updates, Audit)
    ADMINNOTIFICATIONENABLED: true,       // registerNotification → Admin-Glocke
    ADMINNOTIFICATIONSKIPTELEGRAM: false, // true nur wenn notification-manager javascript-Scope schon weiterleitet
    SKIPDISKTELEGRAMIFCONTROLLER: true,   // kein Disk-Telegram, wenn Controller diskSpaceIssues hat
    CONTROLLERNOTIFICATIONSENABLED: true,
    ADAPTERUPDATESMONITORENABLED: true,
    AUDITLOGMONITORENABLED: true,
    AUDITLOGMAXENTRIES: 20,
    ADAPTERLOGLEVELMONITORENABLED: true,  // Live-Loglevel aller Instanzen
    ADAPTERLOGLEVELEXPECTED: 'info',      // Default; warn gilt bewusst NICHT als Alarm
    // Nur diese Level in Tabelle/Count/Banner (warn ist bei vielen Adaptern Absicht)
    ADAPTERLOGLEVELVERBOSE: ['silly', 'debug'],
    ADAPTERLOGLEVELQUIET: ['error', 'off'],
    ALIVERESTARTSUBSCRIBEENABLED: true,   // Restarts per alive-Subscribe (genauer als nur Uptime-Diff)
    COMPACTRAMDEDUPENABLED: true,         // Compact: memRss oft 0 / Prozess-geteilt
    ADAPTERUPDATEQUIETENABLED: true,      // Upload-State → Alarmruhe (Skript bleibt an)
    ADAPTERUPDATEQUIETMINUTES: 10,        // Nachlauf nach letztem Upload (Instanz startet danach neu)

    // =====================================================================
    // 3) BENUTZER-KONFIG – ZEIT / INTERVALLE
    // Werte in Sekunden bzw. Minuten laut jeweiligem Namen.
    // =====================================================================
    UPDATEINTERVAL: 180,           // Hauptmonitoring alle 3 Minuten
    HEALTHCHECKINTERVAL: 15,       // Health Score sowie Restart-/Leak-Auswertung
    MEMORYLEAKCHECKINTERVAL: 15,   // Aggregation und Telegram für Leak-Kandidaten
    LOGERRORCLEANUPINTERVAL: 60,   // Alte Log-Ereignisse aus der History entfernen
    DISKCHECKINTERVAL: 300,        // Disk-Check alle 5 Minuten
    HOSTCHECKINTERVAL: 30,         // Host-CPU/RAM enger prüfen
    WARMUPMINUTES: 5,              // Alarme direkt nach Scriptstart kurz unterdrücken
    DASHBOARDHTMLINTERVAL: 10,     // HTML-Dashboard aktualisieren alle N Minuten (0 = kein Schedule)

    // =====================================================================
    // 4) BENUTZER-KONFIG – QUIET HOURS / WARTUNG
    // Achtung: Format MUSS 'HH:MM' sein, da der Code split(':') verwendet.
    // =====================================================================
    QUIETHOURSENABLED: true,
    QUIETHOURSSTART: '04:00',
    QUIETHOURSEND: '06:30',
    MAINTENANCEMODEENABLED: true,  // Manueller Schalter über State MaintenanceMode

    // =====================================================================
    // 5) BENUTZER-KONFIG – IOBROKER GESAMT-SCHWELLEN
    // RAM bezieht sich auf die Summe aller laufenden Adapter.
    // =====================================================================
    CPUWARNING: 60,
    CPUCRITICAL: 85,
    RAMWARNING: 9000,
    RAMCRITICAL: 11000,


    IOBROKERRAMTHRESHOLDMODE: 'mb',
    RAMPERCENTBASIS: 'cgroup_or_host',
    RAMPERCENTMANUALMB: 0,
    RAMWARNINGPCT: 25,
    RAMCRITICALPCT: 33,
    // =====================================================================
    // 6) BENUTZER-KONFIG – HOST-SCHWELLEN
    // HOST-RAM nutzt memAvailable (falls vorhanden), sonst freemem.
    // Multi-Host: Bei Bedarf HOSTNAME explizit setzen.
    // =====================================================================
    HOSTCPUWARNING: 100,
    HOSTCPUCRITICAL: 120,
    HOSTRAMFREEWARNINGMB: 8192,
    HOSTRAMFREECRITICALMB: 4096,


    HOSTRAMTHRESHOLDMODE: 'mb',
    HOSTRAMFREEWARNINGPCT: 25,
    HOSTRAMFREECRITICALPCT: 13,
    // =====================================================================
    // 7) BENUTZER-KONFIG – DISK-SCHWELLEN
    // Freier Speicher in MB.
    // =====================================================================
    DISKWARNINGFREEMB: 2048,
    DISKCRITICALFREEMB: 1024,

    // =====================================================================
    // 8) BENUTZER-KONFIG – HEALTH SCORE
    // Niedrigere Werte sind schlechter.
    // =====================================================================
    HEALTHSCOREWARNING: 65,
    HEALTHSCORECRITICAL: 35,

    // =====================================================================
    // 9) BENUTZER-KONFIG – LOG-ERROR / DEGRADED
    // Log-Tracking benötigt onLog() des JavaScript-Adapters.
    // =====================================================================
    LOGERRORWARNING: 3,
    LOGERRORCRITICAL: 20,
    LOGWARNWARNING: 20,
    LOGWARNCRITICAL: 40,
    LOGERRORHISTORYHOURS: 24,
    LOGERRORCOOLDOWN: 30,

    DEGRADEDERRORS: 10,         // kritische Errors pro Stunde
    DEGRADEDCPU: 12,            // Adapter-CPU in %
    DEGRADEDEVENTLOOPLAG: 100,  // ms

    // =====================================================================
    // 10) BENUTZER-KONFIG – TELEGRAM
    // Cooldowns in Minuten.
    // =====================================================================
    TELEGRAMENABLED: false,           // true nach eigenem Telegram-Adapter
    TELEGRAMINSTANCE: 'telegram.0',
    TELEGRAMUSER: '',                 // Telegram-Username oder leer = Default der Instanz

    TELEGRAMCOOLDOWN: 15,             // Standard-Cooldown
    TELEGRAMMEMORYLEAKCOOLDOWN: 360,  // Leak-Meldungen bewusst deutlich seltener
    TELEGRAMFLAKYCOOLDOWN: 120,
    TELEGRAMDISKCOOLDOWN: 60,
    TELEGRAMHOSTCOOLDOWN: 15,
    TELEGRAMDEGRADEDCOOLDOWN: 120,

    TELEGRAMDEADLOCKALERT: true,
    TELEGRAMMEMORYLEAKALERT: true,
    TELEGRAMHEALTHALERT: true,
    TELEGRAMLOGERRORALERT: true,
    TELEGRAMDEGRADEDALERT: true,
    TELEGRAMFLAKYALERT: true,
    TELEGRAMDISKALERT: true,
    TELEGRAMHOSTALERT: true,
    TELEGRAMLOGLEVELALERT: true,          // Telegram wenn debug/silly vergessen
    TELEGRAMLOGLEVELCOOLDOWN: 60,         // Minuten, damit es nicht nervt

    // Mindestvertrauen für Telegram-Memory-Leak-Meldungen:
    // 'low' | 'medium' | 'high'
    TELEGRAMMEMORYLEAKMINCONFIDENCE: 'high',

    // =====================================================================
    // 11) BENUTZER-KONFIG – PUSHOVER
    // Pushover läuft parallel zu Telegram mit gemeinsamem Cooldown-Timer.
    // PUSHOVERPRIORITY: -2 sehr niedrig, -1 niedrig, 0 normal, 1 hoch
    // PUSHOVERDEVICE: leer = alle Geräte des Accounts
    // =====================================================================
    PUSHOVERENABLE: false,
    PUSHOVERINSTANCE: 'pushover.0',
    PUSHOVERDEVICE: '',
    PUSHOVERTITLE: 'ioBroker Monitor',
    PUSHOVERPRIORITY: 0,

    PUSHOVERDEADLOCKALERT: true,
    PUSHOVERMEMORYLEAKALERT: true,
    PUSHOVERHEALTHALERT: true,
    PUSHOVERLOGERRORALERT: true,
    PUSHOVERDEGRADEDALERT: true,
    PUSHOVERFLAKYALERT: true,
    PUSHOVERDISKALERT: true,
    PUSHOVERHOSTALERT: true,
    PUSHOVERLOGLEVELALERT: false,


    // =====================================================================
    // 11b) BENUTZER-KONFIG – E-MAIL (email-Adapter)
    // =====================================================================
    EMAILENABLED: false,
    EMAILINSTANCE: 'email.0',
    EMAILTO: '',
    EMAILSUBJECTPREFIX: '[ioBroker Monitor] ',
    EMAILFROM: '',

    EMAILDEADLOCKALERT: true,
    EMAILMEMORYLEAKALERT: true,
    EMAILHEALTHALERT: true,
    EMAILLOGERRORALERT: true,
    EMAILDEGRADEDALERT: true,
    EMAILFLAKYALERT: true,
    EMAILDISKALERT: true,
    EMAILHOSTALERT: true,
    EMAILLOGLEVELALERT: false,

    // =====================================================================
    // 12) ERWEITERTE STANDARDWERTE – SELTEN ÄNDERN
    // Diese Werte lieber nur anpassen, wenn du das Verhalten bewusst ändern willst.
    // =====================================================================

    // Globale Alarm-Logik
    // HISTORYCOUNT + ALARMTHRESHOLD ergeben z. B. eine 3-aus-3-Logik.
    HISTORYCOUNT: 3,
    ALARMTHRESHOLD: 3,
    CHECKCONNECTEDSTATE: true, // connected und info.connection in Prüfungen einbeziehen

    // Deadlock / Connectivity
    // Diese Adapter werden bewusst von Deadlock-Prüfungen ausgenommen.
    DEADLOCKEXCLUDEADAPTERS: ['javascript', 'admin', 'discovery', 'backitup'],

    // Restart / Flaky / Cron
    // Geplante Cron-Neustarts sollen nicht als flaky gewertet werden.
    FLAKYADAPTERTHRESHOLD: 3, // Restarts innerhalb von 24h ab diesem Wert = flaky
    CRONRESTARTTOLERANCE: 3,  // Minuten Toleranzfenster um den geplanten Cron-Zeitpunkt
    // Viele Adapter zur gleichen Zeit = ein Host-/Container-Neustart, nicht N Alarme.
    RESTARTMASSWINDOWSEC: 120,
    RESTARTMASSMINADAPTERS: 10,

    // Event Loop Lag
    // Optional für Host-/Adapter-Reaktionsprobleme.
    EVENTLOOPLAGWARN: 100,
    EVENTLOOPLAGCRITICAL: 200,

    // Memory-Leak-Detection
    // Restart-resistente Auswertung über die RAM-History.
    MEMORYGROWTHWARNING: 8,              // MB/h
    MEMORYGROWTHCRITICAL: 15,            // MB/h
    MEMORYLEAKMINRAM: 50,                // Darunter lohnt die Historie meist nicht
    MEMORYLEAKHISTORYHOURS: 20,          // Betrachtungsfenster der RAM-History
    MEMORYLEAKMINDATAPOINTS: 15,         // Mindestanzahl Messpunkte für die Analyse
    MEMORYLEAKMINR2: 0.65,               // Mindest-Linearität des Trends
    MEMORYLEAKMINTOTALGROWTH: 100,       // Mindestwachstum im Gesamtfenster in MB
    MEMORYLEAKMINUPTRENDPERCENT: 0.55,   // Anteil steigender Punkte im Verlauf
    MEMORYLEAKLOWVARIANCE: 20,           // Niedrige Streuung = höheres Vertrauen
    MEMORYLEAKHIGHVARIANCE: 40,          // Hohe Streuung = eher unsicher
    MEMORYLEAKRESTARTDROPPERCENT: 0.30,  // Restart-Indiz: deutlicher RAM-Abfall in %
    MEMORYLEAKRESTARTDROPMINMB: 50,      // Restart-Indiz zusätzlich in MB
    MEMORYLEAKCURRENTCYCLEMINGROWTH: 50, // Auch der aktuelle Zyklus muss sichtbar wachsen
    POSTRESTARTIGNOREHOURS: 4,           // Leak-Bewertung nach Neustart pausieren

    // Health Score – Gewichte ergeben zusammen die maximal erreichbare Punktzahl.
    HEALTHWEIGHTCPU: 20,
    HEALTHWEIGHTRAM: 25,
    HEALTHWEIGHTUPTIME: 5,
    HEALTHWEIGHTMEMORYLEAK: 20,
    HEALTHWEIGHTCONNECTION: 20,
    HEALTHWEIGHTLOGERRORS: 10,

    // Je nach Adapter-Typ werden CPU, Uptime und Memory-Leak unterschiedlich gewichtet.
    HEALTHTYPEADJUSTMENTS: {
        daemon:    { cpu: 1.0, uptime: 1.0, memoryLeak: 1.0 },
        schedule:  { cpu: 0.5, uptime: 0.3, memoryLeak: 0.5 },
        once:      { cpu: 0.0, uptime: 0.0, memoryLeak: 0.0 },
        extension: { cpu: 0.0, uptime: 0.0, memoryLeak: 0.0 },
        none:      { cpu: 0.0, uptime: 0.0, memoryLeak: 0.0 }
    },

    HEALTHEXCLUDEONCEADAPTERS: true,       // Kurzläufer nicht unfair bewerten
    HEALTHEXCLUDEEXTENSIONADAPTERS: true,  // Erweiterungen ebenfalls ausnehmen

    // Log-Error-Tracking
    LOGTRACKLEVELS: {
        error: true,
        warn: true,
        info: false
    }
};

// ============================================================
// GLOBALE VARIABLEN
// ============================================================

// Cache für laufende Adapter-Prozesse, damit nicht in jedem Zyklus
// alles erneut aus den States aufgebaut werden muss
let processCache        = null;
let lastFullUpdate      = 0;

// Verlauf für die 3-aus-3-Alarmprüfung bei ioBroker-Gesamtwerten
let historyCache        = { cpu: [], ram: [] };

// Zeitmarker für Warmup und zyklische Teilbereiche
let scriptStartTime     = Date.now();
let lastMemoryLeakCheck = 0;
let lastHealthCheck     = 0;
let lastLogErrorCleanup = 0;
let lastDiskCheck       = 0;
let lastHostCheck       = 0;

// Verlauf für Host-CPU-Alarm mit derselben 3-von-3-Logik
// wie bei ioBroker-CPU/RAM
let hostCpuHistory      = [];

// Host-bezogene Cache-Werte
let hostName          = null;
let hostTotalMemBytes = null;

// Gemeinsamer Cooldown-Speicher für alle Benachrichtigungskanäle
// (Telegram + Pushover + E-Mail teilen denselben Timer pro Alarmtyp)
let lastAlertTimestamp = {
    cpu: 0,
    ram: 0,
    duplicate: 0,
    deadlock: 0,
    memoryLeak: 0,
    health: 0,
    logError: 0,
    disk: 0,
    host: 0,
    flaky: 0,
    degraded: 0
};

// Persistente / zwischengespeicherte Laufzeitdaten
let adapterUptimeHistory = {};
let logErrorHistory      = {};
let logTrackingRuntimeAvailable = false;
let memoryHistoryCache   = {};

// Cache für Adapter-Metadaten wie Typ und restartSchedule
let adapterTypeCache = {};

// Merkt sich aktuell bereits bekannte flaky Adapter,
// damit FlakyEventPulse nur bei neuen Fällen ausgelöst wird
let lastFlakyAdapterSet = new Set();

// Dirty-Flags: speichern nur dann schreiben, wenn sich Inhalte geändert haben
let uptimeHistoryDirty   = false;
let logErrorHistoryDirty = false;
let memoryHistoryDirty   = false;

// FIX #7: purgeOrphanAdapterPersistentData() läuft nur noch stündlich statt
// bei jedem updateMonitoring()-Zyklus, da existsObject() für jeden Map-Key
// aufgerufen wird und das bei vielen Adaptern alle 3 Min spürbar sein kann.
let lastPurgeCheck = 0;

// FIX #2: Zyklus-scoped Stats-Cache – vermeidet 4x getProcessStats() pro Adapter
// Wird am Anfang von updateMonitoring() und updateHealthScore() geleert.
let statsCycleCache = {};

// Letzter geschriebener HTML-String für Dirty-Check in generateDashboardHTML().
// Verhindert unnötige State-Schreibvorgänge wenn sich das Dashboard nicht geändert hat.
let lastDashboardHtml = null;

// Obergrenzen für History-Strukturen (FIX #4)
const MAX_LOG_ENTRIES_PER_LEVEL  = 500;
const MAX_MEMORY_HISTORY_ENTRIES = 500;

// Gebündelte Runtime-States eines Zyklus (cpu/memRss/alive/…) plus Instanz-Objekte
let adapterRuntimeStates = {};
let instanceObjectCache  = {};
let lastAliveSelector    = [];
let controllerNotificationCache = [];
let lastAuditLogRefresh  = 0;
// Adapter-Update: .upload > 0 oder Nachlauf (Millisecond-Timestamp).
let adapterUpdateQuietUntil = 0;
let adapterUpdateQuietNames = [];

// ============================================================
// HOST-HELPER
// ============================================================

// Prüft, ob ein explizit konfigurierter Host grundsätzlich vorhanden ist.
// Akzeptiert den Host, sobald mindestens ein typischer Host-State existiert,
// damit Multi-Host-Setups gezielt auf einen festen Host zeigen können.
function isValidConfiguredHost(hn) {
    if (!hn || typeof hn !== 'string') return false;

    const cpuId = 'system.host.' + hn + '.cpu';
    const aliveId = 'system.host.' + hn + '.alive';

    return existsState(cpuId) || existsState(aliveId);
}

// Ermittelt aus allen gefundenen Hosts den am besten geeigneten Kandidaten
// für Host- und Disk-Monitoring. Bevorzugt werden alive=true Hosts mit
// vorhandenen Monitoring-States wie cpu, mem, diskFree, uptime oder load.
function autoDetectBestHost() {
    const aliveStates = $('state[id=system.host.*.alive]');
    if (!aliveStates || aliveStates.length === 0) return null;

    const candidates = [];

    for (let i = 0; i < aliveStates.length; i++) {
        const id = aliveStates[i];
        const match = id.match(/^system\.host\.(.+)\.alive$/);
        if (!match) continue;

        const hn = match[1];
        const aliveState = existsState(id) ? getState(id) : null;
        const isAlive = aliveState && aliveState.val === true;

        let score = 0;
        if (isAlive) score += 100;
        if (existsState('system.host.' + hn + '.cpu')) score += 20;
        if (existsState('system.host.' + hn + '.mem')) score += 10;
        if (existsState('system.host.' + hn + '.diskFree')) score += 10;
        if (existsState('system.host.' + hn + '.uptime')) score += 5;
        if (existsState('system.host.' + hn + '.load')) score += 5;

        candidates.push({
            name: hn,
            isAlive: isAlive,
            score: score
        });
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => b.score - a.score);

    return candidates[0].name;
}

// Ermittelt den für Host- und Disk-Monitoring zu verwendenden Hostnamen
// und cached ihn für spätere Zugriffe.
//
// Reihenfolge:
// 1) Falls CONFIG.HOSTNAME gesetzt ist, wird dieser Host bevorzugt.
// 2) Falls der konfigurierte Host nicht gefunden wird, erfolgt ein Warn-Log
//    und es wird auf Auto-Erkennung zurückgefallen.
// 3) Ohne CONFIG.HOSTNAME wird automatisch der am besten passende Host
//    anhand verfügbarer Host-States gewählt.
function getHostName() {
    if (hostName) return hostName;

    // 1) Explizit konfigurierter Host hat Vorrang
    if (CONFIG.HOSTNAME && typeof CONFIG.HOSTNAME === 'string' && CONFIG.HOSTNAME.trim() !== '') {
        const configuredHost = CONFIG.HOSTNAME.trim();

        if (isValidConfiguredHost(configuredHost)) {
            hostName = configuredHost;
            return hostName;
        }

        log(
            '[Prozess-Monitor v' + SCRIPT_VERSION + '] Konfigurierter HOSTNAME "' +
            configuredHost +
            '" nicht gefunden. Fallback auf Auto-Erkennung.',
            'warn'
        );
    }

    // 2) Fallback: automatisch bestgeeigneten Host ermitteln
    const detectedHost = autoDetectBestHost();
    if (!detectedHost) return null;

    hostName = detectedHost;
    return hostName;
}

// Liest den physischen Gesamtspeicher des gewählten Hosts aus dem Host-Objekt
// und cached den Wert, damit er nicht bei jedem Zyklus erneut geladen werden muss.
function getHostTotalMemBytes() {
    if (hostTotalMemBytes !== null) return hostTotalMemBytes;

    const hn = getHostName();
    if (!hn) return null;

    try {
        const hostObjId = 'system.host.' + hn;
        if (typeof existsObject === 'function' && !existsObject(hostObjId)) {
            return null;
        }
        const hostObj = getObject(hostObjId);
        if (hostObj && hostObj.native && hostObj.native.hardware && hostObj.native.hardware.totalmem) {
            hostTotalMemBytes = hostObj.native.hardware.totalmem;
            return hostTotalMemBytes;
        }
    } catch (e) {}

    return null;
}

// Liest das RAM-Limit der aktuellen Linux-Cgroup (u.a. Docker), falls vorhanden.
// cgroup v2: memory.max; v1: memory.limit_in_bytes. „unbegrenzt“ wird ignoriert.
function readCgroupMemoryLimitBytes() {
    try {
        const fs = require('fs');
        const v2 = '/sys/fs/cgroup/memory.max';
        if (fs.existsSync(v2)) {
            const raw = fs.readFileSync(v2, 'utf8').trim();
            if (raw === 'max' || raw === '') return null;
            const n = parseInt(raw, 10);
            if (isNaN(n) || n < 67108864) return null;
            return n;
        }
        const v1 = '/sys/fs/cgroup/memory/memory.limit_in_bytes';
        if (fs.existsSync(v1)) {
            const n = parseInt(fs.readFileSync(v1, 'utf8').trim(), 10);
            if (isNaN(n) || n < 67108864) return null;
            if (n > 1125899906842624) return null;
            return n;
        }
    } catch (e) {}
    return null;
}

// Gemeinsame Bezugsgröße (MB) für RAM-Prozent: ioBroker-Anteil und Host-frei-%.
function getRamPercentDenominatorMB() {
    if (CONFIG.RAMPERCENTMANUALMB > 0) {
        return CONFIG.RAMPERCENTMANUALMB;
    }
    const basis = CONFIG.RAMPERCENTBASIS || 'cgroup_or_host';
    if (basis === 'manual') {
        return 0;
    }
    if (basis === 'host') {
        const b = getHostTotalMemBytes();
        return b ? Math.round(b / 1048576) : 0;
    }
    if (basis === 'cgroup' || basis === 'cgroup_or_host') {
        const cg = readCgroupMemoryLimitBytes();
        if (cg) return Math.round(cg / 1048576);
        if (basis === 'cgroup') return 0;
    }
    const b = getHostTotalMemBytes();
    return b ? Math.round(b / 1048576) : 0;
}

// Liest einen State nur, wenn er wirklich einen Wert in der States-DB hat.
// Warum: $() und existsState() sehen oft das Objekt, getState() warnt dann
// „not found (3) states[id]=null“ (typisch eventLoopLag/compactMode bei once/none).
function readExistingState(id) {
    try {
        if (typeof existsState === 'function' && !existsState(id)) return null;
        const st = getState(id);
        if (!st || st.val === null || st.val === undefined) return null;
        return st;
    } catch (e) {
        return null;
    }
}

function prefetchAdapterRuntimeStates() {
    adapterRuntimeStates = {};
    lastAliveSelector = $('state[id=system.adapter.*.*.alive]') || [];
    const extra = ['cpu', 'memRss', 'connected', 'uptime'];

    for (let i = 0; i < lastAliveSelector.length; i++) {
        const aliveId = lastAliveSelector[i];
        const aliveSt = readExistingState(aliveId);
        if (!aliveSt) continue;
        adapterRuntimeStates[aliveId] = aliveSt;
        if (aliveSt.val !== true) continue;

        const match = String(aliveId).match(/^system\.adapter\.(.+)\.(\d+)\.alive$/);
        if (!match) continue;
        const base = 'system.adapter.' + match[1] + '.' + match[2];
        for (let m = 0; m < extra.length; m++) {
            const sid = base + '.' + extra[m];
            const st = readExistingState(sid);
            if (st) adapterRuntimeStates[sid] = st;
        }
        // Lag nur bei laufendem Prozess (memRss vorhanden). compactMode nicht per State.
        if (adapterRuntimeStates[base + '.memRss'] && CONFIG.EVENTLOOPLAGENABLED) {
            const lagSt = readExistingState(base + '.eventLoopLag');
            if (lagSt) adapterRuntimeStates[base + '.eventLoopLag'] = lagSt;
        }
    }
}

function getPrefetchedState(id) {
    if (Object.prototype.hasOwnProperty.call(adapterRuntimeStates, id)) {
        return adapterRuntimeStates[id];
    }
    return null;
}

function parseStateVal(st) {
    if (!st || st.val === null || st.val === undefined) return null;
    return st.val;
}

function refreshInstanceObjectCache(done) {
    const applyRows = function (rows) {
        const next = {};
        if (Array.isArray(rows)) {
            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                if (row && row.id) next[row.id] = row.value || row.doc || {};
            }
        }
        instanceObjectCache = next;
        if (typeof done === 'function') done();
    };

    try {
        if (typeof getObjectViewAsync === 'function') {
            getObjectViewAsync('system', 'instance', {
                startkey: 'system.adapter.',
                endkey: 'system.adapter.\u9999'
            }).then(function (doc) {
                applyRows(doc && doc.rows);
            }).catch(function () {
                if (typeof done === 'function') done();
            });
            return;
        }
        if (typeof getObjectView === 'function') {
            getObjectView('system', 'instance', {
                startkey: 'system.adapter.',
                endkey: 'system.adapter.\u9999'
            }, function (err, doc) {
                if (!err && doc) applyRows(doc.rows);
                else if (typeof done === 'function') done();
            });
            return;
        }
    } catch (e) {}
    if (typeof done === 'function') done();
}

function getCachedInstanceObject(objId) {
    if (instanceObjectCache[objId]) return instanceObjectCache[objId];
    try {
        if (typeof existsObject === 'function' && !existsObject(objId)) return null;
        return getObject(objId);
    } catch (e) {
        return null;
    }
}

function htmlToPlainAlert(html) {
    return _emailPlainFromHtml(html);
}

function registerAdminNotification(message, alertType) {
    if (!CONFIG.ADMINNOTIFICATIONENABLED) return false;
    if (typeof registerNotification !== 'function') return false;
    const alertTypes = {
        health: true, disk: true, flaky: true, deadlock: true, memoryLeak: true, loglevel: true
    };
    if (!alertTypes[alertType]) return false;
    try {
        const plain = htmlToPlainAlert(message);
        registerNotification(plain, true);
        return true;
    } catch (e) {
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] registerNotification fehlgeschlagen: ' + e, 'warn');
        return false;
    }
}

function controllerHasDiskNotification() {
    for (let i = 0; i < controllerNotificationCache.length; i++) {
        const n = controllerNotificationCache[i];
        const cat = String((n && n.category) || '').toLowerCase();
        if (cat.indexOf('disk') !== -1) return true;
    }
    return false;
}

function parseNotificationScopeVal(scope, raw) {
    const rows = [];
    if (raw === null || raw === undefined || raw === '') return rows;
    let obj = raw;
    if (typeof raw === 'string') {
        try { obj = JSON.parse(raw); } catch (e) { return rows; }
    }
    if (!obj || typeof obj !== 'object') return rows;
    const cats = Object.keys(obj);
    for (let c = 0; c < cats.length; c++) {
        const cat = cats[c];
        const catObj = obj[cat];
        const instances = catObj && catObj.instances ? catObj.instances : null;
        if (!instances || typeof instances !== 'object') {
            rows.push({
                scope: scope,
                category: cat,
                instance: '',
                message: typeof catObj === 'string' ? catObj : JSON.stringify(catObj),
                ts: ''
            });
            continue;
        }
        const instIds = Object.keys(instances);
        for (let i = 0; i < instIds.length; i++) {
            const inst = instIds[i];
            const msgs = (instances[inst] && instances[inst].messages) || [];
            if (!msgs.length) {
                rows.push({ scope: scope, category: cat, instance: inst, message: '', ts: '' });
            } else {
                for (let m = 0; m < msgs.length; m++) {
                    const msg = msgs[m] || {};
                    rows.push({
                        scope: scope,
                        category: cat,
                        instance: inst,
                        message: String(msg.message || msg.text || ''),
                        ts: msg.ts ? new Date(msg.ts).toISOString() : ''
                    });
                }
            }
        }
    }
    return rows;
}

function updateControllerNotifications() {
    if (!CONFIG.CONTROLLERNOTIFICATIONSENABLED) return;
    const hn = getHostName();
    const rows = [];
    const prefix = hn ? 'system.host.' + hn + '.notifications.' : '';
    const sel = $('state[id=system.host.*.notifications.*]');
    if (sel) {
        for (let i = 0; i < sel.length; i++) {
            const id = sel[i];
            if (prefix && id.indexOf(prefix) !== 0) continue;
            const scope = id.split('.').pop();
            const st = existsState(id) ? getState(id) : null;
            const part = parseNotificationScopeVal(scope, st ? st.val : null);
            for (let p = 0; p < part.length; p++) rows.push(part[p]);
        }
    }
    controllerNotificationCache = rows;
    setStateValue('ControllerNotificationsCount', rows.length);
    setJsonState('ControllerNotifications', rows, { name: 'Controller Notifications' });
}

function updateAdapterUpdatesMonitor() {
    if (!CONFIG.ADAPTERUPDATESMONITORENABLED) return;
    let count = 0;
    let list = [];
    try {
        if (existsState('admin.0.info.updatesNumber')) {
            const n = getState('admin.0.info.updatesNumber');
            if (n && n.val != null) count = parseInt(n.val, 10) || 0;
        }
        let jsonVal = null;
        if (existsState('admin.0.info.updatesJson')) {
            const js = getState('admin.0.info.updatesJson');
            jsonVal = js ? js.val : null;
        }
        if (typeof jsonVal === 'string' && jsonVal) {
            try { jsonVal = JSON.parse(jsonVal); } catch (e) { jsonVal = null; }
        }
        if (jsonVal && typeof jsonVal === 'object' && !Array.isArray(jsonVal)) {
            const names = Object.keys(jsonVal);
            for (let i = 0; i < names.length; i++) {
                const info = jsonVal[names[i]] || {};
                list.push({
                    name: names[i],
                    installed: info.installedVersion || info.installed || '',
                    available: info.availableVersion || info.available || info.version || ''
                });
            }
            if (!count) count = list.length;
        } else if (existsState('admin.0.info.updatesList')) {
            const ls = getState('admin.0.info.updatesList');
            const raw = ls && ls.val != null ? String(ls.val) : '';
            if (raw) {
                list = raw.split(/[,;\s]+/).filter(Boolean).map(function (name) {
                    return { name: name, installed: '', available: '' };
                });
                if (!count) count = list.length;
            }
        }
    } catch (e) {}
    setStateValue('AdapterUpdatesCount', count);
    setJsonState('AdapterUpdates', list, { name: 'Adapter Updates' });
}

// Live-Loglevel: system.adapter.<name>.<inst>.logLevel (Admin-Spalte, nicht nur common.loglevel).
// info ist der Default — die Tabelle listet nur Abweichungen.
function classifyAdapterLogLevel(level) {
    const lv = String(level || '').toLowerCase();
    const verbose = CONFIG.ADAPTERLOGLEVELVERBOSE || ['silly', 'debug'];
    const quiet = CONFIG.ADAPTERLOGLEVELQUIET || ['error', 'off'];
    if (verbose.indexOf(lv) !== -1) return 'verbose';
    if (quiet.indexOf(lv) !== -1) return 'quiet';
    return 'other';
}

function updateAdapterLogLevels() {
    if (!CONFIG.ADAPTERLOGLEVELMONITORENABLED) return;

    const expected = String(CONFIG.ADAPTERLOGLEVELEXPECTED || 'info').toLowerCase();
    const rows = [];
    let verbose = 0;
    let quiet = 0;

    const sel = $('state[id=system.adapter.*.*.logLevel]');
    if (sel) {
        for (let i = 0; i < sel.length; i++) {
            const id = sel[i];
            const match = String(id).match(/^system\.adapter\.(.+)\.(\d+)\.logLevel$/);
            if (!match) continue;
            const st = readExistingState(id);
            if (!st || st.val == null) continue;
            const level = String(st.val).toLowerCase();
            if (!level || level === expected) continue;
            const kind = classifyAdapterLogLevel(level);
            if (kind === 'other') continue;
            if (kind === 'verbose') verbose++;
            else if (kind === 'quiet') quiet++;
            rows.push({
                name: match[1] + '.' + match[2],
                level: level,
                kind: kind === 'verbose' ? 'zu ausführlich' : (kind === 'quiet' ? 'zu still' : 'anders')
            });
        }
    }

    rows.sort(function (a, b) {
        if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
        return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });

    setStateValue('LogLevelVerboseCount', verbose);
    setStateValue('LogLevelQuietCount', quiet);
    setJsonState('AdapterLogLevels', rows, { name: 'Adapter Log Levels' });

    if (verbose > 0) {
        const blocked = areAlarmsBlocked();
        if (!blocked.blocked) {
            const names = rows.filter(function (r) { return r.kind === 'zu ausführlich'; })
                .map(function (r) { return r.name + ' (' + r.level + ')'; });
            sendAlert(
                '📝 <b>Loglevel debug/silly</b>\n' + names.join(', ') +
                '\nBitte in Admin → Instanzen wieder auf <code>info</code> stellen.',
                'loglevel'
            );
        }
    }
}

function parseAuditLine(line) {
    try {
        return JSON.parse(line);
    } catch (e) {
        return null;
    }
}

function auditEventIsInstanceChange(ev) {
    if (!ev || typeof ev !== 'object') return false;
    const t = String(ev.type || ev.event || ev.action || '').toLowerCase();
    if (
        t.indexOf('instance') !== -1 ||
        t === 'instancedisabled' ||
        t === 'instanceenabled' ||
        t === 'instancedeleted' ||
        t === 'instancecreated' ||
        t === 'instancerestarted' ||
        t === 'instancemoved'
    ) return true;
    const id = String(ev.id || ev.object || ev.instance || '');
    return id.indexOf('system.adapter.') === 0;
}

// Audit-Zeiten in Europe/Berlin, kurz (11.12. 08:15) – Grafana/Aura sollen
// kein ISO-UTC wie 2026-12-11T07:15:28.6 anzeigen.
function formatAuditTime(ts) {
    const d = ts instanceof Date ? ts : new Date(ts);
    if (isNaN(d.getTime())) return '';
    try {
        return d.toLocaleString('de-DE', {
            timeZone: 'Europe/Berlin',
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        }).replace(',', '');
    } catch (e) {
        return d.toISOString();
    }
}

function shortAuditAdapter(id) {
    return String(id).replace(/^system\.adapter\./, '');
}

function shortAuditUser(user) {
    return String(user)
        .replace(/^system\.user\./, '')
        .replace(/^system\.host\./, 'Host ');
}

const AUDIT_ACTION_LABELS = {
    instanceChanged: 'Geändert',
    instanceDisabled: 'Deaktiviert',
    instanceEnabled: 'Aktiviert',
    instanceDeleted: 'Gelöscht',
    instanceCreated: 'Angelegt',
    instanceRestarted: 'Neustart',
    instanceMoved: 'Verschoben'
};

function flattenAuditEvent(ev) {
    const t = String(ev.type || ev.event || ev.action || 'change');
    const id = String(ev.id || ev.object || ev.instance || '');
    const user = String(ev.user || (ev.from && ev.from.user) || ev.from || '');
    const tsRaw = ev.ts;
    const time = tsRaw ? formatAuditTime(tsRaw) : '';
    const adapter = shortAuditAdapter(id);
    const action = AUDIT_ACTION_LABELS[t] || t.replace(/^instance/i, '');
    const by = shortAuditUser(user);
    return {
        time: time,
        action: action,
        adapter: adapter,
        by: by
    };
}

function updateAuditLogRecent() {
    if (!CONFIG.AUDITLOGMONITORENABLED) return;
    const now = Date.now();
    if (now - lastAuditLogRefresh < 60000) return;
    lastAuditLogRefresh = now;
    if (typeof readFile !== 'function') return;

    const hn = getHostName() || 'IoBroker';
    const day = new Date().toISOString().slice(0, 10);
    const fileName = hn + '/' + day + '.jsonl';

    try {
        readFile('system.auditLog', fileName, function (err, data) {
            if (err || data == null) {
                setJsonState('AuditLogRecent', [], { name: 'Audit Log Recent' });
                return;
            }
            const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
            const lines = text.split('\n').filter(function (l) { return l.trim(); });
            const max = CONFIG.AUDITLOGMAXENTRIES || 20;
            const slice = lines.slice(-Math.max(max * 4, 40));
            const rows = [];
            for (let i = slice.length - 1; i >= 0 && rows.length < max; i--) {
                const ev = parseAuditLine(slice[i]);
                if (!auditEventIsInstanceChange(ev)) continue;
                rows.push(flattenAuditEvent(ev));
            }
            setJsonState('AuditLogRecent', rows, { name: 'Audit Log Recent' });
        });
    } catch (e) {
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Audit-Log nicht lesbar: ' + e, 'warn');
    }
}

function recordAliveRestart(fullName, adapterName, instance) {
    if (typeof isInWarmup === 'function' && isInWarmup()) return;
    const blocked = areAlarmsBlocked();
    if (blocked.blocked) return;
    if (isPlannedCronRestart(adapterName, instance)) return;

    if (!adapterUptimeHistory[fullName]) {
        adapterUptimeHistory[fullName] = {
            lastUptime: 0,
            restart7dLog: [],
            restart30dLog: []
        };
    }
    const now = Date.now();
    const last = adapterUptimeHistory[fullName].restart7dLog;
    if (last.length && now - last[last.length - 1] < 15000) return;

    adapterUptimeHistory[fullName].restart7dLog.push(now);
    adapterUptimeHistory[fullName].restart30dLog.push(now);
    uptimeHistoryDirty = true;

    setStateDelayed(CONFIG.BASEPATH + '.RestartEventPulse', 1, true, 0, true);
    setStateDelayed(CONFIG.BASEPATH + '.RestartEventPulse', 0, true, 2000, true);
}

function initAliveRestartSubscribe() {
    if (!CONFIG.ALIVERESTARTSUBSCRIBEENABLED) return;
    on({ id: /^system\.adapter\.[^.]+\.\d+\.alive$/, change: 'ne', ack: true }, function (obj) {
        try {
            if (!obj || !obj.state || obj.state.val !== true) return;
            if (!obj.oldState || obj.oldState.val !== false) return;
            const match = String(obj.id || '').match(/^system\.adapter\.([^.]+)\.(\d+)\.alive$/);
            if (!match) return;
            recordAliveRestart(match[1] + '.' + match[2], match[1], match[2]);
        } catch (e) {}
    });
}

// ============================================================
// BENACHRICHTIGUNGEN (Telegram + Pushover + E-Mail)
// ============================================================

let emailMissingRecipientLogged = false;

// Betreffzeile für E-Mails (Kurzbeschreibung pro Alarmtyp)
const EMAIL_ALERT_TYPE_LABEL = {
    cpu:        'CPU kritisch',
    ram:        'RAM kritisch',
    duplicate:  'Doppelte Instanzen',
    deadlock:   'Deadlock / disconnect',
    memoryLeak: 'Memory-Leak-Verdacht',
    health:     'Health-Score kritisch',
    logError:   'Log-Fehler',
    degraded:   'Adapter degradiert',
    flaky:      'Flaky-Adapter',
    disk:       'Speicherplatz',
    host:       'Host-System',
    loglevel:   'Loglevel debug/silly'
};

// HTML-Telegram-Text auch als Klartext für E-Mail-Clients ohne HTML
function _emailPlainFromHtml(html) {
    return String(html)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

// Ermittelt den kanalübergreifenden Cooldown für einen Alarmtyp.
function _getAlertCooldownMs(alertType) {
    if (alertType === 'memoryLeak') return CONFIG.TELEGRAMMEMORYLEAKCOOLDOWN * 60000;
    if (alertType === 'logError')   return CONFIG.LOGERRORCOOLDOWN           * 60000;
    if (alertType === 'disk')       return CONFIG.TELEGRAMDISKCOOLDOWN        * 60000;
    if (alertType === 'host')       return CONFIG.TELEGRAMHOSTCOOLDOWN        * 60000;
    if (alertType === 'flaky')      return CONFIG.TELEGRAMFLAKYCOOLDOWN       * 60000;
    if (alertType === 'degraded')   return CONFIG.TELEGRAMDEGRADEDCOOLDOWN    * 60000;
    if (alertType === 'loglevel')   return (CONFIG.TELEGRAMLOGLEVELCOOLDOWN || 60) * 60000;
    return CONFIG.TELEGRAMCOOLDOWN * 60000;
}

// Interne Sendefunktion – nur Telegram, kein Cooldown-Check.
function _doSendTelegram(message, alertType) {
    if (!CONFIG.TELEGRAMENABLED) return false;

    const typeFlags = {
        deadlock:   CONFIG.TELEGRAMDEADLOCKALERT,
        memoryLeak: CONFIG.TELEGRAMMEMORYLEAKALERT,
        health:     CONFIG.TELEGRAMHEALTHALERT,
        logError:   CONFIG.TELEGRAMLOGERRORALERT,
        degraded:   CONFIG.TELEGRAMDEGRADEDALERT,
        flaky:      CONFIG.TELEGRAMFLAKYALERT,
        disk:       CONFIG.TELEGRAMDISKALERT,
        host:       CONFIG.TELEGRAMHOSTALERT,
        loglevel:   CONFIG.TELEGRAMLOGLEVELALERT
    };
    if (alertType in typeFlags && !typeFlags[alertType]) return false;

    try {
        sendTo(CONFIG.TELEGRAMINSTANCE, 'send', {
            user: CONFIG.TELEGRAMUSER,
            text: message,
            parse_mode: 'HTML'
        });
        log(`[Prozess-Monitor v${SCRIPT_VERSION}] Telegram-Alert gesendet: ${alertType}`, 'info');
        return true;
    } catch (err) {
        log(`[Prozess-Monitor v${SCRIPT_VERSION}] Telegram-Fehler: ${err}`, 'error');
        return false;
    }
}

// Interne Sendefunktion – nur Pushover, kein Cooldown-Check.
function _doSendPushover(message, alertType) {
    if (!CONFIG.PUSHOVERENABLE) return false;

    const typeFlags = {
        deadlock:   CONFIG.PUSHOVERDEADLOCKALERT,
        memoryLeak: CONFIG.PUSHOVERMEMORYLEAKALERT,
        health:     CONFIG.PUSHOVERHEALTHALERT,
        logError:   CONFIG.PUSHOVERLOGERRORALERT,
        degraded:   CONFIG.PUSHOVERDEGRADEDALERT,
        flaky:      CONFIG.PUSHOVERFLAKYALERT,
        disk:       CONFIG.PUSHOVERDISKALERT,
        host:       CONFIG.PUSHOVERHOSTALERT,
        loglevel:   CONFIG.PUSHOVERLOGLEVELALERT
    };
    if (alertType in typeFlags && !typeFlags[alertType]) return false;

    try {
        const payload = {
            message: message,
            title:   CONFIG.PUSHOVERTITLE,
            priority: CONFIG.PUSHOVERPRIORITY,
            html: 1
        };
        if (CONFIG.PUSHOVERDEVICE) payload.device = CONFIG.PUSHOVERDEVICE;

        sendTo(CONFIG.PUSHOVERINSTANCE, 'send', payload);
        log(`[Prozess-Monitor v${SCRIPT_VERSION}] Pushover-Alert gesendet: ${alertType}`, 'info');
        return true;
    } catch (err) {
        log(`[Prozess-Monitor v${SCRIPT_VERSION}] Pushover-Fehler: ${err}`, 'error');
        return false;
    }
}

// Interne Sendefunktion – nur E-Mail, kein Cooldown-Check.
function _doSendEmail(message, alertType) {
    if (!CONFIG.EMAILENABLED) return false;

    const to = CONFIG.EMAILTO != null ? String(CONFIG.EMAILTO).trim() : '';
    if (!to) {
        if (!emailMissingRecipientLogged) {
            log(
                `[Prozess-Monitor v${SCRIPT_VERSION}] E-Mail: EMAILENABLED=true, aber EMAILTO ist leer – Versand übersprungen.`,
                'warn'
            );
            emailMissingRecipientLogged = true;
        }
        return false;
    }

    const typeFlags = {
        deadlock:   CONFIG.EMAILDEADLOCKALERT,
        memoryLeak: CONFIG.EMAILMEMORYLEAKALERT,
        health:     CONFIG.EMAILHEALTHALERT,
        logError:   CONFIG.EMAILLOGERRORALERT,
        degraded:   CONFIG.EMAILDEGRADEDALERT,
        flaky:      CONFIG.EMAILFLAKYALERT,
        disk:       CONFIG.EMAILDISKALERT,
        host:       CONFIG.EMAILHOSTALERT,
        loglevel:   CONFIG.EMAILLOGLEVELALERT
    };
    if (alertType in typeFlags && !typeFlags[alertType]) return false;

    const label = EMAIL_ALERT_TYPE_LABEL[alertType] || String(alertType);
    const subject = String(CONFIG.EMAILSUBJECTPREFIX || '') + label;

    try {
        const payload = {
            to:      to,
            subject: subject,
            html:    message,
            text:    _emailPlainFromHtml(message)
        };
        if (CONFIG.EMAILFROM != null && String(CONFIG.EMAILFROM).trim()) {
            payload.from = String(CONFIG.EMAILFROM).trim();
        }

        sendTo(CONFIG.EMAILINSTANCE, 'send', payload);
        log(`[Prozess-Monitor v${SCRIPT_VERSION}] E-Mail-Alert gesendet: ${alertType}`, 'info');
        emailMissingRecipientLogged = false;
        return true;
    } catch (err) {
        log(`[Prozess-Monitor v${SCRIPT_VERSION}] E-Mail-Fehler: ${err}`, 'error');
        return false;
    }
}

// Zentrale Alarm-Versandfunktion mit gemeinsamem Cooldown.
// Sendet an Telegram, Pushover und E-Mail (sofern jeweils aktiviert).
function sendAlert(message, alertType) {
    const now = Date.now();
    const cooldownMs = _getAlertCooldownMs(alertType);

    if (lastAlertTimestamp[alertType] && now - lastAlertTimestamp[alertType] < cooldownMs) return;

    if (alertType === 'disk' && CONFIG.SKIPDISKTELEGRAMIFCONTROLLER && controllerHasDiskNotification()) {
        registerAdminNotification(message, alertType);
        lastAlertTimestamp[alertType] = now;
        return;
    }

    const sentAdmin = registerAdminNotification(message, alertType);
    if (sentAdmin && CONFIG.ADMINNOTIFICATIONSKIPTELEGRAM) {
        lastAlertTimestamp[alertType] = now;
        return;
    }

    const sentTelegram  = _doSendTelegram(message, alertType);
    const sentPushover  = _doSendPushover(message, alertType);
    const sentEmail     = _doSendEmail(message, alertType);

    if (sentAdmin || sentTelegram || sentPushover || sentEmail) {
        lastAlertTimestamp[alertType] = now;
    }
}

// Alias – intern noch genutzt, leitet an sendAlert weiter.
function sendTelegramAlert(message, alertType) {
    sendAlert(message, alertType);
}

// FIX #1: Fehlende Funktion – führte zu Runtime-Fehler in updateMonitoring().
function formatCPUAlertMessage(totalCPU, top5CPU) {
    let msg = '⚡ <b>KRITISCHER CPU-ALARM</b>\n';
    msg += '<b>Gesamt-CPU:</b> ' + Math.round(totalCPU) + '%\n';
    msg += '<b>Schwellwert:</b> ' + CONFIG.CPUCRITICAL + '%\n';
    msg += '<b>Top 3 Verbraucher:</b>\n';
    for (let i = 0; i < Math.min(3, top5CPU.length); i++) {
        msg += (i + 1) + '. ' + top5CPU[i].name + ' <b>(' + top5CPU[i].cpu + '%)</b>\n';
    }
    msg += '\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Formatiert RAM-Kritisch-Meldung mit Top-Verbrauchern.
function formatRAMAlertMessage(totalRAM, top5RAM) {
    let msg = '🧠 <b>KRITISCHER RAM-ALARM</b>\n';
    msg += '<b>Gesamt-RAM:</b> ' + Math.round(totalRAM) + ' MB\n';
    if (CONFIG.IOBROKERRAMTHRESHOLDMODE === 'percent') {
        const denom = getRamPercentDenominatorMB();
        if (denom) {
            const pct = Math.round((totalRAM / denom) * 1000) / 10;
            msg += '<b>Anteil Referenz-RAM:</b> ' + pct + '% (Bezug: ' + denom + ' MB)\n';
            msg += '<b>Schwellwert (kritisch):</b> ' + CONFIG.RAMCRITICALPCT + '% derselben Bezugsgröße\n';
        } else {
            msg += '<b>Schwellwert (Fallback, MB):</b> ' + CONFIG.RAMCRITICAL + ' MB';
            msg += ' — keine Bezugsgröße für Prozent (RAMPERCENT* prüfen)\n';
        }
    } else {
        msg += '<b>Schwellwert:</b> ' + CONFIG.RAMCRITICAL + ' MB\n';
    }
    msg += '<b>Top 3 Verbraucher:</b>\n';
    for (let i = 0; i < Math.min(3, top5RAM.length); i++) {
        msg += (i + 1) + '. ' + top5RAM[i].name + ' <b>(' + top5RAM[i].ram + ' MB)</b>\n';
    }
    msg += '\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung bei mehrfach laufender gleicher Instanz.
function formatDuplicateAlertMessage(duplicates) {
    let msg = '⚠️ <b>DOPPELSTART ERKANNT</b>\n';
    for (let i = 0; i < duplicates.length; i++) {
        msg += '<b>' + duplicates[i] + '</b>\n';
    }
    msg += '\nDieselbe Instanz läuft mehrfach. Adapter-Konfiguration prüfen!';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für alive=true, aber connected=false.
function formatDeadlockAlertMessage(deadlockAdapters) {
    let msg = '🔒 <b>DEADLOCK ERKANNT</b>\n';
    for (let i = 0; i < deadlockAdapters.length; i++) {
        msg += '• <b>' + deadlockAdapters[i] + '</b>\n';
    }
    msg += '\nAlive=true, aber Connected=false.\nNetzwerk-, Datenbank- oder Backend-Verbindung prüfen!';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für Memory-Leak-Kandidaten mit Confidence-Anzeige.
function formatMemoryLeakAlertMessage(leakAdapters) {
    let msg = '📈 <b>MEMORY LEAK ERKANNT</b>\n';
    msg += leakAdapters.length + ' Adapter mit kontinuierlichem RAM-Wachstum\n\n';
    for (let i = 0; i < Math.min(5, leakAdapters.length); i++) {
        const a = leakAdapters[i];
        const icon = a.confidence === 'high' ? '🔴' : a.confidence === 'medium' ? '🟠' : '🟡';
        msg += icon + ' <b>' + a.name + '</b>\n';
        msg += 'RAM: ' + a.currentRAM + ' MB | Wachstum: ' + a.growthRate + ' MB/h\n';
        msg += 'Confidence: <b>' + a.confidence.toUpperCase() + '</b>\n\n';
    }
    msg += 'Adapter-Neustart bzw. Detailprüfung empfohlen.';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für kritische Adapter-Gesundheit.
function formatHealthAlertMessage(criticalAdapters) {
    let msg = '❤️ <b>ADAPTER-GESUNDHEIT KRITISCH</b>\n';
    for (let i = 0; i < Math.min(5, criticalAdapters.length); i++) {
        msg += (i + 1) + '. <b>' + criticalAdapters[i].name + '</b> – ' + criticalAdapters[i].score + '/100\n';
    }
    msg += '\nBitte Adapter-Logs und Systemzustand prüfen.';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für erhöhte Error-/Warn-Rate.
function formatLogErrorAlertMessage(errorAdapters) {
    let msg = '📋 <b>ERHÖHTE ERROR-RATE</b>\n';
    for (let i = 0; i < Math.min(5, errorAdapters.length); i++) {
        const a = errorAdapters[i];
        msg += '<b>' + a.name + '</b>\n';
        msg += 'Errors: ' + a.errors1h + '/h | Warnings: ' + a.warns1h + '/h\n\n';
    }
    msg += '🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für degradierte Adapter mit kritischer Error-Rate plus Laufzeitauffälligkeiten.
function formatDegradedAlertMessage(degradedAdapters) {
    let msg = '⏱️ <b>DEGRADED ADAPTER ERKANNT</b>\n';
    msg += degradedAdapters.length + ' Adapter mit kritischer Error-Rate und auffälligem Laufzeitverhalten\n\n';

    for (let i = 0; i < Math.min(5, degradedAdapters.length); i++) {
        const a = degradedAdapters[i];

        msg += '<b>' + a.name + '</b>\n';
        msg += 'Errors 1h: <b>' + a.errors1h + '</b>';

        if (a.eventLoopLag !== null && a.eventLoopLag !== undefined) {
            msg += ' | Lag: <b>' + a.eventLoopLag + ' ms</b>';
        }

        if (a.cpu !== null && a.cpu !== undefined) {
            msg += ' | CPU: <b>' + a.cpu + '%</b>';
        }

        const reasons = [];
        if (a.degradedByLag) reasons.push('Lag');
        if (a.degradedByCPU) reasons.push('CPU');

        if (reasons.length > 0) {
            msg += ' | Trigger: <b>' + reasons.join(', ') + '</b>';
        }

        msg += '\nLogs und Laufzeitverhalten prüfen.\n\n';
    }

    msg += '🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}


// Meldung für kritischen oder warnenden freien Disk-Speicher.
function formatDiskAlertMessage(diskData) {
    let icon = diskData.severity === 'critical' ? '🚨' : '⚠️';
    let msg = icon + ' <b>DISK-SPACE-ALARM</b>\n';
    msg += '<b>Freier Speicher:</b> ' + diskData.freeGB + ' GB\n';
    msg += '<b>Belegt:</b> ' + diskData.usedPercent + '%\n';
    msg += '<b>Gesamt:</b> ' + diskData.totalGB + ' GB\n';
    msg += '\nSpeicherplatz prüfen und bereinigen!';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für Host-Probleme bei CPU und/oder RAM.
function formatHostAlertMessage(hostData) {
    let msg = '🖥️ <b>HOST-SYSTEM-ALARM</b>\n';
    if (hostData.cpuCritical) {
        msg += '<b>CPU kritisch:</b> ' + hostData.cpuLoad + '%\n';
        msg += 'ioBroker-Anteil: ' + hostData.ioBrokerCPU + '%\n';
        msg += 'Andere Prozesse: ' + Math.max(0, hostData.cpuLoad - hostData.ioBrokerCPU) + '%\n\n';
    }
    if (hostData.ramCritical) {
        msg += '<b>RAM kritisch (wenig frei):</b> ' + hostData.freeRAMMB + ' MB frei\n';
        msg += 'Genutzt: ' + hostData.usedRAMMB + ' MB / ' + hostData.totalRAMMB + ' MB\n';
        const denom = getRamPercentDenominatorMB() || hostData.totalRAMMB;
        if (CONFIG.HOSTRAMTHRESHOLDMODE === 'percent' && denom) {
            const fp = Math.round((hostData.freeRAMMB / denom) * 1000) / 10;
            msg += 'Freier Anteil: ' + fp + '% (kritisch ≤ ' + CONFIG.HOSTRAMFREECRITICALPCT + '%)\n';
        }
        msg += '\n';
    }
    msg += 'Andere Prozesse, Container oder Host-Last prüfen!';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// Meldung für Adapter mit häufigen Neustarts.
function formatFlakyAlertMessage(flakyAdapters) {
    let msg = '🔁 <b>FLAKY ADAPTER ERKANNT</b>\n';
    msg += flakyAdapters.length + ' Adapter mit häufigen Neustarts in den letzten 24 Stunden\n\n';
    for (let i = 0; i < Math.min(5, flakyAdapters.length); i++) {
        const a = flakyAdapters[i];
        msg += '<b>' + a.name + '</b> – ' + a.restarts24h + 'x in 24h\n';
    }
    msg += '\nAdapter-Logs und Konfiguration prüfen!';
    msg += '\n\n🕒 ' + new Date().toLocaleString('de-DE');
    return msg;
}

// ============================================================
// HILFSFUNKTIONEN
// ============================================================

// Legt einen State nur dann an, wenn er noch nicht existiert.
// Die Metadaten werden aus common übernommen oder sinnvoll ergänzt.
function ensureState(stateId, initialValue, common) {
    if (existsState(stateId)) return;

    const obj = {
        name:  common && common.name  ? common.name  : stateId,
        type:  common && common.type  ? common.type  : typeof initialValue,
        role:  common && common.role  ? common.role  : 'state',
        read:  common && typeof common.read  === 'boolean' ? common.read  : true,
        write: common && typeof common.write === 'boolean' ? common.write : true
    };

    createState(stateId, initialValue, obj);
}

// AURA-Dashboard: ISO-Zeitstempel lesbar ohne Sekunden (reiner Anzeige-Text).
function formatLastUpdateAnzeige(iso) {
    try {
        if (!iso) return '–';
        return new Date(iso).toLocaleString('de-DE', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch (e) {
        return String(iso || '–');
    }
}

// Zentraler Wrapper für alle States unter CONFIG.BASEPATH.
// Erstellt fehlende States automatisch und prüft vorhandene Typen.
function setStateValue(id, value, commonOverride) {
    const stateId = CONFIG.BASEPATH + '.' + id;

    let type = 'string';
    if (typeof value === 'number') type = 'number';
    else if (typeof value === 'boolean') type = 'boolean';

    const common = Object.assign({
        name: id,
        type: type,
        role: type === 'number' ? 'value' : (type === 'boolean' ? 'indicator' : 'text'),
        read: true,
        write: true
    }, commonOverride || {});

    if (!existsState(stateId)) {
        ensureState(stateId, value, common);
        return;
    }

    if (!ensureStateType(stateId, common.type)) {
        return;
    }

    setState(stateId, value, true);
}

// Schreibt JSON-States zuverlässig als String (Aura jsontable, VIS, …).
// role 'text': Aura jsontable parst JSON.parse(val) — bei role 'json' ist val oft schon ein Objekt.
function setJsonState(id, data, commonOverride) {
    commonOverride = commonOverride || {};
    data = auraJsonTablePayload(id, data);
    const emptyDefault = commonOverride.emptyDefault || '[]';
    const common = Object.assign(
        { type: 'string', role: 'text', write: false },
        commonOverride
    );
    delete common.emptyDefault;

    let payload = emptyDefault;
    try {
        if (data !== null && data !== undefined) {
            if (typeof data === 'string') {
                JSON.parse(data);
                payload = data;
            } else {
                payload = JSON.stringify(data);
            }
        }
    } catch (e) {
        payload = emptyDefault;
    }

    setStateValue(id, payload, common);
}

// Aura JsonTableWidget.parseJson() verwirft leere Arrays [] → UI „Ungültiges JSON“ (nicht leere Tabelle).
const AURA_JSON_TABLE_EMPTY_ROW = {
    DisabledAdapters: { name: 'Keine deaktivierten Adapter' },
    Top5CPU: { name: 'Keine Daten', cpu: 0 },
    Top5RAM: { name: 'Keine Daten', ram: 0 },
    DoppelstartListe: { name: 'Keine Doppelstarts' },
    DeadlockAdapters: { name: 'Keine Deadlocks' },
    DisconnectedAdapters: { name: 'Keine getrennten Adapter' },
    DegradedAdapters: { name: 'Keine degradierten Adapter' },
    Top5DegradedAdapters: { name: 'Keine degradierten Adapter' },
    FlakyAdapters: { name: 'Keine instabilen Adapter', restarts24h: 0, restarts7d: 0, restarts30d: 0 },
    CronRestartAdapters: { name: 'Keine Cron-Neustarts' },
    CronRestartAdaptersDetailed: { name: 'Keine Cron-Neustarts', restartSchedule: '—', nextRestartTime: '—', nextRestartAt: '—', nextRestartIso: '' },
    WorstAdapters: { name: 'Keine Daten', score: 0, grade: '—' },
    BestAdapters: { name: 'Keine Daten', score: 0, grade: '—' },
    MemoryLeakAdapters: { name: 'Keine Leaks' },
    Top5ErrorAdapters: { name: 'Keine Log-Fehler' },
    ControllerNotifications: { category: '', instance: '', message: 'Keine Controller-Meldungen' },
    AdapterUpdates: { name: 'Keine Adapter-Updates', installed: '', available: '' },
    AuditLogRecent: { adapter: 'Keine Audit-Einträge', time: '—', action: '—', by: '—' },
    AdapterLogLevels: { name: 'Keine abweichenden Loglevel', level: '', kind: '' },
    AdapterUpdateQuietAdapters: { name: 'Kein Adapter-Upload' }
};

function jsonTableRowsForAura(rows, emptyPlaceholderRow) {
    if (!Array.isArray(rows) || rows.length > 0) return rows;
    return emptyPlaceholderRow ? [emptyPlaceholderRow] : rows;
}

function auraJsonTablePayload(id, data) {
    if (!Array.isArray(data) || data.length > 0) return data;
    const row = AURA_JSON_TABLE_EMPTY_ROW[id];
    return row ? [row] : data;
}

function ensureJsonStatesAuraCompatible() {
    const auraTableIds = [
        'DisabledAdapters', 'Top5CPU', 'Top5RAM', 'DoppelstartListe',
        'DeadlockAdapters', 'DisconnectedAdapters', 'DegradedAdapters',
        'Top5DegradedAdapters', 'FlakyAdapters', 'CronRestartAdapters',
        'CronRestartAdaptersDetailed', 'WorstAdapters', 'BestAdapters',
        'MemoryLeakAdapters', 'Top5ErrorAdapters',
        'ControllerNotifications', 'AdapterUpdates', 'AuditLogRecent', 'AdapterLogLevels',
        'AdapterUpdateQuietAdapters'
    ];

    for (let i = 0; i < auraTableIds.length; i++) {
        const stateId = CONFIG.BASEPATH + '.' + auraTableIds[i];
        if (!existsObject(stateId)) continue;

        extendObject(stateId, { common: { role: 'text' } });

        const st = getState(stateId);
        if (!st || st.val === null || st.val === undefined) continue;

        const shortId = auraTableIds[i];
        let arr = st.val;
        if (typeof arr === 'string') {
            try { arr = JSON.parse(arr); } catch (e) { arr = null; }
        } else if (typeof arr === 'object' && arr !== null) {
            arr = arr;
        }

        if (Array.isArray(arr)) {
            const payload = auraJsonTablePayload(shortId, arr);
            setState(stateId, JSON.stringify(payload), true);
        }
    }
}

// Unterdrückt Alarme kurz nach Scriptstart,
// damit Initialisierungsphasen keine Fehlalarme auslösen.
function isInWarmup() {
    if (CONFIG.WARMUPMINUTES <= 0) return false;
    return (Date.now() - scriptStartTime) < (CONFIG.WARMUPMINUTES * 60000);
}

// Prüft, ob die aktuelle Uhrzeit innerhalb der konfigurierten Quiet Hours liegt.
// Achtung: QUIETHOURSSTART und QUIETHOURSEND müssen im Format HH:MM vorliegen.
function isQuietHours() {
    if (!CONFIG.QUIETHOURSENABLED) return false;

    const now   = new Date();
    const cur   = now.getHours() * 60 + now.getMinutes();
    const s     = CONFIG.QUIETHOURSSTART.split(':');
    const e     = CONFIG.QUIETHOURSEND.split(':');
    const start = parseInt(s[0]) * 60 + parseInt(s[1]);
    const end   = parseInt(e[0]) * 60 + parseInt(e[1]);

    if (start < end) return (cur >= start && cur < end);
    return (cur >= start || cur < end);
}

// Prüft den manuellen Wartungsmodus-State unter BASEPATH.
// Im Wartungsmodus werden Alarme bewusst blockiert.
function isMaintenanceMode() {
    if (!CONFIG.MAINTENANCEMODEENABLED) return false;

    const id = CONFIG.BASEPATH + '.MaintenanceMode';
    if (!existsState(id)) return false;

    const s = getState(id);
    return s && s.val === true;
}

// Verlängert die Update-Ruhe: Upload kann länger dauern als der Nachlauf,
// deshalb bei jedem Treffer „jetzt + N Minuten“ neu setzen.
function extendAdapterUpdateQuiet(adapterName) {
    if (!CONFIG.ADAPTERUPDATEQUIETENABLED) return;
    const hold = Math.max(1, CONFIG.ADAPTERUPDATEQUIETMINUTES || 10) * 60000;
    adapterUpdateQuietUntil = Date.now() + hold;
    const n = String(adapterName || '').replace(/^system\.adapter\./, '');
    if (n && adapterUpdateQuietNames.indexOf(n) === -1) {
        adapterUpdateQuietNames.push(n);
        if (adapterUpdateQuietNames.length > 20) adapterUpdateQuietNames.shift();
    }
    syncAdapterUpdateQuietStates();
}

function isAdapterUpdateQuiet() {
    if (!CONFIG.ADAPTERUPDATEQUIETENABLED) return false;
    if (Date.now() >= adapterUpdateQuietUntil) return false;
    return true;
}

function syncAdapterUpdateQuietStates() {
    const active = isAdapterUpdateQuiet();
    if (!active) adapterUpdateQuietNames = [];
    setStateValue('AdapterUpdateQuiet', active);
    setStateValue(
        'AdapterUpdateQuietUntil',
        active && adapterUpdateQuietUntil ? new Date(adapterUpdateQuietUntil).toISOString() : ''
    );
    setJsonState('AdapterUpdateQuietAdapters', adapterUpdateQuietNames.map(function (name) {
        return { name: name };
    }), { name: 'Adapter Update Quiet' });
}

function scanAdapterUploads() {
    if (!CONFIG.ADAPTERUPDATEQUIETENABLED) return;
    let found = false;
    const sel = $('state[id=system.adapter.*.upload]');
    if (sel) {
        for (let i = 0; i < sel.length; i++) {
            const id = sel[i];
            const st = readExistingState(id);
            if (!st || st.val == null) continue;
            const pct = Number(st.val);
            if (!(pct > 0)) continue;
            found = true;
            const m = String(id).match(/^system\.adapter\.([^.]+)\.upload$/);
            extendAdapterUpdateQuiet(m ? m[1] : id);
        }
    }
    if (!found && adapterUpdateQuietUntil && Date.now() >= adapterUpdateQuietUntil) {
        syncAdapterUpdateQuietStates();
    }
}

function initAdapterUploadSubscribe() {
    if (!CONFIG.ADAPTERUPDATEQUIETENABLED) return;
    on({ id: /^system\.adapter\.[^.]+\.upload$/, change: 'ne' }, function (obj) {
        try {
            if (!obj || !obj.state) return;
            const pct = Number(obj.state.val);
            const old = obj.oldState && obj.oldState.val != null ? Number(obj.oldState.val) : 0;
            // Nur echter Upload: Wert > 0, oder Rückfall 0 nach Upload (Nachlauf).
            if (!(pct > 0) && !(old > 0)) return;
            const m = String(obj.id || '').match(/^system\.adapter\.([^.]+)\.upload$/);
            extendAdapterUpdateQuiet(m ? m[1] : '');
        } catch (e) {}
    });
    scanAdapterUploads();
}

// Zentrale Sammelprüfung für Alarmunterdrückung.
// Reihenfolge: Warmup → Adapter-Update → Wartungsmodus → Quiet Hours.
function areAlarmsBlocked() {
    if (isInWarmup())             return { blocked: true, reason: 'Warmup' };
    if (isAdapterUpdateQuiet())   return { blocked: true, reason: 'Adapter-Update' };
    if (isMaintenanceMode())      return { blocked: true, reason: 'Wartungsmodus' };
    if (isQuietHours())           return { blocked: true, reason: 'Quiet Hours' };
    return { blocked: false };
}


// ============================================================
// ADAPTER-META CACHE
// type + restartSchedule + Cron-Erkennung
// ============================================================

function expandCronNumberAliases(value, isWeekday) {
    if (typeof value !== 'string') return value;
    const v = value.trim().toUpperCase();

    const months = {
        JAN: '1', FEB: '2', MAR: '3', APR: '4', MAY: '5', JUN: '6',
        JUL: '7', AUG: '8', SEP: '9', OCT: '10', NOV: '11', DEC: '12'
    };

    const weekdays = {
        SUN: '0', MON: '1', TUE: '2', WED: '3', THU: '4', FRI: '5', SAT: '6'
    };

    if (isWeekday && weekdays[v] !== undefined) return weekdays[v];
    if (!isWeekday && months[v] !== undefined) return months[v];
    return value;
}

function normalizeCronWeekday(value) {
    const n = parseInt(value, 10);
    if (isNaN(n)) return null;
    return n === 7 ? 0 : n;
}

function parseCronField(field, minVal, maxVal, options) {
    options = options || {};
    const isWeekday = options.isWeekday === true;

    if (!field || typeof field !== 'string') return [];
    field = field.trim();

    const result = new Set();

    function addValue(raw) {
        raw = expandCronNumberAliases(raw, isWeekday);
        const val = isWeekday ? normalizeCronWeekday(raw) : parseInt(raw, 10);
        if (val === null || isNaN(val)) return;
        if (val >= minVal && val <= maxVal) result.add(val);
    }

    function addRange(fromRaw, toRaw, stepRaw) {
        fromRaw = expandCronNumberAliases(fromRaw, isWeekday);
        toRaw = expandCronNumberAliases(toRaw, isWeekday);

        const from = isWeekday ? normalizeCronWeekday(fromRaw) : parseInt(fromRaw, 10);
        const to = isWeekday ? normalizeCronWeekday(toRaw) : parseInt(toRaw, 10);
        const step = stepRaw ? parseInt(stepRaw, 10) : 1;

        if (from === null || to === null || isNaN(from) || isNaN(to) || isNaN(step) || step <= 0) return;

        if (isWeekday && from > to) {
            for (let i = from; i <= 6; i += step) addValue(String(i));
            for (let i = 0; i <= to; i += step) addValue(String(i));
            return;
        }

        for (let i = from; i <= to; i += step) {
            if (i >= minVal && i <= maxVal) result.add(i);
        }
    }

    if (field === '*') {
        for (let i = minVal; i <= maxVal; i++) result.add(i);
        return Array.from(result).sort((a, b) => a - b);
    }

    const parts = field.split(',');
    for (let p of parts) {
        p = p.trim();
        if (!p) continue;

        if (p === '*') {
            for (let i = minVal; i <= maxVal; i++) result.add(i);
            continue;
        }

        let m;

        m = p.match(/^\*\/(\d+)$/);
        if (m) {
            const step = parseInt(m[1], 10);
            if (!isNaN(step) && step > 0) {
                for (let i = minVal; i <= maxVal; i += step) result.add(i);
            }
            continue;
        }

        m = p.match(/^([^/-]+)-([^/]+)(?:\/(\d+))?$/);
        if (m) {
            addRange(m[1], m[2], m[3]);
            continue;
        }

        m = p.match(/^([^/]+)\/(\d+)$/);
        if (m) {
            const startRaw = expandCronNumberAliases(m[1], isWeekday);
            const start = isWeekday ? normalizeCronWeekday(startRaw) : parseInt(startRaw, 10);
            const step = parseInt(m[2], 10);

            if (start !== null && !isNaN(start) && !isNaN(step) && step > 0) {
                for (let i = start; i <= maxVal; i += step) {
                    if (i >= minVal && i <= maxVal) result.add(i);
                }
            }
            continue;
        }

        addValue(p);
    }

    return Array.from(result).sort((a, b) => a - b);
}

function parseCronExpression(cronExpr) {
    if (!cronExpr || typeof cronExpr !== 'string') return null;

    try {
        const parts = cronExpr.trim().split(/\s+/).map(p => p.trim());
        if (parts.length < 5) return null;

        const minuteField = parts[0];
        const hourField = parts[1];
        const domField = parts[2];
        const monthField = parts[3];
        const dowField = parts[4];

        const minutes = parseCronField(minuteField, 0, 59);
        const hours = parseCronField(hourField, 0, 23);
        const daysOfMonth = parseCronField(domField, 1, 31);
        const months = parseCronField(monthField, 1, 12);
        const daysOfWeek = parseCronField(dowField, 0, 6, { isWeekday: true });

        if (
            minutes.length === 0 ||
            hours.length === 0 ||
            daysOfMonth.length === 0 ||
            months.length === 0 ||
            daysOfWeek.length === 0
        ) {
            return null;
        }

        return {
            expr: cronExpr,
            minuteField,
            hourField,
            domField,
            monthField,
            dowField,
            minutes,
            hours,
            daysOfMonth,
            months,
            daysOfWeek,
            anyDom: domField === '*',
            anyDow: dowField === '*'
        };
    } catch (e) {
        return null;
    }
}

function parseCronToMinutes(cronExpr) {
    const cron = parseCronExpression(cronExpr);
    if (!cron) return [];

    const result = [];
    for (let i = 0; i < cron.hours.length; i++) {
        for (let j = 0; j < cron.minutes.length; j++) {
            result.push(cron.hours[i] * 60 + cron.minutes[j]);
        }
    }

    return Array.from(new Set(result)).sort((a, b) => a - b);
}

function matchesCronDate(cron, date) {
    if (!cron || !date) return false;

    const minute = date.getMinutes();
    const hour = date.getHours();
    const day = date.getDate();
    const month = date.getMonth() + 1;
    const dow = date.getDay();

    if (cron.minutes.indexOf(minute) === -1) return false;
    if (cron.hours.indexOf(hour) === -1) return false;
    if (cron.months.indexOf(month) === -1) return false;

    const domMatch = cron.daysOfMonth.indexOf(day) !== -1;
    const dowMatch = cron.daysOfWeek.indexOf(dow) !== -1;

    if (cron.anyDom && cron.anyDow) return true;
    if (cron.anyDom) return dowMatch;
    if (cron.anyDow) return domMatch;

    return domMatch || dowMatch;
}

function findNextCronOccurrence(cronExpr, fromDate, searchDays) {
    const cron = parseCronExpression(cronExpr);
    if (!cron) return null;

    const start = fromDate ? new Date(fromDate.getTime()) : new Date();
    start.setSeconds(0, 0);
    start.setMinutes(start.getMinutes() + 1);

    const maxChecks = (searchDays || 366) * 24 * 60;
    const candidate = new Date(start.getTime());

    for (let i = 0; i < maxChecks; i++) {
        if (matchesCronDate(cron, candidate)) {
            return new Date(candidate.getTime());
        }
        candidate.setMinutes(candidate.getMinutes() + 1);
    }

    return null;
}

function formatCronDateTime(date) {
    if (!date) return '-';
    return date.toLocaleString('de-DE', {
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function formatCronTime(date) {
    if (!date) return '-';
    return date.toLocaleTimeString('de-DE', {
        hour: '2-digit',
        minute: '2-digit'
    });
}

// Instanz-Objekt system.adapter.name.N (ohne getObject bei fehlendem Objekt).
function systemAdapterInstanceObjectId(adapterName, instance) {
    return 'system.adapter.' + adapterName + '.' + instance;
}

// Entfernt Einträge für deinstallierte Adapter aus RAM-Strukturen
// (vermeidet Altlasten in persistierten JSON-States).
function purgeOrphanAdapterPersistentData() {
    if (typeof existsObject !== 'function') return;

    let uptimeTouched = false;
    for (const k of Object.keys(adapterUptimeHistory)) {
        if (!existsObject('system.adapter.' + k)) {
            delete adapterUptimeHistory[k];
            uptimeTouched = true;
        }
    }
    if (uptimeTouched) uptimeHistoryDirty = true;

    let logTouched = false;
    for (const k of Object.keys(logErrorHistory)) {
        if (!existsObject('system.adapter.' + k)) {
            delete logErrorHistory[k];
            logTouched = true;
        }
    }
    if (logTouched) logErrorHistoryDirty = true;

    let memTouched = false;
    for (const k of Object.keys(memoryHistoryCache)) {
        if (!existsObject('system.adapter.' + k)) {
            delete memoryHistoryCache[k];
            memTouched = true;
        }
    }
    if (memTouched) memoryHistoryDirty = true;

    for (const k of Object.keys(adapterTypeCache)) {
        if (!existsObject('system.adapter.' + k)) {
            delete adapterTypeCache[k];
        }
    }

    if (uptimeTouched) saveUptimeHistory();
    if (logTouched) saveLogErrorHistory();
    if (memTouched) saveAllMemoryHistory();
}

function getAdapterMeta(adapterName, instance) {
    const key = adapterName + '.' + instance;
    const objId = systemAdapterInstanceObjectId(adapterName, instance);

    if (typeof existsObject === 'function' && !existsObject(objId)) {
        delete adapterTypeCache[key];
        return {
            type: 'daemon',
            restartSchedule: null,
            cronParsed: null,
            cronMinutes: [],
            compact: false,
            compactGroup: null
        };
    }

    if (adapterTypeCache[key] !== undefined) return adapterTypeCache[key];

    let meta = {
        type: 'daemon',
        restartSchedule: null,
        cronParsed: null,
        cronMinutes: [],
        compact: false,
        compactGroup: null
    };

    try {
        const obj = getCachedInstanceObject(objId) || getObject(objId);

        if (obj && obj.common) {
            if (obj.common.mode) meta.type = obj.common.mode;
            if (obj.common.compact) meta.compact = true;
            if (obj.common.compactGroup != null) meta.compactGroup = obj.common.compactGroup;

            if (typeof obj.common.restartSchedule === 'string' && obj.common.restartSchedule.trim() !== '') {
                meta.restartSchedule = obj.common.restartSchedule.trim();
            } else if (typeof obj.common.schedule === 'string' && obj.common.schedule.trim() !== '') {
                meta.restartSchedule = obj.common.schedule.trim();
            }
        }

        if (!meta.restartSchedule && obj && obj.native) {
            const nativeCandidates = [
                obj.native.restartSchedule,
                obj.native.schedule,
                obj.native.cron,
                obj.native.restartCron
            ];

            for (let i = 0; i < nativeCandidates.length; i++) {
                const candidate = nativeCandidates[i];
                if (typeof candidate === 'string' && candidate.trim() !== '') {
                    meta.restartSchedule = candidate.trim();
                    break;
                }
            }
        }

        if (meta.restartSchedule) {
            meta.cronParsed = parseCronExpression(meta.restartSchedule);
            meta.cronMinutes = parseCronToMinutes(meta.restartSchedule);
            if (!Array.isArray(meta.cronMinutes)) meta.cronMinutes = [];
        }
    } catch (e) {
        delete adapterTypeCache[key];
        return meta;
    }

    adapterTypeCache[key] = meta;
    return meta;
}

function getAdapterType(adapterName, instance) {
    return getAdapterMeta(adapterName, instance).type;
}

function isPlannedCronRestart(adapterName, instance, when) {
    const meta = getAdapterMeta(adapterName, instance);
    if (!meta.restartSchedule || !meta.cronParsed) return false;

    const now = when ? new Date(when) : new Date();

    for (let offset = -CONFIG.CRONRESTARTTOLERANCE; offset <= CONFIG.CRONRESTARTTOLERANCE; offset++) {
        const candidate = new Date(now.getTime());
        candidate.setSeconds(0, 0);
        candidate.setMinutes(candidate.getMinutes() + offset);

        if (matchesCronDate(meta.cronParsed, candidate)) {
            return true;
        }
    }

    return false;
}

// Roh-Summe RestartCount24h bleibt; diese Zahl ist für Kachel/Grafana:
// geplante Cron-Zeitpunkte raus, gleichzeitige Host-Welle zählt als 1.
function countUnplannedRestarts24h(cutoff24h) {
    const events = [];
    const names = Object.keys(adapterUptimeHistory);
    for (let i = 0; i < names.length; i++) {
        const fullName = names[i];
        const h = adapterUptimeHistory[fullName];
        if (!h || !Array.isArray(h.restart7dLog)) continue;
        const dot = fullName.lastIndexOf('.');
        const baseName = dot > 0 ? fullName.substring(0, dot) : fullName;
        const instance = dot > 0 ? fullName.substring(dot + 1) : '0';
        for (let k = 0; k < h.restart7dLog.length; k++) {
            const ts = h.restart7dLog[k];
            if (ts <= cutoff24h) continue;
            if (isPlannedCronRestart(baseName, instance, ts)) continue;
            events.push({ ts: ts, name: fullName });
        }
    }
    events.sort(function (a, b) { return a.ts - b.ts; });

    const windowMs = (CONFIG.RESTARTMASSWINDOWSEC || 120) * 1000;
    const minMass = CONFIG.RESTARTMASSMINADAPTERS || 10;
    let count = 0;
    let i = 0;
    while (i < events.length) {
        let j = i;
        const seen = {};
        let nAdapters = 0;
        while (j < events.length && events[j].ts - events[i].ts <= windowMs) {
            if (!seen[events[j].name]) {
                seen[events[j].name] = true;
                nAdapters++;
            }
            j++;
        }
        count += nAdapters >= minMass ? 1 : (j - i);
        i = j;
    }
    return count;
}

function getNextCronRestartDate(adapterName, instance) {
    const meta = getAdapterMeta(adapterName, instance);
    if (!meta.restartSchedule) return null;
    return findNextCronOccurrence(meta.restartSchedule, new Date(), 366);
}

function getCronSortValue(date) {
    if (!date) return '';
    return date.toISOString();
}


// ============================================================
// RESTART-HISTORY PERSISTENZ
// ============================================================

// Lädt die persistierte Restart-History aus dem internen JSON-State.
// Alte Einträge werden direkt beim Laden auf die relevanten Zeitfenster
// (7 Tage / 30 Tage) bereinigt.
function loadUptimeHistory() {
    const id = CONFIG.BASEPATH + '.UptimeHistoryInternal';
    if (!existsState(id)) return;

    const s = getState(id);
    if (!s || !s.val) return;

    try {
        const parsed = JSON.parse(s.val);

        if (parsed && typeof parsed === 'object') {
            adapterUptimeHistory = parsed;
            const now = Date.now();

            for (const adapter in adapterUptimeHistory) {
                const h = adapterUptimeHistory[adapter];
                if (h.restart7dLog)  h.restart7dLog  = h.restart7dLog.filter(t => t > now - 604800000);
                if (h.restart30dLog) h.restart30dLog = h.restart30dLog.filter(t => t > now - 2592000000);
            }

            log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Uptime-History geladen (' + Object.keys(adapterUptimeHistory).length + ' Adapter)', 'info');
        }
    } catch (e) {
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Uptime-History konnte nicht geladen werden: ' + e, 'warn');
    }
}

// Schreibt die Restart-History nur dann zurück,
// wenn das Dirty-Flag gesetzt wurde.
function saveUptimeHistory() {
    if (!uptimeHistoryDirty) return;

    const id   = CONFIG.BASEPATH + '.UptimeHistoryInternal';
    const data = JSON.stringify(adapterUptimeHistory);

    if (!existsState(id)) {
        createState(id, data, {
            name: 'Uptime History Internal',
            type: 'string',
            role: 'json',
            read: true,
            write: false
        });
    } else {
        setState(id, data, true);
    }

    uptimeHistoryDirty = false;
}


// =====================================================================
// LOG-ERROR-TRACKING
// Echtzeit-Auswertung über onLog() des JavaScript-Adapters.
// Erfasst neue warn/error-Logeinträge live und ordnet sie nach
// Möglichkeit dem jeweiligen Adapter zu.
// =====================================================================

function normalizeLogSeverity(raw) {
    const sev = String(raw || '').toLowerCase().trim();
    if (sev === 'error' || sev === 'err') return 'error';
    if (sev === 'warn' || sev === 'warning') return 'warn';
    if (sev === 'info') return 'info';
    return '';
}

function extractAdapterNameFromLogSource(source) {
    const s = String(source || '').trim();
    let m = null;

    m = s.match(/^system\.adapter\.([^.]+)\.(\d+)$/);
    if (m) return m[1] + '.' + m[2];

    m = s.match(/^adapter\.([^.]+)\.(\d+)$/);
    if (m) return m[1] + '.' + m[2];

    m = s.match(/^([^.]+)\.(\d+)$/);
    if (m) return m[1] + '.' + m[2];

    return null;
}

// Initialisiert das Echtzeit-Tracking über onLog() des
// JavaScript-Adapters. Bereits vorhandene Historie wird aus dem
// internen JSON-State geladen. Neue warn/error-Logs werden
// laufenden Adaptern zugeordnet und in logErrorHistory gespeichert.

function initializeLogErrorTracking() {
    if (!CONFIG.LOGERRORTRACKINGENABLED) return;

    const histId = CONFIG.BASEPATH + '.LogErrorHistory';
    if (existsState(histId)) {
        const s = getState(histId);
        if (s && s.val) {
            try {
                logErrorHistory = JSON.parse(s.val);
            } catch (e) {
                logErrorHistory = {};
            }
        }
    }

    logTrackingRuntimeAvailable = false;

    if (typeof onLog !== 'function') {
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] onLog() nicht verfügbar. Log-Tracking deaktiviert.', 'warn');
        return;
    }

    try {
        onLog('*', function (entry) {
            if (!entry) return;

            const severity = normalizeLogSeverity(entry.severity || entry.level);
            if (!severity || !CONFIG.LOGTRACKLEVELS[severity]) return;

            const message = String(entry.message || entry.msg || '').trim();
            if (!message) return;

            if (message.indexOf('[Prozess-Monitor v') === 0) return;

            const source = entry.from || entry._id || entry.id || '';
            const adapterName = extractAdapterNameFromLogSource(source);
            if (!adapterName) return;

            const now = Date.now();

            if (!logErrorHistory[adapterName]) {
                logErrorHistory[adapterName] = {
                    errors: [],
                    warns: []
                };
            }

            const item = {
                timestamp: now,
                severity: severity,
                message: message.substring(0, 200)
            };

            if (severity === 'error') {
                logErrorHistory[adapterName].errors.push(item);
            } else if (severity === 'warn') {
                logErrorHistory[adapterName].warns.push(item);
            } else {
                return;
            }

            cleanupOldLogErrors(adapterName);
            logErrorHistoryDirty = true;
        });

        logTrackingRuntimeAvailable = true;
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Log-Error-Tracking aktiv (onLog)', 'info');
    } catch (e) {
        logTrackingRuntimeAvailable = false;
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] onLog()-Initialisierung fehlgeschlagen: ' + e, 'error');
    }
}

// FIX #4a: Entfernt alte Einträge per Zeit-Filter und begrenzt zusätzlich
// die Gesamtanzahl auf MAX_LOG_ENTRIES_PER_LEVEL, damit logErrorHistory
// nicht unbegrenzt wächst (z. B. bei Adaptern mit sehr hoher Fehlerrate).
function cleanupOldLogErrors(adapterName) {
    const cutoff = Date.now() - (CONFIG.LOGERRORHISTORYHOURS * 3600000);
    if (!logErrorHistory[adapterName]) return;

    if (logErrorHistory[adapterName].errors) {
        logErrorHistory[adapterName].errors =
            logErrorHistory[adapterName].errors.filter(e => e.timestamp > cutoff);
        if (logErrorHistory[adapterName].errors.length > MAX_LOG_ENTRIES_PER_LEVEL) {
            logErrorHistory[adapterName].errors =
                logErrorHistory[adapterName].errors.slice(-MAX_LOG_ENTRIES_PER_LEVEL);
        }
    }

    if (logErrorHistory[adapterName].warns) {
        logErrorHistory[adapterName].warns =
            logErrorHistory[adapterName].warns.filter(e => e.timestamp > cutoff);
        if (logErrorHistory[adapterName].warns.length > MAX_LOG_ENTRIES_PER_LEVEL) {
            logErrorHistory[adapterName].warns =
                logErrorHistory[adapterName].warns.slice(-MAX_LOG_ENTRIES_PER_LEVEL);
        }
    }
}

// Führt die Bereinigung global in konfigurierten Abständen aus
// und persistiert die Log-History anschlieÃŸend.
function cleanupAllLogErrors() {
    if (!CONFIG.LOGERRORTRACKINGENABLED) return;

    const now = Date.now();
    if ((now - lastLogErrorCleanup) < (CONFIG.LOGERRORCLEANUPINTERVAL * 60000)) return;

    lastLogErrorCleanup = now;

    for (const a in logErrorHistory) {
        cleanupOldLogErrors(a);
    }

    logErrorHistoryDirty = true;
    saveLogErrorHistory();
}

// Speichert die Log-History nur dann,
// wenn seit der letzten Speicherung Änderungen aufgetreten sind.
function saveLogErrorHistory() {
    if (!logErrorHistoryDirty) return;

    const id = CONFIG.BASEPATH + '.LogErrorHistory';

    if (!existsState(id)) {
        createState(id, JSON.stringify(logErrorHistory), {
            name: 'Log Error History Internal',
            type: 'string',
            role: 'json',
            read: true,
            write: false
        });
    } else {
        setState(id, JSON.stringify(logErrorHistory), true);
    }

    logErrorHistoryDirty = false;
}

// Liefert aggregierte Error-/Warn-Werte für einen Adapter
// für 1h und 24h sowie grobe Durchschnittsraten.
function getLogErrorStats(adapterName) {
    if (!logErrorHistory[adapterName]) {
        return {
            errors1h: 0,
            warns1h: 0,
            errors24h: 0,
            warns24h: 0,
            errorRate: 0,
            warnRate: 0
        };
    }

    const oneHourAgo = Date.now() - 3600000;
    const errors = logErrorHistory[adapterName].errors;
    const warns  = logErrorHistory[adapterName].warns;

    return {
        errors1h:  errors.filter(e => e.timestamp > oneHourAgo).length,
        warns1h:   warns.filter(e => e.timestamp > oneHourAgo).length,
        errors24h: errors.length,
        warns24h:  warns.length,
        errorRate: Math.round(errors.length / 24 * 10) / 10,
        warnRate:  Math.round(warns.length  / 24 * 10) / 10
    };
}

// Bewertet alle laufenden Adapter anhand der per onLog()
// gesammelten Log-Historie, schreibt die Ergebnis-States und
// verschickt bei kritischen Fällen Telegram.

function updateLogErrorMonitoring() {
    if (!CONFIG.LOGERRORTRACKINGENABLED || !logTrackingRuntimeAvailable) {
        setJsonState('LogErrorsAll', {}, { emptyDefault: '{}', name: 'Alle Log-Errors', read: true });
        setStateValue('LogErrorCount', 0);
        setStateValue('LogErrors1hTotal', 0);
        setStateValue('LogWarns1hTotal', 0);
        setJsonState('Top5ErrorAdapters', [], { name: 'Top 5 Error Adapter', read: true });
        return;
    }

    const processes = getProcessList();
    const errorAdapters = [];
    const logErrorsAll = {};

    let totalErrors1h = 0;
    let totalWarns1h = 0;

    for (let i = 0; i < processes.length; i++) {
        const adapterName = processes[i].name + '.' + processes[i].instance;
        const stats = getLogErrorStats(adapterName);

        logErrorsAll[adapterName] = stats;
        totalErrors1h += stats.errors1h;
        totalWarns1h += stats.warns1h;

        let severity = 'none';

        if (stats.errors1h >= CONFIG.LOGERRORCRITICAL) {
            severity = 'critical';
        } else if (stats.errors1h >= CONFIG.LOGERRORWARNING) {
            severity = 'warning';
        } else if (stats.warns1h >= CONFIG.LOGWARNCRITICAL) {
            severity = 'critical';
        } else if (stats.warns1h >= CONFIG.LOGWARNWARNING) {
            severity = 'warning';
        }

        if (severity !== 'none') {
            errorAdapters.push({
                name: adapterName,
                severity: severity,
                errors1h: stats.errors1h,
                warns1h: stats.warns1h,
                errors24h: stats.errors24h,
                warns24h: stats.warns24h,
                errorRate: stats.errorRate,
                warnRate: stats.warnRate
            });
        }
    }

    setJsonState('LogErrorsAll', logErrorsAll, { emptyDefault: '{}', name: 'Alle Log-Errors', read: true });

    errorAdapters.sort((a, b) => b.errors1h - a.errors1h);

    setStateValue('LogErrorCount', errorAdapters.length);
    setStateValue('LogErrors1hTotal', totalErrors1h);
    setStateValue('LogWarns1hTotal', totalWarns1h);
    setJsonState('Top5ErrorAdapters', errorAdapters.slice(0, 5), { name: 'Top 5 Error Adapter', read: true });

    const criticals = errorAdapters.filter(a => a.severity === 'critical');
    if (criticals.length > 0 && !areAlarmsBlocked().blocked) {
        sendAlert(formatLogErrorAlertMessage(criticals), 'logError');
    }

    cleanupAllLogErrors();
}

// ============================================================
// MEMORY-LEAK DETECTION
// restart-resistente RAM-History-Auswertung
// ============================================================

// Erkennt wahrscheinliche Adapter-Neustarts anhand eines deutlichen RAM-Abfalls
// zwischen zwei Messpunkten.
function detectRestarts(history) {
    const restarts = [];

    for (let i = 1; i < history.length; i++) {
        const prev = history[i - 1].ram;
        const curr = history[i].ram;
        const drop = prev - curr;

        if (
            (drop / prev) > CONFIG.MEMORYLEAKRESTARTDROPPERCENT &&
            drop > CONFIG.MEMORYLEAKRESTARTDROPMINMB
        ) {
            restarts.push({
                index: i,
                timestamp: history[i].timestamp,
                ramBefore: prev,
                ramAfter: curr,
                drop
            });
        }
    }

    return restarts;
}

// Teilt eine RAM-History in Segmente auf, getrennt durch erkannte Restarts.
// Dadurch kann die Analyse auch bei Adapter-Neustarts sinnvoll weiterlaufen.
function segmentHistoryByRestarts(history) {
    const restarts = detectRestarts(history);

    if (restarts.length === 0) {
        return [{ data: history, hasRestart: false }];
    }

    const segments = [];

    if (restarts[0].index > 0) {
        segments.push({
            data: history.slice(0, restarts[0].index),
            hasRestart: false
        });
    }

    for (let i = 0; i < restarts.length; i++) {
        const si = restarts[i].index;
        const ei = (i < restarts.length - 1)
            ? restarts[i + 1].index - 1
            : history.length - 1;

        segments.push({
            data: history.slice(si, ei + 1),
            hasRestart: true
        });
    }

    return segments;
}

// Führt eine robuste Trendanalyse auf der RAM-History durch.
// Bewertet Wachstum, Linearität, Varianz, Trendrichtung und Restart-Segmente.
function calculateGrowthRateAdvanced(history, hours) {
    const empty = {
        growthRate: 0,
        r2: 0,
        variance: 0,
        isLinear: false,
        confidence: 'none',
        datapoints: history.length,
        totalGrowth: 0,
        upTrendPercent: 0,
        segments: 0,
        currentCycleGrowth: 0,
        currentCycleRate: 0
    };

    if (history.length < CONFIG.MEMORYLEAKMINDATAPOINTS) return empty;

    const cutoff = Date.now() - (hours * 3600000);
    const relevant = history.filter(e => e.timestamp > cutoff);

    if (relevant.length < CONFIG.MEMORYLEAKMINDATAPOINTS) {
        return Object.assign({}, empty, { datapoints: relevant.length });
    }

    const segments = segmentHistoryByRestarts(relevant);
    const currentSegment = segments[segments.length - 1];
    let analysisData = currentSegment.data;

    if (analysisData.length < CONFIG.MEMORYLEAKMINDATAPOINTS && segments.length > 1) {
        analysisData = [];
        for (let i = Math.max(0, segments.length - 2); i < segments.length; i++) {
            analysisData = analysisData.concat(segments[i].data);
        }
    }

    const n = analysisData.length;
    if (n < CONFIG.MEMORYLEAKMINDATAPOINTS) {
        return Object.assign({}, empty, { datapoints: n, segments: segments.length });
    }

    const totalGrowth = analysisData[n - 1].ram - analysisData[0].ram;
    const currentCycleGrowth =
        currentSegment.data[currentSegment.data.length - 1].ram - currentSegment.data[0].ram;

    let ups = 0;
    for (let i = 1; i < n; i++) {
        if (analysisData[i].ram > analysisData[i - 1].ram) ups++;
    }
    const upTrendPercent = ups / (n - 1);

    let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
    for (let i = 0; i < n; i++) {
        sumX += i;
        sumY += analysisData[i].ram;
        sumXY += i * analysisData[i].ram;
        sumX2 += i * i;
    }

    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;
    const meanY = sumY / n;

    let ssRes = 0, ssTot = 0;
    for (let i = 0; i < n; i++) {
        ssRes += Math.pow(analysisData[i].ram - (slope * i + intercept), 2);
        ssTot += Math.pow(analysisData[i].ram - meanY, 2);
    }

    const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;

    let varSum = 0;
    for (let i = 0; i < n; i++) {
        varSum += Math.pow(analysisData[i].ram - meanY, 2);
    }
    const variance = Math.sqrt(varSum / n);

    const timeDiffHours =
        (analysisData[n - 1].timestamp - analysisData[0].timestamp) / 3600000;
    // slope = MB pro Messpunkt (Index). Über (n-1) Schritte in timeDiffHours → MB/h.
    const growthRatePerHour =
        timeDiffHours > 0 && n > 1
            ? (slope * (n - 1)) / timeDiffHours
            : 0;

    const ccHours =
        (currentSegment.data[currentSegment.data.length - 1].timestamp - currentSegment.data[0].timestamp) / 3600000;
    const currentCycleRate = ccHours > 0 ? currentCycleGrowth / ccHours : 0;

    const hasRestarts = segments.length > 1;
    const minR2 = hasRestarts ? CONFIG.MEMORYLEAKMINR2 * 0.85 : CONFIG.MEMORYLEAKMINR2;
    const minUpTrend = hasRestarts
        ? CONFIG.MEMORYLEAKMINUPTRENDPERCENT * 0.85
        : CONFIG.MEMORYLEAKMINUPTRENDPERCENT;

    const isLinear =
        r2 >= minR2 &&
        upTrendPercent >= minUpTrend &&
        totalGrowth >= CONFIG.MEMORYLEAKMINTOTALGROWTH &&
        currentCycleGrowth >= CONFIG.MEMORYLEAKCURRENTCYCLEMINGROWTH;

    let confidence = 'none';
    if (isLinear) {
        const eff = Math.max(growthRatePerHour, currentCycleRate);

        if (
            r2 > 0.80 &&
            variance < CONFIG.MEMORYLEAKLOWVARIANCE &&
            eff >= CONFIG.MEMORYGROWTHCRITICAL &&
            upTrendPercent > 0.70 &&
            currentCycleGrowth > 50
        ) {
            confidence = 'high';
        } else if (
            r2 >= minR2 &&
            variance < CONFIG.MEMORYLEAKHIGHVARIANCE &&
            eff >= CONFIG.MEMORYGROWTHWARNING &&
            upTrendPercent >= minUpTrend
        ) {
            confidence = 'medium';
        } else {
            confidence = 'low';
        }
    }

    // Nur bei bestätigt linearem Trend die stärkere Rate melden (wie bei eff/confidence).
    // Ohne isLinear würde ein kurzer Peak sonst in Grafana/Telegram wie ein Leak aussehen.
    const reportedGrowthRate = isLinear
        ? Math.max(growthRatePerHour, currentCycleRate)
        : growthRatePerHour;

    return {
        growthRate: Math.round(reportedGrowthRate * 10) / 10,
        r2: Math.round(r2 * 100) / 100,
        variance: Math.round(variance),
        isLinear,
        confidence,
        datapoints: n,
        totalGrowth: Math.round(totalGrowth),
        upTrendPercent: Math.round(upTrendPercent * 100) / 100,
        segments: segments.length,
        currentCycleGrowth: Math.round(currentCycleGrowth),
        currentCycleRate: Math.round(currentCycleRate * 10) / 10
    };
}

// Schätzt, nach wie vielen Tagen ein kritischer RAM-Schwellwert erreicht würde,
// falls das aktuelle Wachstum konstant anhält.
function calculateDaysUntilCritical(currentRAM, growthRate, criticalThreshold) {
    if (growthRate <= 0) return null;

    const diff = criticalThreshold - currentRAM;
    if (diff <= 0) return 0;

    return Math.round((diff / growthRate / 24) * 10) / 10;
}

// Liest die RAM-History eines Adapters aus dem Cache oder aus dem zentralen JSON-State.
function getMemoryHistory(adapterName) {
    if (memoryHistoryCache[adapterName]) return memoryHistoryCache[adapterName];

    const id = CONFIG.BASEPATH + '.MemoryHistoryAll';

    if (!existsState(id)) {
        memoryHistoryCache[adapterName] = [];
        return memoryHistoryCache[adapterName];
    }

    const s = getState(id);
    if (!s || !s.val) {
        memoryHistoryCache[adapterName] = [];
        return memoryHistoryCache[adapterName];
    }

    try {
        const parsed = JSON.parse(s.val);

        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            memoryHistoryCache = parsed;
        }
    } catch (e) {
        // falls JSON defekt ist, Cache nicht überschreiben
    }

    if (!Array.isArray(memoryHistoryCache[adapterName])) {
        memoryHistoryCache[adapterName] = [];
    }

    return memoryHistoryCache[adapterName];
}

// FIX #4b: Begrenzt die gespeicherte RAM-History auf MAX_MEMORY_HISTORY_ENTRIES
// Einträge, damit memoryHistoryCache bei Dauerbetrieb nicht unbegrenzt wächst.
// Das zentrale JSON wird gesammelt am Ende des Health-Zyklus geschrieben.
function saveMemoryHistory(adapterName, history) {
    const capped = Array.isArray(history)
        ? history.slice(-MAX_MEMORY_HISTORY_ENTRIES)
        : [];
    memoryHistoryCache[adapterName] = capped;
    memoryHistoryDirty = true;
}

// Schreibt alle RAM-Historien gesammelt in den zentralen JSON-State.
// Dadurch werden viele unnötige Einzel-Schreibvorgänge vermieden.
function saveAllMemoryHistory() {
    if (!memoryHistoryDirty) return;

    const id = CONFIG.BASEPATH + '.MemoryHistoryAll';
    const data = JSON.stringify(memoryHistoryCache);

    if (!existsState(id)) {
        createState(id, data, {
            name: 'Alle Memory-History-Daten',
            type: 'string',
            role: 'json',
            read: true,
            write: false
        });
        memoryHistoryDirty = false;
        return;
    }

    const current = getState(id);
    if (current && current.val === data) {
        memoryHistoryDirty = false;
        return;
    }

    setState(id, data, true);
    memoryHistoryDirty = false;
}


// Prüft, ob ein vorhandener State den erwarteten Typ besitzt.
// Bei Typkonflikten wird nur gewarnt, aber nichts automatisch überschrieben.
function ensureStateType(stateId, expectedType) {
    if (!existsState(stateId)) return false;

    const obj = getObject(stateId);
    if (obj && obj.common && obj.common.type !== expectedType) {
        log(
            '[Prozess-Monitor v' + SCRIPT_VERSION + '] State-Typ-Mismatch bei ' +
            stateId + ': vorhanden=' + obj.common.type +
            ', erwartet=' + expectedType + ' - bitte manuell prüfen.',
            'warn'
        );
        return false;
    }

    return true;
}


// ============================================================
// HEALTH SCORE SYSTEM
// ============================================================

// Berechnet den Gesundheitswert eines Adapters aus CPU, RAM, Uptime,
// Memory-Leak-Indikatoren, Connection-Zustand, Log-Fehlern und Restarts.
function calculateHealthScore(adapterName, stats, adapterType, instance, baseName) {
    if (!stats) return null;

    const typeAdj = CONFIG.HEALTHTYPEADJUSTMENTS[adapterType] || {
        cpu: 1.0,
        uptime: 1.0,
        memoryLeak: 1.0
    };

    // CPU-Score
    let cpuScore = CONFIG.HEALTHWEIGHTCPU;
    const avgCPU = stats.cpu || 0;
    const maxCPU = CONFIG.HEALTHWEIGHTCPU;

    if (adapterType === 'daemon') {
        if      (avgCPU > 20) cpuScore = 0;
        else if (avgCPU > 15) cpuScore = maxCPU * 0.2;
        else if (avgCPU > 10) cpuScore = maxCPU * 0.5;
        else if (avgCPU > 5)  cpuScore = maxCPU * 0.75;
        else if (avgCPU > 2)  cpuScore = maxCPU * 0.9;
    } else if (adapterType === 'schedule') {
        if      (avgCPU > 30) cpuScore = maxCPU * 0.3;
        else if (avgCPU > 20) cpuScore = maxCPU * 0.6;
        else if (avgCPU > 10) cpuScore = maxCPU * 0.8;
    } else {
        if      (avgCPU > 10) cpuScore = maxCPU * 0.5;
        else if (avgCPU > 5)  cpuScore = maxCPU * 0.75;
    }

    cpuScore = Math.round(cpuScore * typeAdj.cpu);

    // RAM-Score
    // Compact-Mode: der Controller schreibt memRss=0 (RAM sitzt am Gruppenprozess).
    // Deshalb weder als „wenig RAM = gut“ noch als Leak werten.
    let ramScore = CONFIG.HEALTHWEIGHTRAM;
    const curRAM = stats.ram || 0;
    const maxRAM = CONFIG.HEALTHWEIGHTRAM;
    const ramIsCompactShared = CONFIG.COMPACTRAMDEDUPENABLED && stats.compactMode && curRAM <= 0;

    if (ramIsCompactShared) {
        ramScore = maxRAM;
    } else if (adapterType === 'daemon') {
        if      (curRAM > 800) ramScore = 0;
        else if (curRAM > 600) ramScore = maxRAM * 0.3;
        else if (curRAM > 400) ramScore = maxRAM * 0.5;
        else if (curRAM > 300) ramScore = maxRAM * 0.7;
        else if (curRAM > 200) ramScore = maxRAM * 0.85;
        else if (curRAM > 150) ramScore = maxRAM * 0.95;
    } else {
        if      (curRAM > 400) ramScore = maxRAM * 0.4;
        else if (curRAM > 250) ramScore = maxRAM * 0.7;
        else if (curRAM > 150) ramScore = maxRAM * 0.9;
    }

    // Uptime-Score
    const uptimeId = 'system.adapter.' + adapterName + '.uptime';
    let uptimeDays = 0;
    if (existsState(uptimeId)) {
        const us = getState(uptimeId);
        if (us && us.val) uptimeDays = us.val / 86400;
    }

    let uptimeScore = 0;
    const maxUp = CONFIG.HEALTHWEIGHTUPTIME;
    if      (uptimeDays > 7)    uptimeScore = maxUp;
    else if (uptimeDays > 3)    uptimeScore = maxUp * 0.75;
    else if (uptimeDays > 1)    uptimeScore = maxUp * 0.50;
    else if (uptimeDays > 0.25) uptimeScore = maxUp * 0.25;

    uptimeScore = Math.round(uptimeScore * typeAdj.uptime);

    // Memory-Leak-Score
    let memoryLeakScore = CONFIG.HEALTHWEIGHTMEMORYLEAK;
    let memoryGrowthRate = 0;
    let memoryLeakSeverity = 'none';
    let memoryLeakConfidence = 'none';

    if (ramIsCompactShared) {
        memoryLeakConfidence = 'compact';
    } else if (uptimeDays > 0.25) {
        const hist = getMemoryHistory(adapterName);

        if (hist.length >= CONFIG.MEMORYLEAKMINDATAPOINTS) {
            const restarts = detectRestarts(hist);
            const lastRestart = restarts.length > 0 ? restarts[restarts.length - 1].timestamp : null;
            const ignoreUntil = lastRestart
                ? lastRestart + CONFIG.POSTRESTARTIGNOREHOURS * 3600000
                : 0;

            if (Date.now() < ignoreUntil) {
                memoryLeakConfidence = 'postrestartignore';
            } else {
                const analysis = calculateGrowthRateAdvanced(hist, CONFIG.MEMORYLEAKHISTORYHOURS);
                memoryGrowthRate = analysis.growthRate;
                memoryLeakConfidence = analysis.confidence;

                const maxLeak = CONFIG.HEALTHWEIGHTMEMORYLEAK;

                if (
                    analysis.confidence === 'high' &&
                    memoryGrowthRate >= CONFIG.MEMORYGROWTHCRITICAL
                ) {
                    memoryLeakScore = 0;
                    memoryLeakSeverity = 'critical';
                } else if (
                    analysis.confidence === 'high' &&
                    memoryGrowthRate >= CONFIG.MEMORYGROWTHWARNING
                ) {
                    memoryLeakScore = maxLeak * 0.5;
                    memoryLeakSeverity = 'warning';
                } else if (
                    analysis.confidence === 'medium' &&
                    memoryGrowthRate >= CONFIG.MEMORYGROWTHCRITICAL
                ) {
                    memoryLeakScore = maxLeak * 0.6;
                    memoryLeakSeverity = 'warning';
                }
            }
        } else {
            memoryLeakConfidence = 'insufficientdata';
        }
    }

    memoryLeakScore = Math.round(memoryLeakScore * typeAdj.memoryLeak);

    // Connection-Score
    // 0 Punkte bei Deadlock, bei fehlender Runtime-Connectivity oder bei explizit negativer info.connection
    let connectionScore = CONFIG.HEALTHWEIGHTCONNECTION;
    if (
        stats.isDeadlock ||
        !stats.connected ||
        (stats.infoConnectionExists && stats.infoConnection === false)
    ) {
        connectionScore = 0;
    }

    // Log-Error-Score
    let logErrorScore = CONFIG.HEALTHWEIGHTLOGERRORS;
    let logErrors1h = 0;
    let logWarns1h = 0;

    if (CONFIG.LOGERRORTRACKINGENABLED && logTrackingRuntimeAvailable) {
        const ls = getLogErrorStats(adapterName);
        logErrors1h = ls.errors1h;
        logWarns1h = ls.warns1h;

        if (logErrors1h >= CONFIG.LOGERRORCRITICAL) logErrorScore = 0;
        else if (logErrors1h >= CONFIG.LOGERRORWARNING) logErrorScore = 2;
        else if (logWarns1h >= CONFIG.LOGWARNCRITICAL) logErrorScore = 1;
        else if (logWarns1h >= CONFIG.LOGWARNWARNING) logErrorScore = 3;
    }

    // Restart-Tracking
    const now = Date.now();
    const RESTARTTRACKTYPES = ['daemon'];

    if (!adapterUptimeHistory[adapterName]) {
        adapterUptimeHistory[adapterName] = {
            lastUptime: uptimeDays,
            restart7dLog: [],
            restart30dLog: []
        };
    }

    if (RESTARTTRACKTYPES.indexOf(adapterType) !== -1) {
        const lastUp = adapterUptimeHistory[adapterName].lastUptime || 0;

        if (uptimeDays < lastUp && lastUp > 0) {
            const blocked = areAlarmsBlocked();
            const planned = isPlannedCronRestart(baseName, instance);

            if (!blocked.blocked && !planned) {
                const prev = adapterUptimeHistory[adapterName].restart7dLog;
                const lastTs = prev.length ? prev[prev.length - 1] : 0;
                if (!lastTs || now - lastTs >= 15000) {
                    adapterUptimeHistory[adapterName].restart7dLog.push(now);
                    adapterUptimeHistory[adapterName].restart30dLog.push(now);
                    uptimeHistoryDirty = true;

                    // FIX #8: setStateDelayed mit clearRunning=true verhindert
                    // Überschneidungen bei mehreren Restarts im selben Zyklus.
                    setStateDelayed(CONFIG.BASEPATH + '.RestartEventPulse', 1, true, 0, true);
                    setStateDelayed(CONFIG.BASEPATH + '.RestartEventPulse', 0, true, 2000, true);
                }
            } else if (planned && CONFIG.ENABLEREGULARLOGGING) {
                log(
                    '[Prozess-Monitor v' + SCRIPT_VERSION + '] Geplanter Cron-Restart übersprungen: ' +
                    adapterName + ' | Schedule=' + getAdapterMeta(baseName, instance).restartSchedule,
                    'info'
                );
            }
        }

        adapterUptimeHistory[adapterName].lastUptime = uptimeDays;
    } else {
        const hadEntries =
            adapterUptimeHistory[adapterName].restart7dLog.length > 0 ||
            adapterUptimeHistory[adapterName].restart30dLog.length > 0;

        adapterUptimeHistory[adapterName].lastUptime = uptimeDays;
        adapterUptimeHistory[adapterName].restart7dLog = [];
        adapterUptimeHistory[adapterName].restart30dLog = [];

        if (hadEntries) uptimeHistoryDirty = true;
    }

    adapterUptimeHistory[adapterName].restart7dLog =
        adapterUptimeHistory[adapterName].restart7dLog.filter(t => t > now - 604800000);
    adapterUptimeHistory[adapterName].restart30dLog =
        adapterUptimeHistory[adapterName].restart30dLog.filter(t => t > now - 2592000000);

    const totalScore =
        cpuScore +
        ramScore +
        uptimeScore +
        memoryLeakScore +
        connectionScore +
        logErrorScore;

    let grade = 'Critical';
    if      (totalScore >= 90) grade = 'Excellent';
    else if (totalScore >= 80) grade = 'Good';
    else if (totalScore >= 70) grade = 'Fair';
    else if (totalScore >= 60) grade = 'Poor';

    return {
        score: Math.round(totalScore),
        grade,
        details: {
            cpuScore,
            ramScore,
            uptimeScore,
            memoryLeakScore,
            connectionScore,
            logErrorScore
        },
        adapterType,
        avgCPU: Math.round(avgCPU * 100) / 100,
        currentRAM: Math.round(curRAM),
        memoryGrowthRate: Math.round(memoryGrowthRate * 10) / 10,
        memoryLeakSeverity,
        memoryLeakConfidence,
        uptimeDays: Math.round(uptimeDays * 100) / 100,
        restarts7d: adapterUptimeHistory[adapterName].restart7dLog.length,
        restarts30d: adapterUptimeHistory[adapterName].restart30dLog.length,
        isDeadlock: stats.isDeadlock || false,
        logErrors1h,
        logWarns1h,
        compactMode: !!stats.compactMode
    };
}

// FIX #2b: Leert den Stats-Cache vor dem Health-Check-Zyklus,
// damit alle getProcessStats()-Aufrufe innerhalb dieses Zyklus
// von denselben frischen State-Werten ausgehen.
function updateHealthScore() {
    if (!CONFIG.HEALTHSCOREENABLED) return;

    const now = Date.now();
    if (now - lastHealthCheck < CONFIG.HEALTHCHECKINTERVAL * 60000) return;
    lastHealthCheck = now;

    invalidateStatsCache();
    lastAliveSelector = [];
    prefetchAdapterRuntimeStates();

    const processes = getProcessList();
    const allScores = [];
    const criticalAdapters = [];
    const warningAdapters = [];
    const leakCandidates = [];
    const healthScoresAll = {};

    let criticalCount = 0;
    let warningCount = 0;

    for (let i = 0; i < processes.length; i++) {
        const adapterName = processes[i].name + '.' + processes[i].instance;
        const meta = getAdapterMeta(processes[i].name, processes[i].instance);
        const adapterType = meta.type;

        if (CONFIG.HEALTHEXCLUDEONCEADAPTERS && adapterType === 'once') continue;
        if (CONFIG.HEALTHEXCLUDEEXTENSIONADAPTERS && adapterType === 'extension') continue;

        const stats = getProcessStats(processes[i].id);
        const result = calculateHealthScore(
            adapterName,
            stats,
            adapterType,
            processes[i].instance,
            processes[i].name
        );

        if (!result) continue;

        healthScoresAll[adapterName] = result;

        allScores.push({
            name: adapterName,
            score: result.score,
            grade: result.grade
        });

        if (stats && stats.ram >= CONFIG.MEMORYLEAKMINRAM && !(CONFIG.COMPACTRAMDEDUPENABLED && stats.compactMode && stats.ram <= 0)) {
            const hist = getMemoryHistory(adapterName);
            hist.push({
                timestamp: now,
                ram: Math.round(stats.ram)
            });

            const cutoff = now - CONFIG.MEMORYLEAKHISTORYHOURS * 3600000;
            const trimmed = hist.filter(e => e.timestamp >= cutoff);

            if (trimmed.length !== hist.length || trimmed.length > 0) {
                saveMemoryHistory(adapterName, trimmed);
            }
        }

        if (CONFIG.MEMORYLEAKDETECTIONENABLED) {
            const minConf = CONFIG.TELEGRAMMEMORYLEAKMINCONFIDENCE;
            const confLevels = ['low', 'medium', 'high'];

            if (
                result.memoryLeakSeverity &&
                result.memoryLeakSeverity !== 'none' &&
                confLevels.indexOf(result.memoryLeakConfidence) >= confLevels.indexOf(minConf)
            ) {
                leakCandidates.push({
                    name: adapterName,
                    growthRate: result.memoryGrowthRate,
                    currentRAM: result.currentRAM,
                    confidence: result.memoryLeakConfidence,
                    severity: result.memoryLeakSeverity
                });
            }
        }

        if (result.score <= CONFIG.HEALTHSCORECRITICAL) {
            criticalCount++;
            criticalAdapters.push({
                name: adapterName,
                score: result.score,
                grade: result.grade,
                details: result.details
            });
        } else if (result.score <= CONFIG.HEALTHSCOREWARNING) {
            warningCount++;
            warningAdapters.push({
                name: adapterName,
                score: result.score,
                grade: result.grade,
                details: result.details
            });
        }
    }

    setJsonState('HealthScoresAll', healthScoresAll, { emptyDefault: '{}', name: 'Alle Health Scores', read: true });

    allScores.sort((a, b) => a.score - b.score);

    const avgScore = allScores.length > 0
        ? Math.round((allScores.reduce((sum, a) => sum + a.score, 0) / allScores.length) * 100) / 100
        : 0;

    setStateValue('SystemHealthScore', avgScore);
    setStateValue('CriticalAdaptersCount', criticalCount);
    setStateValue('WarningAdaptersCount', warningCount);
    setJsonState('WorstAdapters', allScores.slice(0, 5));
    setJsonState('BestAdapters', allScores.slice(-5).reverse());

    if (CONFIG.MEMORYLEAKDETECTIONENABLED && now - lastMemoryLeakCheck >= CONFIG.MEMORYLEAKCHECKINTERVAL * 60000) {
        lastMemoryLeakCheck = now;

        const leakAdapters = leakCandidates.slice().sort((a, b) => b.growthRate - a.growthRate);

        setStateValue('MemoryLeakCount', leakAdapters.length);
        setJsonState('MemoryLeakAdapters', leakAdapters.slice(0, 5));

        if (leakAdapters.length > 0 && !areAlarmsBlocked().blocked) {
            sendAlert(formatMemoryLeakAlertMessage(leakAdapters), 'memoryLeak');
        }
    }

    if (criticalAdapters.length > 0 && !areAlarmsBlocked().blocked) {
        sendAlert(formatHealthAlertMessage(criticalAdapters), 'health');
    }

    saveAllMemoryHistory();
    updateLogErrorMonitoring();
    saveLogErrorHistory();
    saveUptimeHistory();
}

// ============================================================
// PROZESSLISTE / STATS
// ============================================================

// Ermittelt alle aktuell laufenden Adapter-Prozesse.
// Verwendet einen einfachen Zeit-Cache, damit nicht bei jedem Zyklus
// alle system.adapter.*.alive States komplett neu gelesen werden müssen.
function getAliveSelector() {
    if (lastAliveSelector && lastAliveSelector.length) return lastAliveSelector;
    lastAliveSelector = $('state[id=system.adapter.*.*.alive]') || [];
    return lastAliveSelector;
}

function getProcessList() {
    const now = Date.now();

    if (processCache && (now - lastFullUpdate) < (CONFIG.UPDATEINTERVAL * 1000)) {
        return processCache;
    }

    const processes = [];
    const aliveSelector = getAliveSelector();

    for (let i = 0; i < aliveSelector.length; i++) {
        const aliveId = aliveSelector[i];
        const aliveState = getPrefetchedState(aliveId);
        if (!(aliveState && aliveState.val === true)) continue;

        const match = aliveId.match(/^system\.adapter\.(.+)\.(\d+)\.alive$/);
        if (!match) continue;

        const memId = 'system.adapter.' + match[1] + '.' + match[2] + '.memRss';
        const ms = getPrefetchedState(memId);
        if (!(ms && ms.val !== null && ms.val !== undefined)) continue;

        processes.push({
            id: 'system.adapter.' + match[1] + '.' + match[2],
            name: match[1],
            adapter: match[1],
            instance: match[2]
        });
    }

    processCache = processes;
    lastFullUpdate = now;
    return processes;
}

// FIX #2a: Leert statsCycleCache, damit der nächste Zyklus
// frische State-Werte liest. Wird von updateMonitoring() und
// updateHealthScore() je einmal pro Zyklus aufgerufen.
function invalidateStatsCache() {
    statsCycleCache = {};
}

// Liest die wichtigsten Laufzeitdaten eines Adapters aus den Standard-States.
// FIX #2: Ergebnis wird für den laufenden Zyklus gecacht – jeder Aufrufer
// (CPU-Schleife, checkForDeadlocks, checkForDisconnected, checkForDegradedAdapters)
// bekommt dasselbe Objekt, ohne erneut getState() zu rufen.
function getProcessStats(processId) {
    if (statsCycleCache[processId] !== undefined) return statsCycleCache[processId];

    const cpuId = processId + '.cpu';
    const ramId = processId + '.memRss';
    const aliveId = processId + '.alive';
    const connectedId = processId + '.connected';
    const uptimeId = processId + '.uptime';
    const lagId = processId + '.eventLoopLag';
    const cpuState = getPrefetchedState(cpuId);
    const ramState = getPrefetchedState(ramId);
    if (!cpuState && !ramState) {
        statsCycleCache[processId] = null;
        return null;
    }

    const aliveState = getPrefetchedState(aliveId);

    let isConnected = true;
    if (CONFIG.CHECKCONNECTEDSTATE) {
        const cs = getPrefetchedState(connectedId);
        if (cs) isConnected = cs.val !== false;
    }

    const isAlive = aliveState ? aliveState.val === true : false;

    let infoConnection = null;
    let infoConnectionExists = false;

    const match = processId.match(/^system\.adapter\.([^.]+)\.(\d+)$/);
    if (match) {
        const infoConnectionId = match[1] + '.' + match[2] + '.info.connection';
        if (existsState(infoConnectionId)) {
            const ics = getState(infoConnectionId);
            infoConnectionExists = true;
            infoConnection = ics ? ics.val : null;
        }
    }

    let eventLoopLag = null;
    if (CONFIG.EVENTLOOPLAGENABLED) {
        const ls = getPrefetchedState(lagId);
        if (ls && ls.val !== null) eventLoopLag = parseFloat(ls.val) || 0;
    }

    const instObj = getCachedInstanceObject(processId);
    const compactMode = !!(instObj && instObj.common && instObj.common.compact);

    const upSt = getPrefetchedState(uptimeId);

    const result = {
        cpu: cpuState && cpuState.val ? parseFloat(cpuState.val) || 0 : 0,
        ram: ramState && ramState.val ? parseFloat(ramState.val) || 0 : 0,
        alive: isAlive,
        connected: isConnected,
        infoConnection: infoConnection,
        infoConnectionExists: infoConnectionExists,
        isDeadlock: isAlive && !isConnected,
        uptime: upSt && upSt.val ? upSt.val : 0,
        eventLoopLag: eventLoopLag,
        compactMode: compactMode
    };

    statsCycleCache[processId] = result;
    return result;
}

// ============================================================
// ALARM- UND PRÜFLOGIK
// ============================================================

// ioBroker-Gesamt-RAM: liefert Messgröße + Schwellen für checkAlarm()
// (entweder MB oder Prozent der Bezugsgröße — Host- oder Cgroup-Limit, siehe CONFIG).
function resolveIoBrokerRamAlarmLevels(totalRAMMB) {
    if (CONFIG.IOBROKERRAMTHRESHOLDMODE === 'mb') {
        return { current: totalRAMMB, warn: CONFIG.RAMWARNING, crit: CONFIG.RAMCRITICAL };
    }
    const denom = getRamPercentDenominatorMB();
    if (!denom) {
        return { current: totalRAMMB, warn: CONFIG.RAMWARNING, crit: CONFIG.RAMCRITICAL };
    }
    const pct = Math.round((totalRAMMB / denom) * 1000) / 10;
    return { current: pct, warn: CONFIG.RAMWARNINGPCT, crit: CONFIG.RAMCRITICALPCT };
}

// 3-von-3-Logik:
// Ein Alarm gilt erst dann als warning/critical, wenn die letzten
// HISTORYCOUNT Werte konsistent darüber liegen.
function checkAlarm(current, history, warning, critical) {
    history.push(current);

    if (history.length > CONFIG.HISTORYCOUNT) history.shift();
    if (history.length < CONFIG.HISTORYCOUNT) return 0;

    let warnCount = 0;
    let critCount = 0;

    for (let i = 0; i < history.length; i++) {
        if (history[i] >= critical) critCount++;
        else if (history[i] >= warning) warnCount++;
    }

    if (critCount >= CONFIG.ALARMTHRESHOLD) return 2;
    if (warnCount >= CONFIG.ALARMTHRESHOLD) return 1;
    return 0;
}

// Prüft, ob identische Adapter-Instanzen mehrfach laufen.
function checkForDuplicates(processes) {
    const counts = {};
    const duplicates = [];

    for (let i = 0; i < processes.length; i++) {
        const key = processes[i].name + '.' + processes[i].instance;
        counts[key] = (counts[key] || 0) + 1;
    }

    for (const key in counts) {
        if (counts[key] > 1) duplicates.push(key);
    }

    return duplicates;
}

// Prüft auf Deadlocks:
// alive=true, aber connected=false.
function checkForDeadlocks(processes) {
    const deadlocks = [];

    for (let i = 0; i < processes.length; i++) {
        if (CONFIG.DEADLOCKEXCLUDEADAPTERS.indexOf(processes[i].name) !== -1) continue;

        const stats = getProcessStats(processes[i].id);
        if (stats && stats.isDeadlock) {
            deadlocks.push(processes[i].name + '.' + processes[i].instance);
        }
    }

    return deadlocks;
}

// Prüft den Adapter-Status über info.connection direkt am Adapter.
// Gemeint sind externe Gegenstellen wie Broker, APIs, Datenbanken oder andere angebundene Systeme.
// Wichtig:
// - Das ist nicht dasselbe wie ein Deadlock.
// - Deadlocks werden separat über alive=true und connected=false erkannt.
// - Diese Funktion zählt nur echte info.connection=false-Fälle.
function checkForDisconnected(processes) {
    const disconnected = [];

    for (let i = 0; i < processes.length; i++) {
        const adapterName = processes[i].name + '.' + processes[i].instance;

        // Deadlocks hier nicht doppelt zählen: alive=true aber connected=false gehört in checkForDeadlocks()
        const stats = getProcessStats(processes[i].id);
        if (!stats || !stats.alive || stats.isDeadlock) continue;

        // Nur Adapter berücksichtigen, die überhaupt einen info.connection-State besitzen
        if (!stats.infoConnectionExists) continue;

        if (stats.infoConnection === false) {
            disconnected.push(adapterName);
        }
    }

    return disconnected;
}

// FIX #3: Akzeptiert den bereits in updateMonitoring() gebauten aliveSelector,
// statt intern ein weiteres $() aufzurufen.
// Ermittelt alle deaktivierten Adapter-Instanzen über system.adapter.*
// und liefert eine sortierte Liste mit Instanzname, Modus und Titel zurück.
function getDisabledAdapters(aliveSelector) {
    const disabled = [];
    const seen = new Set();
    const ids = Object.keys(instanceObjectCache);

    if (ids.length > 0) {
        for (let i = 0; i < ids.length; i++) {
            const adapterObjId = ids[i];
            const match = adapterObjId.match(/^system\.adapter\.([^.]+)\.(\d+)$/);
            if (!match) continue;
            const obj = instanceObjectCache[adapterObjId];
            if (!obj || !obj.common) continue;
            if (obj.common.enabled !== false) continue;
            const fullName = match[1] + '.' + match[2];
            if (seen.has(fullName)) continue;
            seen.add(fullName);
            disabled.push({
                name: fullName,
                mode: obj.common.mode || 'unknown',
                title: obj.common.title || match[1]
            });
        }
    } else {
        const sel = aliveSelector || getAliveSelector();
        for (let i = 0; i < sel.length; i++) {
            const aliveId = sel[i];
            const match = aliveId.match(/^system\.adapter\.([^.]+)\.(\d+)\.alive$/);
            if (!match) continue;
            const fullName = match[1] + '.' + match[2];
            if (seen.has(fullName)) continue;
            seen.add(fullName);
            const adapterObjId = 'system.adapter.' + fullName;
            try {
                const obj = getCachedInstanceObject(adapterObjId);
                if (!obj || !obj.common || obj.common.enabled !== false) continue;
                disabled.push({
                    name: fullName,
                    mode: obj.common.mode || 'unknown',
                    title: obj.common.title || match[1]
                });
            } catch (e) {}
        }
    }

    disabled.sort((a, b) => a.name.localeCompare(b.name));
    return disabled;
}


// Erkennt degradierte Adapter anhand kritischer Error-Rate aus
// dem Live-Log plus Event-Loop-Lag oder hoher CPU.
// Ohne verfügbares Log-Tracking wird bewusst keine Degraded-
// Erkennung durchgeführt.

function checkForDegradedAdapters(processes) {
    if (!CONFIG.DEGRADEDMONITORINGENABLED || !CONFIG.LOGERRORTRACKINGENABLED || !logTrackingRuntimeAvailable) {
        return [];
    }

    const degradedAdapters = [];

    for (let i = 0; i < processes.length; i++) {
        const adapterName = processes[i].name + '.' + processes[i].instance;
        const stats = getProcessStats(processes[i].id);

        if (!stats || !stats.alive || stats.isDeadlock) continue;

        const logStats = getLogErrorStats(adapterName);
        const hasCriticalErrors = logStats.errors1h >= CONFIG.DEGRADEDERRORS;
        const hasHighLag =
            CONFIG.EVENTLOOPLAGENABLED &&
            stats.eventLoopLag !== null &&
            stats.eventLoopLag >= CONFIG.DEGRADEDEVENTLOOPLAG;
        const hasHighCPU = stats.cpu >= CONFIG.DEGRADEDCPU;

        if (hasCriticalErrors && (hasHighLag || hasHighCPU)) {
            degradedAdapters.push({
                name: adapterName,
                errors1h: logStats.errors1h,
                warns1h: logStats.warns1h,
                errors24h: logStats.errors24h,
                warns24h: logStats.warns24h,
                cpu: Math.round(stats.cpu * 100) / 100,
                eventLoopLag: stats.eventLoopLag !== null ? Math.round(stats.eventLoopLag) : null,
                connected: stats.connected,
                isDeadlock: stats.isDeadlock,
                degradedByLag: hasHighLag,
                degradedByCPU: hasHighCPU
            });
        }
    }

    degradedAdapters.sort((a, b) => {
        const aLag = a.eventLoopLag || 0;
        const bLag = b.eventLoopLag || 0;

        if (b.errors1h !== a.errors1h) return b.errors1h - a.errors1h;
        if (bLag !== aLag) return bLag - aLag;
        return (b.cpu || 0) - (a.cpu || 0);
    });

    return degradedAdapters;
}

// Liefert zwei Listen:
// 1) flakyAdapters: Adapter mit zu vielen Restarts in 24h
// 2) cronRestartAdapters: Adapter mit konfiguriertem restartSchedule
function checkForFlakyAdapters(processes) {
    const flakyAdapters = [];
    const cronRestartAdapters = [];
    const cutoff24h = Date.now() - 86400000;

    for (let i = 0; i < processes.length; i++) {
        const adapterName = processes[i].name + '.' + processes[i].instance;
        const meta = getAdapterMeta(processes[i].name, processes[i].instance);

        if (meta.restartSchedule) {
            cronRestartAdapters.push({
                name: adapterName,
                restartSchedule: meta.restartSchedule,
                cronMinutes: Array.isArray(meta.cronMinutes) ? meta.cronMinutes.join(', ') : ''
            });
        }

        if (!adapterUptimeHistory[adapterName]) continue;

        const restarts24h =
            adapterUptimeHistory[adapterName].restart7dLog.filter(t => t > cutoff24h).length;

        if (
            restarts24h >= CONFIG.FLAKYADAPTERTHRESHOLD &&
            !(meta.restartSchedule && isPlannedCronRestart(processes[i].name, processes[i].instance))
        ) {
            flakyAdapters.push({
                name: adapterName,
                restarts24h: restarts24h,
                restarts7d: adapterUptimeHistory[adapterName].restart7dLog.length,
                restarts30d: adapterUptimeHistory[adapterName].restart30dLog.length
            });
        }
    }

    flakyAdapters.sort((a, b) => b.restarts24h - a.restarts24h);
    return { flakyAdapters, cronRestartAdapters };
}


// ============================================================
// DISK-MONITORING
// ============================================================

// Überwacht freien Speicher des Hosts auf Basis der Standard-Host-States.
function updateDiskMonitoring() {
    if (!CONFIG.DISKMONITORINGENABLED) return;

    const now = Date.now();
    if ((now - lastDiskCheck) < (CONFIG.DISKCHECKINTERVAL * 1000)) return;
    lastDiskCheck = now;

    const hn = getHostName();
    if (!hn) return;

    const diskFreeId = 'system.host.' + hn + '.diskFree';
    const diskSizeId = 'system.host.' + hn + '.diskSize';

    if (!existsState(diskFreeId)) return;

    const diskFreeState = getState(diskFreeId);
    const diskSizeState = existsState(diskSizeId) ? getState(diskSizeId) : null;

    if (!diskFreeState || diskFreeState.val === null || diskFreeState.val === undefined) return;

    const freeMiB = parseFloat(diskFreeState.val || 0);
    const totalMiB = diskSizeState && diskSizeState.val ? parseFloat(diskSizeState.val) : null;

    const freeMB = Math.round(freeMiB);
    const freeGB = Math.round((freeMiB / 1024) * 10) / 10;
    const totalGB = totalMiB ? Math.round((totalMiB / 1024) * 10) / 10 : 0;
    const usedPct = totalMiB && totalMiB > 0
        ? Math.round(((totalMiB - freeMiB) / totalMiB) * 100)
        : 0;

    let severity = 'ok';
    if      (freeMB <= CONFIG.DISKCRITICALFREEMB) severity = 'critical';
    else if (freeMB <= CONFIG.DISKWARNINGFREEMB)  severity = 'warning';

    setStateValue('DiskFreeMB', freeMB);
    setStateValue('DiskTotalGB', totalGB);
    setStateValue('DiskUsedPct', usedPct);
    setStateValue('DiskStatus', severity);

    if (severity !== 'ok') {
        const blocked = areAlarmsBlocked();
        if (!blocked.blocked && severity === 'critical') {
            sendAlert(formatDiskAlertMessage({
                freeMB: freeMB,
                freeGB: freeGB,
                totalGB: totalGB,
                usedPercent: usedPct,
                severity: severity
            }), 'disk');
        }
    }
}


// ============================================================
// HOST-MONITORING
// ============================================================

// Überwacht Host-CPU, Host-RAM, Load, Uptime und optional EventLoopLag.
function updateHostMonitoring() {
    if (!CONFIG.HOSTMONITORINGENABLED) return;

    const now = Date.now();
    if ((now - lastHostCheck) < (CONFIG.HOSTCHECKINTERVAL * 1000)) return;
    lastHostCheck = now;

    const hn = getHostName();
    if (!hn) return;

    const cpuId      = 'system.host.' + hn + '.cpu';
    const memPctId   = 'system.host.' + hn + '.mem';
    const freememId  = 'system.host.' + hn + '.freemem';
    const memAvailId = 'system.host.' + hn + '.memAvailable';
    const loadId     = 'system.host.' + hn + '.load';
    const uptimeId   = 'system.host.' + hn + '.uptime';
    const hostLagId  = 'system.host.' + hn + '.eventLoopLag';

    if (!existsState(cpuId)) return;

    const cpuState      = getState(cpuId);
    const memPctState   = existsState(memPctId)   ? getState(memPctId)   : null;
    const freememState  = existsState(freememId)  ? getState(freememId)  : null;
    const memAvailState = existsState(memAvailId) ? getState(memAvailId) : null;
    const loadState     = existsState(loadId)     ? getState(loadId)     : null;
    const uptimeState   = existsState(uptimeId)   ? getState(uptimeId)   : null;

    const cpuLoad    = cpuState && cpuState.val !== null ? Math.round(parseFloat(cpuState.val) * 10) / 10 : null;
    const ramUsedPct = memPctState && memPctState.val !== null ? Math.round(parseFloat(memPctState.val)) : null;
    const freeRAMMB  = freememState && freememState.val !== null ? Math.round(parseFloat(freememState.val)) : null;
    const availRAMMB = memAvailState && memAvailState.val !== null ? Math.round(parseFloat(memAvailState.val)) : null;
    const loadAvg    = loadState && loadState.val !== null ? Math.round(parseFloat(loadState.val) * 100) / 100 : null;
    const uptimeDays = uptimeState && uptimeState.val !== null ? Math.round((parseFloat(uptimeState.val) / 86400) * 100) / 100 : null;

    const totalMemBytes = getHostTotalMemBytes();
    const totalRAMMB = totalMemBytes ? Math.round(totalMemBytes / 1048576) : null;
    const usedRAMMB =
        totalRAMMB && freeRAMMB !== null
            ? Math.round(totalRAMMB - freeRAMMB)
            : (totalRAMMB && ramUsedPct !== null ? Math.round(totalRAMMB * ramUsedPct / 100) : null);

    let hostEventLoopLag = null;
    if (CONFIG.EVENTLOOPLAGENABLED && existsState(hostLagId)) {
        const hls = getState(hostLagId);
        if (hls && hls.val !== null) hostEventLoopLag = Math.round(parseFloat(hls.val) || 0);
    }

    const ioBrokerCPUState = existsState(CONFIG.BASEPATH + '.ioBrokerCPUGesamt')
        ? getState(CONFIG.BASEPATH + '.ioBrokerCPUGesamt')
        : null;
    const ioBrokerCPU = ioBrokerCPUState ? (ioBrokerCPUState.val || 0) : 0;
    const otherCPU = cpuLoad !== null
        ? Math.max(0, Math.round((cpuLoad - ioBrokerCPU) * 10) / 10)
        : null;

    if (cpuLoad !== null)    setStateValue('HostCPULoad', cpuLoad);
    if (ramUsedPct !== null) setStateValue('HostRAMUsedPercent', ramUsedPct);
    if (freeRAMMB !== null)  setStateValue('HostRAMFreeMB', freeRAMMB);
    if (availRAMMB !== null) setStateValue('HostRAMAvailMB', availRAMMB);
    if (usedRAMMB !== null)  setStateValue('HostRAMUsedMB', usedRAMMB);
    if (totalRAMMB !== null) setStateValue('HostRAMTotalMB', totalRAMMB);
    if (otherCPU !== null)   setStateValue('HostCPUOther', otherCPU);
    if (loadAvg !== null)    setStateValue('HostLoadAvg', loadAvg);
    if (uptimeDays !== null) setStateValue('HostUptimeDays', uptimeDays);
    if (hostEventLoopLag !== null) setStateValue('HostEventLoopLag', hostEventLoopLag);

    const effectiveFree = availRAMMB !== null ? availRAMMB : freeRAMMB;

    // Host-CPU-Alarm nutzt dieselbe 3-von-3-Logik wie CPU/RAM.
    let cpuStatus = 0;
    if (cpuLoad !== null) {
        cpuStatus = checkAlarm(
            cpuLoad,
            hostCpuHistory,
            CONFIG.HOSTCPUWARNING,
            CONFIG.HOSTCPUCRITICAL
        );
    }

    const cpuCritical = cpuStatus === 2;
    let ramCritical = false;
    if (effectiveFree !== null) {
        if (CONFIG.HOSTRAMTHRESHOLDMODE === 'mb') {
            ramCritical = effectiveFree <= CONFIG.HOSTRAMFREECRITICALMB;
        } else {
            const denomMB = getRamPercentDenominatorMB() || totalRAMMB;
            if (denomMB) {
                const freePct = (effectiveFree / denomMB) * 100;
                ramCritical = freePct <= CONFIG.HOSTRAMFREECRITICALPCT;
            } else {
                ramCritical = effectiveFree <= CONFIG.HOSTRAMFREECRITICALMB;
            }
        }
    }

    if (cpuCritical || ramCritical) {
        const blocked = areAlarmsBlocked();
        if (!blocked.blocked) {
            sendAlert(formatHostAlertMessage({
                cpuLoad: cpuLoad || 0,
                ioBrokerCPU: ioBrokerCPU,
                freeRAMMB: effectiveFree || 0,
                usedRAMMB: usedRAMMB || 0,
                totalRAMMB: totalRAMMB || 0,
                cpuCritical: cpuCritical,
                ramCritical: ramCritical
            }), 'host');
        }
    }
}

// ============================================================
// HAUPTMONITORING
// ============================================================

function updateMonitoring() {
    // FIX #2c: Stats-Cache für diesen Zyklus leeren – alle nachfolgenden
    // getProcessStats()-Aufrufe lesen frische Werte und teilen sich das Ergebnis.
    invalidateStatsCache();
    lastAliveSelector = [];
    prefetchAdapterRuntimeStates();
    refreshInstanceObjectCache();
    scanAdapterUploads();

    // FIX #7: Waisendaten nur noch stündlich bereinigen (war: jeden Zyklus).
    if (Date.now() - lastPurgeCheck >= 3600000) {
        lastPurgeCheck = Date.now();
        purgeOrphanAdapterPersistentData();
    }

    const processes = getProcessList();

    if (processes.length === 0) {
        log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Keine laufenden Prozesse gefunden.', 'warn');
        return;
    }

    // ============================================================
    // CRON-RESTART MONITORING + DISABLED ADAPTERS
    // FIX #3: aliveSelector einmalig holen, an getDisabledAdapters()
    // weitergeben – spart einen zweiten $() Aufruf pro Zyklus.
    // ============================================================
    const aliveSelector = getAliveSelector();
    const cronTable = [];
    const cronSeen = new Set();
    const cronSourceIds = Object.keys(instanceObjectCache).length
        ? Object.keys(instanceObjectCache)
        : aliveSelector;

    for (let i = 0; i < cronSourceIds.length; i++) {
        const srcId = cronSourceIds[i];
        let match = String(srcId).match(/^system\.adapter\.([^.]+)\.(\d+)(?:\.alive)?$/);
        if (!match) continue;

        const adapterName = match[1];
        const instance = match[2];
        const fullName = adapterName + '.' + instance;

        if (cronSeen.has(fullName)) continue;
        cronSeen.add(fullName);

        const meta = getAdapterMeta(adapterName, instance);
        if (!meta.restartSchedule) continue;

        const nextRestartDate = getNextCronRestartDate(adapterName, instance);
        const nextTimeStr = formatCronTime(nextRestartDate);
        const nextDateTimeStr = formatCronDateTime(nextRestartDate);
        const nextIsoStr = getCronSortValue(nextRestartDate);

        cronTable.push({
            name: fullName,
            restartSchedule: meta.restartSchedule,
            nextRestartTime: nextTimeStr,
            nextRestartAt: nextDateTimeStr,
            nextRestartIso: nextIsoStr
        });
    }

    cronTable.sort((a, b) => {
        if (a.nextRestartIso < b.nextRestartIso) return -1;
        if (a.nextRestartIso > b.nextRestartIso) return 1;
        return 0;
    });

    setJsonState('CronRestartAdaptersDetailed', cronTable, { name: 'Cron Restart Adapters Detailed Table' });


    let totalCPU = 0;
    let totalRAM = 0;
    let compactCount = 0;
    const cpuList = [];
    const ramList = [];

    for (let i = 0; i < processes.length; i++) {
        const stats = getProcessStats(processes[i].id);
        if (!stats) continue;

        totalCPU += stats.cpu;
        if (!(CONFIG.COMPACTRAMDEDUPENABLED && stats.compactMode && stats.ram <= 0)) {
            totalRAM += stats.ram;
        }
        if (stats.compactMode) compactCount++;

        cpuList.push({
            name: processes[i].name + '.' + processes[i].instance,
            cpu: Math.round(stats.cpu * 100) / 100
        });

        if (!(CONFIG.COMPACTRAMDEDUPENABLED && stats.compactMode && stats.ram <= 0)) {
            ramList.push({
                name: processes[i].name + '.' + processes[i].instance,
                ram: Math.round(stats.ram)
            });
        }
    }

    cpuList.sort((a, b) => b.cpu - a.cpu);
    ramList.sort((a, b) => b.ram - a.ram);

    setStateValue('ioBrokerCPUGesamt', Math.round(totalCPU * 100) / 100);
    setStateValue('ioBrokerRAMGesamt', Math.round(totalRAM));
    setStateValue('AdapterAnzahl', processes.length);
    setStateValue('CompactAdapterCount', compactCount);

    const hnMon = getHostName();
    if (hnMon) {
        const hostRss = getPrefetchedState('system.host.' + hnMon + '.memRss') ||
            (existsState('system.host.' + hnMon + '.memRss') ? getState('system.host.' + hnMon + '.memRss') : null);
        if (hostRss && hostRss.val != null) {
            setStateValue('HostControllerRamMB', Math.round(parseFloat(hostRss.val) || 0));
        }
    }

    // FIX #3: aliveSelector weitergeben statt intern nochmals $() aufrufen
    const disabledAdapters = getDisabledAdapters(aliveSelector);
    setStateValue('DisabledAdaptersCount', disabledAdapters.length);
    setJsonState('DisabledAdapters', disabledAdapters, { name: 'Deaktivierte Adapter Liste', read: true });

    setJsonState('Top5CPU', cpuList.slice(0, 5));
    setJsonState('Top5RAM', ramList.slice(0, 5));
    const lastUpdateIso = new Date().toISOString();
    setStateValue('LastUpdate', lastUpdateIso);
    setStateValue('LastUpdateAnzeige', formatLastUpdateAnzeige(lastUpdateIso));

    const cpuAlarm = checkAlarm(totalCPU, historyCache.cpu, CONFIG.CPUWARNING, CONFIG.CPUCRITICAL);
    const ramLv = resolveIoBrokerRamAlarmLevels(totalRAM);
    const ramAlarm = checkAlarm(ramLv.current, historyCache.ram, ramLv.warn, ramLv.crit);


    setStateValue('CPUAlarmCounter', cpuAlarm);
    setStateValue('RAMAlarmCounter', ramAlarm);

    const blocked = areAlarmsBlocked();

    if (cpuAlarm === 2 && !blocked.blocked) {
        sendAlert(formatCPUAlertMessage(totalCPU, cpuList), 'cpu');
    }

    if (ramAlarm === 2 && !blocked.blocked) {
        sendAlert(formatRAMAlertMessage(totalRAM, ramList), 'ram');
    }

    const duplicates = checkForDuplicates(processes);
    setStateValue('DoppelstartAlarm', duplicates.length > 0);
    setJsonState('DoppelstartListe', duplicates);

    if (duplicates.length > 0 && !blocked.blocked) {
        sendAlert(formatDuplicateAlertMessage(duplicates), 'duplicate');
    }

    if (CONFIG.CHECKCONNECTEDSTATE) {
        const deadlocks = checkForDeadlocks(processes);
        setJsonState('DeadlockAdapters', deadlocks);

        if (deadlocks.length > 0 && !blocked.blocked) {
            sendAlert(formatDeadlockAlertMessage(deadlocks), 'deadlock');
        }

        const disconnected = checkForDisconnected(processes);
        setJsonState('DisconnectedAdapters', disconnected);
        setStateValue('DisconnectedCount', disconnected.length);

        setStateValue('ConnectionIssuesCount', deadlocks.length + disconnected.length);
    }

    const degradedAdapters = checkForDegradedAdapters(processes);
    setStateValue('DegradedAdaptersCount', degradedAdapters.length);
    setJsonState('DegradedAdapters', degradedAdapters);
    setJsonState('Top5DegradedAdapters', degradedAdapters.slice(0, 5));

    if (degradedAdapters.length > 0 && !blocked.blocked) {
        sendAlert(formatDegradedAlertMessage(degradedAdapters), 'degraded');
    }

    const { flakyAdapters, cronRestartAdapters } = checkForFlakyAdapters(processes);

    const currentFlakySet = new Set(flakyAdapters.map(a => a.name));
    const hasNewFlaky = flakyAdapters.some(a => !lastFlakyAdapterSet.has(a.name));

    if (hasNewFlaky) {
        // FIX #8: setStateDelayed mit clearRunning=true verhindert Überschneidungen.
        setStateDelayed(CONFIG.BASEPATH + '.FlakyEventPulse', 1, true, 0, true);
        setStateDelayed(CONFIG.BASEPATH + '.FlakyEventPulse', 0, true, 2000, true);
    }

    lastFlakyAdapterSet = currentFlakySet;

    setStateValue('FlakyAdaptersCount', flakyAdapters.length);
    setJsonState('FlakyAdapters', flakyAdapters);

    setJsonState('CronRestartAdapters', cronRestartAdapters);
    setStateValue('CronRestartCount', cronRestartAdapters.length);

    const cutoff24h = Date.now() - 86400000;
    const restartCount = Object.values(adapterUptimeHistory).reduce((sum, h) => {
        return sum + h.restart7dLog.filter(t => t > cutoff24h).length;
    }, 0);

    setStateValue('RestartCount24h', restartCount);
    setStateValue('RestartCount24hUnplanned', countUnplannedRestarts24h(cutoff24h));

    if (hasNewFlaky && flakyAdapters.length > 0 && !blocked.blocked) {
        sendAlert(formatFlakyAlertMessage(flakyAdapters), 'flaky');
    }

    updateControllerNotifications();
    updateAdapterUpdatesMonitor();
    updateAdapterLogLevels();
    updateAuditLogRecent();
    updateDiskMonitoring();
    updateHostMonitoring();

    if (CONFIG.ENABLEREGULARLOGGING) {
        log(
            '[Prozess-Monitor v' + SCRIPT_VERSION + '] Update: ' +
            processes.length + ' Prozesse | CPU ' + Math.round(totalCPU) +
            '% | RAM ' + Math.round(totalRAM) + ' MB | Flaky ' +
            flakyAdapters.length + ' | Cron ' + cronRestartAdapters.length,
            'info'
        );
    }
}

// ============================================================
// HTML-DASHBOARD GENERATOR
// Optionales Feature für VIS / Jarvis / iQontrol ohne Grafana.
// Aktivieren: CONFIG.DASHBOARDHTMLENABLED = true
// State: BASEPATH.DashboardHTML  (role: 'html')
// History-Adapter werden beim createState explizit deaktiviert.
// Wird nur geschrieben wenn sich der Inhalt geändert hat (Dirty-Check).
// ============================================================

// Reduziert eine RAM-History auf maximal `points` Datenpunkte für
// Sparkline-Darstellung, ohne die gespeicherte History anzufassen.
function downsampleHistory(history, points) {
    if (!Array.isArray(history) || history.length <= points) return history;
    const step = Math.floor(history.length / points);
    return history.filter(function(_, i) { return i % step === 0; }).slice(-points);
}

// Generiert eine SVG-Sparkline aus RAM-History-Einträgen ({timestamp, ram}).
function sparklineSVG(history, width, height, color) {
    const data = downsampleHistory(history, 20);
    if (!data || data.length < 2) return '<span style="color:#333;font-size:10px;">–</span>';

    const vals = data.map(function(d) { return d.ram; });
    const min = Math.min.apply(null, vals);
    const max = Math.max.apply(null, vals);
    const range = max - min || 1;

    const pts = vals.map(function(v, i) {
        const x = Math.round((i / (vals.length - 1)) * width);
        const y = Math.round((height - 3) - ((v - min) / range) * (height - 6)) + 2;
        return x + ',' + y;
    }).join(' ');

    return '<svg width="' + width + '" height="' + height +
           '" style="vertical-align:middle;overflow:visible;">' +
           '<polyline points="' + pts + '" fill="none" stroke="' + color +
           '" stroke-width="1.5" stroke-linejoin="round"/></svg>';
}

// Liest einen State sicher aus (relativer Pfad unter BASEPATH).
function dashGetVal(id, fallback) {
    const fullId = CONFIG.BASEPATH + '.' + id;
    if (!existsState(fullId)) return fallback !== undefined ? fallback : '-';
    const s = getState(fullId);
    return (s && s.val !== null && s.val !== undefined) ? s.val : (fallback !== undefined ? fallback : '-');
}

// Parst einen JSON-State sicher.
function dashGetJSON(id, fallback) {
    const val = dashGetVal(id, null);
    if (val === null) return fallback || [];
    if (typeof val === 'object') return val;
    try { return JSON.parse(val); } catch(e) { return fallback || []; }
}

// Aura-jsontable: leere Listen sind eine Platzhalter-Zeile { name: 'Keine …' }, kein echter Alarm.
function dashIsAuraEmptyRow(item) {
    if (typeof item === 'string') return false;
    if (!item || typeof item !== 'object') return false;
    // Platzhalter haben je nach Tabelle name, message oder adapter („Keine …“).
    const n = String(item.name || item.message || item.adapter || '');
    return n.indexOf('Keine ') === 0 || n === 'Keine Daten' || n === 'Keine Doppelstarts' ||
        n === 'Keine Leaks' || n === 'Keine Log-Fehler' || n === 'Keine Cron-Neustarts';
}

function dashRealListItems(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function(item) {
        return typeof item === 'string' ? item.length > 0 : !dashIsAuraEmptyRow(item);
    });
}

function dashListNames(list) {
    return dashRealListItems(list).map(function(item) {
        return typeof item === 'string' ? item : String(item.name);
    });
}

// Liefert eine Hex-Farbe passend zur Schwere (grün / orange / rot).
function dashColor(value, warn, critical) {
    if (value >= critical) return '#e74c3c';
    if (value >= warn)     return '#e67e22';
    return '#2ecc71';
}

// Generiert das vollständige HTML-Dashboard und schreibt es in den State
// DashboardHTML. Kein Schreibvorgang wenn sich der Inhalt nicht geändert hat.
function generateDashboardHTML() {
    if (!CONFIG.DASHBOARDHTMLENABLED) return;

    // ── Werte einlesen ─────────────────────────────────────────────────────
    const cpu         = Number(dashGetVal('ioBrokerCPUGesamt', 0));
    const ram         = Number(dashGetVal('ioBrokerRAMGesamt', 0));
    const adapterCnt  = Number(dashGetVal('AdapterAnzahl', 0));
    const healthScore = Number(dashGetVal('SystemHealthScore', 0));
    const lastUpdate  = dashGetVal('LastUpdate', '');
    const diskFreeMB  = Number(dashGetVal('DiskFreeMB', 0));
    const diskTotal   = Number(dashGetVal('DiskTotalGB', 0));
    const diskPct     = Number(dashGetVal('DiskUsedPct', 0));
    const diskStatus  = dashGetVal('DiskStatus', 'ok');
    const hostCPU     = Number(dashGetVal('HostCPULoad', 0));
    const hostRAMFree = Number(dashGetVal('HostRAMFreeMB', 0));
    const hostTotal   = Number(dashGetVal('HostRAMTotalMB', 0));
    const hostUptime  = Number(dashGetVal('HostUptimeDays', 0));
    const errors1h    = Number(dashGetVal('LogErrors1hTotal', 0));
    const warns1h     = Number(dashGetVal('LogWarns1hTotal', 0));
    // Direkt aus der History, nicht aus getState (setState ist asynchron).
    const cutoffHtml = Date.now() - 86400000;
    const restarts24hRaw = Object.keys(adapterUptimeHistory).reduce(function (sum, n) {
        const h = adapterUptimeHistory[n];
        if (!h || !h.restart7dLog) return sum;
        return sum + h.restart7dLog.filter(function (t) { return t > cutoffHtml; }).length;
    }, 0);
    const restarts24h = countUnplannedRestarts24h(cutoffHtml);
    const maintenance = dashGetVal('MaintenanceMode', false);
    const critCount   = Number(dashGetVal('CriticalAdaptersCount', 0));
    const warnCount   = Number(dashGetVal('WarningAdaptersCount', 0));
    const leakCount   = Number(dashGetVal('MemoryLeakCount', 0));
    const notifCount  = Number(dashGetVal('ControllerNotificationsCount', 0));
    const updCount    = Number(dashGetVal('AdapterUpdatesCount', 0));
    const compactCnt  = Number(dashGetVal('CompactAdapterCount', 0));
    const ctrlRam     = Number(dashGetVal('HostControllerRamMB', 0));
    const logVerbose  = Number(dashGetVal('LogLevelVerboseCount', 0));
    const logQuiet    = Number(dashGetVal('LogLevelQuietCount', 0));

    const deadlocks = dashGetJSON('DeadlockAdapters', []);
    const flaky     = dashGetJSON('FlakyAdapters', []);
    const degraded  = dashGetJSON('DegradedAdapters', []);
    const leaks     = dashGetJSON('MemoryLeakAdapters', []);
    const top5cpu   = dashGetJSON('Top5CPU', []);
    const top5ram   = dashGetJSON('Top5RAM', []);
    const disabled  = dashGetJSON('DisabledAdapters', []);
    const worst     = dashGetJSON('WorstAdapters', []);
    const notifs    = dashGetJSON('ControllerNotifications', []);
    const updates   = dashGetJSON('AdapterUpdates', []);
    const audit     = dashGetJSON('AuditLogRecent', []);
    const logLevels = dashGetJSON('AdapterLogLevels', []);

    // ── Farben ─────────────────────────────────────────────────────────────
    const cpuColor   = dashColor(cpu,    CONFIG.CPUWARNING,    CONFIG.CPUCRITICAL);
    let ramColor;
    let ramSub;
    if (CONFIG.IOBROKERRAMTHRESHOLDMODE === 'mb') {
        ramColor = dashColor(ram, CONFIG.RAMWARNING, CONFIG.RAMCRITICAL);
        ramSub = 'Limit: ' + CONFIG.RAMCRITICAL + ' MB';
    } else {
        const ramDenom = getRamPercentDenominatorMB() || hostTotal;
        const ramPct = ramDenom > 0 ? Math.round((ram / ramDenom) * 1000) / 10 : 0;
        ramColor = dashColor(ramPct, CONFIG.RAMWARNINGPCT, CONFIG.RAMCRITICALPCT);
        ramSub = 'Limit: ' + CONFIG.RAMCRITICALPCT + '% (Bezug ' + (ramDenom || '?') + ' MB)';
    }
    const diskColor  = diskStatus === 'critical' ? '#e74c3c' : diskStatus === 'warning' ? '#e67e22' : '#2ecc71';
    const hCpuColor  = dashColor(hostCPU, CONFIG.HOSTCPUWARNING, CONFIG.HOSTCPUCRITICAL);
    let hRamColor = '#2ecc71';
    if (CONFIG.HOSTRAMTHRESHOLDMODE === 'mb') {
        hRamColor = hostRAMFree <= CONFIG.HOSTRAMFREECRITICALMB ? '#e74c3c' :
                    hostRAMFree <= CONFIG.HOSTRAMFREEWARNINGMB  ? '#e67e22' : '#2ecc71';
    } else {
        const hDenom = getRamPercentDenominatorMB() || hostTotal;
        if (hDenom > 0) {
            const freePct = (hostRAMFree / hDenom) * 100;
            hRamColor = freePct <= CONFIG.HOSTRAMFREECRITICALPCT ? '#e74c3c' :
                        freePct <= CONFIG.HOSTRAMFREEWARNINGPCT  ? '#e67e22' : '#2ecc71';
        } else {
            hRamColor = hostRAMFree <= CONFIG.HOSTRAMFREECRITICALMB ? '#e74c3c' :
                        hostRAMFree <= CONFIG.HOSTRAMFREEWARNINGMB  ? '#e67e22' : '#2ecc71';
        }
    }
    // Health: höher = besser (CONFIG.HEALTHSCORECRITICAL 35 / WARNING 65).
    const hlthColor  = healthScore <= CONFIG.HEALTHSCORECRITICAL ? '#e74c3c' :
                       healthScore <= CONFIG.HEALTHSCOREWARNING  ? '#e67e22' : '#2ecc71';
    const errColor   = dashColor(errors1h, CONFIG.LOGERRORWARNING, CONFIG.LOGERRORCRITICAL);

    const diskFreeGB  = Math.round(diskFreeMB  / 1024 * 10) / 10;
    const hostFreeGB  = Math.round(hostRAMFree / 1024 * 10) / 10;
    const hostTotalGB = Math.round(hostTotal   / 1024 * 10) / 10;

    let updateTime = '-';
    try { if (lastUpdate) updateTime = new Date(lastUpdate).toLocaleString('de-DE'); } catch(e) {}

    // ── Styles (kurze Variablen für kompaktes HTML) ────────────────────────
    const T  = 'background:#1a2332;border-radius:8px;padding:12px 16px;';
    const L  = 'color:#7f8c8d;font-size:10px;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;';
    const V  = 'font-size:20px;font-weight:bold;margin:2px 0 4px;';
    const SB = 'color:#555;font-size:11px;';
    const TH = 'width:100%;border-collapse:collapse;';

    // ── Kachel-Helfer ──────────────────────────────────────────────────────
    function tile(label, value, color, sub) {
        return '<div style="' + T + '">' +
               '<div style="' + L + '">' + label + '</div>' +
               '<div style="' + V + 'color:' + color + ';">' + value + '</div>' +
               '<div style="' + SB + '">' + (sub || '&nbsp;') + '</div>' +
               '</div>';
    }

    // ── Tabellen-Zeilen für Top-5 ──────────────────────────────────────────
    function top5rows(list, key, unit, warnVal, critVal) {
        if (!list || list.length === 0) {
            return '<tr><td colspan="2" style="color:#444;padding:4px 6px;font-size:12px;">keine Daten</td></tr>';
        }
        return list.map(function(a) {
            const c = dashColor(a[key], warnVal, critVal);
            return '<tr>' +
                '<td style="padding:3px 6px;color:#bbb;font-size:12px;max-width:140px;' +
                     'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + a.name + '</td>' +
                '<td style="padding:3px 6px;text-align:right;color:' + c +
                     ';font-weight:bold;font-size:12px;">' + a[key] + ' ' + unit + '</td>' +
                '</tr>';
        }).join('');
    }

    // ── Schwächste Adapter ─────────────────────────────────────────────────
    const worstReal = dashRealListItems(worst);
    const worstRows = worstReal.length > 0
        ? worstReal.slice(0, 5).map(function(a) {
            const c = a.score <= CONFIG.HEALTHSCORECRITICAL ? '#e74c3c' :
                      a.score <= CONFIG.HEALTHSCOREWARNING  ? '#e67e22' : '#2ecc71';
            return '<tr>' +
                '<td style="padding:3px 6px;color:#bbb;font-size:12px;max-width:130px;' +
                     'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + a.name + '</td>' +
                '<td style="padding:3px 6px;text-align:right;color:' + c +
                     ';font-weight:bold;font-size:12px;">' + a.score + '</td>' +
                '<td style="padding:3px 6px;color:#555;font-size:11px;">' + (a.grade || '') + '</td>' +
                '</tr>';
          }).join('')
        : '<tr><td colspan="3" style="color:#444;padding:4px 6px;font-size:12px;">keine Daten</td></tr>';

    // ── Alert-Banner ───────────────────────────────────────────────────────
    let banners = '';
    if (maintenance) {
        banners += '<div style="background:#8e44ad;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">🔧 <b>WARTUNGSMODUS AKTIV</b></div>';
    }
    if (isAdapterUpdateQuiet()) {
        const untilStr = adapterUpdateQuietUntil
            ? new Date(adapterUpdateQuietUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
            : '';
        const names = adapterUpdateQuietNames.slice(0, 6).join(', ');
        banners += '<div style="background:#6c3483;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">📦 <b>ADAPTER-UPDATE:</b> Alarme/Restarts pausiert' +
                   (names ? ' (' + names + ')' : '') +
                   (untilStr ? ' bis ' + untilStr : '') + '</div>';
    }
    const deadlockNames = dashListNames(deadlocks);
    if (deadlockNames.length > 0) {
        banners += '<div style="background:#c0392b;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">🔒 <b>DEADLOCK:</b> ' + deadlockNames.join(', ') + '</div>';
    }
    const leakItems = dashRealListItems(leaks);
    if (leakItems.length > 0) {
        banners += '<div style="background:#922b21;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">📈 <b>MEMORY LEAK:</b> ' +
                   leakItems.map(function(a) { return typeof a === 'string' ? a : a.name; }).join(', ') + '</div>';
    }
    const flakyItems = dashRealListItems(flaky);
    if (flakyItems.length > 0) {
        const fl = flakyItems.slice(0, 3).map(function(a) {
            return a.name + ' (' + (a.restarts24h != null ? a.restarts24h : 0) + 'x)';
        }).join(', ');
        banners += '<div style="background:#935116;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">🔁 <b>FLAKY:</b> ' + fl +
                   (flakyItems.length > 3 ? ' +' + (flakyItems.length - 3) + ' weitere' : '') + '</div>';
    }
    const degradedItems = dashRealListItems(degraded);
    if (degradedItems.length > 0) {
        const dg = degradedItems.slice(0, 3).map(function(a) { return a.name; }).join(', ');
        banners += '<div style="background:#784212;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">⏱️ <b>DEGRADED:</b> ' + dg +
                   (degradedItems.length > 3 ? ' +' + (degradedItems.length - 3) + ' weitere' : '') + '</div>';
    }

    // ── RAM-Verlauf Sparklines ─────────────────────────────────────────────
    // Zeigt die Top-RAM-Adapter oder erkannte Leak-Kandidaten mit SVG-Sparkline.
    // Daten kommen direkt aus memoryHistoryCache (kein extra getState nötig).
    let sparkSection = '';
    if (CONFIG.MEMORYLEAKDETECTIONENABLED) {
        const toCheck = leaks.length > 0
            ? leaks.slice(0, 5).map(function(a) { return a.name; })
            : top5ram.slice(0, 5).map(function(a) { return a.name; });

        const rows = [];
        for (let i = 0; i < toCheck.length; i++) {
            const adName = toCheck[i];
            const hist = memoryHistoryCache[adName];
            if (!Array.isArray(hist) || hist.length < 4) continue;

            const current = hist[hist.length - 1].ram;
            const isLeak  = leaks.some(function(l) { return l.name === adName; });
            const spColor = isLeak ? '#e74c3c' : '#4fc3f7';
            const svg     = sparklineSVG(hist, 80, 22, spColor);
            const icon    = isLeak ? ' 📈' : '';

            rows.push(
                '<tr>' +
                '<td style="padding:3px 6px;color:#bbb;font-size:12px;white-space:nowrap;">' + adName + icon + '</td>' +
                '<td style="padding:3px 6px;text-align:right;color:#bbb;font-size:12px;">' + current + ' MB</td>' +
                '<td style="padding:3px 10px;">' + svg + '</td>' +
                '</tr>'
            );
        }

        if (rows.length > 0) {
            sparkSection =
                '<div style="' + T + 'margin-top:10px;">' +
                '<div style="' + L + 'margin-bottom:6px;">📊 RAM-Verlauf (letzte ' +
                CONFIG.MEMORYLEAKHISTORYHOURS + 'h)</div>' +
                '<table style="' + TH + '">' + rows.join('') + '</table>' +
                '</div>';
        }
    }

    const notifItems = dashRealListItems(notifs);
    if (notifItems.length > 0) {
        const nm = notifItems.slice(0, 3).map(function (n) {
            return (n.category || n.name) + (n.instance ? ' (' + n.instance + ')' : '');
        }).join(', ');
        banners += '<div style="background:#1a5276;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">🔔 <b>CONTROLLER:</b> ' + nm +
                   (notifItems.length > 3 ? ' +' + (notifItems.length - 3) + ' weitere' : '') + '</div>';
    }
    const updItems = dashRealListItems(updates);
    if (updItems.length > 0) {
        banners += '<div style="background:#1e8449;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">⬆️ <b>UPDATES:</b> ' +
                   updItems.slice(0, 5).map(function (u) { return u.name; }).join(', ') + '</div>';
    }
    const logLevelItems = dashRealListItems(logLevels);
    const logVerboseItems = logLevelItems.filter(function (r) { return r.kind === 'zu ausführlich'; });
    const logQuietItems = logLevelItems.filter(function (r) { return r.kind === 'zu still'; });
    if (logVerboseItems.length > 0) {
        banners += '<div style="background:#b9770e;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">📝 <b>LOGLEVEL DEBUG/SILLY:</b> ' +
                   logVerboseItems.slice(0, 8).map(function (r) { return r.name + ' (' + r.level + ')'; }).join(', ') +
                   (logVerboseItems.length > 8 ? ' +' + (logVerboseItems.length - 8) + ' weitere' : '') + '</div>';
    }
    if (logQuietItems.length > 0) {
        banners += '<div style="background:#1a5276;color:#fff;padding:7px 12px;border-radius:6px;' +
                   'margin-bottom:6px;font-size:13px;">🔇 <b>LOGLEVEL ERROR/OFF:</b> ' +
                   logQuietItems.slice(0, 8).map(function (r) { return r.name + ' (' + r.level + ')'; }).join(', ') +
                   (logQuietItems.length > 8 ? ' +' + (logQuietItems.length - 8) + ' weitere' : '') + '</div>';
    }

    // ── Deaktivierte Adapter ───────────────────────────────────────────────
    let disabledSection = '';
    const disabledItems = dashRealListItems(disabled);
    if (disabledItems.length > 0) {
        const chips = disabledItems.slice(0, 10).map(function(a) {
            return '<span style="background:#1e2a38;border:1px solid #2c3e50;border-radius:4px;' +
                   'padding:2px 7px;font-size:11px;color:#888;margin:2px;display:inline-block;">' +
                   a.name + '</span>';
        }).join('');
        const more = disabledItems.length > 10
            ? '<span style="color:#555;font-size:11px;margin-left:4px;">+' + (disabledItems.length - 10) + ' weitere</span>'
            : '';
        disabledSection =
            '<div style="' + T + 'margin-top:10px;">' +
            '<div style="' + L + 'margin-bottom:6px;">🚫 Deaktivierte Adapter (' + disabledItems.length + ')</div>' +
            '<div>' + chips + more + '</div>' +
            '</div>';
    }

    let logLevelSection = '';
    if (logLevelItems.length > 0) {
        const lvChips = logLevelItems.slice(0, 16).map(function (r) {
            const col = (r.level === 'silly' || r.level === 'debug') ? '#e67e22' : '#5dade2';
            return '<span style="background:#1e2a38;border:1px solid ' + col + ';border-radius:4px;' +
                   'padding:2px 7px;font-size:11px;color:' + col + ';margin:2px;display:inline-block;">' +
                   r.name + ' · ' + r.level + '</span>';
        }).join('');
        logLevelSection =
            '<div style="' + T + 'margin-top:10px;">' +
            '<div style="' + L + 'margin-bottom:6px;">📝 Loglevel ≠ ' +
            (CONFIG.ADAPTERLOGLEVELEXPECTED || 'info') + ' (' + logLevelItems.length + ')</div>' +
            '<div>' + lvChips + '</div></div>';
    }

    // ── Audit (letzte Instanz-Änderungen, ohne Aura-Platzhalter) ───────────
    let auditSection = '';
    const auditItems = dashRealListItems(audit).slice(0, 5);
    if (auditItems.length > 0) {
        const rows = auditItems.map(function (r) {
            return '<tr>' +
                '<td style="padding:3px 6px;color:#888;font-size:11px;white-space:nowrap;">' +
                (r.time || '') + '</td>' +
                '<td style="padding:3px 6px;color:#bbb;font-size:12px;">' + (r.action || '') + '</td>' +
                '<td style="padding:3px 6px;color:#bbb;font-size:12px;">' + (r.adapter || '') + '</td>' +
                '<td style="padding:3px 6px;color:#888;font-size:11px;">' + (r.by || '') + '</td>' +
                '</tr>';
        }).join('');
        auditSection =
            '<div style="' + T + 'margin-top:10px;">' +
            '<div style="' + L + 'margin-bottom:6px;">📋 Audit (Instanz-Änderungen)</div>' +
            '<table style="' + TH + '">' + rows + '</table></div>';
    }

    // ── HTML zusammenbauen ─────────────────────────────────────────────────
    const html =
        '<div style="font-family:\'Segoe UI\',Arial,sans-serif;background:#0d1117;color:#e0e0e0;' +
        'padding:14px;border-radius:10px;max-width:860px;">' +

        // Header
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
        '<span style="font-size:14px;font-weight:bold;color:#4fc3f7;">🖥️ ioBroker Monitor v' + SCRIPT_VERSION + '</span>' +
        '<span style="font-size:10px;color:#444;">🕒 ' + updateTime + '</span>' +
        '</div>' +

        banners +

        // Zeile 1: Health / ioBroker CPU / ioBroker RAM / Host CPU
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:8px;">' +
        tile('Health Score',   healthScore + '/100', hlthColor, 'Krit: ' + critCount + ' | Warn: ' + warnCount) +
        tile('ioBroker CPU',   cpu + '%',            cpuColor,  adapterCnt + ' Adapter aktiv') +
        tile('ioBroker RAM',   ram + ' MB',          ramColor,  ramSub) +
        tile('Host CPU',       hostCPU + '%',        hCpuColor, 'Uptime: ' + hostUptime + 'd') +
        '</div>' +

        // Zeile 2: Disk / Host RAM / Log Errors / Restarts
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px;">' +
        tile('Disk frei',      diskFreeGB + ' GB',  diskColor,  'Belegt: ' + diskPct + '% | ' + diskTotal + ' GB') +
        tile('Host RAM frei',  hostFreeGB + ' GB',  hRamColor,  'von ' + hostTotalGB + ' GB') +
        tile('Log Errors/h',   errors1h,             errColor,  'Warnungen: ' + warns1h + '/h') +
        tile('Restarts 24h',   restarts24h,
             restarts24h > 0 ? '#e67e22' : '#2ecc71',
             'Summe: ' + restarts24hRaw + ' | Flaky: ' + dashRealListItems(flaky).length) +
        '</div>' +

        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px;">' +
        tile('Controller-Meldungen', notifCount, notifCount > 0 ? '#e67e22' : '#2ecc71', 'Admin-Glocke / js-controller') +
        tile('Adapter-Updates', updCount, updCount > 0 ? '#e67e22' : '#2ecc71', 'admin.0.info') +
        tile('Compact-Mode', compactCnt, '#4fc3f7', 'RAM oft 0 / Gruppenprozess') +
        tile('Controller-RAM', ctrlRam + ' MB', '#4fc3f7', 'system.host memRss') +
        '</div>' +

        '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:10px;">' +
        tile('Loglevel debug/silly', logVerbose, logVerbose > 0 ? '#e67e22' : '#2ecc71', 'zu ausführlich') +
        tile('Loglevel error/off', logQuiet, logQuiet > 0 ? '#5dade2' : '#2ecc71', 'zu still') +
        '</div>' +

        // Tabellen: Top5 CPU / Top5 RAM / Schwächste Adapter
        '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">' +

        '<div style="' + T + '">' +
        '<div style="' + L + 'margin-bottom:4px;">⚡ Top 5 CPU</div>' +
        '<table style="' + TH + '">' + top5rows(dashRealListItems(top5cpu), 'cpu', '%',  5,  10) + '</table>' +
        '</div>' +

        '<div style="' + T + '">' +
        '<div style="' + L + 'margin-bottom:4px;">🧠 Top 5 RAM</div>' +
        '<table style="' + TH + '">' + top5rows(dashRealListItems(top5ram), 'ram', 'MB', 200, 400) + '</table>' +
        '</div>' +

        '<div style="' + T + '">' +
        '<div style="' + L + 'margin-bottom:4px;">❤️ Schwächste Adapter</div>' +
        '<table style="' + TH + '">' + worstRows + '</table>' +
        '</div>' +

        '</div>' +

        sparkSection +
        logLevelSection +
        disabledSection +
        auditSection +

        '<div style="margin-top:8px;text-align:right;color:#2a3a4a;font-size:9px;">' +
        'v' + SCRIPT_VERSION + ' | auto-generated</div>' +
        '</div>';

    // ── Nur schreiben wenn Inhalt sich geändert hat ────────────────────────
    if (lastDashboardHtml === html) return;
    lastDashboardHtml = html;

    setStateValue('DashboardHTML', html, {
        name: 'Dashboard HTML',
        type: 'string',
        role: 'html',
        read: true,
        write: false
    });
}


// ============================================================
// STATES INITIALISIEREN
// ============================================================

// Legt alle Basis-States an, die vom Monitoring verwendet werden.
function initializeStates() {
    log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Initialisiere States ...', 'info');

    const base = CONFIG.BASEPATH;
    const states = [
        // Basis
        { id: 'ioBrokerCPUGesamt', type: 'number', role: 'value', name: 'ioBroker CPU Gesamt %' },
        { id: 'ioBrokerRAMGesamt', type: 'number', role: 'value', name: 'ioBroker RAM Gesamt MB' },
        { id: 'AdapterAnzahl', type: 'number', role: 'value', name: 'Anzahl laufender Adapter' },
        { id: 'DisabledAdaptersCount', type: 'number', role: 'value', name: 'Deaktivierte Adapter Anzahl' },
        { id: 'DisabledAdapters', type: 'string', role: 'json', name: 'Deaktivierte Adapter Liste' },
        { id: 'LastUpdate', type: 'string', role: 'text', name: 'Letztes Update' },
        { id: 'LastUpdateAnzeige', type: 'string', role: 'text', name: 'Letztes Update (Anzeige AURA)' },
        { id: 'Top5CPU', type: 'string', role: 'json', name: 'Top 5 CPU Verbraucher' },
        { id: 'Top5RAM', type: 'string', role: 'json', name: 'Top 5 RAM Verbraucher' },

        // Alarme
        { id: 'CPUAlarmCounter', type: 'number', role: 'value', name: 'CPU Alarm Counter' },
        { id: 'RAMAlarmCounter', type: 'number', role: 'value', name: 'RAM Alarm Counter' },
        { id: 'DoppelstartAlarm', type: 'boolean', role: 'indicator', name: 'Doppelstart Alarm' },
        { id: 'DoppelstartListe', type: 'string', role: 'json', name: 'Doppelstart Liste' },
        { id: 'ConnectionIssuesCount', type: 'number', role: 'value', name: 'Connection Issues Count' },
        { id: 'DeadlockAdapters', type: 'string', role: 'json', name: 'Deadlock Adapter' },
        { id: 'DisconnectedAdapters', type: 'string', role: 'json', name: 'Disconnected Adapter' },
        { id: 'DisconnectedCount', type: 'number', role: 'value', name: 'Disconnected Count' },

        // Restarts / Flaky
        { id: 'RestartCount24h', type: 'number', role: 'value', name: 'Restart Count 24h' },
        { id: 'RestartCount24hUnplanned', type: 'number', role: 'value', name: 'Restart Count 24h ungeplant' },
        { id: 'RestartEventPulse', type: 'number', role: 'value', name: 'Restart Event Pulse InfluxDB' },
        { id: 'FlakyAdapters', type: 'string', role: 'json', name: 'Flaky Adapter Liste' },
        { id: 'FlakyAdaptersCount', type: 'number', role: 'value', name: 'Flaky Adapter Anzahl' },
        { id: 'FlakyEventPulse', type: 'number', role: 'value', name: 'Flaky Event Pulse InfluxDB' },
        { id: 'CronRestartAdapters', type: 'string', role: 'json', name: 'Adapter mit Cron-Neustart' },
        { id: 'CronRestartCount', type: 'number', role: 'value', name: 'Anzahl Adapter mit Cron-Neustart' },

        // Health Score
        { id: 'SystemHealthScore', type: 'number', role: 'value', name: 'System Health Score' },
        { id: 'CriticalAdaptersCount', type: 'number', role: 'value', name: 'Critical Adapter Anzahl' },
        { id: 'WarningAdaptersCount', type: 'number', role: 'value', name: 'Warning Adapter Anzahl' },
        { id: 'WorstAdapters', type: 'string', role: 'json', name: 'Schlechteste Adapter' },
        { id: 'BestAdapters', type: 'string', role: 'json', name: 'Beste Adapter' },
        { id: 'HealthScoresAll', type: 'string', role: 'json', name: 'Alle Health Scores' },

        // Memory Leak
        { id: 'MemoryLeakCount', type: 'number', role: 'value', name: 'Memory Leak Anzahl' },
        { id: 'MemoryLeakAdapters', type: 'string', role: 'json', name: 'Memory Leak Adapter' },
        { id: 'MemoryHistoryAll', type: 'string', role: 'json', name: 'Alle Memory-History-Daten' },

        // Log Errors
        { id: 'LogErrorCount', type: 'number', role: 'value', name: 'Log Error Adapter Anzahl' },
        { id: 'LogErrors1hTotal', type: 'number', role: 'value', name: 'Log Errors 1h Gesamt' },
        { id: 'LogWarns1hTotal', type: 'number', role: 'value', name: 'Log Warnings 1h Gesamt' },
        { id: 'Top5ErrorAdapters', type: 'string', role: 'json', name: 'Top 5 Error Adapter' },
        { id: 'LogErrorsAll', type: 'string', role: 'json', name: 'Alle Log Errors' },

        // Degraded
        { id: 'DegradedAdaptersCount', type: 'number', role: 'value', name: 'Degradierte Adapter Anzahl' },
        { id: 'DegradedAdapters', type: 'string', role: 'json', name: 'Degradierte Adapter' },
        { id: 'Top5DegradedAdapters', type: 'string', role: 'json', name: 'Top 5 degradierte Adapter' },

        // Disk
        { id: 'DiskFreeMB', type: 'number', role: 'value', name: 'Disk Frei MB' },
        { id: 'DiskTotalGB', type: 'number', role: 'value', name: 'Disk Gesamt GB' },
        { id: 'DiskUsedPct', type: 'number', role: 'value', name: 'Disk Belegt %' },
        { id: 'DiskStatus', type: 'string', role: 'text', name: 'Disk Status' },

        // Host
        { id: 'HostCPULoad', type: 'number', role: 'value', name: 'Host CPU Load' },
        { id: 'HostCPUOther', type: 'number', role: 'value', name: 'Host CPU Andere Prozesse' },
        { id: 'HostRAMUsedPercent', type: 'number', role: 'value', name: 'Host RAM Belegt %' },
        { id: 'HostRAMFreeMB', type: 'number', role: 'value', name: 'Host RAM Frei MB' },
        { id: 'HostRAMAvailMB', type: 'number', role: 'value', name: 'Host RAM Verfügbar MB' },
        { id: 'HostRAMUsedMB', type: 'number', role: 'value', name: 'Host RAM Genutzt MB' },
        { id: 'HostRAMTotalMB', type: 'number', role: 'value', name: 'Host RAM Gesamt MB' },
        { id: 'HostLoadAvg', type: 'number', role: 'value', name: 'Host Load Average' },
        { id: 'HostUptimeDays', type: 'number', role: 'value', name: 'Host Uptime Tage' },
        { id: 'HostEventLoopLag', type: 'number', role: 'value', name: 'Host Event Loop Lag ms' },
        { id: 'HostControllerRamMB', type: 'number', role: 'value', name: 'js-controller RAM MB' },
        { id: 'CompactAdapterCount', type: 'number', role: 'value', name: 'Adapter im Compact-Mode' },

        // Controller / Admin
        { id: 'ControllerNotificationsCount', type: 'number', role: 'value', name: 'Controller Notifications Anzahl' },
        { id: 'ControllerNotifications', type: 'string', role: 'json', name: 'Controller Notifications' },
        { id: 'AdapterUpdatesCount', type: 'number', role: 'value', name: 'Adapter Updates Anzahl' },
        { id: 'AdapterUpdates', type: 'string', role: 'json', name: 'Adapter Updates' },
        { id: 'AuditLogRecent', type: 'string', role: 'json', name: 'Audit Log Recent' },
        { id: 'AdapterLogLevels', type: 'string', role: 'json', name: 'Adapter Loglevel Abweichungen' },
        { id: 'LogLevelVerboseCount', type: 'number', role: 'value', name: 'Adapter mit debug/silly' },
        { id: 'LogLevelQuietCount', type: 'number', role: 'value', name: 'Adapter mit error/off' },

        // Intern
        { id: 'AdapterUpdateQuiet', type: 'boolean', role: 'indicator', name: 'Adapter-Update-Ruhe aktiv' },
        { id: 'AdapterUpdateQuietUntil', type: 'string', role: 'text', name: 'Adapter-Update-Ruhe bis' },
        { id: 'AdapterUpdateQuietAdapters', type: 'string', role: 'json', name: 'Adapter im Upload' },
        { id: 'MaintenanceMode', type: 'boolean', role: 'switch', name: 'Wartungsmodus', write: true },
        { id: 'UptimeHistoryInternal', type: 'string', role: 'json', name: 'Uptime History Internal' },
        { id: 'LogErrorHistory', type: 'string', role: 'json', name: 'Log Error History Internal' }
    ];

    for (let i = 0; i < states.length; i++) {
        const s = states[i];
        const id = base + '.' + s.id;
        const write = s.write === true;

        if (!existsState(id)) {
            let initial;
            if (s.role === 'json') {
                const jsonObjectStates = {
                    LogErrorsAll: true,
                    HealthScoresAll: true,
                    UptimeHistoryInternal: true,
                    LogErrorHistory: true,
                    MemoryHistoryAll: true
                };
                initial = jsonObjectStates[s.id] ? '{}' : '[]';
            } else if (s.type === 'boolean') {
                initial = false;
            } else if (s.type === 'number') {
                initial = 0;
            } else {
                initial = '';
            }

            createState(
                id,
                initial,
                {
                    name: s.name,
                    type: s.type,
                    role: s.role,
                    read: true,
                    write: write
                }
            );
        } else {
            ensureStateType(id, s.type);
        }
    }

    // DashboardHTML separat anlegen: History-Adapter explizit deaktivieren,
    // damit der HTML-String nicht in InfluxDB / history / sql historisiert wird.
    // Instanz-Nummern (influxdb.0 etc.) ggf. anpassen falls abweichend.
    if (CONFIG.DASHBOARDHTMLENABLED) {
        const htmlId = base + '.DashboardHTML';
        if (!existsState(htmlId)) {
            createState(htmlId, '', {
                name:  'Dashboard HTML',
                type:  'string',
                role:  'html',
                read:  true,
                write: false,
                custom: {
                    'influxdb.0': { enabled: false },
                    'influxdb.1': { enabled: false },
                    'history.0':  { enabled: false },
                    'history.1':  { enabled: false },
                    'sql.0':      { enabled: false },
                    'sql.1':      { enabled: false }
                }
            });
        }
    }

    log('[Prozess-Monitor v' + SCRIPT_VERSION + '] States initialisiert.', 'info');
    ensureInfluxLoggingForNewMetrics();
}

// Influx-custom für neue Zahlen-DPs, gleiche Idee wie AdapterAnzahl / FlakyAdaptersCount.
// Instanz kommt aus CONFIG.INFLUXINSTANCE (jeder User hat eine andere).
function ensureInfluxLoggingForNewMetrics() {
    const inst = CONFIG.INFLUXINSTANCE;
    if (!inst || typeof inst !== 'string') return;
    const countCustom = {};
    countCustom[inst] = {
        enabled: true,
        storageType: 'Number',
        aliasId: '',
        debounceTime: 500,
        blockTime: 0,
        changesOnly: true,
        changesRelogInterval: 600,
        changesMinDelta: 1,
        ignoreBelowNumber: '',
        disableSkippedValueLogging: false,
        enableDebugLogs: false,
        debounce: 1000
    };
    const ramCustom = {};
    ramCustom[inst] = {
        enabled: true,
        storageType: 'Number',
        aliasId: '',
        debounceTime: 10000,
        blockTime: 0,
        changesOnly: true,
        changesRelogInterval: 3600,
        changesMinDelta: 0,
        ignoreBelowNumber: '',
        disableSkippedValueLogging: false,
        enableDebugLogs: false,
        debounce: 1000
    };
    const pairs = [
        ['ControllerNotificationsCount', countCustom],
        ['AdapterUpdatesCount', countCustom],
        ['CompactAdapterCount', countCustom],
        ['RestartCount24hUnplanned', countCustom],
        ['LogLevelVerboseCount', countCustom],
        ['LogLevelQuietCount', countCustom],
        ['HostControllerRamMB', ramCustom]
    ];
    for (let i = 0; i < pairs.length; i++) {
        const fullId = CONFIG.BASEPATH + '.' + pairs[i][0];
        try {
            if (typeof existsObject === 'function' && !existsObject(fullId)) continue;
            extendObject(fullId, {
                common: {
                    write: false,
                    custom: pairs[i][1]
                }
            });
        } catch (e) {}
    }
}


// ============================================================
// START INITIALISIERUNG
// ============================================================

initializeStates();
ensureJsonStatesAuraCompatible();
initAliveRestartSubscribe();
initAdapterUploadSubscribe();
// Bestehenden ISO-Wert einmal in die kurze Anzeige spiegeln (nach State-Neuanlage).
(function syncLastUpdateAnzeigeFromExisting() {
    const raw = dashGetVal('LastUpdate', '');
    if (raw) setStateValue('LastUpdateAnzeige', formatLastUpdateAnzeige(raw));
})();
loadUptimeHistory();
initializeLogErrorTracking();

// Erste Ausführung sofort
updateMonitoring();
updateHealthScore();
updateDiskMonitoring();
updateHostMonitoring();
cleanupAllLogErrors();
if (CONFIG.DASHBOARDHTMLENABLED) generateDashboardHTML();

// Alle Schedules mit Cron-Syntax (ioBroker JavaScript korrekt)
schedule('*/' + CONFIG.UPDATEINTERVAL + ' * * * * *', function() { updateMonitoring(); });
schedule('*/' + CONFIG.HEALTHCHECKINTERVAL + ' * * * *', function() { updateHealthScore(); });
schedule('*/' + CONFIG.DISKCHECKINTERVAL + ' * * * * *', function() { updateDiskMonitoring(); });
schedule('*/' + CONFIG.HOSTCHECKINTERVAL + ' * * * * *', function() { updateHostMonitoring(); });
schedule('*/' + CONFIG.LOGERRORCLEANUPINTERVAL + ' * * * *', function() { cleanupAllLogErrors(); });
if (CONFIG.DASHBOARDHTMLENABLED && CONFIG.DASHBOARDHTMLINTERVAL > 0) {
    schedule('*/' + CONFIG.DASHBOARDHTMLINTERVAL + ' * * * *', function() { generateDashboardHTML(); });
}

log('[Prozess-Monitor v' + SCRIPT_VERSION + '] Script gestartet. Version: ' + SCRIPT_VERSION, 'info');

// Adapter-Meta-Cache täglich um 05:00 leeren,
// damit Konfigurationsänderungen erkannt werden.
schedule('0 5 * * *', function () {
    adapterTypeCache = {};
    log(
        '[Prozess-Monitor v' + SCRIPT_VERSION + '] adapterTypeCache geleert (tägliche Aktualisierung).',
        'info'
    );
});

log(
    '[Prozess-Monitor v' + SCRIPT_VERSION + '] Script gestartet. Warmup=' +
    CONFIG.WARMUPMINUTES + ' Min | Quiet Hours=' +
    CONFIG.QUIETHOURSSTART + '-' + CONFIG.QUIETHOURSEND,
    'info'
);
