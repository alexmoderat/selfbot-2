/** Bekannte Domain (auch als Subdomain, "x.dovie.tv") in einer Liste von Domains */
export const matchDomains = (list: readonly string[], known: ReadonlySet<string>): string | null => {
	for (const domain of list) {
		const parts = domain.split(".");
		for (let i = 0; i < parts.length - 1; i++) {
			const candidate = parts.slice(i).join(".");
			if (known.has(candidate)) {
				return candidate;
			}
		}
	}

	return null;
};
