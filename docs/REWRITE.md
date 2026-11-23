# selfbot — Neubau (Branch `rewrite` in selfbot-next (/root/selfbot-next-rewrite))

Stand: 23.11.2026. Alter Stand: Tag `pre-rewrite-2026-11-23` auf `main`. Der laufende Bot (pm2 `selfbot`)
bleibt auf `main` unverändert, bis der Neubau Feature-Parität hat. DB-Daten in `selfbot_core` und
`selfbot_data` werden nicht angefasst, der Neubau liest sie weiter (Migrationen nur additiv).

## Vorlagen — Befund
- **Supibot:** hat `classes/banphrase.ts` (Banphrase-Prüfung der Ausgabe, API/Pajbot, Cache), aber
  **kein Moderationsmodul** (nur `ban`, `bancheck`, `pyramid-detection`).
- **DontAddThisBot:** kein Banphrase-System, keine Moderation. Nützlich nur für Einzelfeatures (7TV).
- Das Moderationsmodul ist daher Eigenbau und wird aus dem bisherigen selfbot
  (`singletons/moderation*.ts`, `chat-modules/*`) abgeleitet und sauber neu geschnitten.

## Event-Quellen (23.11.2026)
Nur **IRC** (@kararty/dank-twitch-irc, wie DontAddThisBot: Chat lesen/senden, USERNOTICE), **PubSub**
(wss://pubsub-edge.twitch.tv wie scriptorex: Stream-Status, Mod-Aktionen, AutoMod, Channel-Points) und
**EventSub-WebSocket** nur für `channel.follow`. Kein EventSub-Webhook, kein Hermes, kein CatQuery.

### Live-Test PubSub (23.11.2026)
`pubsub-edge.twitch.tv` nimmt mit dem Bot-Token (alle Scopes, `channel:moderate` inklusive) nur Topics ohne Benutzerbindung
an: `video-playback-by-id`, `hype-train-events-v1`, `predictions-channel-v1`, `community-points-channel-v1`, `raid`,
`broadcast-settings-update`. Mit **ERR_BADAUTH** abgelehnt: `chat_moderator_actions`, `automod-queue`, `low-trust-users`,
`shield-mode`, `channel-unban-requests`, `chatrooms-user-v1`. Diese verlangen das Token der Twitch-Weboberflaeche (deshalb
nutzte sb-v2 Hermes). **Mit dem Web-Token** (Cookie `auth-token` von twitch.tv, client_id kimne78..., expires_in 0) werden alle zwoelf Topics angenommen. PubSub nutzt es fuer Topics mit Benutzerbindung (`needsWebToken`), `TWITCH_WEB_TOKEN` in der .env.

## Phasen
1. **Kern:** master, Config, Plattform Twitch, Command-/Chat-Modul-/Cron-Klassen, Router. (Supibot-Struktur)
2. **Banphrases:** Supibots `Banphrase`-Klasse als Basis (Typen: Pajbot-API, intern, Regex), Ausgabeprüfung
   im Send-Pfad, Command `banphrases`, Tests.
3. **Moderation:** ein Modul mit Regelpipeline (Phrasen, Duplicate, Pyramid, ASCII, Raid, Low-Trust, Neu-Account),
   einheitliche Aktion (delete/timeout/ban), Log, Ausnahmen (Mods/VIPs).
4. **Commands:** nach Priorität portieren (Basis → Moderation → Stats → Rest), je Command ein Test.
5. **Umstieg:** Parallelbetrieb im Testchannel, dann pm2-Wechsel.

## Entschieden
- **Neues Schema** (23.11.2026): neue Schemas `selfbot2_core` und `selfbot2_data`, Redis-DB 10. Das alte
  `selfbot_core`/`selfbot_data` bleibt für den laufenden Bot unangetastet. Vor dem Umstieg übernimmt ein
  einmaliges Migrationsskript (`scripts/migrate-from-v1.ts`) Banphrases, Ban-Log, User, Channels,
  Reminder, Watchtime u. a. Tabellen dürfen dabei bereinigt und neu geschnitten werden.

- **Dashboard** (23.11.2026): `web/` wird nicht mitgenommen, später neu gebaut. Die Moderation schreibt
  ihre Logs so in die DB, dass ein neues Dashboard sie lesen kann.

## Stand 23.11.2026
**Fertig und live getestet (Testchannel `testaccountalexmoderat`):** Kern (IRC, PubSub mit Web-Token, EventSub-WS fuer Follows),
Moderations-Banphrases mit Active/Online/Offline/Titel-Stichworte/Incremental/Silent, `mod-actions-log`, `low-trust`,
`automod-queue`, Spam-Filter, Schutzmodule, Scam-Erkennung, Ban-Commands und Statistik-Commands. Alles haengt an
`sb.modules.moderation` (phrases, actions, lowTrust, raid, networkBot, streamState(), penalty(), claim()).

**Bewusst nicht uebernommen:** Output-Banphrases nach Supibot (nicht gebraucht), Dashboard (spaeter neu), CatQuery-Checks,
`userJoin`-Quelle (Join-Poller) und damit `join-check` und `new-account-followers-guard`.

**Datenuebernahme (23.11.2026):** Quelle ist die Postgres-DB des Live-Bots (`selfbot_next`), nicht die alte MariaDB. Skript
`yarn migrate-live` (Probelauf, `--apply`, `--reset`, `--mode inactive|read|keep`, `--only`). Erster Import ist gelaufen
(365 Channels alle `Inactive`, 18.949 User, 292 Banphrases, 27.416 Ban-Log, 98 Custom Commands, 7 Trigger, Statistik, 4,46 Mio
Watch-Streaks). Beim Umstieg: alten Bot stoppen, dann `yarn migrate-live --apply --reset --mode keep` (holt den neuesten Stand
und uebernimmt die Modes), danach pm2 umstellen. Gehen dabei nur case-only-Duplikate verloren (MariaDB-Collation), ist das erwartet.

**Offen:** (Fake-Live ist seit 23.11.2026 portiert; Umstieg siehe docs/CUTOVER.md), `modleaderboard`, `botcheck`, Rest der Nicht-Moderations-Commands aus dem alten selfbot,
Datenuebernahme (`scripts/migrate-from-v1.ts`), Umstieg.
