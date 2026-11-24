// Kleine Antwortseiten fuer die OAuth-Ablaeufe (Stil wie sb-v2s Inline-HTML)
const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;");

export const page = (title: string, body = "") => (
	`<html><body style="font-family:Arial;text-align:center;margin-top:100px;background:#0e0e10;color:white;"><h2>${escapeHtml(title)}</h2>${body}</body></html>`
);
export const text = (value: string) => `<p>${escapeHtml(value)}</p>`;
export const link = (href: string, label: string) => (
	`<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:20px;padding:12px 24px;background:#9147ff;color:white;text-decoration:none;border-radius:6px;">${escapeHtml(label)}</a>`
);
export { escapeHtml };
