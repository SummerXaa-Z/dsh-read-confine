# dsh-read-confine

[中文](#中文) | English

Read confinement for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) — closes the "reads always pass" gap in the stock sandbox.

The stock providers fence **writes** only: `dsh-fs-sandbox` states plainly that "reads always pass under every mode", and the stock Seatbelt profile (`sandbox-exec`) contains no read rules. Any file the OS user can read, the agent can read — including SSH keys, cloud credentials, and browser state.

This package confines **reads** on both model-facing paths, with a deliberate threat-model choice: the fence covers **$HOME only**. System libraries, toolchains and device files stay readable (agents need them); what gets fenced is user secrets.

| Path | Stock behavior | With dsh-read-confine |
|---|---|---|
| `read`/`listDir` tools (in-process fs) | reads always pass | `FS_SANDBOX_DENIED` outside the allowlist |
| `bash` subprocesses | Seatbelt write rules only | Seatbelt denies `file-read*` under $HOME outside the allowlist |

Under `danger-full-access` everything passes, matching stock semantics. Fail closed: non-macOS hosts throw at load.

## Allowlist (defaults)

Inside `$HOME`, reads remain allowed under: the workspace root, `~/.dsh` (harness state), `~/.agents` (shared skills), `~/.local`, `~/.npm`, `~/.pnpm-store`, `~/.cache`, `~/Workspaces` (working repos), and the Node.js install directory.

**Symlinks are checked by their real target.** The fence canonicalizes before deciding, so a symlink inside an allowed directory pointing at a denied one is correctly refused — and conversely, symlinked-in content (e.g. skill directories linked from `~/.agents/skills` into a repo under `~/Workspaces`) only passes when the *target* is allowlisted. This is why `~/Workspaces` is a default: multi-tool skill libraries are typically symlink farms.

Extend via plugin config `homeAllowlist` — entries are absolute, or relative to `$HOME`:

```yaml
- insert:
    - id: fs-read-confine
      name: dsh-read-confine/fs
      config:
        homeAllowlist: [".dsh", ".agents", "Workspaces", "/opt/shared"]
```

(The same config key works for the `dsh-read-confine` sandbox entry.)

## Caveats

- Project-root detection probes `.git` up the directory tree; probes outside the fence read as "absent", so a repo root above a non-allowlisted parent won't be found. Roots inside the workspace behave normally.
- `lstat` is deliberately unfenced: the base class uses it to realpath ancestors during `resolve`, and fencing it would break the fence itself.

## Install

```sh
dsh plugin --profile headless add dsh-read-confine
```

Patch layer (`~/.dsh/cordis.patch.yml` or `--patch <file>`):

```yaml
- id: sandbox
  disabled: true
- id: fs-sandbox
  disabled: true
- insert:
    - id: sandbox-read-confine
      name: dsh-read-confine
    - id: fs-read-confine
      name: dsh-read-confine/fs
```

## Verified behavior (dsh 0.1.0-rc.6, macOS)

- `read` tool on a decoy secret outside the workspace → `[sandbox: file access denied under workspace-write mode]`
- `bash cat` on the same file → `Operation not permitted` (kernel-level Seatbelt denial)
- Regression: workspace file write + `python3` execution unaffected.

## Companion

[dsh-credentials-keychain](https://github.com/SummerXaa-Z/dsh-credentials-keychain) — moves the harness's own credential store into the macOS keychain. The two plugins compose: one protects dsh's secrets, this one protects yours.

## License

MIT

---

## 中文

DeepSeek Harness（dsh）的读取隔离插件——补上自带沙箱"读取始终放行"的缺口。

自带 provider 只围栏**写入**：`dsh-fs-sandbox` 明说"所有模式都允许读取"，自带 Seatbelt profile 也没有任何读规则。OS 用户能读的文件 agent 都能读——包括 SSH 私钥、云凭据和浏览器状态。

本包在两条面向模型的路径上同时加读取围栏。威胁模型的刻意取舍：**只围栏 $HOME**——系统库、工具链、设备文件保持可读（agent 需要它们），真正要防的是用户机密。

| 路径 | 自带行为 | 装本插件后 |
|---|---|---|
| `read`/`listDir` 工具（进程内 fs） | 读取始终放行 | 白名单外报 `FS_SANDBOX_DENIED` |
| `bash` 子进程 | Seatbelt 只挡写 | 内核级拒绝 $HOME 白名单外读取 |

`danger-full-access` 模式全部放行，与自带语义一致。非 macOS 加载即抛错（fail closed）。

### 安装

```sh
dsh plugin --profile headless add dsh-read-confine
```

补丁层配置见上方英文版 YAML。

### 默认白名单

$HOME 内保持可读：workspace 根、`~/.dsh`（harness 状态）、`~/.agents`（共享 skills）、`~/.local`、`~/.npm`、`~/.pnpm-store`、`~/.cache`、`~/Workspaces`（工作仓库），以及 Node.js 安装目录。

**软链按真实目标判定。** 围栏先 canonicalize 再决策：白名单目录里的软链指向被拒目录会被正确拒绝；反过来，软链进来的内容（如 `~/.agents/skills` 里链到 `~/Workspaces` 下仓库的 skill）只有目标在白名单内才放行——这正是 `~/Workspaces` 进默认白名单的原因（多端同步的 skill 库本质是软链农场）。

自定义用插件配置 `homeAllowlist`（绝对路径，或相对 $HOME），示例见英文版。

### 注意

- 项目根探测沿目录树向上找 `.git`；围栏外的探测会读成"不存在"，位于未放行父目录之上的仓库根会找不到。workspace 内的仓库行为正常。
- `lstat` 刻意不围栏：基类靠它 realpath 祖先路径，围栏它等于拆围栏本身。

### 已验证行为（dsh 0.1.0-rc.6，macOS）

- `read` 工具读工作区外诱饵文件 → `[sandbox: file access denied under workspace-write mode]`
- `bash cat` 同一文件 → `Operation not permitted`（Seatbelt 内核级拒绝）
- 回归：工作区内写文件 + python3 执行正常；项目级 skill 发现与触发正常（含软链 skill 库）；`danger-full-access` 直通正常。

### 许可

MIT
