/**
 * Shared helpers: home-root allowlist normalization.
 */
import { homedir } from "node:os";
import { canonicalPath } from "@deepseek-ai/dsh-sandbox";

export const DEFAULT_HOME_ALLOWLIST = [
	".dsh",           // harness home: sessions, settings
	".agents",        // shared skills (dsh scans ~/.agents/skills)
	".local",         // node / pnpm shims
	".npm", ".pnpm-store", ".cache", // package manager caches
	"Workspaces",     // working repos — code is not the secret; symlinked skills resolve here
];

/**
 * Normalize allowlist entries to canonical absolute paths. Entries starting
 * with "/" are taken as absolute; anything else is resolved against $HOME.
 * Canonicalization (realpath) matches what the kernel and the fs fence
 * actually evaluate, so a symlinked entry cannot silently fall out of the
 * fence. Missing paths canonicalize to themselves (match nothing) — the
 * conservative outcome.
 */
export function normalizeHomeRoots(entries) {
	if (entries !== void 0 && (!Array.isArray(entries) || entries.some((entry) => typeof entry !== "string" || entry.length === 0))) {
		throw new Error("dsh-read-confine: config.homeAllowlist must be an array of non-empty strings");
	}
	const home = homedir();
	return (entries ?? DEFAULT_HOME_ALLOWLIST).map((entry) =>
		canonicalPath(entry.startsWith("/") ? entry : `${home}/${entry}`));
}
