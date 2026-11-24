import { defineCron } from "../../classes/cron.ts";
import { Command, type Context } from "../../classes/command.ts";
import { Channel } from "../../classes/channel.ts";
import { User } from "../../classes/user.ts";
import { sendAlert } from "../../singletons/moderation.ts";
import { PROBES, evaluate, judge, type ProbeState } from "../../utils/selftest.ts";

/**
 * Selbsttest: fuehrt alle 10 Minuten lesende Commands intern aus (kein Chat, keine Nebenwirkungen) und meldet per
 * Discord, sobald einer 2x in Folge ausfaellt, sowie die Entwarnung. Nur Commands ohne Schreibzugriff.
 */
const TIMEOUT = 20_000;
const states = new Map<string, ProbeState>();

const runProbe = async (probe: (typeof PROBES)[number]) => {
	const command = Command.get(probe.command);
	if (!command) {
		return "Command nicht geladen";
	}

	const user = await User.get("alexmoderat");
	const channel = Channel.get("alexmoderat");
	if (!user || !channel) {
		return "Testuser oder -channel nicht gefunden";
	}

	const replies: string[] = [];
	const context = {
		displayName: "selftest",
		user,
		channel,
		platform: channel.Platform,
		usedPrefix: "!",
		invocation: probe.command,
		params: {},
		sendIntermediateMessage: async (text: string) => {
			replies.push(text);
		}
	};

	let timer: NodeJS.Timeout | undefined;
	try {
		const result = await Promise.race([
			command.execute(context as unknown as Context, ...probe.args),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("Timeout")), TIMEOUT);
			})
		]);
		return judge(result, replies);
	}
	catch (e) {
		return `Exception: ${(e as Error)?.message ?? e}`;
	}
	finally {
		clearTimeout(timer);
	}
};

export default defineCron({
	name: "command-selftest",
	expression: "0 */10 * * * *",
	description: "Runs read-only commands internally and reports broken ones via Discord.",
	code: async function commandSelftest () {
		const now = Date.now();
		const alerts: string[] = [];
		const recovered: string[] = [];
		const failed: string[] = [];
		for (const probe of PROBES) {
			const why = await runProbe(probe);
			if (why) {
				failed.push(`${probe.command}: ${why}`);
			}

			const state = states.get(probe.command) ?? { failures: 0, alerting: false, lastAlertAt: 0 };
			states.set(probe.command, state);
			const action = evaluate(state, !why, now);
			if (action === "recover") {
				recovered.push(probe.command);
			}
			else if (action) {
				alerts.push(`${probe.command}: ${why}${(action === "repeat") ? " (weiterhin kaputt)" : ""}`);
			}
		}

		console.log(`[command-selftest] ${PROBES.length - failed.length}/${PROBES.length} ok`);
		if (failed.length > 0) {
			console.warn(`[command-selftest] ${failed.length}/${PROBES.length} fehlgeschlagen: ${failed.join(" | ")}`);
		}
		if (alerts.length > 0) {
			await sendAlert(`🔴 **Command-Selbsttest**: ${alerts.length} Command(s) kaputt\n${alerts.map(i => `• ${i}`).join("\n")}`);
		}
		if (recovered.length > 0) {
			await sendAlert(`✅ **Command-Selbsttest**: wieder ok: ${recovered.join(", ")}`);
		}
	}
});
