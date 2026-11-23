// Parst "name:wert"-Parameter aus den Command-Argumenten, wie Supibots Command.parseParametersFromArguments.
// Unterstuetzt Anfuehrungszeichen fuer Werte mit Leerzeichen: name:"zwei Woerter".
// Alles nach "--" wird nicht mehr als Parameter gelesen.

export type ParameterType = "string" | "number" | "boolean" | "regex";
export type ParameterDefinition = {
	readonly name: string;
	readonly type: ParameterType;
};
export type ParameterValueMap = {
	string: string;
	number: number;
	boolean: boolean;
	regex: RegExp;
};
export type ParamFromDefinition<T extends readonly ParameterDefinition[]> = {
	[P in T[number] as P["name"]]: ParameterValueMap[P["type"]] | undefined;
};

export const IGNORE_PARAMETERS_DELIMITER = "--";

type ParseSuccess = {
	success: true;
	args: string[];
	parameters: Record<string, string | number | boolean | RegExp>;
};
type ParseFailure = { success: false; reply: string; };

const LINEAR_REGEX_FLAG = "--enable-experimental-regexp-engine";

/**
 * Wie supi-core Utils.parseRegExp ("/body/flags" oder nackter Body) plus Supibots Schutz aus
 * Command.parseParameter: mit dem V8-Flag laufen Nutzer-Regexes in der linearen Engine
 * ("l"), damit boese Muster den Bot nicht lahmlegen. "i" ist dort nicht erlaubt und wird
 * durch [aA]-Gruppen ersetzt.
 */
export const parseRegex = (value: string, linear: boolean = process.execArgv.includes(LINEAR_REGEX_FLAG)): RegExp | null => {
	const string = value.replaceAll(/^\/|\/$/g, "");
	const lastSlashIndex = string.match(/(?<!\\)(\/)(?!.*\/)/)?.index ?? -1;
	const body = (lastSlashIndex !== -1) ? string.slice(0, lastSlashIndex) : string;
	let flags = (lastSlashIndex !== -1) ? string.slice(lastSlashIndex + 1) : "";

	try {
		let source = new RegExp(body, flags).source;
		if (!linear) {
			return new RegExp(source, flags);
		}

		if (flags.includes("i")) {
			source = source.replaceAll(/(?<!\\)([a-z])/ig, (_total: string, match: string) => `[${match.toLowerCase()}${match.toUpperCase()}]`);
			flags = flags.replace("i", "");
		}

		return new RegExp(source, `${flags}l`);
	}
	catch {
		return null;
	}
};

const parseValue = (type: ParameterType, value: string): string | number | boolean | RegExp | null => {
	if (type === "string") {
		return value;
	}
	else if (type === "regex") {
		return parseRegex(value);
	}
	else if (type === "number") {
		const number = Number(value);
		return (value !== "" && Number.isFinite(number)) ? number : null;
	}
	else {
		if (value === "true") {
			return true;
		}
		else if (value === "false") {
			return false;
		}

		return null;
	}
};

export const parseParametersFromArguments = (
	definitions: readonly ParameterDefinition[],
	argsInput: readonly string[]
): ParseSuccess | ParseFailure => {
	const names = new Map(definitions.map(i => [i.name, i]));
	const parameters: Record<string, string | number | boolean | RegExp> = {};
	const args: string[] = [];

	let ignoring = false;
	for (let i = 0; i < argsInput.length; i++) {
		const token = argsInput[i];
		if (ignoring) {
			args.push(token);
			continue;
		}
		else if (token === IGNORE_PARAMETERS_DELIMITER) {
			ignoring = true;
			continue;
		}

		const colonIndex = token.indexOf(":");
		const name = (colonIndex > 0) ? token.slice(0, colonIndex) : null;
		const definition = (name) ? names.get(name) : undefined;
		if (!name || !definition) {
			args.push(token);
			continue;
		}

		let rawValue = token.slice(colonIndex + 1);
		if (rawValue.startsWith("\"")) {
			// Wert in Anfuehrungszeichen, ggf. ueber mehrere Tokens
			const parts = [rawValue.slice(1)];
			let closed = rawValue.length > 1 && rawValue.endsWith("\"");
			if (closed) {
				parts[0] = parts[0].slice(0, -1);
			}

			while (!closed && i + 1 < argsInput.length) {
				i++;
				const next = argsInput[i];
				if (next.endsWith("\"")) {
					parts.push(next.slice(0, -1));
					closed = true;
				}
				else {
					parts.push(next);
				}
			}

			if (!closed) {
				return { success: false, reply: `Unclosed quote in parameter "${name}"!` };
			}

			rawValue = parts.join(" ");
		}

		const value = parseValue(definition.type, rawValue);
		if (value === null) {
			return {
				success: false,
				reply: `Could not parse parameter "${name}" as ${definition.type}!`
			};
		}

		parameters[name] = value;
	}

	return { success: true, args, parameters };
};
