# Umstieg vom Live-Bot auf den Neubau

Stand 23.11.2026. Der Live-Bot ist `selfbot` in pm2 (`/root/selfbot-next`, `src/main.js`, Postgres `selfbot_next`). Der Neubau ist der
Branch `rewrite` (`/root/selfbot-next-rewrite`, MariaDB `selfbot2_*`, Redis 10) und laeuft zum Testen als Prozess neben ihm.
Beide moderieren **nie gleichzeitig** dieselben Channels: Der Import setzt alle Channels auf `Inactive`.

## Vorabpruefung (jederzeit, schreibt nichts)
```bash
cd /root/selfbot-next-rewrite && yarn preflight
```
Prueft `.env`, `config.json`, freie Ports, MariaDB-Daten, Channel-Modes und beide Twitch-Token samt Scopes. Beim Umstieg muss alles `OK`
sein (Ports belegt = der Test-Bot laeuft noch, vorher stoppen). Probelauf des Imports: `yarn migrate-live` (zaehlt nur).

## Umstieg (Wartungsfenster, etwa 10 Minuten; der alte Bot ist davon etwa 6 Minuten aus)
1. Test-Bot stoppen (`kill -INT <pid>` des Prozesses auf Port 11190) und `yarn preflight` - muss `bereit` sagen.
2. **Alten Bot anhalten:** `pm2 stop selfbot` (nicht loeschen, fuer den Rueckweg).
3. **Frischen Import:** `yarn migrate-live --apply --reset --mode keep`. `--reset` leert nur `selfbot2_*`; `--mode keep` uebernimmt die
   Channel-Modes des Live-Bots (bis hierhin steht alles auf `Inactive`). Dauert wegen 4,5 Mio Watch-Streaks einige Minuten.
4. **Neubau starten:** `pm2 start ecosystem.config.cjs` (Name `selfbot2`), danach `pm2 save`.
5. **Pruefen** (`curl 127.0.0.1:11190/health`): `irc.connected`, `irc.joined` waechst auf die Zahl der Channels (Join-Rate 20 je 10 s, bei 365
   Channels etwa 4 Minuten), `pubsub.rejected` leer, `follows.connected`. Im Testchannel `%ping`, `%help`, ein Custom Command, `%timers`.
6. Nach einer Stunde: `pm2 logs selfbot2`, Ban-Log (`%banstats`), `%whoislive`. Danach `pm2 delete selfbot` und `pm2 save`.

## Rueckweg
`pm2 stop selfbot2` und `pm2 start selfbot`. Was der Neubau seit dem Import geschrieben hat (Bans, Custom Commands, Timer, Stream-Daten),
steht nur in `selfbot2_*` und geht an den alten Bot **nicht** zurueck. Ein Rueckweg nach laengerem Betrieb verliert diese Daten.

## Was beim Umstieg wegfaellt oder anders ist
- **Website, Dashboard, Login und Status-API:** laufen im Neubau auf `WEB_PORT` (11102, wie beim alten Bot) und `WEB_COMPAT_PORT` (3000, fuer den
  24/7-Stream); der alte Bot darf diese Ports nicht mehr belegen. Stand der Funktionen: `docs/PARITY.md`.
- **Senden und Lesen nur ueber IRC**, kein Helix-Senden mehr (kein Bot-Badge ueber die App). Rechte: Der Account braucht Chat-Rechte per IRC
  (`chat:read`, `chat:edit`) und Mod-Rechte fuer Bans, Follows und Mod-Topics.
- **Mod-Topics** (Mod-Aktionen, AutoMod, Low-Trust) brauchen das Web-Token (`TWITCH_WEB_TOKEN`, auth-token-Cookie). Laeuft es ab oder wird
  die Sitzung beendet, meldet der Bot `LISTEN abgelehnt (ERR_BADAUTH)` und die Moderation per PubSub faellt aus. Dann neues Token eintragen.
- **IRC:** 25 Channels je Verbindung, Rate-Limits `default`. Nur ein verifizierter Bot darf `verifiedBot` setzen (`config.json`).
- **Chat-Log-Verlauf** (rund 10 Mio Zeilen) ist nicht uebernommen: `lastline`, `firstline`, `countline`, `randomline` sehen nur Neues.
  Die Meta-Daten (`lastseen`, `firstseen`, `stalk`) sind uebernommen.
- **Channel-Eigenschaften:** `badgeAlerts`, `emoteWaveBan` sind uebernommen; `raidNotify` nicht.
- **Dashboard:** `%badgealerts` ersetzt die Dashboard-Schalter fuer Badge-Meldungen; die Seite selbst entfaellt (s. o.).
- **`ask`/`askcontinue`** brauchen `GEMINI_API_KEY` in der `.env` (ohne Schluessel antwortet der Command mit einem Hinweis).
- **Zustand in Redis (DB 9)** (Badge-Verlauf, Event-Stand, Tweet-Stand, Selbsttest): beim ersten Lauf nach dem Start wird nur der Stand gesetzt,
  es kommen keine Altmeldungen nach.
- **Neue Crons:** `github-watch` (`GITHUB_WATCH_REPOS`, optional `GITHUB_TOKEN`) und `command-selftest` (alle 10 Minuten, Alarm per Discord).

## Commands des Live-Bots, die im Neubau noch fehlen
Keine: alle Commands des Live-Bots sind portiert. Bewusst nicht uebernommen (alexmoderat, 24.11.2026: "brauchen wir eigentlich nicht"):
die Moderations-Module `join-check` und `new-account-followers-guard`.

## Nach dem Umstieg
Repo: `git push origin rewrite` (Remote `alexmoderat/selfbot-2`) und den Branch `rewrite` spaeter nach `main` mergen, sobald der Alt-Bot weg ist.
