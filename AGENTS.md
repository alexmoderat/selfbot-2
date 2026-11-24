# Repository Guidelines

## Ziel
`selfbot` ist der neue Twitch-Bot für den Account **alexmoderat** und soll sb-v2
(`/root/twitch-bot`) komplett ablösen. Stil und Code-Struktur folgen
[Supibot](https://github.com/Supinic/supibot) (lokal als Referenz unter `/root/supibot`),
die Features kommen aus sb-v2. Bauplan und Feature-Inventar: `docs/PLAN.md`.

## Supibot zuerst
Gibt es einen Command oder ein Feature auch bei Supibot, wird **Supibots Verhalten** übernommen
(Antworten, Datenmodell, Tabellen), angepasst an das, was hier fehlt. Aus sb-v2 kommt nur, was
Supibot nicht hat (alexmoderat, 23.10.2026: "ich will eigentlich nicht alles von meinem alten 1zu1
übernehmen"). Ausnahmen nach Rückfrage: `ping` (sb-v2-Format), `when` (Command-Alter aus sb-v2).
Router-Komfort aus sb-v2 bleibt im Kern: Zweit-Prefix `!` für `no-prefix`, Usage-Antwort,
`confirm` mit "yes", `cooldown-notice`, kein Cooldown für Broadcaster.

## Struktur
- `master.ts` — Einstieg: Config, `core` (supi-core: Query, Cache, Got, Utils), Plattformen,
  Commands, Chat-Module, Crons. Globale Objekte `sb` und `core` wie bei Supibot.
- `commands/<name>/index.ts` — ein Ordner pro Command, `export default declare({ Name, Aliases,
  Cooldown, Description, Flags, Params, Whitelist_Response, Code, Dynamic_Description })`.
  Jeder neue Command muss in `commands/index.ts` (alphabetisch) eingetragen werden.
- `chat-modules/<name>/index.ts` — `defineChatModule({ name, description, scope, handlers })`,
  eingetragen in `chat-modules/index.ts`. `scope: "channel"` braucht einen Eintrag in
  `selfbot_core.Channel_Chat_Module`, sonst läuft das Modul dort nicht.
- `crons/<name>/index.ts` — `defineCron({ name, expression, description, code })`, eingetragen in
  `crons/index.ts`.
- `classes/` — Command, Context, ChatModuleManager, Cron, Channel, User, Datenschalter
  (`custom-data-properties.ts`: jede neue Channel-/User-Eigenschaft dort mit Typ deklarieren).
- `platforms/` — `twitch.ts` (IRC lesen/senden, PubSub, Follows per EventSub-WebSocket, kein Webhook), `twitch-utils.ts`
  (Tokens, Event-Typen, Helix-Abfragen), `net.ts` (Debug-Konsole), `template.ts` (gemeinsamer Ablauf).
- `gots/` — HTTP-Clients über supi-core GotRegistry (`Global`, `Helix` = User-Token,
  `HelixApp` = App-Token).
- `init/` — Schema-Definitionen und `init/script.ts` (`yarn init-database`).
- `utils/` — reine Helfer ohne Netzwerk/DB. `tests/` — `node:test`.

## Befehle
- `yarn install`, `yarn typecheck`, `yarn test`, `yarn check` (beides).
- Läuft unter pm2 als `selfbot` (`ecosystem.config.cjs`, Node 24 via nvm):
  `pm2 restart selfbot`, Logs `pm2 logs selfbot`.
- Debug-Konsole: TCP auf `127.0.0.1:11101`, bekannten Usernamen eingeben, dann Commands mit Prefix.

## Konventionen
- TypeScript (ESM, direkt von Node 24 ausgeführt, kein Build), Tabs wie Supibot.
- Chat-Antworten Englisch im Supibot-Stil, Kommentare und Logs Deutsch.
- Datenbank: eigene Schemas `selfbot_core` (Kern) und `selfbot_data` (Features) auf der lokalen
  MariaDB, Tabellen PascalCase, InnoDB, utf8mb4. Redis-DB 9.
- Alle Server (API, Konsole) binden an `127.0.0.1`; von außen nur über nginx.
- Eigene Twitch-App (Client ID), nicht die von sb-v2 oder Supibot.
- Commits auf Deutsch wie in sb-v2 (`feat: …`, `fix: …`), Tests im selben Commit.

## Sicherheit
- `.env` und `config.json` sind git-ignoriert und enthalten echte Zugangsdaten.
- Der Bot läuft als alexmoderat selbst: eigene Nachrichten werden nicht pauschal ignoriert, nur
  die vom Bot gesendeten (über die zurückgegebene Message-ID).
- Refresh-Token: neue Werte in `.env` gewinnen automatisch gegen den in Redis gespeicherten Stand.

## Vergleich mit dem Altstand
Vor Umbauten und Umstiegen eine Kopie von alter Oberflaeche und alten Daten sichern (Stand 24.11.2026: `/root/backups/selfbot-live-2026-11-24`:
UI und Routen als tar, `pg_dump`, MariaDB-Dumps) und danach jede Seite und jeden Abschnitt einzeln gegen den Neubau halten (Routen,
Antwortfelder, Zahlen, Datenquellen), nicht nur Namen. Ergebnis in `docs/PARITY.md` (ninou2, 24.11.2026).
