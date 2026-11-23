import { createServer, type Server, type Socket } from "node:net";

import type { NetPlatformConfig } from "../config.ts";
import { Platform } from "./template.ts";
import type { Channel } from "../classes/channel.ts";
import { User } from "../classes/user.ts";

// Lokale Debug-Konsole wie Supibots platforms/net.ts: per Socket verbinden, User waehlen,
// Commands wie im Chat tippen. Lauscht NUR auf 127.0.0.1 (beim Supibot war das 0.0.0.0 und
// damit ohne Firewall oeffentlich - siehe Notiz vom 23.10.2026).
export class NetPlatform extends Platform<NetPlatformConfig> {
	#server: Server | null = null;
	readonly #sockets = new Map<number, Socket>();

	constructor (config: NetPlatformConfig) {
		super(config);
	}

	get debug () {
		return true;
	}

	async connect () {
		this.#server = createServer(socket => this.#handleSocket(socket));
		await new Promise<void>((resolve, reject) => {
			this.#server?.once("error", reject);
			this.#server?.listen(this.config.port, "127.0.0.1", () => resolve());
		});

		console.log(`[net] Debug-Konsole lauscht auf 127.0.0.1:${this.config.port}`);
	}

	#handleSocket (socket: Socket) {
		let user: User | null = null;
		const write = (text: string) => socket.write(`< ${text}\n> `);

		write("Connected. Select an existing username");
		socket.setEncoding("utf8");

		let buffer = "";
		socket.on("data", (chunk: string) => {
			buffer += chunk;
			let index: number;
			while ((index = buffer.indexOf("\n")) !== -1) {
				const line = buffer.slice(0, index).trim();
				buffer = buffer.slice(index + 1);
				void handleLine(line);
			}
		});

		const handleLine = async (line: string) => {
			if (!line) {
				return;
			}
			else if (line === "exit" || line === "quit") {
				socket.end();
				return;
			}

			if (!user) {
				user = await User.get(line);
				if (!user) {
					write("Unknown username provided, try again");
					return;
				}

				this.#sockets.set(user.ID, socket);
				write("Initialized, waiting for commands. Use 'exit' or 'quit' to terminate the session");
				return;
			}

			const handled = await this.handleCommand({
				user,
				channel: null,
				message: line,
				platformSpecificData: null
			});

			if (!handled) {
				write("(no command)");
			}
		};

		socket.on("close", () => {
			if (user) {
				this.#sockets.delete(user.ID);
			}
		});
		socket.on("error", () => socket.destroy());
	}

	send (message: string, channel: Channel) {
		console.log(`[net] ${channel.Name}: ${message}`);
		return Promise.resolve();
	}

	pm (message: string, user: User) {
		this.#sockets.get(user.ID)?.write(`< ${message}\n> `);
		return Promise.resolve();
	}

	isUserChannelOwner () {
		return false;
	}

	destroy () {
		for (const socket of this.#sockets.values()) {
			socket.destroy();
		}

		this.#server?.close();
	}
}
