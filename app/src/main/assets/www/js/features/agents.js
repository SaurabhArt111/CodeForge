// The Agents window: a full-screen place for AI agents, next to the editor. Every session is one task with its own project folder,
// agent, model, permissions, terminals and list of changed files. Sessions run side by side and keep going while you edit or leave the app.
// Modelled on the Agents window of VS Code (session list, needs-attention first, changes per session), drawn for touch.
import { h, icon, P, debounce, relTime, isMobile, uid } from "../core/util.js";
import * as core from "./agentcore.js";
import * as ai from "./ai.js";
import * as aterm from "./agentterm.js";
import { reportReply } from "./report.js";
import * as guide from "../ui/guide.js";

let A, root, listEl, mainEl, changesEl, countEls = [];
const sessions = new Map();        // id -> session (a conversation of agentcore.js plus the fields below)
let current = null;                // id | "new"
let on = false, loaded = null, filter = "", showArchived = false, showChanges = false;
const MAX_PARALLEL = 4;

const MODES = [["agent", "Build", "Changes files and runs commands"], ["plan", "Plan", "Reads your project and proposes steps, changes nothing"], ["chat", "Ask", "Answers questions, without tools"]];
const PERMS = [["ask", "Ask me first", "You approve every change and command"], ["edits", "Edit files freely", "Commands still need your OK"], ["all", "Work on its own", "Only risky commands need your OK"]];
const label = (list, id) => list.find((x) => x[0] === id)?.[1] || id;
const draft = { text: "", root: null, agent: "codeforge", mode: "agent", perm: "ask" };

export const isOn = () => on;
export async function init(api) {
  A = api; core.init(A);
  A.cmd.register({ id: "agents.open", title: "Open Agents Window", category: "View", icon: "agent", keys: "Ctrl+Alt+A", run: () => open() });
  A.cmd.register({ id: "agents.new", title: "Agents: New Session", category: "AI", icon: "new-session", run: () => open({ session: "new" }) });
  A.bus.on("agents:open", (o) => open(o)); A.bus.on("agents:adopt", (chat) => adopt(chat));
  window.addEventListener("pagehide", () => { for (const s of sessions.values()) if (s.dirty) write(s); });
  load().then(badge);
}

// ---------------------------------------------------------------- storage
const dir = () => P.join(A.settings.dataDir, "agents");
const fileOf = (s) => P.join(dir(), s.id + ".json");
function load() {
  return (loaded ||= (async () => {
    await A.N.fs.mkdir(dir()).catch(() => {});
    for (const f of await A.N.fs.list(dir()).catch(() => [])) {
      if (!f.n.endsWith(".json")) continue;
      try {
        const j = JSON.parse((await A.N.fs.readText(P.join(dir(), f.n))).text);
        if (sessions.has(j.id)) continue;
        const s = make({ ...j, changes: new Map(j.changes || []) });
        if (s.status === "working" || s.status === "needs") { s.status = "stopped"; s.interrupted = true; }   // the app was closed while it worked
        if (s.kind === "cli" && s.status !== "archived") s.status = "ended";
      } catch { /* unreadable file */ }
    }
  })());
}
function write(s) { s.dirty = false; return A.N.fs.writeText(fileOf(s), JSON.stringify({ ...core.serialize(s), kind: s.kind, cli: s.cli, status: s.status, seen: s.seen, archived: s.archived, perm: s.perm })).catch(() => {}); }
const saveSoon = (s) => { s.dirty = true; (s._save ||= debounce(() => write(s), 700))(); };
function make(o) {
  const s = core.newConversation({ kind: "agent", cli: null, status: "idle", seen: true, archived: false, pending: null, follow: false, ...o });
  s.owner = s.id; s.updated = o.updated || Date.now();
  s.ui = {
    bubble: (m) => { if (current === s.id) { msgsEl?.querySelectorAll(".ai-actions").forEach((x) => { if (s.messages.indexOf(m) > 0 && x.parentElement === s.messages[s.messages.indexOf(m) - 1].el) x.remove(); }); addMessage(s, m); } saveSoon(s); }, drop: (m) => m.el?.remove(),
    text: (m, t, done) => { if (current === s.id) paintText(m, t, done); if (done) saveSoon(s); },
    tool: (m, tc) => { if (current === s.id) addStep(s, m, tc); setActivity(s, stepLabel(tc)); }, toolDone: (tc) => { paintStep(tc); saveSoon(s); },
    note: (t) => { s.note = t; if (current === s.id) paintNote(s); }, busy: () => {}, changed: () => { refreshChanges(s); saveSoon(s); },
    approve: (title, detail, opts) => ask(s, title, detail, opts),
  };
  sessions.set(s.id, s); return s;
}

// ---------------------------------------------------------------- state
const running = () => [...sessions.values()].filter((s) => s.status === "working" || s.status === "needs");
const waiting = () => [...sessions.values()].filter((s) => s.status === "needs");
function setStatus(s, st) {
  s.status = st; s.updated = Date.now(); if (st !== "working") s.activity = "";
  saveSoon(s); renderList(); if (current === s.id) renderHead(s); badge();
}
function setActivity(s, text) { s.activity = text; const el = listEl?.querySelector(`[data-id="${s.id}"] .ag-sub`); if (el) el.textContent = subLine(s); if (current === s.id) paintNote(s); A.N.jobs.update("agent-" + s.id, text).catch(() => {}); }
function badge() {
  const n = waiting().length, r = running().length;
  for (const b of document.querySelectorAll(".ag-badge")) { b.textContent = n || r || ""; b.classList.toggle("hidden", !(n || r)); b.classList.toggle("needs", !!n); }
  if (r) A.status.item("agents", { side: "left", priority: 2, ic: n ? "comment-unresolved" : "agent", text: n ? `${n} waiting for you` : `${r} working`, title: "Open the Agents window", cls: n ? "ag-wait" : "", onClick: () => open(n ? { session: waiting()[0].id } : {}) }); else A.status.remove("agents");
  for (const el of countEls) el();
}

// ---------------------------------------------------------------- window
function build() {
  listEl = h("nav.ag-list", { "aria-label": "Sessions" }); mainEl = h("section.ag-main"); changesEl = h("aside.ag-changes", { "aria-label": "Changed files" });
  root = h("div#agents.hidden", { role: "dialog", "aria-label": "Agents" },
    h("header.ag-head",
      h("button.tm-btn.ag-back", { title: "Back", "aria-label": "Back", onclick: () => handleBack() }, icon("arrow-left")),
      h("span.ag-title", icon("agent"), "Agents"), h("span.spacer"),
      h("button.tm-btn", { title: "How the Agents window works", "aria-label": "How the Agents window works", onclick: () => tour() }, icon("question")),
      h("button.tm-btn", { title: "AI settings: provider, API key, model", "aria-label": "AI settings", onclick: () => { close(); ai.openSettings(); } }, icon("settings-gear")),
      h("button.tm-ide", { title: "Back to the editor (agents keep working)", onclick: () => close() }, icon("code"), h("span", "Editor"))),
    h("div.ag-body", listEl, mainEl, changesEl));
  document.body.append(root);
  window.addEventListener("resize", () => { if (on) syncLayout(); });
}
export async function open({ session, text } = {}) {
  if (!root) build();
  const first = !on; on = true; root.classList.remove("hidden"); document.body.classList.add("agents-mode");
  if (first) A.bus.emit("sidebar:close");
  await load();
  if (text != null) { draft.text = text; session = "new"; }
  if (session === "new" || (session && sessions.has(session))) select(session);
  else if (current && (current === "new" || sessions.has(current)) && !isMobile()) select(current);
  else if (!sessions.size) select("new");
  else if (isMobile()) { current = null; renderList(); syncLayout(); }
  else select(ordered()[0]?.id || "new");
  A.bus.emit("agents:shown");
  if (first && A.settings.get("ui.tips") && !settingsGuide().seen.agentsTour) { settingsGuide().seen.agentsTour = 1; A.settings.saveState(); setTimeout(() => { if (on) tour(); }, 500); }
}
const settingsGuide = () => (A.settings.state.guide ||= { seen: {}, done: {} });
export function close() { if (!on) return; on = false; root.classList.add("hidden"); document.body.classList.remove("agents-mode"); A.bus.emit("agents:hidden"); }
/** Back button: changes → session → list → editor. */
export function handleBack() {
  if (!on) return false;
  if (showChanges && innerWidth < 1100) { showChanges = false; syncLayout(); return true; }
  if (isMobile() && current && sessions.size) { current = null; renderList(); syncLayout(); return true; }
  close(); return true;
}
function syncLayout() {
  const s = sessions.get(current), has = !!s && s.changes.size > 0;
  if (!has) showChanges = false;
  root.dataset.view = current ? "session" : "list"; root.classList.toggle("with-changes", showChanges && has);
}
function select(id) {
  current = id; const s = sessions.get(id);
  if (s) { s.seen = true; if (s.status === "done") { s.status = "idle"; saveSoon(s); } showChanges = innerWidth >= 1100 && s.changes.size > 0; } else showChanges = false;
  renderList(); syncLayout(); s ? renderSession(s) : renderNew(); badge();
}

// ---------------------------------------------------------------- list
const ordered = () => [...sessions.values()].filter((s) => !s.archived).sort((a, b) => b.updated - a.updated);
const GLYPH = { working: ["loading", "codicon-modifier-spin"], needs: ["comment-unresolved"], done: ["pass-filled"], error: ["error"], stopped: ["debug-pause"], idle: ["comment"], live: ["terminal"], ended: ["terminal"] };
const agentName = (s) => (s.kind === "cli" ? ai.CLIS.find((c) => c.id === s.cli)?.name || s.cli : "CodeForge agent");
function subLine(s) {
  const proj = s.root ? P.base(s.root) : "No project";
  if (s.status === "needs") return `Waiting for you · ${proj}`; if (s.status === "working") return `${s.activity || "Working…"} · ${proj}`;
  return `${proj} · ${s.interrupted ? "interrupted" : relTime(s.updated)}`;
}
function totals(s) { let add = 0, del = 0; for (const [p, e] of s.changes) { const c = countOf(s, p, e); add += c.add; del += c.del; } return { add, del, files: s.changes.size }; }
const counts = new WeakMap();
function countOf(s, p, e) { const k = counts.get(e); if (k && k.after === e.after) return k; let add = 0, del = 0; for (const [o] of ai.lineDiff(e.before || "", e.after || "")) { if (o === "+") add++; else if (o === "-") del++; } if (e.before == null) del = 0; if (e.after == null) add = 0; const c = { add, del, after: e.after }; counts.set(e, c); return c; }
const stat = (c) => h("span.ag-stat", c.add ? h("span.add", "+" + c.add) : null, c.del ? h("span.del", "−" + c.del) : null);

function row(s) {
  const g = GLYPH[s.status] || GLYPH.idle, t = s.changes.size ? totals(s) : null;
  const menu = (x, y) => A.contextMenu([{ label: "Rename…", icon: "edit", run: () => rename(s) }, s.kind === "agent" ? { label: "Start again with the same task", icon: "refresh", run: () => { draft.text = s.messages.find((m) => m.role === "user")?.text || ""; draft.root = s.root; select("new"); } } : null, { label: s.archived ? "Move out of the archive" : "Archive", icon: s.archived ? "unarchive" : "archive", run: () => { if (core.isRunning(s)) core.stop(s); s.archived = !s.archived; saveSoon(s); if (current === s.id) current = null; current ? renderList() : isMobile() ? (renderList(), syncLayout()) : select(ordered()[0]?.id || "new"); } }, { separator: true }, { label: "Delete…", icon: "trash", danger: true, run: () => remove(s) }], x, y);
  const el = h("button.ag-row" + (current === s.id ? ".on" : "") + "." + s.status, { type: "button", dataset: { id: s.id }, onclick: () => select(s.id), oncontextmenu: (e) => { e.preventDefault(); menu(e.clientX, e.clientY); } },
    h("span.ag-glyph", icon(g[0], g[1] || "")), h("span.ag-row-t", h("b", s.title), h("span.ag-sub", subLine(s))), t ? stat(t) : null);
  A.longPress(el, menu, 520); return el;
}
function renderList() {
  if (!listEl) return;
  const q = filter.toLowerCase(), all = [...sessions.values()].filter((s) => !q || (s.title + " " + (s.root || "")).toLowerCase().includes(q)).sort((a, b) => b.updated - a.updated);
  const act = all.filter((s) => !s.archived), arch = all.filter((s) => s.archived);
  const group = (t, items) => (items.length ? [h("h3.ag-h", t), ...items.map(row)] : []);
  const search = sessions.size > 6 ? h("input.ag-filter", { type: "search", placeholder: "Find a session", value: filter, oninput: (e) => { filter = e.target.value; const p = e.target.selectionStart; renderList(); const n = listEl.querySelector(".ag-filter"); n?.focus(); n?.setSelectionRange(p, p); } }) : null;
  listEl.replaceChildren(...[
    h("button.btn.primary.ag-new" + (current === "new" ? ".on" : ""), { type: "button", onclick: () => select("new") }, icon("add"), "New session"), search,
    h("div.ag-rows", ...group("Waiting for you", act.filter((s) => s.status === "needs")), ...group("Working", act.filter((s) => s.status === "working" || s.status === "live")), ...group("Finished", act.filter((s) => s.status === "done")), ...group(act.some((s) => ["needs", "working", "live", "done"].includes(s.status)) ? "Earlier" : "Sessions", act.filter((s) => !["needs", "working", "live", "done"].includes(s.status))),
      !act.length ? h("p.ag-empty", q ? "No session matches that." : "Each task you give to an agent is kept here, with everything it changed.") : null,
      arch.length ? h("button.ag-h.ag-arch", { type: "button", onclick: () => { showArchived = !showArchived; renderList(); } }, icon(showArchived ? "chevron-down" : "chevron-right"), `Archived (${arch.length})`) : null, ...(showArchived ? arch.map(row) : [])),
  ].filter(Boolean));
}
async function rename(s) { const t = await A.prompt("Rename session", { value: s.title, okLabel: "Rename" }); if (t?.trim()) { s.title = t.trim().slice(0, 80); saveSoon(s); renderList(); if (current === s.id) renderHead(s); } }
async function remove(s) {
  if (!(await A.confirm(`Delete “${s.title}”?`, { title: "Delete session", okLabel: "Delete", danger: true, detail: s.changes.size ? "The files it changed stay as they are now. You can no longer undo them from here." : "This cannot be undone." }))) return;
  core.stop(s); s.pending?.resolve(false); if (s.t) try { A.term.closeTerm(s.t.id); } catch { /* gone */ }
  s._save?.cancel(); s.termEl?.remove(); sessions.delete(s.id); await A.N.fs.rm(fileOf(s)).catch(() => {});
  if (current === s.id) { current = null; if (isMobile()) syncLayout(); else return select(ordered()[0]?.id || "new"); } renderList(); badge();
}

// ---------------------------------------------------------------- new session
const IDEAS = [["Explain this project", "Give me a short tour of this project: what it does, how it is organised and how to run it.", "plan"], ["Find and fix a bug", "Look for bugs in this project, explain the most serious one and fix it.", "agent"], ["Add dark mode", "Add a dark mode with a switch, and remember the choice.", "agent"], ["Write tests", "Add tests for the most important code and run them.", "agent"]];
function picker(name, value, fn, cls = "") { return h("button.ag-pick" + cls, { type: "button", onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); fn(r.left, r.bottom + 4, e); } }, h("span.ag-pick-n", name), h("span.ag-pick-v", value), icon("chevron-down")); }
function renderNew() {
  const s = A.settings;
  if (!draft.root || (draft.auto && A.ws.isOpen)) { draft.root = A.ws.isOpen ? A.ws.root : s.state.recent[0] || null; draft.auto = true; }
  const web = A.N.mode() === "web", cli = draft.agent !== "codeforge";
  const input = h("textarea.ag-input", { rows: 4, value: draft.text, placeholder: "Describe the task, like you would tell a colleague…", "aria-label": "Task", spellcheck: true, oninput: () => { draft.text = input.value; go.disabled = !cli && !input.value.trim(); }, onkeydown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); start(); } } });
  const go = h("button.btn.primary.ag-go", { type: "button", disabled: !cli && !draft.text.trim(), onclick: () => start() }, icon("play"), cli ? "Open" : "Start");
  const pickRoot = (x, y) => {
    const rec = [...new Set([A.ws.isOpen ? A.ws.root : null, ...s.state.recent].filter(Boolean))].slice(0, 7);
    A.contextMenu([...rec.map((p) => ({ label: P.base(p) + (A.ws.root === p ? "  (open now)" : ""), icon: draft.root === p ? "check" : "folder", run: () => { draft.root = p; draft.auto = false; renderNew(); } })), rec.length ? { separator: true } : null,
      { label: "New empty project…", icon: "new-folder", run: async () => { const n = await A.prompt("Project name", { okLabel: "Create", value: "my-project", validate: (v) => A.ws.validName(v) || null }); if (!n) return; const d = P.join(A.info().paths.home, "projects", n); if (await A.N.fs.exists(d)) return A.toast(`“${n}” already exists`, { kind: "error" }); await A.N.fs.mkdir(d); draft.root = d; draft.auto = false; s.addRecent?.(d); renderNew(); } },
      { label: "Choose a folder…", icon: "folder-opened", run: async () => { const r = await A.of.browse({ mode: "folder", title: "Project for this session" }); if (typeof r === "string") { draft.root = r; draft.auto = false; renderNew(); } } }], x, y);
  };
  const pickAgent = async () => {
    const items = [{ label: "CodeForge agent", description: "Built in. Uses your own API key.", value: "codeforge", icon: "agent" }, ...(web ? [] : ai.CLIS.map((c) => ({ label: c.name, description: c.note, value: c.id, icon: "terminal" })))];
    const r = await A.quickPick(items, { placeholder: "Which agent should do the work?" }); if (r) { draft.agent = r; renderNew(); }
  };
  const menu = (list, key) => (x, y) => A.contextMenu(list.map(([id, l, d]) => ({ label: `${l}: ${d}`, icon: draft[key] === id ? "check" : null, run: () => { draft[key] = id; renderNew(); } })), x, y);
  const busy = draft.root ? running().filter((x) => x.root === draft.root) : [];
  const keyBox = h("div.ag-key", { hidden: true });
  mainEl.replaceChildren(h("div.ag-newwrap", h("div.ag-newbox",
    h("h1", "What should the agent do?"),
    h("div.ag-composer", input, h("div.ag-picks",
      picker("Project", draft.root ? P.base(draft.root) : "Choose…", pickRoot, ".p-root"), picker("Agent", cli ? agentName({ kind: "cli", cli: draft.agent }) : "CodeForge agent", pickAgent, ".p-agent"),
      cli ? null : picker("Mode", label(MODES, draft.mode), menu(MODES, "mode"), ".p-mode"), cli || draft.mode !== "agent" ? null : picker("Permission", label(PERMS, draft.perm), menu(PERMS, "perm"), ".p-perm"),
      cli ? null : picker("Model", core.modelOf(null) || "Choose…", async () => { await ai.pickProvider(); renderNew(); }, ".p-model")), h("div.ag-gorow", h("span.muted", cli ? "Opens in Linux on this device. You sign in there." : draft.mode === "agent" ? PERMS.find((p) => p[0] === draft.perm)[2] + "." : MODES.find((m) => m[0] === draft.mode)[2] + "."), go)),
    keyBox,
    busy.length ? h("p.ag-warn", icon("info"), `“${busy[0].title}” is working in ${P.base(draft.root)} too. Two agents can end up editing the same file, so look at their changes.`) : null,
    cli ? null : h("div.ag-ideas", h("h3.ag-h", "Ideas"), ...IDEAS.map(([t, p, m]) => h("button.ag-idea", { type: "button", onclick: () => { draft.text = p; draft.mode = m; renderNew(); mainEl.querySelector(".ag-input").focus(); } }, t, icon("arrow-right")))))));
  if (!cli) keyLine(keyBox);
  if (!isMobile()) input.focus({ preventScroll: true });
}
/** Without an API key nothing can start: say so where people look, with the two buttons that solve it. */
async function keyLine(box, after = renderNew) {
  const p = core.providerOf(null); if (await core.keyFor(p)) return;
  box.hidden = false; const url = (p.help || "").match(/https?:\/\/\S+/)?.[0];
  box.replaceChildren(h("div", h("b", `Connect ${p.label.split(" (")[0]}`), h("p", "The agent uses an AI service that you choose. It gives you a key, a long password for this app. The service may charge for use.")),
    h("div.ag-key-acts", h("button.btn.primary", { type: "button", onclick: async () => { await ai.setKey(core.providerId(null)); after(); } }, "Enter key"), url ? h("button.btn", { type: "button", onclick: () => A.N.sys.openUrl(url) }, "Get a key") : null, h("button.btn", { type: "button", onclick: async () => { await ai.pickProvider(); after(); } }, "Use another service")));
}
async function start() {
  const text = draft.text.trim(), cli = draft.agent !== "codeforge";
  if (!cli && !text) return;
  if (!draft.root && draft.mode !== "chat") { A.toast("Choose a project first", { kind: "warn" }); return; }
  if (cli) return startCli(text);
  const p = core.providerOf(null); if (!(await core.keyFor(p))) { await ai.setKey(core.providerId(null)); if (!(await core.keyFor(p))) return renderNew(); }
  if (!core.modelOf(null)) { await ai.pickProvider(); if (!core.modelOf(null)) return; }
  if (running().filter((s) => s.kind === "agent").length >= MAX_PARALLEL) return A.toast(`${MAX_PARALLEL} agents are working already. Wait for one to finish or stop it.`, { kind: "warn" });
  const s = make({ id: uid(), title: titleOf(text), mode: draft.mode, perm: draft.perm, root: draft.root, provider: core.providerId(null), model: core.modelOf(null), created: Date.now() });
  draft.text = ""; guide.mark("agent"); send(s, text); select(s.id);
}
const titleOf = (t) => { const l = t.split("\n")[0].trim(); return l.length > 52 ? l.slice(0, 50).replace(/\s+\S*$/, "") + "…" : l || "New session"; };

/** Takes a chat from the AI side bar and goes on with it here. */
export async function adopt(chat) {
  await load(); const src = core.serialize(chat); if (!src.messages.length) return open({ session: "new" });
  const s = make({ ...src, id: uid(), changes: new Map(chat.changes), root: A.ws.isOpen ? A.ws.root : null, provider: core.providerId(null), model: core.modelOf(null), mode: chat.mode === "agent" ? "agent" : "chat" });
  saveSoon(s); open({ session: s.id });
}

// ---------------------------------------------------------------- running
async function send(s, text) {
  s.interrupted = false; s.note = ""; const user = { role: "user", text, at: Date.now() }; s.messages.push(user); if (current === s.id) addMessage(s, user);
  await go(s);
}
async function go(s) {
  const job = "agent-" + s.id; A.N.sys.askNotifyOnce?.().catch(() => {});
  A.N.jobs.begin(job, s.title, "Working…").catch(() => {});       // keeps the app alive (and shows a notification) while it is in the background
  setStatus(s, "working");
  const r = await core.runTurn(s, { reviewBody: ai.reviewBody });
  s.pending = null; const watching = on && current === s.id && !document.hidden;
  const last = s.messages[s.messages.length - 1];
  setStatus(s, r === "error" ? "error" : r === "stopped" ? "stopped" : watching ? "idle" : "done"); s.seen = watching;
  const sum = r === "error" ? "Something went wrong" : s.changes.size ? `Finished. ${s.changes.size} file${s.changes.size === 1 ? "" : "s"} changed.` : "Finished";
  A.N.jobs.end(job, r !== "error", r === "stopped" ? "Stopped" : sum, false, !document.hidden || r === "stopped").catch(() => {});
  if (!watching && !document.hidden && r !== "stopped") A.toast(`${s.title}: ${sum.toLowerCase()}`, { kind: r === "error" ? "error" : "success", timeout: 8000, action: { label: "Open", run: () => open({ session: s.id }) } });
  if (current === s.id) { finishMessage(s, last); renderFoot(s); refreshChanges(s); }
  if (r === "done" && s.changes.size && watching) guide.tip("changes", 900);
}
/** Approval: shown inside the session, never as a dialog on top of whatever you are doing. */
function ask(s, title, detail, opts = {}) {
  if (s.stream?.cancelled) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (v) => { if (!s.pending) return; s.pending = null; setStatus(s, "working"); if (current === s.id) renderFoot(s); resolve(v); };
    s.pending = { title: title.replace(/ \(risky\)$/, ""), detail, opts, resolve: done }; setStatus(s, "needs"); if (current === s.id) renderFoot(s);
    A.N.jobs.update("agent-" + s.id, "Waiting for your answer").catch(() => {});
    if (document.hidden) A.N.sys.notify({ title: s.title, text: "The agent needs your answer: " + title, id: 71 }).catch(() => {});
    else if (!on || current !== s.id) { A.N.sys.vibrate?.(30).catch(() => {}); A.toast(`${s.title}: ${title}`, { kind: "warn", timeout: 12000, action: { label: "Answer", run: () => open({ session: s.id }) } }); }
  });
}
function stopSession(s) { core.stop(s); s.pending?.resolve(false); }

// ---------------------------------------------------------------- session view
let msgsEl, footEl, headEl, noteEl;
function renderSession(s) {
  if (s.kind === "cli") return renderCli(s);
  headEl = h("div.ag-shead"); msgsEl = h("div.ag-msgs.selectable"); footEl = h("div.ag-foot"); noteEl = h("div.ag-note", { hidden: true, "aria-live": "polite" });
  mainEl.replaceChildren(headEl, msgsEl, footEl); renderHead(s);
  for (const m of s.messages) { m.el = null; addMessage(s, m, true); }
  msgsEl.append(noteEl); paintNote(s); renderFoot(s); refreshChanges(s); msgsEl.scrollTop = msgsEl.scrollHeight;
}
function renderHead(s) {
  if (!headEl?.isConnected && s.kind !== "cli") return;
  const n = s.changes.size;
  headEl.replaceChildren(h("div.ag-shead-t", h("button.ag-name", { type: "button", title: "Rename", onclick: () => rename(s) }, s.title), h("span.ag-sub", `${s.root ? P.base(s.root) : "No project"} · ${s.kind === "cli" ? agentName(s) : s.model}`)),
    ...[n ? h("button.btn.small.ag-changes-btn", { type: "button", title: "Show changed files", onclick: () => { showChanges = !showChanges; syncLayout(); refreshChanges(s); } }, `${n} file${n === 1 ? "" : "s"}`, stat(totals(s))) : null,
      h("button.icon-btn", { title: "More", "aria-label": "More", onclick: (e) => A.contextMenu([{ label: "Rename…", icon: "edit", run: () => rename(s) }, s.root && s.root !== A.ws.root ? { label: "Open this project in the editor", icon: "folder-opened", run: () => { close(); A.openFolder(s.root); } } : null, s.kind === "agent" ? { label: "Show its terminals", icon: "terminal", run: () => { close(); A.panel.show("terminal"); } } : null, s.kind === "agent" ? { label: "Copy conversation", icon: "copy", run: async () => { await A.N.sys.clipboardSet(s.messages.filter((m) => m.text).map((m) => (m.role === "user" ? "You: " : "Agent: ") + m.text).join("\n\n")); A.toast("Copied"); } } : null, { separator: true }, { label: "Delete…", icon: "trash", danger: true, run: () => remove(s) }], e.clientX, e.clientY) }, icon("kebab-vertical"))].filter(Boolean));
}
const nearEnd = () => msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 120;
const toEnd = (was) => { if (was) msgsEl.scrollTop = msgsEl.scrollHeight; };
function addMessage(s, m, quiet) {
  if (!msgsEl) return; const was = nearEnd();
  if (m.role === "user") m.el = h("div.ag-user", m.text);
  else {
    m.el = h("div.ag-reply" + (m.error ? ".err" : ""), h("div.ai-md"), h("div.ag-steps")); if (m.text) ai.renderMarkdown(m.text, m.el.firstChild);
    for (const tc of m.toolCalls || []) addStep(s, m, tc); if (quiet || m.error) finishMessage(s, m);
  }
  noteEl?.isConnected ? noteEl.before(m.el) : msgsEl.append(m.el); if (!quiet) toEnd(was);
}
function paintText(m, t, done) { const b = m.el?.firstChild; if (!b) return; const was = nearEnd(); ai.renderMarkdown(done ? t : t + "▍", b); toEnd(was); }
/** Copy / report under the final answer of a turn, not under every step. */
function finishMessage(s, m) {
  if (!m?.el || m.role !== "assistant" || m.error || !m.text || m.el.querySelector(".ai-actions")) return;
  const next = s.messages[s.messages.indexOf(m) + 1]; if (next && next.role !== "user") return;
  m.el.append(h("div.ai-actions", h("button.icon-btn", { title: "Copy", "aria-label": "Copy", onclick: () => { A.N.sys.clipboardSet(m.text); A.toast("Copied", { timeout: 900 }); } }, icon("copy")), h("button.icon-btn", { title: "Report this reply", "aria-label": "Report this reply", onclick: () => reportReply(A, { text: m.text, provider: s.provider, model: s.model }) }, icon("report"))));
}
const short = (t, n = 60) => { t = String(t ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };
/** Tool calls in plain words. */
export function stepLabel(tc) {
  const i = tc.input || {}, f = short(i.path === "." || !i.path ? "the project" : i.path, 44);
  switch (tc.name) {
    case "list_dir": return `Look in ${f}`; case "read_file": return `Read ${f}`; case "open_file": return `Open ${f}`; case "search": return `Search for “${short(i.query, 36)}”`; case "find_files": return `Find files: ${short(i.pattern, 36)}`; case "get_problems": return "Check for problems";
    case "write_file": return `Write ${f}`; case "edit_file": return `Edit ${f}`; case "delete_file": return `Delete ${f}`; case "run_command": case "terminal_run": return `Run ${short(i.command)}`;
    case "terminal_open": return `Open terminal “${short(i.name, 24)}”`; case "terminal_read": return "Check the terminal"; case "terminal_send": return "Type in the terminal"; case "terminal_list": return "List terminals"; case "terminal_close": return "Close a terminal"; case "environment_status": return "Check which tools are installed"; case "setup_environment": return "Set up Linux"; case "install_packages": return `Install ${short((i.packages || []).join(", "), 40)}`;
    default: return tc.name.replace(/_/g, " ");
  }
}
const STEP_ICON = { read_file: "file", list_dir: "folder", search: "search", find_files: "search", get_problems: "warning", write_file: "new-file", edit_file: "edit", delete_file: "trash", open_file: "go-to-file" };
function addStep(s, m, tc) {
  const host = m.el?.querySelector(".ag-steps"); if (!host) return; const was = nearEnd();
  tc.el = h("button.ag-step", { type: "button", "aria-expanded": "false", onclick: () => { const d = tc.el.nextElementSibling; if (d?.classList.contains("ag-detail")) { d.remove(); tc.el.setAttribute("aria-expanded", "false"); return; } tc.el.setAttribute("aria-expanded", "true"); tc.el.after(detail(tc)); } }, icon(STEP_ICON[tc.name] || "terminal"), h("span.ag-step-t", stepLabel(tc)), h("span.ag-step-s"));
  host.append(tc.el); paintStep(tc); toEnd(was);
}
function detail(tc) {
  const i = tc.input || {}, out = tc.result ? String(tc.result.output) : "Still running…";
  if (tc.name === "edit_file" && i.old_string != null) return h("div.ag-detail", ai.reviewBody(i.path, String(i.old_string), String(i.new_string)));
  return h("div.ag-detail", h("pre", (i.command ? "$ " + i.command + "\n" : i.content != null ? String(i.content).slice(0, 3000) + "\n\n" : "") + out.slice(0, 6000)));
}
function paintStep(tc) { const st = tc.el?.querySelector(".ag-step-s"); if (!st) return; const r = tc.result; tc.el.classList.toggle("bad", !!r?.isError); st.replaceChildren(r ? icon(r.isError ? "close" : "check") : icon("loading", "codicon-modifier-spin")); st.title = r ? (r.isError ? short(r.output, 120) : "Done") : "Running"; }
function paintNote(s) {
  if (!noteEl) return; const t = s.note || (s.status === "working" ? s.activity || "Thinking…" : ""); const was = msgsEl?.isConnected && nearEnd();
  noteEl.hidden = !t; noteEl.replaceChildren(s.status === "working" ? icon("loading", "codicon-modifier-spin") : icon("info"), t); if (was) toEnd(true);
}

function renderFoot(s) {
  if (!footEl?.isConnected) return; noteEl && paintNote(s);
  if (s.pending) return renderAsk(s);
  const busy = core.isRunning(s) || s.status === "working"; const last = s.messages[s.messages.length - 1];
  const input = h("textarea.ag-input", { rows: 1, value: s.draft || "", placeholder: busy ? "The agent is working…" : s.messages.length ? "Say what should be different, or ask for more" : "Describe the task", "aria-label": "Message", oninput: () => { s.draft = input.value; input.style.height = "auto"; input.style.height = Math.min(180, input.scrollHeight) + "px"; }, onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !A.touch) { e.preventDefault(); submit(); } } });
  const submit = () => { const t = input.value.trim(); if (!t || busy) return; s.draft = ""; input.value = ""; send(s, t); renderFoot(s); };
  const pick = (list, key) => (x, y) => A.contextMenu(list.map(([id, l, d]) => ({ label: `${l}: ${d}`, icon: s[key] === id ? "check" : null, run: () => { s[key] = id; saveSoon(s); renderFoot(s); } })), x, y);
  const quick = [];
  if (!busy && s.mode === "plan" && last?.role === "assistant" && !last.error) quick.push(h("button.btn.primary", { type: "button", onclick: () => { s.mode = "agent"; send(s, "The plan looks good. Carry it out."); renderFoot(s); } }, icon("play"), "Start building"));
  if (!busy && (s.status === "error" || s.interrupted)) quick.push(h("button.btn", { type: "button", onclick: () => { if (last?.error) { last.el?.remove(); s.messages.pop(); } s.interrupted = false; const l = s.messages[s.messages.length - 1]; if (l?.role === "user") go(s); else send(s, "Continue where you stopped."); renderFoot(s); } }, icon("refresh"), s.interrupted ? "Continue" : "Try again"));
  footEl.replaceChildren(quick.length ? h("div.ag-quick", ...quick) : "", h("div.ag-composer.small", input, h("div.ag-gorow", picker("Mode", label(MODES, s.mode), pick(MODES, "mode")), s.mode === "agent" ? picker("Permission", label(PERMS, s.perm), pick(PERMS, "perm")) : null, h("span.spacer"),
    busy ? h("button.btn.ag-stop", { type: "button", onclick: () => stopSession(s) }, icon("debug-stop"), "Stop") : h("button.btn.primary.ag-send", { type: "button", title: "Send", "aria-label": "Send", onclick: submit }, icon("send")))));
}
function renderAsk(s) {
  const { title, detail: d, opts, resolve } = s.pending; const risky = opts.force, cmd = opts.command != null;
  const body = opts.newText != null ? ai.reviewBody(opts.path, opts.oldText || "", opts.newText) : h("pre", cmd ? "$ " + d : d);
  footEl.replaceChildren(h("div.ag-ask" + (risky || opts.danger ? ".risky" : ""), { role: "alertdialog", "aria-label": title },
    h("div.ag-ask-t", icon(risky || opts.danger ? "warning" : cmd ? "terminal" : "edit"), h("b", title)), risky ? h("p", "This command can delete work or run code from the internet. Only allow it if you know what it does.") : null, h("div.ag-ask-body.selectable", body),
    h("div.ag-ask-acts", h("button.btn", { type: "button", onclick: () => resolve(false) }, "No"), h("span.spacer"),
      risky ? null : h("button.btn", { type: "button", onclick: () => { s.perm = cmd ? "all" : "edits"; saveSoon(s); resolve(true); } }, cmd ? "Always in this session" : "Allow all edits"),
      h("button.btn.primary.ag-yes", { type: "button", onclick: () => resolve(true) }, "Allow"))));
  msgsEl.scrollTop = msgsEl.scrollHeight;
}

// ---------------------------------------------------------------- changed files
function refreshChanges(s) {
  if (current !== s.id || s.kind === "cli") return;
  if (s.changes.size === 1 && !showChanges && innerWidth >= 1100) showChanges = true;
  renderHead(s); syncLayout(); const n = s.changes.size; if (!n) { changesEl.replaceChildren(); return; }
  changesEl.replaceChildren(
    h("div.ag-ch-head", h("button.icon-btn.ag-ch-back", { title: "Back to the session", "aria-label": "Back to the session", onclick: () => { showChanges = false; syncLayout(); } }, icon("arrow-left")), h("b", "Changes"), stat(totals(s)), h("span.spacer"),
      h("button.btn.small", { type: "button", disabled: core.isRunning(s), onclick: async () => { if (!(await A.confirm(`Put ${n} file${n === 1 ? "" : "s"} back to how ${n === 1 ? "it was" : "they were"} before this session?`, { title: "Undo all changes", okLabel: "Undo all", danger: true, detail: "Changes you made to these files yourself since then are lost too." }))) return; for (const p of [...s.changes.keys()]) await core.revertChange(s, p); refreshChanges(s); A.toast("All changes undone", { kind: "success" }); } }, "Undo all")),
    h("p.ag-ch-note", "Already saved in your project."),
    h("div.ag-ch-list", ...[...s.changes].map(([p, e]) => {
      const c = countOf(s, p, e), rel = s.root ? P.rel(s.root, p) : p, kind = e.before == null ? "new" : e.after == null ? "deleted" : "";
      const el = h("details.ag-file", h("summary", h("span.ag-file-n", h("b", P.base(p)), P.dir("/" + rel).length > 1 ? h("span.muted", P.dir("/" + rel).slice(1)) : null, kind ? h("span.ag-kind", kind) : null), stat(c)));
      el.addEventListener("toggle", () => { if (!el.open || el.dataset.ready) return; el.dataset.ready = 1; el.append(ai.reviewBody(rel, e.before || "", e.after || ""), h("div.ag-file-acts", e.after != null ? h("button.btn.small", { type: "button", onclick: async () => { close(); if (s.root && s.root !== A.ws.root) await A.openFolder(s.root); A.ed.openFile(p); } }, "Open in editor") : null, h("button.btn.small", { type: "button", disabled: core.isRunning(s), onclick: async () => { await core.revertChange(s, p); refreshChanges(s); } }, "Undo this file"))); });
      return el;
    })));
}

// ---------------------------------------------------------------- command-line agents (Claude Code, Codex, Gemini …) in their own terminal
async function startCli(text) {
  const def = ai.CLIS.find((c) => c.id === draft.agent); const st = await A.N.env.status().catch(() => ({ installed: false }));
  if (!st.installed) { if (await A.confirm(`${def.name} runs in Linux on this device. Set it up now? You only do this once.`, { title: "Linux is needed", okLabel: "Set up" })) { close(); (await A.feat("env")).wizard(); } return; }
  const s = make({ id: uid(), kind: "cli", cli: def.id, title: text ? titleOf(text) : def.name, root: draft.root, status: "live", created: Date.now(), messages: text ? [{ role: "user", text }] : [] });
  draft.text = ""; guide.mark("agent"); await launch(s, text); select(s.id); saveSoon(s);
}
const shq = (t) => "'" + String(t).replace(/'/g, "'\\''") + "'";
async function launch(s, text) {
  const def = ai.CLIS.find((c) => c.id === s.cli);
  s.termEl = h("div.ag-term"); mainEl.append(s.termEl);
  // these take a first prompt as an argument; in the others you type it once they are open
  const line = `cf run ${def.bin}` + (text && ["claude", "codex"].includes(def.id) ? " " + shq(text) : "");
  s.t = await A.term.createEmbedded(s.termEl, { cwd: s.root || undefined, mode: "linux", title: def.bin, line });
  if (!s.t) { s.termEl.remove(); s.termEl = null; s.status = "ended"; return; }
  s.t.onClose = () => { s.t = null; setStatus(s, "ended"); if (current === s.id) renderCli(s); }; s.status = "live";
}
function renderCli(s) {
  headEl = h("div.ag-shead"); msgsEl = footEl = noteEl = null; changesEl.replaceChildren();
  if (s.t && s.termEl) { mainEl.replaceChildren(headEl, s.termEl); renderHead(s); setTimeout(() => s.t?.xt.focus(), 60); return; }
  mainEl.replaceChildren(headEl, h("div.ag-ended", icon("terminal"), h("p", `This ${agentName(s)} session has ended.`), h("button.btn.primary", { type: "button", onclick: async () => { await launch(s, ""); renderList(); renderCli(s); } }, "Open it again"))); renderHead(s);
}

// ---------------------------------------------------------------- help
function tour() {
  if (current !== "new") select("new");
  return guide.tour([
    { title: "The Agents window", text: "Here you hand over whole tasks. An agent reads your project, makes the changes and checks them, while you do something else.", next: "Start" },
    { target: ".ag-input", title: "Say what you want", text: "Write it in your own words. The more you say about the result, the better." },
    { target: ".p-root", title: "Pick the project", text: "The agent only sees and changes files in this folder." },
    { target: ".p-mode", title: "Not sure yet?", text: "“Plan” shows you the steps before anything changes. “Ask” just answers questions." },
    { target: ".p-perm", title: "You stay in control", text: "With “Ask me first” you see every change and command, and decide." },
    { target: isMobile() ? ".ag-back" : ".ag-list", title: isMobile() ? "All your sessions" : "Your sessions", text: "Start as many tasks as you like. The ones that need you are at the top.", next: "Done" },
  ]);
}
export const status = () => ({ working: running().length, waiting: waiting().length, total: sessions.size });
export const _test = { sessions, core, select };
