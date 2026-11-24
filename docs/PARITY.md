# Abgleich Live-Bot (`/root/selfbot-next`) <-> Neubau

Stand 24.11.2026. Der Live-Bot hat seit dem Stand des TS-Repos (7.11.) rund 200 weitere Commits bekommen. Diese Liste
fasst zusammen, was davon im Neubau schon gleich ist, was noch fehlt und was bewusst anders bleibt.

## Gleich (geprueft oder 1:1 uebernommen, mit Tests)
- Website: alle neun Seiten des Live-Bots, Login/Auth-Links, Dashboard-Routen (Custom Commands inkl. Umbenennen/Aenderungsdatum,
  Notify mit Text/Anzahl, Titel-/Tweet-/Raid-Alarme, Spam-Domains, Reminder inkl. History), GitHub-Webhook.
- Utility-Daten (Reminder, Command-Zaehler, bekannte Bots, Sichtungen, laengster Sub, Sub-Zaehler) aus Postgres `utility_next`
  (`utils/utility-db.ts`), Netzwerk-Bot-Detektor nutzt die geteilte Sichtungstabelle.
- Raid Notify (Eintraege, Test in echter Zeit, Ergebnis-Weitergabe), Titel-/Live-Alarme mit Text und Anzahl (x1-x5), Live-Dauer im Titel,
  `@` beim Offline-Text, Titel-/Tweet-Alarme im eigenen Channel der Person.
- Moderation: Phrase-Ban-Gate (nur seltsame/junge Konten, Viewbot-Phrasen und generierte Bot-Namen immer), versteckte Links und
  gelernte Spam-Domains, Channel-Suspension (Bann des Bots -> inaktiv, Unban -> zurueck, Unmod -> Write), Mod-Status per `mod`-Tag
  und Helix-Abgleich (`auto-join`).
- Commands: `csi2`/`sic2`/`sci2`, `ninou2` bekommt den ausloesenden Befehl in Klammern, Reminder-Limit 30 fuer `ninou2`,
  Watch-Streak-Repost auch in `#im_row1` (ohne Doppelmeldungen), lange Custom-Command-Antworten auf mehrere Nachrichten,
  Ban-Watch alle 5 s, `crossban`/`crossbanoptin`/`massban` entfernt (im Live-Bot bewusst entfernt, "Crossban kommt in einen eigenen Bot").
- Custom-Command-Variablen: alle 78 vom Live-Bot genutzten Variablen sind registriert.

- Daten: Chat-Log-Verlauf importiert (9,97 Mio Zeilen, `scripts/import-chat-lines.ts`), dazu Twitch-Tokens der Nutzer, Command-Aufrufe,
  Dashboard-Sitzungen und weitere kleine Tabellen (Zeilenzahlen von Live-Datenbank und Neubau verglichen, 24.11.2026).
- Kopie des Altstands (UI/Routen, pg_dump, MariaDB-Dumps): `/root/backups/selfbot-live-2026-11-24`.

## Offen (im Live-Bot vorhanden, im Neubau nicht)
- **Joiner:** zufaellige kleine Live-Channels per EventSub mitlesen, dazu die getrennte Anzeige in `ping` ("Joiner-Channels").
  Braucht EventSub-Webhook/WebSocket fuer fremde Channels; im Neubau ist nur IRC + PubSub + WS fuer Follows vorgesehen.
- **7TV-Editoren** (`rename`/`yoink`, Dashboard-Seite "Editors", `config.dont.*`): nutzt DontAddThisBots 7TV-Dienste, die der Neubau nicht hat.
- **`ml`/`modcount`:** Editor- und Lead-Mod-Kanaele des Bot-Kontos per Twitch-GQL, ttv.tools-Fallback fuer die Rollen.
- **`command.botPerms`** (Bot braucht Mod-/VIP-Rechte im Channel fuer bestimmte Commands).
- ~~Chat-Log-Verlauf~~ am 24.11.2026 importiert (9,97 Mio Zeilen, `scripts/import-chat-lines.ts`).

## Nicht geprueft
`ask` (Modell, Cooldown 10 s, Zusammenfassung), `trigger-commands` (Echo-Schutz), `whoislive` nativ (TOTAL Viewers; die Custom
Commands `!wil`/`!wilb`/`!wilbv` des Live-Bots sind importiert), Dashboard-Seiten im eingeloggten Zustand.

## Bewusst anders
- `autostatus` (Cron und Command) entfernt (24.11.2026): Die Statuszeile postet jetzt ein Timer mit den Variablen `{bot_uptime}`, `{bot_memory}`, `{bot_joined}`, `{bot_live}`, `{live_viewers}`, `{bot_irc}`, `{bot_ps}`.
- `join-check` und `new-account-followers-guard` (alexmoderat, 24.11.2026: "brauchen wir eigentlich nicht").
- Eigene Befehle des Neubaus, die der Live-Bot als Custom Command hat (`botwebsite`, `stalk`, `user`, `whoislive`, `lastclips` ...).
- IRC-Join: 550 ms Abstand bei `default`-Limits (nicht verifiziertes Konto), `msg_rejected_mandatory` wird nur geloggt.
