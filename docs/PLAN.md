# selfbot — Plan

Neuer Bot für den Account **alexmoderat**, im Stil und in der Code-Struktur von
[Supibot](https://github.com/Supinic/supibot), mit den Features von sb-v2.
Ziel: sb-v2 am Ende komplett ablösen. Bis zum Umstieg läuft sb-v2 unverändert weiter.

Stand: 23.10.2026, Entwurf zur Abstimmung.

---

## 1. Architektur (wie Supibot)

```
selfbot/
├─ master.ts                 # Einstieg: Config laden, Singletons, Plattformen, Module, Crons
├─ config.ts / config-default.json / config.json (lokal, git-ignoriert)
├─ classes/                  # command.ts, chat-module.ts, cron.ts, channel.ts, user.ts, …
├─ platforms/                # twitch.ts (+ twitch-utils.ts), net.ts (Debug-Konsole, nur 127.0.0.1)
├─ commands/<name>/index.ts  # ein Ordner pro Command, declare({ Name, Aliases, Params, Code, … })
├─ commands/index.ts         # zentrale, alphabetische Liste (wie Supibot)
├─ chat-modules/<name>/index.ts
├─ crons/<name>/index.ts
├─ singletons/               # Caches/Zustand (Banphrases, Autoban-Gate, Join-Poller, …)
├─ gots/                     # HTTP-Clients (Helix, GQL, CatQuery, Discord, …) über supi-core GotRegistry
├─ api/                      # interne HTTP-API (nur 127.0.0.1), später öffentliche /v1
├─ init/definitions/<schema>/tables/*.sql   # Schema-Definitionen, Init-Skript wie Supibot
├─ utils/                    # reine Helfer, ohne Netzwerk/DB testbar
└─ tests/                    # node:test
```

- **Stack:** Node 24, TypeScript direkt ausgeführt (wie Supibot: `node ./master.ts`, ESM), Yarn,
  `supi-core` für Query (MariaDB), Cache (Redis), Got, Date, Error. Zod für Config und Command-Params.
- **Commands:** gleiche Form wie bei Supibot (`Name`, `Aliases`, `Cooldown`, `Description`, `Flags`,
  `Params`, `Code`, `Dynamic_Description`). Berechtigungen als Flags/Prüfung im Code wie bei Supibot,
  plus ein kleiner gemeinsamer Helfer für owner/mod.
- **Chat-Module:** `defineChatModule({ Name, Events, Code })`, pro Channel an-/abschaltbar über
  `Channel_Chat_Module` (wie Supibot), Einstellungen über `Channel_Data`.
- **Sprache:** Antworten im Chat Englisch im Supibot-Stil, Kommentare und Logs Deutsch (wie sb-v2).

### Event-Quellen (aus sb-v2 übernommen, weil Supibot sie nicht hat)

| Quelle | Wofür |
|---|---|
| EventSub **Webhook** | Chat-Nachrichten, Notifications (Sub/Raid), online/offline, channel.moderate, AutoMod, Suspicious User, channel.update |
| Hermes (PubSub-Ersatz) | Channel-Points, Hype-Train, Predictions, video-playback (Peak-Viewer) |
| CatQuery-Firehose | „erste Nachricht“ (gibt es per EventSub nicht) |
| Join-Poller (Helix/GQL Chatters) | userJoin-Events für join-check, new-account-followers-guard, username-evader-ban |

Kein IRC mehr (sb-v2 braucht es nur noch für wenige geschützte Channels).

### Daten

Eigenes Schema, neue Tabellen im Supibot-Stil (PascalCase, InnoDB, utf8mb4).
**Zu entscheiden:** Ort, siehe Abschnitt 4. Datenübernahme aus sb-v2 (Banphrases, Ban-Log,
Watchtime, Streaks, Stream-Stunden, Reminder, Custom-Commands …) als eigener Schritt vor dem Umstieg.

---

## 2. Feature-Inventar von sb-v2 → Blöcke

**Regel seit Block 1 (23.10.2026):** Hat Supibot denselben Command/dasselbe Feature, wird Supibots
Version gebaut; sb-v2 liefert nur, was Supibot nicht hat. Siehe AGENTS.md "Supibot zuerst".

Reihenfolge = Bauplan. Jeder Block endet mit Tests, Typecheck und einem Live-Test im Testchannel.

### Block 0 — Gerüst
master.ts, Config, Klassen (Command, ChatModule, Cron, Channel, User), Twitch-Plattform
(EventSub-Webhook, Senden über Helix), Debug-Konsole, Command-Router mit Prefix, Cooldowns,
Banphrase-Ausgabeprüfung, interne API, Init-Skript fürs Schema, Tests, pm2-Datei.
Erster Command: `ping`.

### Block 1 — Basis-Commands (16) — ERLEDIGT 23.10.2026
Supibot-Versionen: 8ball, coinflip, percent, pick, roll, id (Supibots DB-ID), help (+ commands,
helpgrep; ersetzt sb-v2s `commands`), math, isdown, weather (Open-Meteo, Ortssuche ohne Google),
afk/resumeafk (Rückkehr im Plattform-Kern statt Modul `afk-return`), remind (Supibots Reminder-System:
zeitgesteuert, beim nächsten Schreiben, Deferred, Pingme, privat per Whisper; Zustellung im Kern statt
Modul `reminder-delivery`/Cron `reminders`), suggest, set/unset (location, reminder, suggestion).
Aus sb-v2: ping, how, botcommands, when, reminderlist.
Ursprüngliche Liste:
`ping`, `commands`/`help`, `how`, `botcommands`, `id`, `8ball`, `coinflip`, `percent`, `pick`, `roll`,
`math`, `isdown`, `weather`, `when`, `afk`/`resumeafk` + Modul `afk-return`,
`remind`/`reminderlist` + Modul `reminder-delivery` + Cron `reminders`, `suggest`.

### Block 2 — Moderation: Kern — ERLEDIGT 23.10.2026
Supibot: vanish, Ausgabe-Filter `Banphrase` (ohne Pajbot-API, Rückfrage: Bot ist fast überall Mod).
Aus sb-v2: alles andere, inkl. bancheck/bc in sb-v2-Bedeutung. Neu im Kern: Hermes-Client + PubSub-Singleton
(Events "raw", modAction, automodQueue, lowTrust, ... für Block 3/5), banUser() mit Autoban-Gate,
Ban-Log `Moderation_Ban_Log`, eine Phrasen-Tabelle mit drei Ebenen (global/Channel/Preset).
Offen: Discord-Test-Webhook (DISCORD_MODLOG_WEBHOOK) vom User, Modlog-Channel-Ansage in der Testphase aus.
Ursprüngliche Liste:
- Banphrases: `banphrases`, `bancheck`, `bpstats`, `preset`, Modul `banphrase-filter`
- Autoban: `autoban`, Autoban-Gate (zentrale `banUser()`-Funktion wie in sb-v2), Ban-Log
- Mod-Log: Modul `mod-actions-log`, `discord-mirror`, `event-feed-capture`
- Commands: `warn`, `vanish`, `isbanned`, `bc`, `massban`, `crossban`, `crossbanoptin`, `report`,
  `banstats`, `bansleaderboard`, `moderation` (autobans/botbans/banannounce)

### Block 3 — Moderation: Erkennung — ERLEDIGT 23.10.2026
Umgesetzt: alle Module/Commands unten, Crons `ban-check` und `fake-live-watch`. Infrastruktur: Erstnachricht
(`data.isFirstMessage`: CatQuery-Firehose, Rueckfall Tabelle `Channel_Chatter`), `usernotice` aus
`channel.chat.notification` (+ Firehose fuer modiversary/viewermilestone), `userJoin` per Join-Poller (Helix-Chatterliste),
`follow` (EventSub `channel.follow` nur bei Follow-Schutz), `channelState` (Revocation `user_removed`, Helix-Drop-Codes),
echter Low-Trust-Zustand, `lead_moderator` zaehlt als Mod. Gesperrte Channels -> Mode `Inactive` + `suspension`.
Abweichungen: `ban-watch` haengt an `notify ban` -> mit Block 8. `join-check` per config-Blacklist aus (wie sb-v2).
`watchban`-Aliase (addwatch/...) verwalten jetzt dieselben Watch-Channels wie `watch` (sb-v2-Datei las niemand).
Schalter ohne Command in sb-v2 (raidProtection, raidProtectionDryRun, newAccountGuard, newAccountFollowersGuard) nur per DB.
Ursprüngliche Liste:
Module: `ascii-art-filter`, `duplicate-spam`, `raid-protection`, `language-moderation` (+ `langmod`),
`new-account-guard`, `new-account-followers-guard`, `join-check`, `username-evader-ban`,
`automod-queue`, `low-trust`, `first-message-bot`, `viewbot-seller-bot`, `discord-scammer-bot`,
`social-media-scammer-bot`, `monitored-user-notice`, `watched-user-notice`, `channel-suspension`.
Commands: `botcheck`/`botban`, `followprotection`, `monitor`, `sightings`, `watchlist`, `watchalert`,
`watchban`, `watch`, `names`, `checksuspended`.
Crons: `ban-check`, `ban-watch`, `fake-live-watch`.

### Block 4 — Channels & Bot-Verwaltung — ERLEDIGT 23.10.2026
User-Entscheidungen (Supibot zuerst): disablecmd -> Supibots `ban`/`unban` samt Filter-System (Tabelle `Filter`,
Blacklist/Online-/Offline-only/Cooldown/Arguments/Reminder-prevention; massping block nutzt ihn auch),
eval -> Supibots `debug` (Aliase eval/js) + sb-v2s Token-Schwaerzung, nur alexmoderat; pull -> Supibots `restart`
(`pull` = restart pull yarn check). Neu: `Channel.isLive()` (Helix beim Start + stream.online/offline), Custom
Commands laufen durch checkAndExecute, part = Mode Inactive + `inactive.reason` "manual" (vorher `suspension`).
Command-Namen: `customcmd`, `addcmd` (Ordner wie Name). auto-join und justlog-sync per config-Blacklist aus, bis
sb-v2 abgeschaltet ist. Alarme (disk/smartbox) ueber DISCORD_ALERT_WEBHOOK, sonst Modlog-Webhook.
Ursprüngliche Liste:
`joinpart`, `channellist`, `extrachannels`, `admin`, `disablecmd`, `setprefix`, `eval`, `pull`,
`colorcycle`, `logchannel`, `customcmds`, `triggercommands` + Modul `trigger-commands`,
`autostatus`, `botpromo`, `repeat`, `massping`.
Crons: `auto-join`, `autostatus`, `bot-promo`, `disk-watch`, `smartbox-watch`, `justlog-sync`.

### Block 5 — Chat-Logs & Tracking — ERLEDIGT 23.10.2026
User-Entscheidungen: Chat-Logs im Supibot-Modell (Schema `selfbot_chat_line`, eine Tabelle pro Channel, dazu
`Message_Meta_User_Alias` mit Supibots Trigger; Channel.Logging "Lines,Meta"); Log-Commands sind Supibots
firstline/lastline/randomline/firstseen/lastseen/countline/countlinechannel/countlinetotal + `optout`/`unoptout`.
sb-v2-Aliase bleiben: messages/msgs (countline), llog (lastline, "ll" bleibt fuer lastlive), lastseen optout/optin.
randomline ohne eigenes Zeilen-Log ueber justlog/IVR wie Supibots Rustlog. roles-recorder entfaellt (roles.tv).
chat_data.known_bots und chat_data.longest_sub (autojoin-bot) nur lesend (SELECT-Recht). vstop per config-Blacklist
aus (in sb-v2 nur utility-Bot). Watch-Streaks/Mod-Jubilaeen kommen nur ueber den Firehose (im Test aus).
Beim Umstieg: chat_logs (8 Mio. Zeilen) auf Channel-Tabellen + Meta verteilen, Watchtime/Streaks/Peaks/Raids migrieren.
Module: `chat-logger`, `chat-console-log`, ~~`roles-recorder`~~ (entfaellt, alexmoderat 23.10.2026: Rollen kommen von roles.tv), `peak-viewers`, `raid-tracking`,
`watch-streak-record`, `watch-streak-progress`, `mod-anniversary`, `stream-status`.
Commands: `firstline`, `lastline`, `randomline`, `firstseen`, `lastseen`, `messages`,
`countlinechannel`, `countlinetotal`, `watchtime`, `offlinetime`, `leaderboard`, `peak`, `raids`,
`viewerstreak`, `vsall`, `vstop`, `longestsub`, `longestsubtop`, `liverecord`.
Crons: `watchtime`, `live-record`.

### Block 6 — Stream-Statistiken — ERLEDIGT 23.10.2026
Alles aus sb-v2 (Supibot hat nichts Entsprechendes), Ausgaben unveraendert - die sb-v2-Tests (Formate nach ninous
Wuenschen) laufen mit. Datenschicht `streamData` (singletons/stream-tracking.ts) mit ersetzbaren Methoden statt
require.cache-Fakes. Kategorie kommt jetzt direkt aus Helix "Get Streams" (sb-v2: fuer Extra-Channels immer "no
category"). Beim Umstieg: stream_streak_days, stream_last_start, streak_extra_channels, stream_hours_months,
stream_hours_first_seen, category_hours_months, category_hours_first_seen migrieren (inkl. ninous Backfills).
`streamerstreak`, `streamerstreakhistory`, `streaktrack`, `daysstreamed`, `hoursstreamed`,
`hoursstreamedhistory`, `hoursstreamedcategories`, `hoursstreamedcategorieshistory`,
`streamertrack`, `lastlive`, `gamesplayed`. Cron `streamer-streak`.

### Block 7 — Twitch-Infos (Helix/GQL/Drittanbieter) — ERLEDIGT 23.10.2026
Supibot-Version: `accountage`, `getprofilepicture`, `topgames`, `topstreams` (sb-v2s waren fast Kopien) und `botsubs`
(alexmoderat, 23.10.2026: "Nimm Supibots botsubs, subinfo aus sb-v2 faellt dann weg" - `subinfo` entfaellt).
sb-v2-Version, Antworttexte unveraendert: `user`, `bio`, `emote`, `followage`, `followers`, `firstchannelfollower`,
`subage`, `chatters`, `mods`, `mc` (modcheck), `modcount`, `vipcount`, `modleaderboard` (+ Cron `mod-leaderboard`),
`title`, `si`, `clips`, `lastclips`, `topclip`, `clipthat`, `vod`, `tweet`, `translate`, `points`, `subtracker`.
Rollen ohne eigene Tabelle, immer live von roles.tv (kein `roles-crawl`, kein `live:` bei `mods`). Mod-Leaderboard
ueber roles.tv statt der anonymen GQL-Abfrage (die antwortet "unauthenticated", sb-v2s Liste ist leer).
`followage` ohne Mod-Rechte: Hinweis statt per-User-Token - der Rueckfall kommt mit dem Auth-Server (Block 9).
Neue Gots `IVR`, `TwitchGQL` (oeffentliche Client-ID); `.env`: `DEEPL_API_KEY`, `SMARTBOX_GQL_*`.
Recht: SELECT/INSERT/UPDATE auf `chat_data.global_sub_counter` (subtracker, Zaehler schreibt der autojoin-bot).

### Block 8 — Channel-Aktionen & Benachrichtigungen — ERLEDIGT 24.10.2026
Supibot-Version: `shoutout` (alexmoderat, 24.10.2026). Dazu Supibots `subscribe`/`unsubscribe` nur mit dem Ereignis
"live" (+ Modul `live-detection`, Whisper) - alexmoderat: "Beides", sb-v2s `notify` bleibt daneben. Supibots `remind`
verliert dafuer den Alias "notify".
sb-v2-Version: `settitle`, `setgame`, `raidshoutout` + Modul `raid-shoutout`, `notify`/`unnotify`/`listevents`
(live + ban) mit Modul `notifications` und Crons `notify-resync`, `ban-watch` (aus Block 3 verschoben),
`titlenotify`, `subraid` + Modul `raid-notifier`, `followmessage` + Modul `follow-announce`, `submessage` + Modul
`sub-announce`. Tabellen Notify_Live, Notify_Ban, Notify_Stream_State, Notify_Game_Change, Title_Notify(+_Optout),
Raid_Subscriber, Event_Subscription; Schalter/Texte als Channel_Data. Beobachtete Streamer ueber einzelne PubSub-Topics
(video-playback-by-id, broadcast-settings-update), auch ohne Join. settitle/setgame: eigener Channel per Helix,
sonst Editor-Weg (SmartBox-GQL); Broadcaster-Tokens kommen mit Block 9. Deutsche Reste in Antworten ("an/aus",
"Account deaktiviert") auf Englisch. Beim Umstieg: notifications, ban_watch, title_notify(+optout), raid_subscribers,
follow/sub_messages, raid_shoutout_enabled aus sb-v2 migrieren.

### Block 9 — Web — ERLEDIGT 24.10.2026 (OAuth-Ablauf wartet auf die Redirect-URLs)
Alles aus sb-v2s auth-server.ts (Supibot hat dafuer nur seine Website), alexmoderat 24.10.2026: Auth-Server,
Statusseite, /v1-API und Dashboard. `web/` (express, Port WEB_PORT 11102), hinter nginx unter
https://auth.alexmoderat.eu/selfbot/ (Prefix abgeschnitten, Seiten in web/public mit relativen Pfaden).
- OAuth: /auth/<user>, /add-bot, /stats-stream-auth ueber sb-v2s Auth-App (TWITCH_AUTH_CLIENT_*), damit die
  user_tokens beim Umstieg uebernommen werden koennen; /bot-auth ueber die selfbot-App (Refresh-Token nach Redis).
  Redirect-URLs, die in der Twitch-Konsole stehen muessen: `<WEB_BASE_URL>/callback` (Auth-App) und
  `<WEB_BASE_URL>/bot-callback` (selfbot-App). Tabellen User_Token, Web_Session; States in Redis.
- Nutzer-Tokens in followage (ohne Mod-Rechte), settitle/setgame (Broadcaster-Token vor dem Editor-Weg), /v1 subage.
- Dashboard-API auf selfbot-Daten: Moderation_Phrase, Custom_Command, Commands an/aus als Supibot-Filter,
  Channel_Data autobanDisabled/crossbanOptIn, Notify_Live/Notify_Ban, Admins = administrator, Blacklist = manuell
  verlassene Channels.
- Rollen-Seite live ueber roles.tv (keine Gesamtstatistik mehr), Namenshistorie ueber CatQuery, Logs aus
  selfbot_chat_line. Rechte: INSERT/UPDATE chat_data.known_bots (POST /v1/bots), SELECT kletztenbrot_chat_data.ban_log.
- Beim Umstieg: WEB_BASE_URL auf https://auth.alexmoderat.eu, nginx `/` auf 11102, user_tokens/sessions migrieren.

### Block 10 — Umstieg — UMGESCHALTET 24.10.2026, ca. 12:45
alexmoderat, 24.10.2026: alles auf einmal, Prefix `sb`, utility-bot laeuft vorerst auf sb-v2-Code weiter,
Chat-Logs komplett. `init/migrate-sbv2.ts` (Probelauf/`--apply`, Stand in Migration_State) hat vorab kopiert:
341 Channels (inaktiv, "migration-pending"), 14.729 Nutzer, Einstellungen/Filter, 16.171 Banphrases, Ban-Log,
Watchtime/Streaks/Stream-Statistiken, notify/titlenotify/subraid, 22 Nutzer-Tokens, 8,95 Mio. Chat-Zeilen + Meta.
Gemeinsam genutzt statt kopiert: chat_data.first_message_sightings, known_bots, longest_sub, global_sub_counter.
Umschalten: `bash init/cutover.sh` (Plan) bzw. `--go`; Rueckweg `--rollback`. Ablauf: Sicherungen, sb-v2 stoppen,
Delta-Migration + `activate,reminders`, Prefix sb, Auto-Join/Justlog-Sync an, Firehose an, nginx `/` -> 11102,
Neustart. Ergebnis: 232 Channels per EventSub, Prefix sb, sb-v2 gestoppt (utility-bot laeuft weiter). 20 Channels ohne Mod-Rechte (19 Write + tuk7 Read) lehnt Twitch fuer channel.chat.message ab (403, braucht Mod oder
channel:bot vom Broadcaster) - die liest jetzt singletons/irc-reader.ts per IRC mit, nur lesend, wie sb-v2. Danach in der selfbot-App die Redirect-URL `https://auth.alexmoderat.eu/bot-callback` eintragen
(`/callback` ist in sb-v2s Auth-App schon eingetragen).

---

## 3. Arbeitsweise

- Ein Block pro Sitzung bzw. Abschnitt, jeweils mit Commit(s) auf Deutsch wie in sb-v2.
- Läuft während des Baus nur im Testchannel `testaccountalexmoderat`, eigener Prefix
  (nicht `sb`, nicht `%`, nicht `$`), damit nichts mit sb-v2 kollidiert.
- Eigene Twitch-App (Client ID) nötig, sonst kollidieren EventSub-Abos/Conduits mit sb-v2.

## 4. Offene Entscheidungen

1. **Datenbank-Ort:** (a) eigene Schemas auf der vorhandenen nativen MariaDB, z. B. `selfbot_core`
   und `selfbot_data`, oder (b) eigener MariaDB-Docker-Container wie bei Supibot.
2. **Prefix während des Baus** (z. B. `?` oder `!`), beim Umstieg dann `sb`.
3. **Twitch-App:** neue App anlegen (empfohlen) — die vom Supibot (`n2oypwfo…`) ist belegt.
4. **utility-bot:** mit umziehen oder vorerst weiter auf sb-v2-Code laufen lassen.
