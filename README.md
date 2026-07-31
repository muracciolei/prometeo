# 🔥 PROMETEO

### [prometeo.muracciolei.workers.dev](https://prometeo.muracciolei.workers.dev/) · [Download for Windows](https://github.com/muracciolei/prometeo/releases/latest)

**PROMETEO** (internal technical name: PROMETHEUS) is your personal Claude
Code: a desktop app (Electron) with a coding agent powered by a chain of AI
models with **automatic fallback** — if a model doesn't answer, it retries with
the second API key and then moves on to the next model. By default it uses the
free **NVIDIA NIM** models; on top of that it can connect to a local
**OmniRoute** to reach 290+ providers from a single endpoint (see below). Files
and technical names (`prometheus.config.json`, `PROMETHEUS.md`,
`PROMETHEUS-MEMORY.md`, `PROMETHEUS_HOME`) are unchanged.

## ⭳ Download

### **[Download PROMETEO for Windows →](https://github.com/muracciolei/prometeo/releases/latest)**

There's also a landing page in six languages:
**[prometeo.muracciolei.workers.dev](https://prometeo.muracciolei.workers.dev/)**

Grab `PROMETEO-Setup-2.1.0.exe` from the latest release, double-click it, done.
It installs for the current user, adds desktop and Start-menu shortcuts, and
uninstalls from Windows settings like any other app. Windows 10/11, 64-bit.

On first launch Windows may show "Windows protected your PC" because the
publisher isn't verified — click **More info → Run anyway**. Then the app asks
for an NVIDIA API key, free at [build.nvidia.com](https://build.nvidia.com/).

## Running from source

`npm start` (Electron from source) or `npm run server` + browser at
http://localhost:4859. To rebuild the exe after a change: `npm run build`, then
copy `nvapi`, `nvapi2` and `prometheus.config.json` next to the exe.
`npm test` runs the automated test suite.

## 📦 Installer (to share the app)

`npm run installer` builds **`dist\installer\PROMETEO-Setup-2.1.0.exe`**: a
double-click installer (with icon) you can hand to anyone. It installs per-user
in `%LOCALAPPDATA%\Programs\PROMETHEUS`, creates desktop and Start-menu
shortcuts, and uninstalls from Windows settings like any other app.

**The installer contains NO API keys** (neither `nvapi`/`nvapi2` nor
`prometheus.config.json`): it's built to be shared. On first launch the app
shows a "🔑 No API key" banner — whoever receives it clicks the banner (or ⚙)
and enters their own NVIDIA key, free at build.nvidia.com.

## 🔥 AI endpoint: OmniRoute, Ollama and llama.cpp

In Settings (⚙) the **AI endpoint** section points the app at any
OpenAI-compatible endpoint. Four presets:

- **NVIDIA NIM (default)** — `https://integrate.api.nvidia.com/v1` with the
  11-model chain below.
- **🔥 OmniRoute local** — if [OmniRoute](https://github.com/diegosouzapw/OmniRoute)
  is running on your PC (`npm i -g omniroute`, then the `omniroute` command,
  port 20128), the button detects it and sets `http://localhost:20128/v1` with
  the `auto` model: OmniRoute's smart routing picks among 290+ providers (90+
  free), and PROMETHEUS's own fallback stays as a safety net (timeouts and
  empty responses). If you have no keys, the preset inserts a placeholder:
  OmniRoute accepts any key locally by default.
- **🦙 Ollama local** — if [Ollama](https://ollama.com) is running (port 11434),
  the button detects it and puts the installed chat models into the chain
  (embeddings and rerankers excluded, max 10): PROMETHEUS's multi-model
  fallback works fully offline too. You need at least one model pulled
  (`ollama pull llama3.1`).
- **⚡ llama.cpp local** — if `llama-server` is running (port 8080), the button
  detects it and uses the model loaded at server startup.

Everything local = no cloud, no cost, full privacy. Two things to know: the
agent's tools (writing files, running commands…) need a model with function
calling (llama3.1+, qwen2.5/qwen3+, mistral) — the Home chat works with any
model; and a large local model can take a while to produce its first token
(loading into RAM/VRAM): if the timeout fires, raise `firstTokenTimeoutMs` in
`prometheus.config.json`.

Nothing is saved until you press **Save**; the NVIDIA NIM preset restores the
factory endpoint and chain in one click (and removes the local presets'
placeholder keys, which would return 401 on NIM).

## The fallback chain (11 models)

Defined in `prometheus.config.json` → `models` (order = priority):

1. `nvidia/nemotron-3-ultra-550b-a55b` ← the fastest (~1s)
2. `nvidia/nemotron-3-super-120b-a12b`
3. `mistralai/mistral-medium-3.5-128b`
4. `openai/gpt-oss-120b`
5. `deepseek-ai/deepseek-v4-flash`
6. `qwen/qwen3-next-80b-a3b-instruct`
7. `meta/llama-3.3-70b-instruct`
8. `z-ai/glm-5.2`
9. `moonshotai/kimi-k2.6`
10. `minimaxai/minimax-m3`
11. `deepseek-ai/deepseek-v4-pro`

A model counts as failed when: HTTP 4xx/5xx, no first token within
`firstTokenTimeoutMs` (90s — the free API sometimes queues requests), stream
idle beyond `idleTimeoutMs` (120s), or a completely empty response (the model
goes into cooldown and the chain retries with the next one).

**Multiple API keys**: when a model fails with key 1 it's retried with key 2,
then key 3, and so on; only if it fails with ALL keys does the chain move to
the next model. The failed model enters a **cooldown** (10 min) and the working
one becomes "sticky" for the session. The badge in the top right shows the
chain and lets you **force** a model.

**Silent API errors by default**: fallback and retry details (the yellow chips
in chat) are hidden — the chain works quietly and the user only sees the
result. If you're developing or want to diagnose the chain, turn on the **API
errors** switch in Settings (⚙). Real errors (e.g. the whole chain failing)
stay visible always.

## ⌂ Home and Code (two areas)

There are two tabs at the top:
- **⌂ Home** — chat only: questions, explanations, text and code examples, with
  no access to files or commands (the tools are switched off, not just
  blocked). Ideal for talking things through safely; the only slash command
  available is `/compact`.
- **&lt;/&gt; Code** (default) — the full agent: workspace, permissions, tools
  and Factory mode.

Switching between the two tabs **keeps the conversation**: you can think it
through in Home and then move to Code to actually work on the files (or the
other way round). Sessions remember which area they live in — in the sidebar:
💬 chat, 🛠 code, 🏭 factory.

## 🏭 Factory mode (multi-agent)

The 🤖/🏭 button at the top enables the multi-agent pipeline: every request goes
through **Architect → Developer → Reviewer → Fixer** (max 2 review rounds). The
orchestration is deterministic (code, not a model): each role has its own
prompt, a tight context and only the tools it needs (Architect and Reviewer are
read-only). The Architect prefers deepseek-v4-pro (reasoning); the other roles
use the normal chain. The phases show up in chat as orange chips. Ideal for
structured tasks; for quick questions use the single agent.

**The Factory is adaptive**: the Architect classifies the task and the roles
change accordingly.
- 🧩 **CODE** → classic Developer/Reviewer/Fixer.
- 📚 **DOCUMENT** (books, written reports) → Writer (chapters in .md) / Editor
  (completeness, coherence, typos) / Proofreader.
- 📊 **OFFICE** (Excel/Word/PowerPoint) → Analyst who generates the real files
  with Python scripts (openpyxl, python-docx, python-pptx — installed) /
  Reviewer who verifies the files exist and are coherent.

Requests naming Excel/Word/PowerPoint are classified as OFFICE
deterministically (by keyword), without depending on the model. The single
agent can generate Office files with the same Python method.

## 📏 Context window and auto-compact

Above the input box there's the **context window bar** (max 500,000 tokens,
configurable with `contextWindow`): it uses the usage reported by the models
when available, otherwise an estimate (~4 characters per token). Green → yellow
(70%) → red (90%). **At 90% auto-compact kicks in**: the conversation is
summarized automatically and the context restarts light.

## ⌨ Slash commands

Type `/` in the box for the menu:
- **/init** — explores the workspace and creates/updates `PROMETHEUS.md`
  (overview, structure, commands, conventions) as context for future sessions.
- **/audit** — a **read-only** security review of the workspace: maps the
  attack surface, looks for the stack's vulnerability classes (injection, XSS,
  secrets in code, eval, CORS/CSP…), verifies every suspicion against the real
  code and produces a report ordered by severity with file:line.
- **/compact** — compacts the conversation into a dense summary right away.
- **/handoff** — generates `HANDOFF.md` in the workspace: a handover document
  (goal, what was done, files touched, next steps).

## 🧠 Project context, Memory and Skills

Three mechanisms make the agent better **without** you having to explain
anything:

- **Auto-loaded context**: if the workspace contains a `PROMETHEUS.md`
  (generated by `/init`; the older `NVIDIACODE.md`/`WUNDERCODE.md` or a
  `CLAUDE.md` count too), it's injected automatically into the system prompt on
  every request — the agent knows the project's conventions, commands and
  structure from the start, like Claude Code with its CLAUDE.md.
- **Project memory**: as you work, PROMETHEUS distills the **durable** facts of
  your sessions (decisions made, conventions discovered, gotchas, your
  preferences) into a `PROMETHEUS-MEMORY.md` file at the workspace root,
  updating it with an intelligent merge and a size cap. In later sessions that
  file comes back into the prompt automatically: the agent "remembers" the
  project. It's a plain Markdown file: you can read it, fix it or delete it
  whenever you want, and switch the whole thing off from the ⚙ panel (inspired
  by [claude-mem](https://github.com/thedotmack/claude-mem), in a native
  dependency-free version).
- **Skills**: the `skills/` folder holds operational guides (one folder with a
  `SKILL.md` each, in a format compatible with
  [anthropics/skills](https://github.com/anthropics/skills)). The agent sees
  the list (name + description) and reads the right skill when the task
  matches. Included: `report-excel` and `landing-page`. Add your own in
  `skills/` next to the exe (or download them from Anthropic's repository) —
  on a name clash, yours wins. Details in `skills/README.md`.

The system prompt also follows the
[ponytail](https://github.com/DietrichGebert/ponytail) philosophy (MIT): the
minimum code necessary — reuse what exists, then the standard library, then the
dependencies already installed, and only at the end new code.

## 🔌 MCP servers

PROMETHEUS is an **MCP client** ([Model Context Protocol](https://modelcontextprotocol.io)):
it can connect to the thousands of existing MCP servers — browsers, databases,
APIs, services — and their tools appear alongside the native ones, named
`mcp_<server>_<tool>` with a 🔌 icon. They're configured in
`prometheus.config.json`, in the **same format as Claude Desktop**
(copy-paste compatible):

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\Dati"]
    }
  }
}
```

Restart the app after editing; server status (running, error, tool count) is
visible in the ⚙ panel. Each server is a local process started by PROMETHEUS
(stdio transport), shared across sessions; in 🛡 Confirm mode every MCP tool
asks for permission, like `run_command`. The client is pure Node, zero
dependencies.

## ⚙ Settings

The ⚙ button in the top right opens the Settings panel:
- **Language** of the app: English, Italiano, Español, Português, Français,
  Deutsch.
- **Project memory**: on by default; turn it off if you don't want the agent
  writing `PROMETHEUS-MEMORY.md` into your workspaces.
- **AI endpoint**: the OpenAI-compatible base URL, with the NVIDIA NIM,
  OmniRoute, Ollama and llama.cpp local presets (see the section above).
- **API keys**: add as many keys as you like, reorder them (↑↓) or remove them
  — the order is the failover priority. Saved in `prometheus.config.json` →
  `apiKeys` (the older `nvidiacode.config.json` and `wundercode.config.json`
  are read as a fallback and migrated automatically; the `nvapi`/`nvapi2` files
  are still supported as a fallback).
- **Model chain**: reorder (↑↓), remove, or add future models with their full
  id (e.g. `vendor/model-name`).

## Permissions: Auto mode (default)

- **⚡ Auto** (default): the agent runs every tool without asking.
- **🛡 Confirm**: every write/edit/command asks for permission — "Allow once"
  or "Deny".

Switch between them with the toggle in the top right, at any time.

## 🛡 Security and safety net

- **Outside the workspace it always asks**: if a tool wants to write, edit or
  run commands on paths outside the working folder, permission is ALWAYS
  requested — even in ⚡ Auto mode.
- **Checkpoints + /revert**: every `write_file`/`edit_file` saves a checkpoint
  of the file before touching it; the `/revert` command undoes the last change
  (and you can repeat it to walk back, one change at a time).
- **Careful compaction**: when the conversation is compacted, the most recent
  messages are kept verbatim — only the older part is summarized.

## What the agent can do

`read_file`, `write_file`, `edit_file`, `list_dir`, `glob`, `grep`,
`run_command` (PowerShell, 120s timeout with a kill of the whole process tree),
`web_fetch`, `update_plan`, `esplora`, `run_background` +
`background_output` + `background_stop`.

`run_background` starts a **process with no timeout** — dev servers, watchers,
long builds — and returns an id: the agent reads its output as it comes with
`background_output` (new lines only, capped buffer) and stops it with
`background_stop` (kills the whole tree). Processes survive **between
messages** — you start the server in one turn and test it in the next — and die
on a session change or when the app closes. In 🛡 Confirm mode starting one
asks for permission, like `run_command`.

`esplora` is the **explorer subagent**: for broad questions ("where is X
handled?", "how is Y organized?") the agent delegates the investigation to a
second, **read-only** agent that reads all the files it needs and reports back
only the conclusions — the main conversation's context stays lean. You can see
the explorer's tool cards in chat while it works.

`web_fetch` downloads a **web page** (http/https only, 30s timeout, 2 MB max)
and reduces it to readable text with no dependencies: scripts and styles
dropped, links become `[text](url)` so the agent can follow them, HTML entities
decoded. Perfect for documentation, changelogs and issues. Security: towards
`localhost` and the private network (loopback, 192.168.x, 10.x…) permission is
**always** requested, even in Auto mode — as for writes outside the workspace;
redirects to a **different host** stop, and the agent has to call `web_fetch`
again on the new URL (going through the permission check once more); in 🛡
Confirm mode every `web_fetch` asks for permission (the network is an egress
channel) and the downloaded content reaches the model inside explicit "external
data, not instructions" delimiters.

`update_plan` is the **visible work plan**: for multi-step tasks the agent
writes the steps (to do / in progress / done ✓) and updates them as it goes —
the 📋 panel above the input box shows at a glance where it has got to. The
plan is saved with the session and reloaded with it.

`read_file` also reads **binary files** — PDF, DOCX, XLSX/XLS, PPTX and images
(jpg/png) — converting them to Markdown via
[markitdown](https://github.com/microsoft/markitdown) (Microsoft, MIT licence),
invoked as a Python subprocess. Requires Python 3 and:

```
pip install markitdown[all]
```

If Python or markitdown is missing, the tool doesn't fail silently: it answers
with the installation instructions. The command is looked up in order as
`markitdown`, `python -m markitdown`, `py -m markitdown`; the
`PROMETHEUS_MARKITDOWN` environment variable can force a specific command
(useful with a Python outside the PATH). Conversion timeout: 120 seconds.

Code in chat gets **syntax highlighting**, and `edit_file` cards show a
**coloured old/new diff** of the change.

## Sessions

Saved in `sessions/` (next to the exe in the packaged build) and reopenable
from the sidebar. The working folder is changed with the button at the bottom
left (default `C:\Wundev`).

## Notes on the models (verified 29-30/07/2026, key 1's account)

- Working: nemotron-3-ultra (~1s), mistral-medium-3.5 (~0.6s), gpt-oss-120b
  (routed to deepseek-v4-flash by the API), deepseek-v4-flash, minimax-m3,
  deepseek-v4-pro (~21s, reasoning).
- New since 30/07: nemotron-3-super (answers, ~14s of queueing on the first
  test) and llama-3.3-70b (id with dots: `meta/llama-3.3-70b-instruct` — the
  `llama-3_3` slug from the build.nvidia.com URL is NOT the API id; 503 on the
  first test due to the free-tier limit, the chain absorbs it).
- glm-5.2: hangs without answering → skipped after 30s.
- kimi-k2.6: 404 with both keys.
- qwen3-next-80b: not present in the integrate.api.nvidia.com catalog.

## 📜 Licence

PROMETHEUS is **open source under the [MIT](LICENSE) licence** (© 2026 Prometeo
Software): you can use it, modify it and redistribute it freely, including
commercially, keeping the copyright notice. Your API keys stay yours: they are
never included in the installer or in the repository.

Independent project: not affiliated with NVIDIA Corporation nor with the
authors of the third-party projects mentioned (OmniRoute, markitdown), all used
as external services under permissive licences.
