/**
 * Read-confining Seatbelt sandbox provider for DeepSeek Harness (macOS).
 *
 * The stock dsh-sandbox-local seatbelt profile confines WRITES only; reads
 * pass under every mode by design. This provider adds a home-directory read
 * fence on top: under read-only / workspace-write, confined subprocesses can
 * read anything EXCEPT the user's home directory, minus an explicit allowlist
 * (the workspace, harness state, shared agent skills, the node install).
 *
 * danger-full-access passes through unfenced, matching the stock provider.
 * macOS only; the class throws at load on other platforms (fail closed).
 */
import { homedir } from "node:os";
import { dirname } from "node:path";
import { SandboxProvider, canonicalPath, writableRoots } from "@deepseek-ai/dsh-sandbox";
import { normalizeHomeRoots } from "./util.js";

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
/** Seatbelt denial dialect, mirroring dsh-sandbox-local's seatbelt entry. */
const DENIAL_SIGNATURES = ["operation not permitted"];
const RUNNER_FAILURE_RULES = [{ fatalSignatures: ["sandbox-exec: "] }];

function sbplString(value) {
	return JSON.stringify(value);
}

function subpaths(roots) {
	return roots.map((root) => `(subpath ${sbplString(root)})`).join(" ");
}

export default class SeatbeltReadConfineSandbox extends SandboxProvider {
	constructor(ctx, config) {
		if (process.platform !== "darwin") {
			throw new Error("dsh-read-confine: seatbelt provider supports macOS only");
		}
		super(ctx);
		const cfg = config ?? {};
		/** Canonical readable roots inside $HOME (toolchains, agent state…). */
		this.homeAllowlist = normalizeHomeRoots(cfg.homeAllowlist);
	}

	readableRoots(policy) {
		return [
			canonicalPath(policy.workspaceRoot),
			...this.homeAllowlist,
			dirname(process.execPath),
		];
	}

	profile(policy) {
		if (policy.mode === "danger-full-access") return "(version 1) (allow default)";
		const forms = [
			"(version 1)",
			"(allow default)",
			// Read fence: deny $HOME, re-allow the allowlist (later rule wins).
			// homedir() (not $HOME env) — matches the fs fence's home, and falls
			// back to the passwd entry when HOME is unset instead of going silent.
			`(deny file-read* (subpath ${sbplString(canonicalPath(homedir()))}))`,
			`(allow file-read* ${subpaths(this.readableRoots(policy))})`,
			// Write fence: identical to the stock seatbelt profile.
			"(deny file-write*)",
			`(allow file-write* (literal ${sbplString("/dev/null")}))`,
		];
		const roots = writableRoots(policy);
		if (roots.length > 0) forms.push(`(allow file-write* ${subpaths(roots)})`);
		return forms.join(" ");
	}

	confine(argv, policy) {
		return {
			argv: [SANDBOX_EXEC, "-p", this.profile(policy), "--", ...argv],
			enforcement: "full",
			denialSignatures: DENIAL_SIGNATURES,
			runnerFailureRules: RUNNER_FAILURE_RULES,
		};
	}
}
