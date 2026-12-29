// Help for people who are new here: a short tour, tips that appear once at the moment they are useful, a "What is this?" mode that
// explains any button you tap, and the first-steps checklist on the Welcome page. Everything is drawn as callouts (core/callout.js).
// Switch it off in Settings → Help ("Show tips"); the tour and "What is this?" stay available from the Help menu.
import * as co from "../core/callout.js";
import { settings } from "../core/settings.js";
import { bus } from "../core/events.js";
import { h, icon, isMobile } from "../core/util.js";
import { toast } from "../core/ui.js";

let A = null;               // { run(id), showView(name), closeAll(), isOpen() , agents() }
const G = () => (settings.state.guide ||= { seen: {}, done: {} });
const save = () => settings.saveState();
const $ = (s) => [...document.querySelectorAll(s)].find(co.visible) || null;

// ---------------------------------------------------------------- tour
const TOUR = () => {
  const m = isMobile();
  return [
    { title: "Welcome to CodeForge", text: "This takes about a minute. It shows you where the important things are. You can stop at any time.", next: "Start" },
    { target: () => $(".wl-new") || $('[data-tour="new"]') || $("#btn-sidebar"), title: "Start with a project", text: "A project is a folder that holds your files. Choose a ready-made one here, or bring in a folder, a ZIP or a GitHub repository." },
    { target: m ? '#bottomnav [data-nav="explorer"]' : '.ab-btn[data-view="explorer"]', title: "Your files", text: m ? "Tap here to see the files of your project. Tap a file to open it; hold it for more choices." : "The files of your project. Click one to open it, right-click for more choices." },
    { target: "#btn-run", title: "Run it", text: "Runs the open file, or shows your web page and updates it while you type." },
    { target: m ? '#bottomnav [data-nav="terminal"]' : "#btn-term", title: "Terminal", text: "For typing commands. Set up Linux once and you get Node, Python and Git as well." },
    { target: m ? '#bottomnav [data-nav="agents"]' : "#btn-agents", title: "Agents", text: "Describe what you want and an AI agent works on it, step by step. It asks before it changes a file or runs a command." },
    { target: "#title", title: "Can’t find something?", text: "Search here. Type what you want to do, like “theme” or “save”, or the name of a file." },
    { target: m ? "#btn-sidebar" : ".mb-item[data-name=Help]", title: "Help is always here", text: m ? "Open the menu and choose Help. “What is this?” explains any button you tap." : "“What is this?” explains any button you click, and you can take this tour again.", next: "Done" },
  ];
};
/** Runs a list of steps. Steps whose target is not on screen are skipped. Resolves true when the last step was reached. */
export function tour(steps) {
  return new Promise((resolve) => {
    const usable = (s) => !s.target || (typeof s.target === "string" ? $(s.target) : s.target());
    const list = steps.filter(usable); const numbered = list.filter((s) => s.target).length; let i = 0;
    const go = (d) => { i += d; if (i >= list.length) return resolve(true); const s = list[i]; if (!usable(s)) return go(d || 1); draw(s); };
    const draw = (s) => {
      const n = list.slice(0, i + 1).filter((x) => x.target).length;
      co.show({ target: s.target, title: s.title, text: s.text, spotlight: true, step: s.target ? `${n} of ${numbered}` : "",
        actions: [i > 0 ? { label: "Back", id: "nav", run: () => { go(-1); return true; } } : { label: "Skip", id: "skip" }, { label: s.next || "Next", id: "nav", primary: true, run: () => { if (i + 1 >= list.length) return false; go(1); return true; } }].filter((a) => i > 0 || a.id !== "back"),
        onClose: (why) => { if (why === "replaced") return; resolve(i + 1 >= list.length && why === "nav"); } });
    };
    if (!list.length) return resolve(false);
    go(0);
  });
}
export async function startTour() {
  A?.closeAll?.(); await new Promise((r) => setTimeout(r, 60));
  G().seen.tour = 1; save();
  const ok = await tour(TOUR()); if (ok) mark("tour");
  return ok;
}

// ---------------------------------------------------------------- one-time tips
const TIPS = {
  openFile: { target: () => (isMobile() ? $("#sidebar.open .tree .row[data-path]") || $('#bottomnav [data-nav="explorer"]') : $("#view-explorer .tree .row[data-path]")), title: "Here are your files", text: "Tap a file to open it. Changes are saved on their own a second after you stop typing." },
  runPage: { target: "#btn-run", title: "See your page", text: "Tap ▶ and choose Live Preview. The page updates while you type." },
  linux: { target: () => $(".sheet .sheet-actions") || $("#panel .sheet-head"), title: "This is Android’s own small shell", text: "It has no Node, Python or Git. Linux adds them; you only set it up once.", action: { label: "Set up Linux", id: "env.setup" } },
  imported: { target: () => $("#sb-left [data-id=savedback]") || $("#btn-sidebar"), title: "You are editing a copy", text: "Your original folder has not changed. When you are happy with your work, use “Save back” to copy the changes into it.", action: { label: "Save back now", id: "file.saveBack" } },
  changes: { target: ".ag-changes-btn", title: "See what changed", text: "Every file the agent touched is listed here. You can undo each one." },
};
let queue = [], timer = 0;
/** Shows a tip the first time something happens. Never on top of a dialog, a menu or another callout. */
export function tip(id, delay = 700) {
  if (!settings.get("ui.tips") || G().seen[id] || queue.includes(id) || !TIPS[id]) return;
  queue.push(id); clearTimeout(timer); timer = setTimeout(flush, delay);
}
function flush() {
  if (!queue.length) return;
  if (co.isOpen() || document.hidden || document.querySelector(".modal-wrap,.qp-wrap,.ctx,.busy") || document.body.classList.contains("term-mode")) { timer = setTimeout(flush, 1500); return; }
  const id = queue.shift(), t = TIPS[id]; if (!settings.get("ui.tips") || G().seen[id]) return flush();
  const el = typeof t.target === "function" ? t.target() : $(t.target); if (!el) return;       // not on screen now: try again next time it comes up
  G().seen[id] = 1; save();
  co.show({ yields: true, target: t.target, title: t.title, text: t.text, actions: [t.action ? { label: t.action.label, run: () => { A.run(t.action.id); } } : null, { label: "Got it", primary: true }].filter(Boolean), onClose: () => { if (queue.length) timer = setTimeout(flush, 4000); } });
}
export function resetTips() { settings.state.guide = { seen: {}, done: G().done }; save(); settings.set("ui.tips", true); toast("Tips will show again", { kind: "success" }); }

// ---------------------------------------------------------------- "What is this?"
const WHAT = [
  ["#btn-sidebar", "Menu", "On a phone this opens the whole menu. On a wide screen it shows or hides the side bar."],
  ["#title", "Search", "Find any command, setting or file by typing its name."],
  ["#btn-undo", "Undo", "Takes back your last change in this file."], ["#btn-redo", "Redo", "Brings back a change you took back."],
  ["#btn-run", "Run", "Runs the open file, or shows your page in a live preview."],
  ["#btn-split", "Split", "Shows two files next to each other."],
  ["#btn-term,[data-nav=terminal]", "Terminal", "A window for typing commands: an Android shell, or Linux once you set it up."],
  ["#btn-agents,[data-nav=agents],#ab-agents", "Agents window", "Give a task to an AI agent and follow its work. Several agents can work at the same time."],
  ["#btn-ai,.ab-btn[data-view=ai],.sn-btn[data-view=ai]", "AI Assistant", "Ask a question about the file you are looking at."],
  ["#btn-account,#ab-account", "Account", "Sign in to GitHub to copy projects from there and send changes back."],
  [".ab-btn[data-view=explorer],[data-nav=explorer],.sn-btn[data-view=explorer]", "Files", "All files and folders of your project."],
  [".ab-btn[data-view=search],.sn-btn[data-view=search]", "Search in project", "Finds a word in every file of your project, and can replace it everywhere."],
  [".ab-btn[data-view=git],.sn-btn[data-view=git]", "Source control", "Git keeps versions of your project. See what changed, save a version (commit), send it to GitHub (push)."],
  [".ab-btn[data-view=run],.sn-btn[data-view=run]", "Run and preview", "Start scripts, servers and previews from one place."],
  [".ab-btn[data-view=extensions],.sn-btn[data-view=extensions]", "Extensions", "Add colour themes, icons, snippets and language support."],
  ["#ab-settings,.sn-btn[title=Settings]", "Settings", "Text size, colours, keyboard, AI and everything else."],
  ["[data-nav=editor]", "Editor", "Closes panels and goes back to your code."], ["[data-nav=more]", "More", "Search, source control, extensions, settings and the other views."],
  ["#lt-side", "Side bar", "Shows or hides the panel on the left."], ["#lt-bottom", "Bottom panel", "Shows or hides the terminal and problems."], ["#lt-right", "Right panel", "Shows or hides the AI Assistant."],
  [".tab", "Open file", "Each tab is an open file. A dot means it has changes that are not saved yet."],
  ["#kbd-fab", "Keyboard", "Opens and closes the on-screen keyboard. Drag it anywhere you like."], ["#keybar", "Extra keys", "Keys that phone keyboards leave out: Tab, Ctrl, arrows and brackets."],
  [".sb-item[data-id=problems]", "Problems", "How many errors and warnings the open files have."], [".sb-item[data-id=folder]", "Project", "The folder you are working in. Tap it to open another one."], [".sb-item[data-id=lang]", "Language", "The language of this file. It decides the colours and suggestions."], [".sb-item[data-id=pos]", "Position", "The line and column of your cursor."], [".sb-item", "Status", "Live information about your project and the open file."],
  [".mb-item", "Menu", "Every command, sorted by topic."], [".tree .row", "File or folder", "Tap to open. Hold (or right-click) to rename, copy, delete or share."],
  [".sheet-add", "Add a view", "Puts another view, like Search or Problems, into this panel."], [".sheet-max", "Full size", "Makes this panel fill the screen."], [".sheet-close", "Close panel", "Hides this panel. Nothing in it is lost."], [".ptab", "Panel tab", "Switches between Terminal, Preview, Output and Problems."],
  [".monaco-editor,.group-body", "Editor", "Your code. Pinch to change the text size; hold to select."], [".sheet", "Panel", "Holds the terminal, preview and other views. Drag its edge to resize it."], ["#sidebar", "Side bar", "Shows the view you picked: files, search, source control and more."],
];
export function whatIsThis() {
  A?.closeAll?.();
  const bar = h("div.co-what", h("span", "Tap anything to see what it does"), h("button.co-btn.primary", { type: "button", onclick: () => end() }, "Done"));
  document.body.append(bar); document.body.classList.add("co-asking");
  const stop = (e) => { if (e.target.closest?.(".co-what,.callout")) return true; e.preventDefault(); e.stopPropagation(); return false; };
  const pick = (e) => {
    if (stop(e)) return;
    for (const [sel, title, text] of WHAT) { const el = e.target.closest?.(sel); if (el) { co.show({ target: el, title, text, className: "what" }); return; } }
    const btn = e.target.closest?.("button,[title]"); const label = btn?.title || btn?.getAttribute?.("aria-label") || btn?.textContent?.trim();
    if (btn && label) co.show({ target: btn, title: label.slice(0, 60), text: "This button does what its name says. Try it: you can undo changes to your files with Ctrl+Z.", className: "what" });
  };
  const EV = ["pointerdown", "mousedown", "touchstart", "contextmenu", "dblclick", "pointerup", "mouseup", "touchend"];
  document.addEventListener("click", pick, true); EV.forEach((n) => document.addEventListener(n, stop, { capture: true, passive: false }));
  const onKey = (e) => { if (e.key === "Escape" && !co.isOpen()) { e.preventDefault(); e.stopPropagation(); end(); } }; document.addEventListener("keydown", onKey, true);
  function end() { document.removeEventListener("click", pick, true); EV.forEach((n) => document.removeEventListener(n, stop, { capture: true })); document.removeEventListener("keydown", onKey, true); document.body.classList.remove("co-asking"); bar.remove(); co.close("closed"); asking = null; }
  asking = end; return end;
}
let asking = null;

// ---------------------------------------------------------------- first steps (Welcome page)
const STEPS = [
  ["project", "Make or open a project", "Pick a ready-made one to start", "file.newProject"],
  ["edit", "Change something in a file", "Open a file and type", "view.explorer"],
  ["run", "Run it", "Tap ▶ and watch it work", "run.menu"],
  ["terminal", "Try the terminal", "Type ls and press Enter", "view.terminal"],
  ["agent", "Give a task to an agent", "Like “add a dark mode button”", "agents.open"],
];
export const doneCount = () => STEPS.filter(([id]) => G().done[id]).length;
export function mark(id) { const d = G().done; if (d[id]) return; d[id] = Date.now(); save(); bus.emit("guide:changed"); if (id !== "tour" && doneCount() === STEPS.length && settings.get("ui.tips")) toast("You have done all the first steps. Have fun building!", { kind: "success" }); }
export function checklist() {
  const box = h("section.wl-steps", { "aria-label": "First steps" });
  const draw = () => {
    const n = doneCount(); if (n === STEPS.length || G().hideSteps) { box.hidden = true; return; }
    box.hidden = false; const next = STEPS.find(([id]) => !G().done[id])?.[0];
    box.replaceChildren(h("div.wl-steps-head", h("h2", "First steps"), h("span.muted", `${n} of ${STEPS.length}`), h("span.spacer"), h("button.icon-btn", { title: "Hide first steps", "aria-label": "Hide first steps", onclick: () => { G().hideSteps = 1; save(); draw(); } }, icon("close"))),
      h("div.wl-prog", h("i", { style: { width: (100 * n) / STEPS.length + "%" } })),
      ...STEPS.map(([id, t, d, cmd]) => { const done = !!G().done[id]; return h("button.wl-step" + (done ? ".done" : id === next ? ".next" : ""), { type: "button", dataset: { step: id }, onclick: () => A.run(cmd) }, icon(done ? "pass-filled" : "circle-large"), h("span.wl-step-t", h("b", t), done ? null : h("span.muted", d)), done ? null : icon("chevron-right")); }));
  };
  draw(); const off = bus.on("guide:changed", () => (box.isConnected ? draw() : off()));
  return box;
}

export function init(api) {
  A = api;
  bus.on("workspace:opened", () => { mark("project"); tip("openFile", 1200); });
  bus.on("content:user", () => mark("edit"));
  bus.on("run:started", () => mark("run"));
  bus.on("panel", (n) => { if (n === "terminal") mark("terminal"); });
  // the floating keyboard button only makes sense while there is something to type into
  const kb = () => document.body.classList.toggle("can-type", !!document.querySelector(".group-body>.surface.on .monaco-editor") || !!$("#pane-terminal.on"));
  const kbSoon = () => setTimeout(kb, 60); bus.on("panel", kbSoon); for (const e of ["show", "hide"]) A.on?.(e, kbSoon); A.onActive?.(kbSoon); kb();
  bus.on("guide:tip", (id, d) => tip(id, d));
}
/** The first start: offer the tour once, quietly. */
export function offerTour() {
  if (!settings.get("ui.tips") || G().seen.tour || settings.state.recent.length) return;
  setTimeout(() => {
    if (G().seen.tour || co.isOpen() || document.querySelector(".modal-wrap,.qp-wrap,.ctx") || document.body.classList.contains("term-mode")) return;
    G().seen.tour = 1; save();
    co.show({ yields: true, target: () => (isMobile() ? $("#btn-sidebar") : $(".mb-item[data-name=Help]") || $("#btn-sidebar")), title: "New here?", text: "Take a one-minute tour. You also find it here later, under Help.", actions: [{ label: "Not now" }, { label: "Show me", primary: true, run: () => { setTimeout(startTour, 50); } }] });
  }, 1400);
}
/** Android's Back button. */
export function handleBack() { if (co.isOpen()) { co.close("dismissed"); return true; } if (asking) { asking(); return true; } return false; }
export const canBack = () => co.isOpen() || !!asking;
