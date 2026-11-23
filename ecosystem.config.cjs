// pm2-Start des Neubaus. Laeuft neben dem alten Live-Bot ("selfbot", /root/selfbot-next) und ersetzt ihn erst beim Umstieg
// (docs/CUTOVER.md). Node 24 per nvm, .env und config.json liegen im Projektordner.
module.exports = {
	apps: [{
		name: "selfbot2",
		cwd: "/root/selfbot-next-rewrite",
		script: "./master.ts",
		interpreter: "/root/.nvm/versions/node/v24.22.1/bin/node",
		node_args: "--env-file=.env --enable-experimental-regexp-engine",
		// SIGINT: pm2 stoppt so, dass der Chat-Log noch schreibt (master.ts)
		kill_signal: "SIGINT",
		kill_timeout: 5000,
		autorestart: true,
		max_restarts: 10,
		restart_delay: 10000
	}]
};
