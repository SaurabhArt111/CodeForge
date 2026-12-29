// The AI side bar: chat with streaming, workspace context (@files, selection), code-apply actions and an agent mode with tools.
// Requests, tools and the agent loop live in agentcore.js (shared with the Agents window). API keys live in the native keystore
// (AES-GCM) and are injected into requests natively.
import * as lazy from "../core/lazy.js";
import * as aiedit from "./aiedit.js";
import * as aterm from "./agentterm.js";
import * as core from "./agentcore.js";
import { reportReply } from "./report.js";
import { h, icon, P, uid, debounce, esc } from "../core/util.js";
let A, view, msgsEl, inputEl, sendBtn, ctxEl, headEl;
const chat = core.newConversation();   // the conversation shown in the side bar
const ctx = { activeFile: true, selection: true, files: [] };

// ---------------------------------------------------------------- providers (defined in agentcore.js)
export const PROVIDERS = core.PROVIDERS;
const { keyFor, fetchModels } = core;
const curProvider = () => core.providerOf(null), curModel = () => core.modelOf(null);

export const CLIS = [
  { id: "claude", name: "Claude Code", pkg: "@anthropic-ai/claude-code", bin: "claude", note: "Anthropic's agentic coding CLI (sign in with your Claude account or API key)" },
  { id: "codex", name: "OpenAI Codex CLI", pkg: "@openai/codex", bin: "codex", note: "OpenAI's coding agent (ChatGPT sign-in or API key)" },
  { id: "copilot", name: "GitHub Copilot CLI", pkg: "@github/copilot", bin: "copilot", note: "Requires a GitHub Copilot subscription" },
  { id: "gemini", name: "Gemini CLI", pkg: "@google/gemini-cli", bin: "gemini", note: "Google's Gemini in the terminal" },
  { id: "opencode", name: "opencode", pkg: "opencode-ai", bin: "opencode", note: "Open-source terminal coding agent (any provider)" },
  { id: "qwen", name: "Qwen Code", pkg: "@qwen-code/qwen-code", bin: "qwen", note: "Alibaba's Qwen coding agent" },
  { id: "aider", name: "Aider", pip: "aider-chat", bin: "aider", note: "AI pair programming (pip)" },
];

export async function init(api) {
  await lazy.marked(); A = api; A.registerView("ai", build);
  core.init(A);
  Object.assign(chat.ui, { bubble: (m) => { const el = addBubble(m); if (el && !m.error) el.classList.add("streaming"); }, text: onText, tool: (m, tc) => m.el?.append(toolCard(tc)), toolDone, note, busy: setBusy, approve, drop: (m) => m.el?.remove() });
  aterm.init(A, { approve, cancelled: () => !!chat.stream?.cancelled });
  aiedit.start(() => !!A.term?.list?.().some((t) => t.alive && t.mode === "linux"));   // live-sync files that a terminal tool (Claude Code, Codex …) rewrites
  A.bus.on("ai:selection", (kind) => selectionAction(kind));
  A.bus.on("ai:terminal", (text) => askAboutTerminal(text));
  A.cmd.register({ id: "ai.new", title: "AI: New Chat", run: () => { A.showView("ai"); newChat(); } }); A.cmd.register({ id: "ai.focus", title: "AI: Focus Chat Input", run: () => { A.showView("ai"); inputEl?.focus(); } });
  A.cmd.register({ id: "ai.key", title: "AI: Set API Key…", run: () => setKey() }); A.cmd.register({ id: "ai.provider", title: "AI: Select Provider / Model…", run: pickProvider });
  A.cmd.register({ id: "ai.cli", title: "AI: Open Coding CLI (Claude Code, Codex, Copilot…)", run: cliMenu });
  A.cmd.register({ id: "ai.agent", title: "AI: Toggle Agent Mode", run: () => setMode(chat.mode === "agent" ? "chat" : "agent") });
  A.cmd.register({ id: "ai.export", title: "AI: Copy Chat as Markdown", run: exportChat });
  A.cmd.register({ id: "ai.clearHistory", title: "AI: Delete All Saved Chats", run: clearHistory });
  A.cmd.register({ id: "ai.fixProblems", title: "AI: Fix Problems in This File (Agent)", run: () => { A.showView("ai"); setMode("agent"); send("Check the problems (get_problems) reported for the open file and fix them. Re-check when done."); } });
}

/** Entry point for `cf ai …` in a terminal: prefill (or send) a prompt, optionally in agent mode. */
export async function external(text, { send: go = false, agent = false } = {}) {
  A.showView("ai"); await new Promise((r) => setTimeout(r, 60));
  if (agent) setMode("agent");
  if (!inputEl) return;
  inputEl.value = text; onInput();
  if (go) send(); else inputEl.focus();
}
function chatMarkdown() {
  return chat.messages.filter((m) => !m.error && (m.text || m.toolCalls?.length)).map((m) => (m.role === "user" ? "## You\n\n" + m.text : "## AI\n\n" + (m.text || "") + (m.toolCalls?.length ? "\n\n" + m.toolCalls.map((t) => `> tool: ${t.name} ${summarizeArgs(t.input)}`).join("\n") : ""))).join("\n\n");
}
async function exportChat() { if (!chat.messages.length) return A.toast("Nothing to copy yet"); await A.N.sys.clipboardSet(`# ${chat.title}\n\n` + chatMarkdown()); A.toast("Chat copied as Markdown", { kind: "success" }); }
async function clearHistory() {
  if (!(await A.confirm("Delete all saved AI chats on this device?", { okLabel: "Delete", danger: true }))) return;
  const dir = await chatDir(); let n = 0; for (const f of await A.N.fs.list(dir).catch(() => [])) if (f.n.endsWith(".json")) { await A.N.fs.rm(P.join(dir, f.n)).catch(() => {}); n++; }
  A.toast(`Deleted ${n} chat${n === 1 ? "" : "s"}`);
}

// ---------------------------------------------------------------- UI
function build(el) {
  view = el;
  headEl = h("div.ai-head");
  msgsEl = h("div.ai-msgs.selectable");
  ctxEl = h("div.ai-ctx");
  inputEl = h("textarea", { rows: 2, placeholder: "Ask anything…  (@ to add files, / for commands)", spellcheck: true, onkeydown: onKey, oninput: onInput });
  sendBtn = h("button.btn.primary.ai-send", { title: "Send", onclick: () => (chat.stream ? stop() : send()) }, icon("send"));
  el.append(h("div.view-head", h("span.title", "AI Assistant"), h("button.icon-btn", { title: "New chat", onclick: newChat }, icon("add")), h("button.icon-btn", { title: "History", onclick: history }, icon("history")), h("button.icon-btn", { title: "Coding CLIs", onclick: cliMenu }, icon("terminal")), h("button.icon-btn", { title: "AI settings (provider, API key, model, CLIs)", onclick: openSettings }, icon("settings-gear"))),
    (tabsEl = h("div.ai-tabs", { role: "tablist" })),
    (chatEl = h("div.ai-chat", headEl, msgsEl, h("div.ai-compose", ctxEl, h("div.ai-inputrow", inputEl, sendBtn)))),
    (cliEl = h("div.ai-cli-host.hidden")));
  renderTabs();
  renderHead(); renderCtx(); renderMsgs();
  A.ed.editorEvents.on("active", renderCtx); A.ed.editorEvents.on("selection", debounce(renderCtx, 300));
}
function renderHead() {
  if (!headEl) return;   // the chat view is built lazily; settings may change the provider before it exists
  const p = curProvider();
  headEl.replaceChildren(
    h("button.chip.ai-pill", { onclick: pickProvider, title: "Change provider / model" }, icon("sparkle"), ` ${p.label.split(" (")[0]} · ${curModel() || "model?"}`),
    h("button.icon-btn.ai-more", { title: "More", onclick: (e) => A.contextMenu([
      { label: "New chat", icon: "add", run: newChat }, { label: "History…", icon: "history", run: history }, { label: "Coding CLIs…", icon: "terminal", run: cliMenu },
      { label: "AI settings…", icon: "settings-gear", run: openSettings }, { label: "Quick provider / model…", icon: "sparkle", run: pickProvider }, { label: "Continue in the Agents window", icon: "agent", run: () => A.bus.emit("agents:adopt", chat) }, { label: "Copy chat as Markdown", icon: "copy", run: exportChat }], e.clientX, e.clientY) }, icon("kebab-horizontal")),
    h("div.ai-modes", ...[["chat", "Chat"], ["agent", "Agent"]].map(([m, l]) => h("button.chip" + (chat.mode === m ? ".on" : ""), { onclick: () => setMode(m), title: m === "agent" ? "The AI can read, edit files and run commands in your project (asks before changing things)" : "Ask questions with your code as context" }, l))));
}
function setMode(m) { chat.mode = m; renderHead(); A.toast(m === "agent" ? "Agent mode: the AI can use tools in your project" : "Chat mode", { timeout: 1500 }); }
function renderCtx() {
  const t = A.ed.activeTab(); const sel = A.ed.selectionText();
  const chips = [];
  if (t?.path && t.kind === "file") chips.push(h("span.chip.cchip" + (ctx.activeFile ? ".on" : ""), { onclick: () => { ctx.activeFile = !ctx.activeFile; renderCtx(); } }, icon("file"), P.base(t.path)));
  if (sel) chips.push(h("span.chip.cchip" + (ctx.selection ? ".on" : ""), { onclick: () => { ctx.selection = !ctx.selection; renderCtx(); } }, icon("selection"), `selection (${sel.split("\n").length} lines)`));
  for (const f of ctx.files) chips.push(h("span.chip.cchip.on", { onclick: () => { ctx.files = ctx.files.filter((x) => x !== f); renderCtx(); } }, icon("file"), P.base(f), " ✕"));
  chips.push(h("span.chip.cchip", { onclick: addFile }, icon("add"), "file"));
  ctxEl.replaceChildren(...chips);
}
async function addFile() {
  if (!A.ws.isOpen) return; const files = await A.ws.fileIndex();
  const r = await A.quickPick(files.map((f) => ({ label: P.base(f), description: P.dir("/" + f).slice(1), value: f })), { placeholder: "Attach a file as context" });
  if (r) { ctx.files.push(P.join(A.ws.root, r)); renderCtx(); }
}
function onInput() { inputEl.style.height = "auto"; inputEl.style.height = Math.min(160, inputEl.scrollHeight) + "px"; if (/(^|\s)@$/.test(inputEl.value)) { inputEl.value = inputEl.value.slice(0, -1); addFile(); } }
function onKey(e) { if (e.key === "Enter" && !e.shiftKey && !("ontouchstart" in window)) { e.preventDefault(); send(); } }

/** The gear: the full Settings page, scrolled to the AI section (provider, API keys, model, endpoints, coding CLIs). */
export async function openSettings() { const sv = await import("../ui/settingsview.js"); return sv.open("AI Assistant"); }

/** Providers / keys / model / coding CLIs, drawn inside the Settings page. */
export function renderSettings(box) {
  if (!A) return;
  const S = A.settings;
  const draw = async () => {
    const cur = S.get("ai.provider");
    const rows = [];
    for (const [id, p] of Object.entries(PROVIDERS)) {
      const has = p.key ? !!(await keyFor(p)) : true;
      const status = !p.key ? "no key needed" : has ? "key saved" : "no key";
      const base = p.baseSetting ? h("input", { type: "text", value: S.get(p.baseSetting), placeholder: "Base URL", onchange: (e) => S.set(p.baseSetting, e.target.value.trim()) }) : null;
      rows.push(h("div.ai-prov" + (id === cur ? ".cur" : ""),
        h("div.ai-prov-head", h("button.chip" + (id === cur ? ".on" : ""), { onclick: async () => { S.set("ai.provider", id); S.set("ai.model", ""); renderHead(); draw(); } }, id === cur ? "In use" : "Use"),
          h("span.ai-prov-name", p.label), h("span.muted.ai-prov-status" + (p.key && !has ? ".warn" : ""), status)),
        h("div.ai-prov-acts", ...(p.key ? [h("button.btn.small", { onclick: async () => { await setKey(id); draw(); } }, has ? "Replace key" : "Set key"),
          has && p.key && (await A.N.secret.has(p.key)) ? h("button.btn.small", { onclick: async () => { await A.N.secret.delete(p.key); A.toast("Key removed"); draw(); } }, "Remove") : null,
          p.help ? h("a.btn.small", { href: p.help, target: "_blank", rel: "noopener" }, "Get a key") : null] : []), base)));
    }
    const model = h("input", { type: "text", value: curModel(), placeholder: "Model id", onchange: (e) => { const m = e.target.value.trim(); S.state.aiModels = { ...(S.state.aiModels || {}), [S.get("ai.provider")]: m }; S.saveState(); S.set("ai.model", ""); renderHead(); } });
    const cliRows = CLIS.map((c) => h("div.ai-cli", h("div", h("div.ai-cli-name", c.name), h("div.muted", c.note)), h("button.btn.small", { onclick: () => launchCli(c) }, "Open in terminal")));
    box.replaceChildren(
      h("div.set-subhead", "Provider & API key"), ...rows,
      h("div.set-subhead", "Model"), h("div.ai-model-row", model, h("button.btn.small", { onclick: async () => { await pickModel(); draw(); } }, "Choose from list…")),
      h("div.set-subhead", "Coding CLIs (Claude Code, Codex, Copilot, Gemini…)"), h("p.muted.set-note", "Run in the Linux terminal. They edit your project files directly; CodeForge refreshes open files and Git status as they change."), ...cliRows);
  };
  draw();
}

export async function pickProvider() {
  const names = Object.entries(PROVIDERS).map(([id, p]) => ({ label: p.label, description: id === A.settings.get("ai.provider") ? "current" : "", value: id }));
  const id = await A.quickPick(names, { placeholder: "Select AI provider" }); if (!id) return;
  A.settings.set("ai.provider", id); A.settings.set("ai.model", ""); const p = PROVIDERS[id];
  if (p.key && !(await A.N.secret.has(p.key)) && !(p.fallbackKey && (await A.N.secret.has(p.fallbackKey)))) await setKey(id);
  await pickModel(); renderHead();
}
export async function setKey(id = A.settings.get("ai.provider")) {
  const p = PROVIDERS[id]; if (!p?.key) return A.toast("This provider needs no API key");
  const v = await A.prompt(`${p.label} API key${p.help ? "\nGet one: " + p.help : ""}`, { password: true, okLabel: "Save key", message: A.N.mode() === "web" ? "Kept in this browser." : "Kept encrypted on this device. It is only sent to this service." }); if (!v) return;
  await A.N.secret.set(p.key, v.trim()); A.toast("API key saved", { kind: "success" });
}
async function pickModel() {
  const p = curProvider(); let models = p.models;
  try { models = (await fetchModels(p)) || models; } catch { /* use defaults */ }
  const r = await A.quickPick([...models.map((m) => ({ label: m, value: m })), { label: "Enter a model id manually…", value: "__manual", icon: "edit" }], { placeholder: "Select model" }); if (!r) return;
  const m = r === "__manual" ? await A.prompt("Model id") : r; if (!m) return;
  A.settings.state.aiModels = { ...(A.settings.state.aiModels || {}), [A.settings.get("ai.provider")]: m }; A.settings.saveState(); A.settings.set("ai.model", ""); renderHead();
}
// ---------------------------------------------------------------- history
async function chatDir() { const d = P.join(A.settings.dataDir, "ai"); await A.N.fs.mkdir(d); return d; }
const saveChat = debounce(async () => { if (!chat.messages.length) return; try { await A.N.fs.writeText(P.join(await chatDir(), chat.id + ".json"), JSON.stringify(core.serialize(chat))); } catch { /* ignore */ } }, 800);
async function history() {
  const dir = await chatDir(); const items = [];
  for (const f of await A.N.fs.list(dir).catch(() => [])) { if (!f.n.endsWith(".json")) continue; try { const j = JSON.parse((await A.N.fs.readText(P.join(dir, f.n))).text); items.push({ label: j.title, description: new Date(j.created).toLocaleString(), value: j, m: j.created }); } catch { /* skip */ } }
  items.sort((a, b) => b.m - a.m); if (!items.length) return A.toast("No saved chats yet");
  const r = await A.quickPick(items, { placeholder: "Open previous chat" }); if (r) { if (chat.stream) stop(); Object.assign(chat, { id: r.id, title: r.title, created: r.created, messages: r.messages || [], allow: false, changes: new Map(r.changes || []) }); renderMsgs(); }
}
function newChat() { if (chat.stream) stop(); Object.assign(chat, { id: uid(), title: "New chat", messages: [], created: Date.now(), allow: false, changes: new Map() }); renderMsgs(); inputEl?.focus(); }

// ---------------------------------------------------------------- rendering
export function sanitize(html) {
  const t = document.createElement("template"); t.innerHTML = html;
  t.content.querySelectorAll("script,iframe,object,embed,style,link,meta,form,base").forEach((n) => n.remove());
  t.content.querySelectorAll("*").forEach((n) => { for (const a of [...n.attributes]) { if (/^on/i.test(a.name) || (/^(href|src|xlink:href)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name); } if (n.tagName === "A") { n.setAttribute("rel", "noopener"); } });
  return t.content;
}
export function renderMarkdown(text, host) {
  const html = window.marked ? window.marked.parse(text, { gfm: true, breaks: true }) : `<pre>${esc(text)}</pre>`;
  const frag = sanitize(html); host.replaceChildren(frag);
  host.querySelectorAll("a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); const u = a.getAttribute("href"); if (/^https?:/.test(u)) A.N.sys.openUrl(u); }));
  host.querySelectorAll("pre > code").forEach((code) => {
    const pre = code.parentElement; const lang = (code.className.match(/language-([\w+-]+)/) || [])[1] || ""; const src = code.textContent;
    pre.classList.add("ai-code");
    pre.prepend(h("div.ai-code-bar", h("span.muted.ai-code-lang", lang || "code"), h("span", { style: { flex: 1 } }),
      h("button.icon-btn", { title: "Copy", onclick: () => { A.N.sys.clipboardSet(src); A.toast("Copied", { timeout: 900 }); } }, icon("copy")),
      /^(sh|bash|shell|zsh|console)$/i.test(lang) ? h("button.icon-btn", { title: "Run in terminal", onclick: () => A.term.run(src.replace(/^\$ /gm, ""), { cwd: A.ws.root || undefined, title: "ai", reuse: false }) }, icon("play")) : null,
      h("button.icon-btn", { title: "Insert at cursor", onclick: () => A.ed.insertText(src) }, icon("insert")),
      h("button.icon-btn", { title: "More ways to apply…", onclick: (e) => applyMenu(src, lang, e.clientX, e.clientY) }, icon("diff"))));
    const edit = parseEdit(src);
    if (edit) { pre.dataset.file = edit.path; pre.querySelector(".ai-code-bar").prepend(h("button.btn.small.primary.ai-apply", { title: `Apply to ${edit.path}`, onclick: (e) => { const b = e.currentTarget; applyEdit(edit).then((ok) => { if (ok) { b.textContent = "Applied ✓"; b.disabled = true; } }); } }, icon("check"), " Apply")); }
  });
}

// ---------------------------------------------------------------- applying AI code to files (works with every model: no tool support needed)
// A fenced block whose first line is `FILE: path` is a change to that file: either the complete new content, or SEARCH/REPLACE blocks.
const FILE_RE = /^\s*(?:\/\/|#|--|;|<!--|\/\*)?\s*(?:FILE|PATH|File|Path)\s*[:=]\s*([^\s*]+?)\s*(?:-->|\*\/)?\s*$/;
export function parseEdit(src) {
  const lines = String(src).replace(/\r\n/g, "\n").split("\n");
  const m = FILE_RE.exec(lines[0] || ""); if (!m) return null;
  const path = m[1].replace(/^["'`]|["'`]$/g, "");
  const rest = lines.slice(1).join("\n");
  if (/^<{5,9} SEARCH\s*$/m.test(rest)) {
    const edits = []; const re = /^<{5,9} SEARCH\s*\n([\s\S]*?)\n?^={5,9}\s*\n([\s\S]*?)\n?^>{5,9} REPLACE\s*$/gm; let x;
    while ((x = re.exec(rest))) edits.push({ search: x[1], replace: x[2] });
    return edits.length ? { path, edits } : null;
  }
  return { path, content: rest.replace(/\n$/, "") };
}
/** every path-tagged fenced block of a reply */
export function extractEdits(text) {
  const out = []; const re = /```[^\n]*\n([\s\S]*?)```/g; let m;
  while ((m = re.exec(String(text || "")))) { const e = parseEdit(m[1]); if (e) out.push(e); }
  return out;
}
/** returns { text } or { error } */
export function planText(oldText, ed) {
  if (ed.content != null) return { text: ed.content.endsWith("\n") || !ed.content ? ed.content : ed.content + "\n" };
  let text = oldText;
  for (const { search, replace } of ed.edits) {
    if (!search.trim()) { text = text ? text.replace(/\n?$/, "\n") + replace + "\n" : replace + "\n"; continue; }
    const i = text.indexOf(search);
    if (i >= 0) { text = text.slice(0, i) + replace + text.slice(i + search.length); continue; }
    // whitespace-tolerant: same lines, ignoring indentation / trailing spaces
    const tl = text.split("\n"), sl = search.split("\n"); const norm = (x) => x.trim(); let hit = -1;
    for (let k = 0; k + sl.length <= tl.length && hit < 0; k++) { let okk = true; for (let j = 0; j < sl.length; j++) if (norm(tl[k + j]) !== norm(sl[j])) { okk = false; break; } if (okk) hit = k; }
    if (hit < 0) return { error: `Could not find the text to replace in ${ed.path}: “${search.split("\n")[0].trim().slice(0, 60)}”. The file may have changed.` };
    const ind = (tl[hit].match(/^\s*/) || [""])[0], sInd = (sl[0].match(/^\s*/) || [""])[0];
    const rl = replace.split("\n").map((l) => (l.trim() ? ind + (l.startsWith(sInd) ? l.slice(sInd.length) : l.trimStart()) : l));
    tl.splice(hit, sl.length, ...rl); text = tl.join("\n");
  }
  return { text };
}
/** line diff with 3 lines of context (Myers-lite LCS; very large files fall back to a block replace) */
export function lineDiff(a, b) {
  const x = a.split("\n"), y = b.split("\n"); let pre = 0; while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let sx = x.length, sy = y.length; while (sx > pre && sy > pre && x[sx - 1] === y[sy - 1]) { sx--; sy--; }
  const mid = (arr, n) => arr.slice(pre, n); const ma = mid(x, sx), mb = mid(y, sy);
  const ops = [];
  if (ma.length * mb.length > 4e6) { ma.forEach((l) => ops.push(["-", l])); mb.forEach((l) => ops.push(["+", l])); }
  else {
    const n = ma.length, m = mb.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = ma[i] === mb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0; while (i < n && j < m) { if (ma[i] === mb[j]) { ops.push([" ", ma[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) ops.push(["-", ma[i++]]); else ops.push(["+", mb[j++]]); }
    while (i < n) ops.push(["-", ma[i++]]); while (j < m) ops.push(["+", mb[j++]]);
  }
  const head = x.slice(Math.max(0, pre - 3), pre).map((l) => [" ", l]), tail = x.slice(sx, sx + 3).map((l) => [" ", l]);
  return [...head, ...ops, ...tail];
}
export function reviewBody(path, oldText, newText) {
  const box = h("div.ai-diff.selectable"); const ops = lineDiff(oldText, newText); let n = 0;
  box.append(h("div.ai-diff-file", path));
  for (const [k, l] of ops) { if (++n > 400) { box.append(h("div.muted", "… diff truncated")); break; } box.append(h("div." + (k === "+" ? "add" : k === "-" ? "del" : "ctxl"), (k === " " ? "  " : k + " ") + l)); }
  return box;
}
/** Puts `text` into `full` the native way: an open document is patched in place (cursor, folds and undo history stay, changed lines flash) and saved;
 *  a closed file is opened first so the change is visible, then patched. `bom` only matters for files that are not open. */
async function writeEdited(full, text, { exists, bom = false, source = "ai", follow = true } = {}) {
  if (exists && !A.ed.getDoc(full) && follow) await A.ed.openFile(full, { preview: true, focus: false, reveal: false }).catch(() => {});
  const doc = A.ed.getDoc(full);
  if (doc?.model) { A.ed.patchDoc(full, text, { source, reveal: true }); await A.ed.save(full); }
  else { await A.N.fs.mkdir(P.dir(full)); await A.N.fs.writeText(full, text, { bom }); A.ws.emit("changed", new Set([P.dir(full)])); if (follow) A.ed.openFile(full, { preview: !exists, focus: false }).catch(() => {}); }
  A.bus.emit("fs:docreload", full);
}
/** Apply one path-tagged change. `review`: show it first (skipped when the "apply automatically" setting is on). Returns true when written. */
export async function applyEdit(ed, { review = true } = {}) {
  try {
    if (!A.ws.isOpen) { A.toast("Open a project folder first", { kind: "warn" }); return false; }
    const full = rel(ed.path); const exists = await A.N.fs.exists(full);
    const doc = A.ed.getDoc(full); let oldText = "", bom = false;
    if (exists) { if (doc?.model) oldText = doc.model.getValue(); else { const r = await A.N.fs.readText(full); if (r.text == null) throw new Error("Cannot read " + ed.path + " (binary or too large)"); oldText = r.text; bom = r.bom; } }
    const plan = planText(oldText, ed); if (plan.error) { A.toast(plan.error, { kind: "error", timeout: 6000 }); return false; }
    if (plan.text === oldText) { A.toast("Already up to date: " + ed.path, { timeout: 1800 }); return true; }
    let text = plan.text;
    if (review && !A.settings.get("ai.autoApply")) {
      if (A.settings.get("ai.review") === "dialog") {
        const r = await A.modal({ title: `${exists ? "Apply changes to" : "Create"} ${P.rel(A.ws.root, full)}`, width: 640, className: "tall", body: reviewBody(P.rel(A.ws.root, full), oldText, plan.text), buttons: [{ label: "Cancel", value: false }, { label: exists ? "Apply" : "Create file", primary: true, value: true }] });
        if (r !== true) return false;
      } else {
        const res = await aiedit.review({ path: full, oldText, newText: plan.text, exists, title: P.rel(A.ws.root, full) });   // real diff editor: revert single changes, edit, apply
        if (!res) return false; text = res.text;
        if (text === oldText) { A.toast("No changes applied", { timeout: 1600 }); return false; }
      }
    }
    await writeEdited(full, text, { exists, bom });
    A.toast(`${exists ? "Applied to" : "Created"} ${P.rel(A.ws.root, full)}`, { kind: "success", timeout: 2200 });
    return true;
  } catch (e) { A.toastError(e); return false; }
}
async function applyAll(edits) {
  if (!edits.length) return;
  if (!A.settings.get("ai.autoApply")) {
    const body = h("div", h("p.modal-text", `Apply ${edits.length} change${edits.length === 1 ? "" : "s"} to your project?`), h("ul.ai-apply-list", ...edits.map((e) => h("li", e.path, h("span.muted", e.edits ? ` · ${e.edits.length} edit${e.edits.length === 1 ? "" : "s"}` : " · whole file")))));
    if ((await A.modal({ title: "Apply all", width: 460, body, buttons: [{ label: "Cancel", value: false }, { label: "Apply all", primary: true, value: true }] })) !== true) return;
  }
  let n = 0; for (const e of edits) if (await applyEdit(e, { review: false })) n++;
  if (edits.length > 1) A.toast(`Applied ${n} of ${edits.length} changes`, { kind: n === edits.length ? "success" : "warn" });
}

function applyMenu(src, lang, x, y) {
  const t = A.ed.activeTab(); const hasSel = !!A.ed.selectionText();
  A.contextMenu([
    { label: "Insert at cursor", icon: "insert", disabled: !t?.doc?.model, run: () => A.ed.insertText(src) },
    { label: "Replace selection", icon: "replace", disabled: !hasSel, run: () => A.ed.replaceSelection(src) },
    { label: "Replace whole file", icon: "file", disabled: !t?.doc?.model, run: async () => { const d = t.doc; if (await A.confirm(`Replace the entire contents of ${d.name}?`, { okLabel: "Replace" })) d.model.pushEditOperations([], [{ range: d.model.getFullModelRange(), text: src }], () => null); } },
    { label: "Show diff vs. file", icon: "diff", disabled: !t?.doc?.model, run: () => A.ed.openDiff("AI suggestion", t.doc.model.getValue(), src, t.doc.model.getLanguageId()) },
    { label: "Save as new file…", icon: "new-file", run: async () => { const n = await A.prompt("File name", { value: "snippet." + (lang || "txt") }); if (n && A.ws.isOpen) { const p = await A.ws.createFile(A.ws.root, n, src); A.ed.openFile(p); } } },
  ], x, y);
}
function renderMsgs() {
  msgsEl.replaceChildren();
  if (!chat.messages.length) { msgsEl.append(welcome()); return; }
  for (const m of chat.messages) addBubble(m);
  msgsEl.scrollTop = msgsEl.scrollHeight;
}
function welcome() {
  const p = curProvider(); const needKey = h("div.ai-needkey", { hidden: true });
  keyFor(p).then((k) => {   // nothing works without a key: offer the way to get one instead of an error after the first question
    if (k) return; needKey.hidden = false; const url = (p.help || "").match(/https?:\/\/\S+/)?.[0];
    needKey.replaceChildren(h("p", `To start, connect ${p.label.split(" (")[0]}. It gives you a key, a long password for this app.`), h("div.ai-needkey-acts", h("button.btn.primary", { onclick: async () => { await setKey(); renderMsgs(); } }, "Enter key"), url ? h("button.btn", { onclick: () => A.N.sys.openUrl(url) }, "Get a key") : null, h("button.btn", { onclick: async () => { await pickProvider(); renderMsgs(); } }, "Use another service")));
  }).catch(() => {});
  return h("div.ai-welcome", icon("sparkle", "big"), h("div", { style: { fontWeight: 600, fontSize: "calc(14px * var(--fz))" } }, "Ask about your code"), h("div.muted", `Using ${p.label} · ${curModel() || "no model"}`),
    h("div.ai-suggest", ...["Explain this file", "Find bugs in this file", "Write tests for this", "Add comments"].map((t) => h("button.chip", { onclick: () => { inputEl.value = t; send(); } }, t))),
    h("div.muted", { style: { fontSize: "calc(12px * var(--fz))" } }, "In Agent mode the AI can also change files and run commands. It asks you first."), needKey);
}
function addBubble(m) {
  if (m.role === "tool") return null;
  const el = h("div.ai-msg." + m.role);
  if (m.role === "user") { el.append(h("div.ai-text", m.text)); if (m.ctx?.length) el.append(h("div.ai-ctxline", ...m.ctx.map((c) => h("span.chip", c)))); }
  else { const body = h("div.ai-md"); renderMarkdown(m.text || "", body); el.append(body); for (const tc of m.toolCalls || []) el.append(toolCard(tc)); if (!m.error) el.append(msgActions(m)); }
  msgsEl.append(el); m.el = el; return el;
}
function msgActions(m) {
  const edits = extractEdits(m.text);
  return h("div.ai-actions",
    edits.length > 1 ? h("button.btn.small.primary", { title: "Apply every file change in this reply", onclick: () => applyAll(edits) }, icon("check-all"), ` Apply all (${edits.length})`) : null,
    h("button.icon-btn", { title: "Copy reply", onclick: () => { A.N.sys.clipboardSet(m.text || ""); A.toast("Copied", { timeout: 900 }); } }, icon("copy")),
    h("button.icon-btn", { title: "Regenerate", onclick: () => regenerate(m) }, icon("refresh")),
    h("button.icon-btn", { title: "Report this reply", "aria-label": "Report this reply", onclick: () => reportReply(A, { text: m.text, provider: core.providerId(chat), model: curModel() }) }, icon("report")));
}
async function regenerate(m) {
  if (chat.stream) return; const i = chat.messages.indexOf(m); if (i < 0) return;
  // drop this reply (and anything after it) and ask again
  chat.messages.splice(i); renderMsgs(); await runTurn();
}
function toolCard(tc) {
  const el = h("div.ai-tool", { dataset: { id: tc.id } }, icon(/^(terminal_|install_packages|setup_environment|environment_status|run_command)/.test(tc.name) ? "terminal" : "tools"), h("span.ai-tool-name", tc.name), h("span.muted.ai-tool-args", summarizeArgs(tc.input)), h("span.ai-tool-status", tc.result ? (tc.result.isError ? "✗" : "✓") : "…"));
  el.addEventListener("click", () => { const d = el.querySelector(".ai-tool-detail"); if (d) return d.remove(); el.append(h("pre.ai-tool-detail", JSON.stringify(tc.input, null, 2).slice(0, 2000) + (tc.result ? "\n→ " + String(tc.result.output).slice(0, 2000) : ""))); });
  tc.el = el; return el;
}
const summarizeArgs = (i) => Object.values(i || {}).map((v) => String(v).replace(/\s+/g, " ").slice(0, 40)).join(", ").slice(0, 70);

// ---------------------------------------------------------------- context & sending
async function buildContext() {
  const parts = [], labels = []; let budget = 120_000;
  const add = (path, text, label) => { if (budget <= 0) return; const t = text.length > 40_000 ? text.slice(0, 40_000) + "\n… [truncated]" : text; budget -= t.length; parts.push(`<file path="${A.ws.isOpen && P.inside(A.ws.root, path) ? P.rel(A.ws.root, path) : path}">\n${t}\n</file>`); labels.push(label); };
  const t = A.ed.activeTab(); const sel = A.ed.selectionText();
  if (ctx.selection && sel && t?.path) { parts.push(`<selection path="${t.path ? (A.ws.isOpen ? P.rel(A.ws.root, t.path) : t.path) : ""}">\n${sel}\n</selection>`); labels.push("selection"); }
  if (ctx.activeFile && t?.doc?.model) add(t.path, t.doc.model.getValue(), P.base(t.path));
  for (const f of ctx.files) { if (f === t?.path) continue; try { const r = await A.N.fs.readText(f); if (r.text != null) add(f, r.text, P.base(f)); } catch { /* skip */ } }
  return { text: parts.join("\n"), labels };
}
const SLASH = { "/explain": "Explain the code clearly, step by step.", "/fix": "Find and fix the bug(s). Show the corrected code and explain the cause.", "/tests": "Write thorough unit tests for this code using the project's test framework (or a sensible default).", "/docs": "Add concise documentation comments to this code.", "/refactor": "Refactor this code for readability and maintainability without changing behaviour.", "/optimize": "Suggest and apply performance optimizations." };
async function send(textOverride) {
  if (chat.stream) return;
  let text = (textOverride ?? inputEl.value).trim(); if (!text) return;
  const p = curProvider(); const k = await keyFor(p);
  if (!k) { if (await A.confirm(`No API key for ${p.label}. Add one now?`, { okLabel: "Add key" })) { await setKey(A.settings.get("ai.provider")); } return; }
  if (!curModel()) { await pickModel(); if (!curModel()) return; }
  const first = text.split(/\s/)[0];
  if (first === "/agent" || first === "/chat") { inputEl.value = ""; setMode(first.slice(1)); const rest = text.slice(first.length).trim(); if (!rest) return; text = rest; }
  else if (SLASH[first]) text = SLASH[first] + text.slice(first.length);
  if (first === "/clear") { inputEl.value = ""; return newChat(); }
  const c = await buildContext();
  const user = { role: "user", text, apiText: (c.text ? c.text + "\n\n" : "") + text, ctx: c.labels };
  chat.messages.push(user); if (chat.title === "New chat") chat.title = text.slice(0, 50);
  inputEl.value = ""; inputEl.style.height = "auto"; msgsEl.querySelector(".ai-welcome")?.remove(); addBubble(user);
  await runTurn();
}

function onText(m, t, done) {
  const body = m.el?.querySelector(".ai-md"); if (!body) return;
  renderMarkdown(done ? t : t + "▍", body); msgsEl.scrollTop = msgsEl.scrollHeight;
  if (!done) return;
  m.el.classList.remove("streaming");
  if (chat.mode === "chat" && !chat.stream?.cancelled && A.settings.get("ai.autoApply")) { const eds = extractEdits(m.text); if (eds.length) applyAll(eds); }
}
function toolDone(tc) { const st = tc.el?.querySelector(".ai-tool-status"); if (st) st.textContent = tc.result.isError ? "✗" : "✓"; }
async function runTurn() { try { await core.runTurn(chat, { reviewBody }); } finally { refreshActions(); saveChat(); msgsEl.scrollTop = msgsEl.scrollHeight; } }
/** The buttons under a reply depend on its final text ("Apply all"), so they are drawn again once it is complete. */
function refreshActions() { const m = chat.messages[chat.messages.length - 1]; if (m?.role !== "assistant" || m.error || !m.el) return; m.el.querySelector(".ai-actions")?.replaceWith(msgActions(m)); }
const note = (t) => { let n = msgsEl?.querySelector(".ai-note"); if (!t) return n?.remove(); if (!n) { n = h("div.ai-note.muted"); msgsEl.append(n); } n.textContent = t; msgsEl.scrollTop = msgsEl.scrollHeight; };
function setBusy(b) { sendBtn.replaceChildren(icon(b ? "debug-stop" : "send")); sendBtn.title = b ? "Stop" : "Send"; }
function stop() { core.stop(chat); }

// ---------------------------------------------------------------- agent tools
const rel = (p) => { if (!A.ws.isOpen) throw new Error("No project open"); const full = P.norm(String(p).startsWith("/") ? p : P.join(A.ws.root, p || ".")); if (!P.inside(A.ws.root, full)) throw new Error("Path outside the project: " + p); return full; };
function diffView(oldS, newS) {
  const box = h("div.ai-diff.selectable");
  for (const l of String(oldS).split("\n").slice(0, 60)) box.append(h("div.del", "- " + l));
  for (const l of String(newS).split("\n").slice(0, 60)) box.append(h("div.add", "+ " + l));
  return box;
}
/** Approval dialog of the side bar (the Agents window shows its own, inside the session). */
async function approve(title, detail, { diff, body: ready, force = false } = {}) {
  if (!force && (!A.settings.get("ai.agentConfirm") || chat.allow)) return true;
  const body = ready || (diff ? diffView(diff.old, diff.new) : h("pre.selectable", { style: { whiteSpace: "pre-wrap", maxHeight: "50vh", overflow: "auto", font: "calc(12px * var(--fz)) var(--mono)", margin: 0 } }, detail));
  const r = await A.modal({ title, width: 600, className: "tall", body, buttons: [{ label: "Reject", value: false, danger: true }, ...(force ? [] : [{ label: "Allow all in this chat", value: "all" }]), { label: "Allow", value: true, primary: true }] });
  if (r === "all") { chat.allow = true; return true; }
  return r === true;
}

// ---------------------------------------------------------------- editor selection actions
async function selectionAction(kind) {
  A.showView("ai"); const sel = A.ed.selectionText(); if (!sel) return A.toast("Select some code first", { kind: "warn" }); ctx.selection = true; ctx.activeFile = false; renderCtx();
  if (kind === "explain") return send("Explain this selected code.");
  if (kind === "fix") return send("Find and fix any bugs in the selected code. Reply with the corrected code in one code block, then a short explanation.");
  const ins = await A.prompt("What should the AI change?", { okLabel: "Go", placeholder: "e.g. convert to async/await" }); if (ins) send(`Edit the selected code: ${ins}\nReply with only the full replacement code in a single code block.`);
}

async function askAboutTerminal(text) {
  const excerpt = String(text || "").trim().slice(-12000);
  if (!excerpt) return A.toast("Select terminal output first", { kind: "warn" });
  A.showView("ai"); setMode("chat");
  await new Promise((r) => setTimeout(r, 40));
  send(`Explain this terminal output and help me resolve any error. Start with the likely cause, then give safe, specific next steps.\n\n\`\`\`text\n${excerpt}\n\`\`\``);
}

// ---------------------------------------------------------------- tabs in the AI side bar: Chat | Claude Code | Codex | Gemini | Copilot
// Each CLI tab is the real tool running in its own Linux terminal inside this side bar (installed on first use), next to CodeForge's own chat.
let tabsEl, chatEl, cliEl, aiTab = "chat"; const cliTerms = new Map();   // cli id -> { t, el }
// Keep every bundled CLI available in the tab picker; new entries only need to be added to CLIS.
const ALL_CLIS = CLIS.map((c) => c.id);
// Which CLI tabs are shown: those whose extension is installed (Claude Code, Codex …) plus the ones added with the + button.
const extClis = new Set();
const userClis = () => (A.settings.state.aiTabs ||= []);
const shownClis = () => ALL_CLIS.filter((id) => extClis.has(id) || userClis().includes(id) || cliTerms.has(id));
export function extTab(id, on, extName) {
  if (on) { const fresh = !extClis.has(id); extClis.add(id); if (fresh && extName && tabsEl) A.toast(`${extName}: added to the AI side bar as a tab (runs the CLI in a Linux terminal)`); } else extClis.delete(id);
  if (!on && aiTab === id && !shownClis().includes(id)) selectTab("chat"); else renderTabs();
}
function tabMenu(e) {
  const r = e.currentTarget.getBoundingClientRect(); const u = userClis();
  A.contextMenu(ALL_CLIS.map((id) => { const c = CLIS.find((x) => x.id === id); const fromExt = extClis.has(id), on = fromExt || u.includes(id);
    return { label: (on ? "✓ " : "") + c.name + (fromExt ? "  (from extension)" : ""), disabled: fromExt, run: () => { if (on) { A.settings.state.aiTabs = u.filter((x) => x !== id); if (aiTab === id) { closeCli(id); selectTab("chat"); } } else { u.push(id); } A.settings.saveState(); renderTabs(); if (!on) selectTab(id); } }; }), r.left, r.bottom + 4);
}
function renderTabs() {
  if (!tabsEl) return;
  const mk = (id, label) => h("button.ai-tab" + (aiTab === id ? ".on" : ""), { role: "tab", dataset: { tab: id }, onclick: () => selectTab(id), oncontextmenu: (e) => { e.preventDefault(); if (id !== "chat" && cliTerms.has(id)) A.contextMenu([{ label: "Restart " + label, icon: "refresh", run: () => { closeCli(id); selectTab(id); } }, { label: "Close " + label, icon: "close", run: () => { closeCli(id); selectTab("chat"); } }], e.clientX, e.clientY); } },
    label, cliTerms.has(id) ? h("span.ai-tab-dot", { title: "running" }) : null);
  tabsEl.replaceChildren(mk("chat", "Chat"), ...shownClis().map((id) => { const c = CLIS.find((x) => x.id === id); return c ? mk(id, c.name.replace(/^OpenAI | CLI$|^GitHub /g, "")) : null; }).filter(Boolean),
  h("button.ai-tab.ai-tab-add", { title: "Add or remove a coding CLI tab", "aria-label": "Add coding CLI tab", onclick: tabMenu }, icon("add")));
}
function closeCli(id) { const c = cliTerms.get(id); if (!c) return; cliTerms.delete(id); try { A.term.closeTerm(c.t.id); } catch { /* gone */ } c.el.remove(); renderTabs(); }
export async function selectTab(id) {
  if (!tabsEl) return;
  aiTab = id; renderTabs();
  chatEl.classList.toggle("hidden", id !== "chat"); cliEl.classList.toggle("hidden", id === "chat");
  if (id === "chat") return;
  for (const [k, c] of cliTerms) c.el.classList.toggle("hidden", k !== id);
  if (cliTerms.has(id)) { setTimeout(() => cliTerms.get(id)?.t.xt.focus(), 50); return; }
  const def = CLIS.find((x) => x.id === id);
  const note = (...kids) => { cliEl.querySelector(".ai-cli-note")?.remove(); const n = h("div.ai-cli-note", ...kids); cliEl.append(n); return n; };
  if (A.N.mode() === "web") { note(h("b", def.name), h("p", "Coding CLIs run in the Android app's Linux terminal. The browser version has no Linux environment, so use the Chat tab here.")); return; }
  const st = await A.N.env.status().catch(() => ({ installed: false }));
  if (!st.installed) { note(h("b", def.name), h("p", `${def.name} runs in CodeForge's Linux environment (it needs Node.js and npm). Set it up once, then this tab starts it for you.`), h("button.btn.primary", { onclick: async () => (await A.feat("env")).wizard() }, "Set up Linux")); return; }
  cliEl.querySelector(".ai-cli-note")?.remove();
  const el = h("div.ai-cli-term"); cliEl.append(el);
  const t = await A.term.createEmbedded(el, { cwd: A.ws.root || undefined, mode: "linux", title: def.bin, line: `cf run ${def.bin}` });
  if (!t) { el.remove(); note(h("b", def.name), h("p", "Could not start a Linux terminal.")); return; }
  t.onClose = () => { if (cliTerms.get(id)?.t === t) { cliTerms.delete(id); el.remove(); renderTabs(); if (aiTab === id) selectTab("chat"); } };
  cliTerms.set(id, { t, el }); renderTabs(); if (aiTab !== id) el.classList.add("hidden"); else t.xt.focus();
}

// ---------------------------------------------------------------- coding CLIs (real Claude Code / Codex / Copilot CLI inside the Linux terminal)
async function cliMenu(e) {
  const r = await A.quickPick(CLIS.map((c) => ({ label: c.name, description: c.note, value: c, icon: "terminal" })), { placeholder: "Open a coding CLI in the terminal (installs it on first use)" }); if (!r) return;
  return launchCli(r);
}
async function launchCli(r) {
  const st = await A.N.env.status(); if (!st.installed) { if (await A.confirm(`${r.name} runs in the Linux environment (needs node/npm). Set it up now?`, { okLabel: "Set up" })) (await A.feat("env")).wizard(); return; }
  const line = `cf run ${r.bin}`;   // cf installs the CLI on first use; keeps the typed command short
  await A.term.run(line, { cwd: A.ws.root || undefined, title: r.bin, mode: "linux", reuse: false });
}
