/**
 * Read-fencing filesystem provider for DeepSeek Harness.
 *
 * Extends the stock SandboxedFileSystem (which fences writes only — "读取始终
 * 直接通过") with a home-directory read fence: under read-only /
 * workspace-write, reads whose canonical target sits inside $HOME but outside
 * the allowlist (workspace, harness state, shared skills, toolchains) are
 * denied with the same structured FS_SANDBOX_DENIED the tool layer already
 * maps to the model-facing `[sandbox: …]` marker.
 *
 * Reads outside $HOME pass: the fence targets user secrets, not system
 * libraries. danger-full-access passes everything, matching stock behavior.
 *
 * Known limitation: `lstat` is deliberately NOT fenced — the base class uses
 * it to realpath ancestors during `resolve`, and fencing it would break the
 * fence itself. It reveals names/metadata of a caller-named path only.
 */
import { homedir } from "node:os";
import { sep } from "node:path";
import { SandboxedFileSystem } from "@deepseek-ai/dsh-fs-sandbox";
import { FsError } from "@deepseek-ai/dsh-fs";
import { canonicalPath } from "@deepseek-ai/dsh-sandbox";
import { normalizeHomeRoots } from "./util.js";

function isUnder(pathKey, root) {
	return pathKey === root || pathKey.startsWith(root.endsWith(sep) ? root : root + sep);
}

export default class ReadConfinedFileSystem extends SandboxedFileSystem {
	constructor(ctx, config) {
		super(ctx, config);
		this.home = canonicalPath(homedir());
		this.homeAllowlist = normalizeHomeRoots((config ?? {}).homeAllowlist);
	}

	/**
	 * Deny reads inside $HOME outside the allowlist; everything else passes.
	 * Uses the same resolve-now-check-now discipline as checkedTarget: the
	 * canonical ancestor is resolved at check time so a swapped symlink cannot
	 * smuggle an out-of-fence identity through a lexical path.
	 */
	async checkedReadTarget(target) {
		try {
			const policy = this.ctx.sandboxPolicy.resolve();
			if (policy.mode === "danger-full-access") return target;
			const fresh = await this.resolve(target.displayPath);
			const key = fresh.targetKey;
			let decision = "pass-outside-home";
			if (isUnder(key, this.home)) {
				decision = "pass-workspace";
				if (!isUnder(key, canonicalPath(policy.workspaceRoot))) {
					decision = "pass-allowlist";
					let hit = false;
					for (const root of this.homeAllowlist) if (isUnder(key, root)) { hit = true; break; }
					if (!hit) decision = "DENY";
				}
			}
			if (process.env.READ_CONFINE_TRACE) {
				const { appendFileSync } = await import("node:fs");
				appendFileSync(process.env.READ_CONFINE_TRACE, `${decision}\t${target.displayPath}\tkey=${key}\tws=${policy.workspaceRoot}\n`);
			}
			if (decision === "DENY") throw new FsError(`cannot read "${target.displayPath}": file access denied under ${policy.mode} mode (read confinement)`, "FS_SANDBOX_DENIED");
			return target;
		} catch (error) {
			if (process.env.READ_CONFINE_TRACE) {
				const { appendFileSync } = await import("node:fs");
				appendFileSync(process.env.READ_CONFINE_TRACE, `THROW\t${target.displayPath}\t${String(error && error.stack || error).split("\n").slice(0,3).join(" | ")}\n`);
			}
			throw error;
		}
	}

	async readText(target, signal) {
		return super.readText(await this.checkedReadTarget(target), signal);
	}

	async streamText(target, signal) {
		return super.streamText(await this.checkedReadTarget(target), signal);
	}

	async readBytes(target, signal, maxBytes) {
		return super.readBytes(await this.checkedReadTarget(target), signal, maxBytes);
	}

	async listDir(target, signal) {
		return super.listDir(await this.checkedReadTarget(target), signal);
	}

	async stat(target, signal) {
		return super.stat(await this.checkedReadTarget(target), signal);
	}
}
