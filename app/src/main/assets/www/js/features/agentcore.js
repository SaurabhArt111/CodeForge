// The engine behind CodeForge's own assistant: providers, requests, streaming, tools and the agent loop.
// It works on a *conversation* object, so any number of them can run at the same time. The AI side bar (ai.js) uses one,
// the Agents window (agents.js) one per session.
//
//   conversation = {
//     id, title, messages, mode: "chat" | "plan" | "agent",
//     root      project folder (null = the open workspace)
//     provider, model   (null = what is chosen in Settings)
//     perm      "ask" | "edits" | "all"     what may happen without asking (risky commands always ask)
//     owner     "" for the side bar, the session id in the Agents window: keeps terminals of parallel sessions apart
//     follow    open the files that are being edited in the editor
//     changes   Map path -> { before: string | null, after: string | null }
//     ui        { bubble(msg), text(msg, text, done), tool(msg, tc), toolDone(tc), note(text), busy(on), approve(title, detail, opts) }
//   }
import * as aterm from "./agentterm.js";
import * as aiedit from "./aiedit.js";
import { P, uid, textDec } from "../core/util.js";

let A;
export function init(api) { A = api; }

// ---------------------------------------------------------------- providers
export const PROVIDERS = {
  anthropic: { label: "Anthropic (Claude)", kind: "anthropic", base: "https://api.anthropic.com", key: "ai.anthropic", models: ["claude-sonnet-5-6", "claude-opus-5-6", "claude-haiku-5-5"], help: "https://console.anthropic.com/settings/keys" },
  openai: { label: "OpenAI (ChatGPT / Codex models)", kind: "openai", base: "https://api.openai.com/v1", key: "ai.openai", models: ["gpt-5.6-sol", "gpt-5.6-terra"], help: "https://platform.openai.com/api-keys" },
  gemini: { label: "Google Gemini", kind: "openai", base: "https://generativelanguage.googleapis.com/v1beta/openai", key: "ai.gemini", models: ["gemini-3.7-flash", "gemini-3.1-pro-preview"], help: "https://aistudio.google.com/apikey" },
  github: { label: "GitHub Models (Copilot ecosystem)", kind: "openai", base: "https://models.github.ai/inference", key: "ai.github", fallbackKey: "github.token", models: ["openai/gpt-4.1", "openai/gpt-4o", "meta/llama-3.3-70b-instruct"], catalog: "https://models.github.ai/catalog/models", help: "https://github.com/settings/personal-access-tokens (needs Models permission)" },
  openrouter: { label: "OpenRouter (any model)", kind: "openai", base: "https://openrouter.ai/api/v1", key: "ai.openrouter", models: ["openrouter/auto"], help: "https://openrouter.ai/keys" },
  groq: { label: "Groq", kind: "openai", base: "https://api.groq.com/openai/v1", key: "ai.groq", models: ["llama-3.3-70b-versatile"], help: "https://console.groq.com/keys" },
  mistral: { label: "Mistral", kind: "openai", base: "https://api.mistral.ai/v1", key: "ai.mistral", models: ["codestral-latest", "mistral-large-latest"], help: "https://console.mistral.ai/api-keys" },
  deepseek: { label: "DeepSeek", kind: "openai", base: "https://api.deepseek.com/v1", key: "ai.deepseek", models: ["deepseek-chat", "deepseek-reasoner"], help: "https://platform.deepseek.com/api_keys" },
  xai: { label: "xAI (Grok)", kind: "openai", base: "https://api.x.ai/v1", key: "ai.xai", models: ["grok-4"], help: "https://console.x.ai" },
  ollama: { label: "Ollama (local)", kind: "openai", baseSetting: "ai.endpoint.ollama", suffix: "/v1", key: null, models: ["qwen2.5-coder", "llama3.2"], help: "http://127.0.0.1:11434" },
  custom: { label: "Custom OpenAI-compatible", kind: "openai", baseSetting: "ai.endpoint.custom", key: "ai.custom", models: [] },
};
export const baseOf = (p) => (p.baseSetting ? A.settings.get(p.baseSetting).replace(/\/$/, "") + (p.suffix || "") : p.base);
export const providerId = (c) => (c?.provider && PROVIDERS[c.provider] ? c.provider : PROVIDERS[A.settings.get("ai.provider")] ? A.settings.get("ai.provider") : "anthropic");
export const providerOf = (c) => PROVIDERS[providerId(c)];
export const modelOf = (c) => c?.model || (!c?.provider || c.provider === A.settings.get("ai.provider") ? A.settings.get("ai.model") : "") || (A.settings.state.aiModels || {})[providerId(c)] || providerOf(c).models[0] || "";

const authHeader = (p) => (p.key ? (p.kind === "anthropic" ? { "x-api-key": `{{secret:${p.key}}}`, "anthropic-version": "2023-06-01" } : { Authorization: `Bearer {{secret:${p.key}}}` }) : {});
/** Name of the stored key this provider uses, `true` when it needs none, `false` when there is none yet. */
export async function keyFor(p) { if (!p.key) return true; if (await A.N.secret.has(p.key)) return p.key; if (p.fallbackKey && (await A.N.secret.has(p.fallbackKey))) return p.fallbackKey; return false; }
async function headersFor(p) { const k = await keyFor(p); const hd = authHeader(p); if (k && k !== true && k !== p.key) for (const key of Object.keys(hd)) hd[key] = hd[key].replace(p.key, k); return hd; }

export async function fetchModels(p) {
  const hd = await headersFor(p);
  if (p.catalog) { const r = await A.N.net.request({ url: p.catalog, headers: { ...hd, Accept: "application/json" }, timeoutMs: 15000 }); const j = JSON.parse(r.text); return j.map((x) => x.id).filter(Boolean); }
  // Anthropic's model catalogue is paginated and lives under /v1/models (the
  // Messages API uses that same /v1 prefix). Follow its cursor so the picker
  // does not silently omit newer model IDs after the first page.
  if (p.kind === "anthropic") {
    const ids = []; let afterId = "";
    for (let page = 0; page < 10; page++) {
      const qs = new URLSearchParams({ limit: "100" }); if (afterId) qs.set("after_id", afterId);
      const r = await A.N.net.request({ url: baseOf(p) + "/v1/models?" + qs, headers: hd, timeoutMs: 15000 });
      if (r.status >= 400) return null;
      const j = JSON.parse(r.text); ids.push(...(j.data || []).map((x) => x.id).filter(Boolean));
      if (!j.has_more || !j.last_id || j.last_id === afterId) break; afterId = j.last_id;
    }
    return ids.length ? ids : null;
  }
  const r = await A.N.net.request({ url: baseOf(p) + "/models", headers: hd, timeoutMs: 15000 }); if (r.status >= 400) return null;
  const j = JSON.parse(r.text); const arr = j.data || j.models || []; return arr.map((x) => String(x.id || x.name || "").replace(/^models\//, "")).filter(Boolean).sort();
}

// ---------------------------------------------------------------- conversations
export function newConversation(o = {}) {
  return { id: uid(), title: "New chat", messages: [], created: Date.now(), mode: "chat", root: null, provider: null, model: null, perm: "ask", owner: "", follow: true, changes: new Map(), stream: null, ui: {}, ...o };
}
export const rootOf = (c) => c.root || (A.ws.isOpen ? A.ws.root : null);
const inWorkspace = (c) => A.ws.isOpen && rootOf(c) === A.ws.root;
const ui = (c, name, ...a) => c.ui?.[name]?.(...a);
export const isRunning = (c) => !!c.stream;
export function stop(c) { if (!c.stream) return; c.stream.cancelled = true; c.stream.wake?.(); c.stream.abort?.(); c.stream.bail?.(); }

/** What goes into a saved file: no DOM nodes, no functions, no "allow everything" carried over to another day. */
export function serialize(c) {
  const messages = c.messages.map(({ el, blocks, ...m }) => ({ ...m, toolCalls: m.toolCalls?.map(({ el: _e, ...t }) => t) }));
  return { id: c.id, title: c.title, created: c.created, updated: c.updated || Date.now(), mode: c.mode, root: c.root, provider: c.provider, model: c.model, messages, changes: c.changes?.size ? [...c.changes] : undefined };
}

// ---------------------------------------------------------------- instructions
const rulesCache = new Map();   // root -> { text, at }
export async function loadRules(root) {
  if (!root || !A.settings.get("ai.rules")) return "";
  const hit = rulesCache.get(root); if (hit && Date.now() - hit.at < 30000) return hit.text;
  let text = "";
  for (const n of ["AGENTS.md", "CLAUDE.md", ".codeforge/rules.md", ".github/copilot-instructions.md"]) {
    try { const f = P.join(root, n); if (await A.N.fs.exists(f)) { const r = await A.N.fs.readText(f, { max: 40000 }); if (r.text) text += `\n\n# ${n}\n${r.text.slice(0, 6000)}`; } } catch { /* unreadable → skip */ }
  }
  text = text.slice(0, 12000); rulesCache.set(root, { text, at: Date.now() }); return text;
}
function systemPrompt(c, rules) {
  const root = rootOf(c);
  const base = `You are CodeForge AI, an expert programming assistant built into an Android code editor (Monaco editor, a terminal with Linux (Alpine, Debian or Ubuntu; install tools with 'pkg install'), live preview, git).\nBe concise and practical. When you output code, use fenced code blocks with a language tag. Prefer minimal diffs: only show changed parts unless asked for the full file.\nWhen you propose a change to a project file, make it applicable with one tap: put it in its own fenced block whose FIRST line is FILE: relative/path (plain text, no comment marker). Then either give the complete new file content, or one or more edit blocks in exactly this form:\n<<<<<<< SEARCH\n(exact existing lines)\n=======\n(replacement lines)\n>>>>>>> REPLACE\nSEARCH text must match the file exactly and be unique. New files: the FILE line plus the full content. Keep prose outside the block.\n${root ? `The open project is "${P.base(root)}".` : "No project is open."}\nCurrent date: ${new Date().toDateString()}.`;
  const agent = c.mode === "agent" ? `\n\nYou are in AGENT mode with tools to read, search, create and edit files in the project and run shell commands. Work step by step: find files with find_files/search, read before editing, make focused edits with edit_file (exact string replacement) or write_file, then verify with get_problems and by running the project's checks/tests when useful. You may call several read-only tools at once. Paths are relative to the project root.\n\nTERMINALS: you have your own terminals, like a developer at a shell. Use terminal_open to start one per job (for example "dev-server", "tests", "install"), terminal_run to run commands in it (state such as cd and exported variables is kept; use background=true for servers and watchers), terminal_read to check on a running job, terminal_send to answer a prompt or press Ctrl+C, terminal_close when finished. Run independent jobs in separate terminals at the same time. The user can watch every terminal you open. Use run_command only for one quick command. Before relying on node, npm, git or python call environment_status; if the Linux environment is missing use setup_environment, and install what a task needs with install_packages (apk / npm / pip) instead of telling the user to do it. After changing code, run the project's build or tests in a terminal and fix what fails. Stop and give a short summary when the task is done.` : "";
  const plan = c.mode === "plan" ? `\n\nYou are in PLAN mode. You can read and search the project with your tools but you cannot change anything. Look at the code that matters, then answer with a short plan: the goal in one sentence, numbered steps that name the files involved, and anything that is unclear or risky. Do not write the code yet; the user starts the work with one tap when they agree.` : "";
  return base + agent + plan + (rules ? `\n\nProject instructions found in the repository (follow them):${rules}` : "") + (A.settings.get("ai.systemPrompt") ? "\n\n" + A.settings.get("ai.systemPrompt") : "");
}

// ---------------------------------------------------------------- tools
const TOOLS = [
  { name: "list_dir", description: "List files and folders in a directory of the project (relative path, '.' for root).", props: { path: { type: "string" } }, req: ["path"] },
  { name: "read_file", description: "Read a text file from the project.", props: { path: { type: "string" } }, req: ["path"] },
  { name: "search", description: "Search the project for a text string or regex. Returns matching lines with file and line number.", props: { query: { type: "string" }, regex: { type: "boolean" } }, req: ["query"] },
  { name: "find_files", description: "Find files by name. Accepts a substring or a glob like 'src/**/*.test.js'. Returns project-relative paths.", props: { pattern: { type: "string" } }, req: ["pattern"] },
  { name: "get_problems", description: "List the current errors and warnings (diagnostics) of open files, or of one file if path is given.", props: { path: { type: "string" } }, req: [] },
  { name: "open_file", description: "Show a file in the editor for the user, optionally at a line.", props: { path: { type: "string" }, line: { type: "number" } }, req: ["path"] },
  { name: "delete_file", description: "Delete a file or folder (asks the user first).", props: { path: { type: "string" } }, req: ["path"] },
  { name: "write_file", description: "Create or overwrite a file with the given full content.", props: { path: { type: "string" }, content: { type: "string" } }, req: ["path", "content"] },
  { name: "edit_file", description: "Replace one exact occurrence of old_string with new_string in a file. old_string must match exactly (including whitespace) and be unique.", props: { path: { type: "string" }, old_string: { type: "string" }, new_string: { type: "string" }, replace_all: { type: "boolean" } }, req: ["path", "old_string", "new_string"] },
  { name: "run_command", description: "Run ONE short shell command in the project root and return its output (Linux environment if installed, else Android sh). Nothing is remembered between calls. For anything long, stateful (cd, venv, exports), interactive, or a server/watcher, use terminal_open and terminal_run instead.", props: { command: { type: "string" } }, req: ["command"] },
  ...aterm.TOOLS,
];
/** glob → RegExp: ** = any depth, * = within a folder, ? = one character */
function globRe(g) {
  let o = "";
  for (let k = 0; k < g.length; k++) {
    const c = g[k];
    if (c === "*") { if (g[k + 1] === "*") { k++; if (g[k + 1] === "/") { k++; o += "(?:.*/)?"; } else o += ".*"; } else o += "[^/]*"; }
    else if (c === "?") o += "[^/]";
    else o += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + o + "$", "i");
}
export const READONLY = new Set(["list_dir", "read_file", "search", "find_files", "get_problems", "open_file", ...aterm.READONLY]);
const PLAN_TOOLS = new Set(["list_dir", "read_file", "search", "find_files", "get_problems"]);
const schema = (t) => ({ type: "object", properties: t.props, required: t.req });
function toolsFor(c, p) {
  if (c.mode === "chat") return undefined;
  const list = c.mode === "plan" ? TOOLS.filter((t) => PLAN_TOOLS.has(t.name)) : TOOLS;
  return p.kind === "anthropic" ? list.map((t) => ({ name: t.name, description: t.description, input_schema: schema(t) })) : list.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: schema(t) } }));
}

const relTo = (c, p) => { const root = rootOf(c); if (!root) throw new Error("No project open"); const full = P.norm(String(p).startsWith("/") ? p : P.join(root, p || ".")); if (!P.inside(root, full)) throw new Error("Path outside the project: " + p); return full; };

/** kind: "edit" (files) | "run" (commands). Terminal commands have their own switch in Settings, checked in agentterm.js. */
export async function approve(c, title, detail, opts = {}) {
  const { force = false, kind = "edit" } = opts;
  if (!force) {
    if (c.perm === "all" || c.allow) return true;
    if (kind === "edit" && (c.perm === "edits" || !A.settings.get("ai.agentConfirm"))) return true;
    if (kind === "run" && !A.settings.get("ai.agentConfirm")) return true;
  }
  return !!(await ui(c, "approve", title, detail, opts));
}

function track(c, full, before, after) {
  const e = c.changes.get(full);
  if (!e) c.changes.set(full, { before, after }); else e.after = after;
  if (c.changes.get(full).before === after) c.changes.delete(full);   // back to where it started
  ui(c, "changed");
}
/** Agent file write: on disk right away (shell commands see it), and the editor follows: the file opens in a preview tab and the changed lines flash. */
async function agentWrite(c, full, text, { exists, bom = false } = {}) {
  const follow = c.follow && A.settings.get("ai.followAgent") !== false;
  if (exists && !A.ed.getDoc(full) && follow) await A.ed.openFile(full, { preview: true, focus: false, reveal: false }).catch(() => {});
  const doc = A.ed.getDoc(full);
  await A.N.fs.mkdir(P.dir(full)); await A.N.fs.writeText(full, text, { bom: doc?.bom ?? bom });
  if (A.ws.isOpen && P.inside(A.ws.root, full)) { A.ws.emit("changed", new Set([P.dir(full)])); if (!exists) A.ws.invalidate(); }
  if (doc?.model) await A.ed.syncFromDisk(full, { source: "ai", reveal: follow });
  else if (!exists && follow) A.ed.openFile(full, { preview: true, focus: false }).catch(() => {});
}

export async function runTool(c, tc, { reviewBody } = {}) {
  const i = tc.input || {}; const ok = (output) => ({ output, isError: false }), bad = (e) => ({ output: String(e.message || e), isError: true });
  const root = rootOf(c), rel = (p) => relTo(c, p), name = (full) => P.rel(root, full);
  const ctx = { cancelled: () => !c.stream || c.stream.cancelled, root, owner: c.owner || "", approve: (title, detail, o) => approve(c, title, detail, { ...o, kind: "run" }) };
  try {
    if (c.mode === "plan" && !PLAN_TOOLS.has(tc.name)) return bad("Plan mode is read-only. Finish the plan; the user starts the work.");
    switch (tc.name) {
      case "list_dir": { const items = await A.N.fs.list(rel(i.path)); return ok(items.filter((x) => x.n !== ".git" && x.n !== "node_modules").sort((a, b) => a.n.localeCompare(b.n)).map((x) => (x.t === "d" ? x.n + "/" : x.n)).join("\n") || "(empty)"); }
      case "read_file": { const r = await A.N.fs.readText(rel(i.path), { max: 400_000 }); if (r.binary) return bad("binary file"); if (r.tooLarge) return bad("file too large"); return ok(r.text.length > 60_000 ? r.text.slice(0, 60_000) + "\n…[truncated]" : r.text); }
      case "search": { const r = await A.N.search.text({ id: uid(), root, query: String(i.query), regex: !!i.regex, caseSensitive: false, wholeWord: false, include: [], exclude: ["node_modules", ".git", "dist", "build"], max: 60 }); return ok(r.results.map((m) => `${m.rel}:${m.line}: ${m.text.trim().slice(0, 160)}`).join("\n") || "no matches"); }
      case "find_files": {
        const files = inWorkspace(c) ? await A.ws.fileIndex() : (await A.N.fs.tree(root, { ignore: [".git", "node_modules", "build", "dist", "__pycache__"], max: 20000 })).files;
        const q = String(i.pattern || "").trim(); if (!q) return bad("empty pattern");
        const re = /[*?]/.test(q) ? globRe(q) : null;
        const hit = files.filter((f) => (re ? re.test(f) : f.toLowerCase().includes(q.toLowerCase()))).slice(0, 200); return ok(hit.join("\n") || "no files match");
      }
      case "get_problems": {
        const mon = A.ed.monaco; if (!mon) return ok("editor not ready"); const want = i.path ? rel(i.path) : null;
        const ms = mon.editor.getModelMarkers({}).filter((m) => m.severity >= 4 && (!want || m.resource.path === want || m.resource.fsPath === want));
        return ok(ms.slice(0, 80).map((m) => `${P.rel(root, m.resource.path)}:${m.startLineNumber}:${m.startColumn} ${m.severity >= 8 ? "error" : "warning"}: ${m.message}`).join("\n") || "no problems");
      }
      case "open_file": { const full = rel(i.path); await A.ed.openFile(full, { line: i.line || undefined, focus: c.follow }); return ok("Opened " + name(full)); }
      case "delete_file": {
        const full = rel(i.path); if (full === root) return bad("refusing to delete the project root");
        const st = await A.N.fs.stat(full).catch(() => null); if (!st) return bad("no such file");
        if (!(await approve(c, `Delete ${name(full)}?`, "This cannot be undone.", { danger: true }))) return bad("Rejected by user");
        const before = st.t === "d" ? null : (await A.N.fs.readText(full).catch(() => ({}))).text ?? null;
        await A.N.fs.rm(full); if (before != null) track(c, full, before, null);
        if (A.ws.isOpen && P.inside(A.ws.root, full)) { A.ws.emit("changed", new Set([P.dir(full)])); A.ws.invalidate(); }
        return ok("Deleted " + name(full)); }
      case "write_file": {
        const full = rel(i.path); const exists = await A.N.fs.exists(full); const doc = A.ed.getDoc(full); const content = String(i.content);
        let oldText = ""; if (exists) { if (doc?.model) oldText = doc.model.getValue(); else { const r = await A.N.fs.readText(full); oldText = r.text ?? ""; } }
        if (!(await approve(c, `${exists ? "Overwrite" : "Create"} ${name(full)}?`, content.slice(0, 4000), { path: name(full), oldText, newText: content, body: exists ? reviewBody?.(name(full), oldText, content) : undefined }))) return bad("Rejected by user");
        await agentWrite(c, full, content, { exists }); track(c, full, exists ? oldText : null, content); return ok(`Wrote ${name(full)} (${content.length} chars)`); }
      case "edit_file": {
        const full = rel(i.path); const doc = A.ed.getDoc(full); const r = doc?.model ? { text: doc.model.getValue(), bom: doc.bom } : await A.N.fs.readText(full);   // the editor's text wins: it may hold unsaved edits of the user
        if (r.text == null) return bad("cannot read file"); const n = r.text.split(i.old_string).length - 1; if (n === 0) return bad("old_string not found (must match exactly)"); if (n > 1 && !i.replace_all) return bad(`old_string occurs ${n} times; make it unique or pass replace_all`);
        const next = i.replace_all ? r.text.split(i.old_string).join(i.new_string) : r.text.replace(i.old_string, () => i.new_string);
        if (!(await approve(c, `Edit ${name(full)}?`, "", { path: name(full), oldText: r.text, newText: next, body: reviewBody?.(name(full), r.text, next) }))) return bad("Rejected by user");
        await agentWrite(c, full, next, { exists: true, bom: r.bom }); track(c, full, r.text, next); return ok("Edited " + name(full)); }
      case "run_command": { if (!(await aterm.allowRun("Run command?", String(i.command), ctx))) return bad("Rejected by user"); const r = await A.N.proc.exec({ line: String(i.command), cwd: root, timeoutMs: 120_000 }); const out = r.out.length > 8000 ? "…" + r.out.slice(-8000) : r.out; A.ws.invalidate(); return { output: `exit code ${r.code}${r.timedOut ? " (timed out)" : ""}\n${out}`, isError: r.code !== 0 }; }
      default: if (aterm.has(tc.name)) return await aterm.call(tc.name, i, ctx); return bad("unknown tool " + tc.name);
    }
  } catch (e) { return bad(e); }
}

/** Puts one changed file back to how it was before the session touched it. */
export async function revertChange(c, full) {
  const e = c.changes.get(full); if (!e) return;
  if (e.before == null) { await A.N.fs.rm(full).catch(() => {}); const t = A.ed.allTabs?.().find((x) => x.path === full); if (t) await A.ed.closeTab(t, true); }
  else { await A.N.fs.mkdir(P.dir(full)); await A.N.fs.writeText(full, e.before, { bom: A.ed.getDoc(full)?.bom }); if (A.ed.getDoc(full)?.model) await A.ed.syncFromDisk(full, { source: "ai" }); }
  if (A.ws.isOpen && P.inside(A.ws.root, full)) { A.ws.emit("changed", new Set([P.dir(full)])); A.ws.invalidate(); }
  c.changes.delete(full); ui(c, "changed");
}

// ---------------------------------------------------------------- messages → API format
/**
 * `start` = index of the user message that began the running turn. Two rules come from the providers:
 *  - inside a running tool loop, the model's reasoning blocks (Claude) and thought signatures (Gemini) must go back exactly as they arrived;
 *  - reasoning of finished turns may be left out, which also keeps requests small.
 * Long tool output of finished turns is shortened; the running turn is never rewritten.
 */
function toApi(c, p, start) {
  const out = []; const msgs = c.messages; const lastUsers = new Set(msgs.filter((m) => m.role === "user").slice(-2));
  const toolOut = (tc, live) => { if (!tc.result) return "(cancelled)"; const o = String(tc.result.output) || "(no output)"; return live || o.length <= 1500 ? o : o.slice(0, 1500) + "\n…[older tool output trimmed]"; };
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i], live = i >= start; if (m.error) continue;
    if (m.role === "user") { out.push({ role: "user", content: lastUsers.has(m) ? (m.apiText ?? m.text) : m.text }); continue; }
    if (!m.text && !m.toolCalls?.length) continue;
    if (p.kind === "anthropic") {
      let blocks;
      if (live && m.blocks?.length) blocks = m.blocks;
      else { blocks = []; if (m.text) blocks.push({ type: "text", text: m.text }); for (const tc of m.toolCalls || []) blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.input || {} }); }
      out.push({ role: "assistant", content: blocks });
      if (m.toolCalls?.length) out.push({ role: "user", content: m.toolCalls.map((tc) => ({ type: "tool_result", tool_use_id: tc.id, content: toolOut(tc, live), is_error: !!tc.result?.isError })) });
    } else {
      const o = { role: "assistant", content: m.text || null };
      if (m.toolCalls?.length) o.tool_calls = m.toolCalls.map((tc) => ({ id: tc.id, type: "function", function: { name: tc.name, arguments: JSON.stringify(tc.input || {}) }, ...(tc.extra ? { extra_content: tc.extra } : {}) }));
      out.push(o); for (const tc of m.toolCalls || []) out.push({ role: "tool", tool_call_id: tc.id, content: toolOut(tc, live) });
    }
  }
  return out;
}

async function* sse(stream) {
  let buf = "";
  for await (const chunk of stream.body) {
    buf += textDec.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");
    let i; while ((i = buf.indexOf("\n\n")) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n"); if (data) yield data; }
  }
  if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trimStart();
}

const cancelled = () => Object.assign(new Error("cancelled"), { cancelled: true });
const quirks = new Map();   // "provider/model" -> { noTemp, maxTokens, noThinking }: what a model refused once is not sent again

async function streamOnce(c, p, asst, turn, onText) {
  const hd = { ...(await headersFor(p)), "Content-Type": "application/json", Accept: "text/event-stream" };
  const model = modelOf(c), qk = providerId(c) + "/" + model; const q = quirks.get(qk) || {}; quirks.set(qk, q);
  const temp = A.settings.get("ai.temperature"); const url = baseOf(p) + (p.kind === "anthropic" ? "/v1/messages" : "/chat/completions");
  const build = () => {
    const messages = toApi(c, p, q.noThinking ? Infinity : turn.start);
    // Current Claude models refuse temperature altogether; other providers only get one when the user chose it.
    if (p.kind === "anthropic") return { model, max_tokens: q.maxTokens || 32000, stream: true, system: turn.system, messages, ...(turn.tools ? { tools: turn.tools } : {}) };
    return { model, stream: true, messages: [{ role: "system", content: turn.system }, ...messages], ...(temp !== "" && temp != null && !q.noTemp ? { temperature: +temp } : {}), ...(turn.tools ? { tools: turn.tools } : {}) };
  };
  const wait = (ms) => new Promise((r) => { const t = setTimeout(r, ms); c.stream.wake = () => { clearTimeout(t); r(); }; });
  let s, head;
  for (let attempt = 0, fixes = 0; ;) {                       // transient failures (rate limit, overloaded, flaky mobile network) are retried with backoff
    s = A.N.net.stream({ url, method: "POST", headers: hd, body: JSON.stringify(build()), timeoutMs: 15 * 60_000 }); c.stream.abort = () => s.abort();
    let err = null; s.head.catch(() => {}); try { head = await Promise.race([s.head, c.stream.stopped]); } catch (e) { err = e; }   // Stop works at once, even while the service has not answered yet
    if (c.stream.cancelled) throw cancelled();
    if (!err && head.status < 400) break;
    const status = err ? 0 : head.status; const transient = err || status === 429 || status === 408 || status >= 500;
    let t = ""; if (!err) { try { for await (const ch of s.body) t += textDec.decode(ch); } catch { /* ignore */ } }
    let msg = err ? err.message : t; try { let j = JSON.parse(t); if (Array.isArray(j)) j = j[0]; msg = j.error?.message || j.message || t; } catch { /* raw */ }
    if (status === 400 && fixes < 3) {                        // models differ in what they accept: leave out what this one refused and try again
      const low = String(msg).toLowerCase(); let fixed = false;
      if (/temperature|sampling/.test(low) && !q.noTemp) { q.noTemp = true; fixed = true; }
      else if (/max_tokens/.test(low) && !q.maxTokens) { q.maxTokens = 8192; fixed = true; }
      else if (/thinking|different conversation/.test(low) && !q.noThinking) { q.noThinking = true; fixed = true; }
      if (fixed) { fixes++; continue; }
    }
    if (transient && attempt < 3) { const ms = [1500, 4000, 9000][attempt++]; ui(c, "note", `${status ? "Server busy (" + status + ")" : "Connection problem"}, retrying in ${Math.round(ms / 1000)}s…`); await wait(ms); if (c.stream.cancelled) throw cancelled(); continue; }
    throw new Error(explain(status, msg, p));
  }
  ui(c, "note", "");
  let text = "", stopReason = ""; const tcs = new Map(), blocks = new Map();
  const it = sse(s);
  for (;;) {
    const next = await Promise.race([it.next(), c.stream.stopped]); if (c.stream.cancelled || !next || next.done) break; const data = next.value; if (data === "[DONE]") break; let j; try { j = JSON.parse(data); } catch { continue; }
    if (p.kind === "anthropic") {
      if (j.type === "content_block_start") { const b = { ...j.content_block }; blocks.set(j.index, b); if (b.type === "tool_use") tcs.set(j.index, { id: b.id, name: b.name, json: "", open: true }); else if (b.type === "thinking") ui(c, "note", "Thinking…"); }
      else if (j.type === "content_block_delta") {
        const d = j.delta || {}, b = blocks.get(j.index) || {};
        if (d.type === "text_delta") { if (!text) ui(c, "note", ""); text += d.text; b.text = (b.text || "") + d.text; if (!blocks.has(j.index)) blocks.set(j.index, Object.assign(b, { type: "text" })); onText(text); }
        else if (d.type === "input_json_delta") { const t = tcs.get(j.index); if (t) t.json += d.partial_json; }
        else if (d.type === "thinking_delta") b.thinking = (b.thinking || "") + d.thinking;
        else if (d.type === "signature_delta") b.signature = (b.signature || "") + d.signature;
      } else if (j.type === "content_block_stop") { const t = tcs.get(j.index); if (t) t.open = false; }
      else if (j.type === "message_delta") stopReason = j.delta?.stop_reason || stopReason;
      else if (j.type === "message_stop") { for (const t of tcs.values()) t.open = false; }
      else if (j.type === "error") throw new Error(j.error?.message || "stream error");
    } else {
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      const d = j.choices?.[0]?.delta; stopReason = j.choices?.[0]?.finish_reason || stopReason; if (!d) continue;
      if (d.content) { text += d.content; onText(text); }
      for (const t of d.tool_calls || []) { const k = t.index ?? tcs.size; const e = tcs.get(k) || { id: "", name: "", json: "" }; if (t.id) e.id = t.id; if (t.function?.name) e.name += t.function.name; if (t.function?.arguments) e.json += t.function.arguments; if (t.extra_content) e.extra = t.extra_content; tcs.set(k, e); }
    }
  }
  ui(c, "note", "");
  asst.text = text; asst.stop = stopReason;
  asst.toolCalls = [...tcs.values()].filter((t) => t.name && !t.open).map((t) => { let input = {}; try { input = t.json ? JSON.parse(t.json) : {}; } catch { input = { _raw: t.json }; } return { id: t.id || uid(), name: t.name, input, ...(t.extra ? { extra: t.extra } : {}) }; });
  if (p.kind === "anthropic" && !c.stream.cancelled) {
    const byId = new Map(asst.toolCalls.map((t) => [t.id, t]));
    asst.blocks = [...blocks.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => (b.type === "tool_use" ? (byId.has(b.id) ? { type: "tool_use", id: b.id, name: b.name, input: byId.get(b.id).input } : null) : b)).filter((b) => b && !(b.type === "text" && !b.text));
  }
}
function explain(status, msg, p) {
  const m = String(msg).slice(0, 400), who = p.label.split(" (")[0];
  if (status === 401 || status === 403) return `${who} did not accept the API key (${status}). Check it in Settings → AI Assistant.\n\n${m}`;
  if (status === 404) return `${who} does not know this model or address (404). Pick another model.\n\n${m}`;
  if (status === 429) return `${who} says you have reached a limit (429). Wait a little, or check your plan and balance there.\n\n${m}`;
  if (!status) return `Could not reach ${who}. Check your internet connection.\n\n${m}`;
  return `${status}: ${m}`;
}

// ---------------------------------------------------------------- one turn (with its tool loop)
/** Runs until the model has nothing left to do. Resolves with "done" | "stopped" | "error" | "limit". */
export async function runTurn(c, helpers = {}) {
  const p = providerOf(c); const max = c.mode === "chat" ? 1 : Math.max(5, +A.settings.get("ai.maxSteps") || 60);
  c.stream = { abort: null, cancelled: false }; c.stream.stopped = new Promise((r) => { c.stream.bail = r; }); ui(c, "busy", true); if (c.mode === "agent") aiedit.setBusy("agent:" + c.id, true);
  let result = "done";
  try {
    let start = c.messages.length - 1; while (start > 0 && c.messages[start].role !== "user") start--;
    const turn = { start, system: systemPrompt(c, await loadRules(rootOf(c))), tools: toolsFor(c, p) };   // fixed for the whole turn: providers check that it does not change under a tool loop
    let step = 0;
    for (; step < max; step++) {
      const asst = { role: "assistant", text: "", toolCalls: [], at: Date.now() }; c.messages.push(asst); ui(c, "bubble", asst);
      await streamOnce(c, p, asst, turn, (t) => { asst.text = t; ui(c, "text", asst, t, false); });
      ui(c, "text", asst, asst.text, true);
      for (const tc of asst.toolCalls) ui(c, "tool", asst, tc);
      if (c.stream.cancelled) { result = "stopped"; break; }
      if (asst.stop === "refusal" && !asst.text) { asst.text = "The model declined this request."; ui(c, "text", asst, asst.text, true); }
      if (asst.stop === "max_tokens" || asst.stop === "length") ui(c, "note", "The reply was cut off at the length limit. Say “continue” to go on.");
      if (!asst.toolCalls.length) break;
      let pending = [];                                  // consecutive read-only tools run at the same time, writes/commands one by one in order
      const exec = async (tc) => { tc.result = await runTool(c, tc, helpers); ui(c, "toolDone", tc); };
      const busyTerms = new Set();                      // terminal_run calls for different terminals run side by side
      for (const tc of asst.toolCalls) {
        if (c.stream.cancelled) break;
        const tkey = tc.name === "terminal_run" ? String(tc.input?.terminal || "main").toLowerCase() : null;
        if (READONLY.has(tc.name) && !busyTerms.size) pending.push(exec(tc));
        else if (tkey && !busyTerms.has(tkey)) { busyTerms.add(tkey); pending.push(exec(tc)); }
        else { await Promise.all(pending); pending = []; busyTerms.clear(); await exec(tc); }
      }
      await Promise.all(pending);
      if (c.stream.cancelled) { result = "stopped"; break; }
    }
    if (step >= max && c.mode !== "chat") { result = "limit"; ui(c, "note", `Stopped after ${max} steps (Settings → AI Assistant → Most steps). Say “continue” to go on.`); }
  } catch (e) {
    if (c.stream?.cancelled || e.cancelled) result = "stopped";
    else {
      result = "error"; const last = c.messages[c.messages.length - 1];
      if (last?.role === "assistant" && !last.text && !last.toolCalls?.length) { c.messages.pop(); ui(c, "drop", last); }   // no empty bubble above the error
      const err = { role: "assistant", text: "⚠️ " + (e.message || e), error: true, at: Date.now() }; c.messages.push(err); ui(c, "bubble", err);
    }
  } finally { c.stream = null; c.updated = Date.now(); ui(c, "busy", false); aiedit.setBusy("agent:" + c.id, false); }
  return result;
}
