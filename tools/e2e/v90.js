// v9.0: callouts (tour, tips, "What is this?"), first steps, Agents window (parallel sessions, inline approvals, changes and undo, plan mode,
// restart), AI requests that follow the providers' current rules, reporting an AI reply, the Google Play variant and "Save back".
// Needs the dev host started with CF_SITE=http://127.0.0.1:8797 (run-all.sh does that).
const { launch } = require("./lib"); const fs = require("fs"), http = require("http"), path = require("path"), { spawn } = require("child_process");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ROOT = "/tmp/cf-dev", PROJ = ROOT + "/home/proj";
const reset = (settings = null) => {
  for (const f of ["state.json", "settings.json", "secrets.json"]) fs.rmSync(ROOT + "/cf/" + f, { force: true });
  fs.rmSync(ROOT + "/cf/agents", { recursive: true, force: true });
  if (settings) fs.writeFileSync(ROOT + "/cf/settings.json", JSON.stringify(settings));
};
const ready = (page) => page.waitForFunction(() => window.__cfReady, null, { timeout: 40000 });
const cmd = (page, id) => page.evaluate(async (i) => { (await import("/js/ui/commands.js")).run(i); }, id);
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };
const read = (f) => fs.readFileSync(f, "utf8");

// A strict stand-in for the Claude API: refuses temperature, checks that reasoning blocks come back unchanged inside a tool loop.
// The "risky" command it proposes is harmless here (the project is not a Git repository) in case the app ever ran it.
const seen = { ai: [], reports: [], errors: [] };
const SIG = "sig-" + "x".repeat(20), RISKY = "git push --force";
function mock(port) {
  const srv = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", async () => {
      if (req.url === "/report") { seen.reports.push(Object.fromEntries(new URLSearchParams(body))); res.writeHead(200); return res.end("ok"); }
      if (req.url !== "/v1/messages") { res.writeHead(404); return res.end(); }
      const j = JSON.parse(body); seen.ai.push(j);
      const bad = (m) => { seen.errors.push(m); res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: m } })); };
      for (const k of ["temperature", "top_p", "top_k"]) if (k in j) return bad(k + " is not supported");
      let at = -1; j.messages.forEach((m, i) => { if (m.role === "user" && typeof m.content === "string") at = i; });
      const task = j.messages[at].content, after = j.messages.slice(at + 1);
      for (const m of after) if (m.role === "assistant" && (m.content[0].type !== "thinking" || m.content[0].signature !== SIG)) return bad("thinking blocks must be passed back unchanged");
      const steps = after.filter((m) => m.role === "assistant").length, ev = [];
      const block = (i, content_block, delta) => ev.push({ type: "content_block_start", index: i, content_block }, { type: "content_block_delta", index: i, delta }, { type: "content_block_stop", index: i });
      const text = (i, t) => block(i, { type: "text", text: "" }, { type: "text_delta", text: t });
      const tool = (i, name, input) => block(i, { type: "tool_use", id: `tu_${seen.ai.length}_${i}`, name, input: {} }, { type: "input_json_delta", partial_json: JSON.stringify(input) });
      ev.push({ type: "message_start" }); block(0, { type: "thinking", thinking: "" }, { type: "signature_delta", signature: SIG });
      if (/plan it/.test(task)) { if (!steps) tool(1, "read_file", { path: "style.css" }); else text(1, "1. Change `style.css`."); }
      else if (/looks good|colour/.test(task)) { if (!steps) { text(1, "I will change the heading colour."); tool(2, "edit_file", { path: "style.css", old_string: "teal", new_string: "crimson" }); } else text(1, "The heading is crimson now."); }
      else if (/new file/.test(task)) { if (!steps) tool(1, "write_file", { path: "notes.txt", content: "hello\nfrom the agent\n" }); else text(1, "Created notes.txt."); }
      else if (/say it/.test(task)) { if (!steps) tool(1, "run_command", { command: "echo ran-$((40+2))" }); else text(1, "Done."); }
      else if (/publish/.test(task)) { if (!steps) tool(1, "run_command", { command: RISKY }); else text(1, "I did not run it."); }
      else if (/slow/.test(task)) { text(1, "Working on it"); await new Promise((r) => setTimeout(r, 2500)); }
      else text(1, "Hello from the agent.");
      ev.push({ type: "message_delta", delta: { stop_reason: "end_turn" } }, { type: "message_stop" });
      res.writeHead(200, { "content-type": "text/event-stream" }); for (const e of ev) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); res.end();
    });
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r(srv)));
}
const connect = (page) => page.evaluate(async () => {
  const { N } = await import("/js/core/bridge.js"); await N.secret.set("ai.anthropic", "sk-test");
  (await import("/js/features/agentcore.js")).PROVIDERS.anthropic.base = "http://127.0.0.1:8797";
});
const openProj = (page) => page.evaluate(async (p) => { await (await import("/js/main.js")).openFolder(p); }, PROJ);

async function run(mobile, css0) {
  const T = mobile ? "[phone] " : "[desktop] ", S = mobile ? "phone" : "desk";
  reset(); fs.writeFileSync(PROJ + "/style.css", css0); fs.rmSync(PROJ + "/notes.txt", { force: true });
  const { browser, page, logs } = await launch({ mobile, tips: true }); await ready(page); await page.evaluate(async () => (await import("/js/core/bridge.js")).N.secret.delete("ai.anthropic"));
  const toList = async () => { if (mobile && (await page.isVisible(".ag-back")) && (await page.getAttribute("#agents", "data-view")) === "session") await page.click(".ag-back"); };
  const task = async (text) => { await toList(); await page.click(".ag-new"); await page.fill(".ag-newbox .ag-input", text); await page.click(".ag-go"); };
  const title = (t) => page.locator(".callout .co-title", { hasText: t }).count();

  // ---------- 1. first start: offer, tour, first steps
  ok((await page.isVisible(".wl-new")) && (await page.locator(".wl-step").count()) === 5, T + "Welcome page: start options and five first steps");
  ok(await until(() => title("New here?")), T + "a callout offers the tour on the first start");
  await page.click(".callout .co-btn.primary"); const titles = [], tails = new Set(); let inside = true;
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(260); if (!(await page.locator(".callout").count())) break;
    titles.push(await page.textContent(".callout .co-title"));
    const b = await page.locator(".callout .co-box").boundingBox(), v = page.viewportSize(); if (b.x < 0 || b.y < 0 || b.x + b.width > v.width || b.y + b.height > v.height) inside = false;
    tails.add(await page.getAttribute(".callout", "data-side")); await page.click(".callout .co-btn.primary");
  }
  ok(titles.length === 8 && titles[0].startsWith("Welcome"), T + `tour has ${titles.length} steps`); ok(inside, T + "every callout fits on the screen");
  ok(tails.has("none") && tails.has("bottom") && (!mobile || tails.has("top")), T + "tails point up or down as needed: " + [...tails]);
  const geo = await page.evaluate(async () => {
    const { layout } = await import("/js/core/callout.js"); const at = (l, t, side) => layout({ left: l, top: t, right: l + 40, bottom: t + 40, width: 40, height: 40 }, 280, 140, 1200, 800, side);
    return { far: at(4, 4), under: at(580, 100), above: at(580, 740), right: at(600, 380, "right"), left: at(600, 380, "left") };
  });
  const slant = (l) => { const n = l.path.match(/^M0 0H(\d+)L(-?\d+) -?\d+L(\d+) 0/); return n ? Math.abs((+n[1] + +n[3]) / 2 - +n[2]) : -1; };
  ok(slant(geo.far) > 40 && slant(geo.under) >= 0 && slant(geo.under) < 10 && geo.above.side === "top" && geo.right.side === "right" && geo.left.side === "left", T + "long slanted tail for a corner target, short straight one in the middle, tails at the sides");

  // ---------- 2. "What is this?"
  if (mobile) await cmd(page, "help.what"); else { await page.click(".mb-item[data-name=Help]"); await page.click('.ctx-item:has-text("What Is This?")'); }
  await page.waitForSelector(".co-what"); await page.click("#btn-run"); await page.waitForTimeout(200);
  ok((await page.textContent(".callout .co-title")) === "Run" && !(await page.locator(".ctx").count()), T + "What is this?: tapping Run explains it and runs nothing");
  await page.click(".co-what .co-btn"); ok(!(await page.locator(".co-what,.callout").count()), T + "Done leaves the mode");

  // ---------- 3. first steps are ticked off, tips come once
  await openProj(page); ok(await page.evaluate(async () => (await import("/js/ui/guide.js")).doneCount() >= 1), T + "opening a project ticks the first step");
  ok(await until(() => title("Here are your files"), 6000), T + "tip: here are your files"); await page.evaluate(() => window.__cfBack());
  ok(!(await page.locator(".callout").count()), T + "the Back button closes a callout");
  await page.evaluate(async (p) => { const ed = await import("/js/ui/editor.js"); await ed.openFile(p); ed.activeDoc().model.applyEdits([{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text: " " }]); }, PROJ + "/index.html");
  ok(await page.evaluate(async () => !!(await import("/js/core/settings.js")).settings.state.guide.done.edit), T + "changing a file ticks the second step");
  ok(await until(() => title("See your page"), 9000), T + "tip: see your page, when a web page is opened"); await page.keyboard.press("Escape");

  // ---------- 4. Agents window
  await page.click(mobile ? '#bottomnav [data-nav="agents"]' : "#btn-agents"); await page.waitForSelector("#agents .ag-newbox");
  ok(await until(() => title("The Agents window"), 3000), T + "the Agents window explains itself the first time"); await page.keyboard.press("Escape");
  ok((await until(() => page.isVisible(".ag-key"))) && /Get a key/.test(await page.textContent(".ag-key")), T + "without an API key it says what to do");
  await connect(page); await page.evaluate(() => window.__cfBack()); await cmd(page, "agents.new"); await page.waitForTimeout(400);
  ok(!(await page.isVisible(".ag-key")) && /proj/.test(await page.textContent(".p-root")), T + "with a key the hint is gone; the open project is chosen"); ok(await page.isDisabled(".ag-go"), T + "Start needs a task");
  await page.screenshot({ path: `/tmp/shots/v90-new-${S}.png` });
  await page.fill(".ag-newbox .ag-input", "Change the colour of the heading"); await page.click(".ag-go"); await page.waitForSelector(".ag-ask", { timeout: 8000 });
  ok(/Edit style.css/.test(await page.textContent(".ag-ask-t")) && /crimson/.test(await page.textContent(".ag-ask-body")) && !(await page.locator(".modal-wrap").count()), T + "asks inside the session, with the diff, without a dialog");
  ok(read(PROJ + "/style.css") === css0, T + "nothing changes before the answer"); await page.screenshot({ path: `/tmp/shots/v90-ask-${S}.png` });
  await toList(); ok(/Waiting for you/.test(await page.textContent(".ag-list")), T + "the list shows it under “Waiting for you”"); await page.screenshot({ path: `/tmp/shots/v90-list-${S}.png` });
  await task("Please create a new file"); await page.waitForSelector('.ag-ask-t:has-text("notes.txt")'); ok(true, T + "a second agent works at the same time");
  await page.click(".ag-yes"); ok(await until(() => fs.existsSync(PROJ + "/notes.txt")), T + "allowed: the file is written"); await page.waitForSelector('.ag-reply:has-text("Created notes.txt")');
  await toList(); await page.click('.ag-row:has-text("Change the colour")'); await page.click(".ag-yes"); await page.waitForSelector('.ag-reply:has-text("crimson now")');
  ok(/crimson/.test(read(PROJ + "/style.css")), T + "the first session goes on after its own answer"); ok(!seen.errors.length, T + "requests follow the API rules: no temperature, reasoning returned unchanged " + seen.errors.join("; "));
  // changes and undo
  ok(/1 file/.test(await page.textContent(".ag-changes-btn")), T + "changed files are counted per session"); if (!(await page.isVisible(".ag-changes"))) await page.click(".ag-changes-btn");
  await page.waitForTimeout(1300); if (await page.locator(".callout").count()) await page.keyboard.press("Escape");
  await page.click(".ag-file summary"); ok(await until(async () => /crimson/.test(await page.textContent(".ag-file"))), T + "a changed file opens to its diff"); await page.screenshot({ path: `/tmp/shots/v90-changes-${S}.png` });
  await page.click('.ag-file-acts button:has-text("Undo")'); ok(await until(() => read(PROJ + "/style.css") === css0), T + "Undo restores the file"); ok(fs.existsSync(PROJ + "/notes.txt"), T + "the other session's file is untouched");
  // plan, then build
  await toList(); await page.click(".ag-new"); await page.click(".p-mode"); await page.click('.ctx-item:has-text("Plan")'); await page.fill(".ag-newbox .ag-input", "plan it"); await page.click(".ag-go");
  await page.waitForSelector('button:has-text("Start building")', { timeout: 8000 }); const planReq = seen.ai.filter((j) => /PLAN mode/.test(j.system)).pop();
  ok(planReq && !planReq.tools.some((t) => /write|edit|delete|run|terminal/.test(t.name)), T + "Plan mode only gets reading tools");
  await page.click('button:has-text("Start building")'); await page.waitForSelector(".ag-ask"); await page.click('.ag-ask button:has-text("Allow all edits")'); ok(await until(() => /crimson/.test(read(PROJ + "/style.css"))), T + "“Start building” carries the plan out");
  // permissions
  await toList(); await page.click(".ag-new"); await page.click(".p-mode"); await page.click('.ctx-item:has-text("Build")'); await page.click(".p-perm"); await page.click('.ctx-item:has-text("Work on its own")');
  await page.fill(".ag-newbox .ag-input", "say it"); await page.click(".ag-go"); await page.waitForSelector('.ag-reply:has-text("Done.")', { timeout: 10000 }); ok(!(await page.locator(".ag-ask").count()), T + "“Work on its own” runs a harmless command without asking");
  await page.click(".ag-step"); ok(/ran-42/.test(await page.textContent(".ag-detail")), T + "a step opens to its output");
  await task("publish"); await page.waitForSelector(".ag-ask.risky"); ok(!(await page.locator('.ag-ask button:has-text("Always")').count()), T + "a risky command still asks and cannot be allowed for good");
  await page.click('.ag-ask button:has-text("No")'); await page.waitForSelector('.ag-reply:has-text("I did not run it")'); ok(true, T + "“No” is respected and the agent goes on");
  // stop, status
  await task("slow"); await page.waitForSelector(".ag-stop"); await page.click("#agents .tm-ide"); ok(await page.evaluate(() => !document.body.classList.contains("agents-mode")), T + "back to the editor while it works");
  ok(/1 working/.test(await page.textContent('.sb-item[data-id="agents"]')), T + "the status bar shows it is working"); await page.click('.sb-item[data-id="agents"]'); await page.waitForTimeout(200); await toList(); await page.click('.ag-row:has-text("slow")');
  if (await page.locator(".ag-stop").count()) await page.click(".ag-stop"); ok(await until(async () => !(await page.locator(".ag-stop").count())), T + "Stop ends it");
  // report an AI reply
  await toList(); await page.click('.ag-row:has-text("publish")'); await page.click('.ag-reply .ai-actions [title="Report this reply"]'); await page.waitForSelector(".rp"); await page.click(".modal-foot .btn.primary");
  ok(/Choose a reason/.test(await page.textContent(".rp .field-error")), T + "report: a reason is needed"); await page.click('.rp-reason:has-text("Harmful")'); await page.click(".modal-foot .btn.primary");
  ok((await until(() => seen.reports.length > 0)) && seen.reports.pop().reason === "harmful", T + "the report reaches the site without leaving the app");
  // restart
  await page.waitForTimeout(900); await page.reload(); await ready(page); await cmd(page, "agents.open"); await page.waitForSelector("#agents"); await toList(); await page.waitForSelector(".ag-row"); const n = await page.locator(".ag-row").count(); ok(n === 6, T + "sessions survive a restart: " + n);
  await page.click('.ag-row:has-text("Please create")'); ok(/1 file/.test(await page.textContent(".ag-changes-btn")) && !(await page.isVisible(".ag-ask")), T + "with their messages and changes");
  if (mobile) { await page.evaluate(() => window.__cfBack()); ok(await page.isVisible(".ag-list"), T + "Back: session → list"); await page.evaluate(() => window.__cfBack()); ok(await page.evaluate(() => !document.body.classList.contains("agents-mode")), T + "Back: list → editor"); }
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), T + "no sideways scrolling");
  const errs = logs.filter((l) => /pageerror/.test(l)); ok(!errs.length, T + "no page errors " + errs.slice(0, 3).join(" | ")); await browser.close();
}

async function playVariant() {
  const host = spawn("node", [path.join(__dirname, "..", "devhost", "server.js"), "--root", ROOT, "--port", "8781"], { env: { ...process.env, CF_CHANNEL: "play" }, stdio: "ignore" }); await new Promise((r) => setTimeout(r, 1500));
  try {
    reset({ "ui.tips": false }); const dev = ROOT + "/device", orig = dev + "/site"; fs.mkdirSync(orig + "/css", { recursive: true }); fs.writeFileSync(orig + "/index.html", "<h1>one</h1>"); fs.writeFileSync(orig + "/css/a.css", "a{}");
    const { browser, page, logs } = await launch({ mobile: true, url: "http://127.0.0.1:8781/" }); await ready(page);
    await page.click("#title"); await page.fill(".qp-input", ">all files"); await page.waitForTimeout(300); ok(!/Grant All-Files/.test(await page.textContent(".qp-list")), "[play] no “all files” command"); await page.keyboard.press("Escape");
    const dest = await page.evaluate(async (o) => {
      const { N } = await import("/js/core/bridge.js"); N.sys.pickFolder = async () => ({ uri: "file://" + o, name: "site" });
      const d = await (await import("/js/ui/openfolder.js")).importFolderFromDevice(); await (await import("/js/main.js")).openFolder(d); return d;
    }, orig);
    ok(await until(() => page.locator('.sb-item[data-id="savedback"]').count()), "[play] an imported folder shows “Save back”"); await page.waitForTimeout(50);
    fs.writeFileSync(dest + "/index.html", "<h1>two</h1>"); fs.mkdirSync(dest + "/js", { recursive: true }); fs.writeFileSync(dest + "/js/new.js", "1");
    await page.click('.sb-item[data-id="savedback"]'); await page.click('.modal-foot .btn:has-text("Save back")');
    ok(await until(() => read(orig + "/index.html") === "<h1>two</h1>" && fs.existsSync(orig + "/js/new.js")), "[play] changed and new files are copied back"); ok(read(orig + "/css/a.css") === "a{}", "[play] nothing else is touched");
    page.evaluate(async () => { (await import("/js/ui/openfolder.js")).browse({}); }).catch(() => {}); await page.waitForSelector(".ofd-list"); ok(!(await page.locator(".ofd-banner").count()), "[play] the folder browser does not ask for “all files” access");
    ok(!logs.some((l) => /pageerror/.test(l)), "[play] no page errors"); await browser.close();
  } finally { host.kill(); }
}

(async () => {
  const srv = await mock(8797), css0 = read(PROJ + "/style.css");
  await run(true, css0); await run(false, css0); await playVariant();
  fs.writeFileSync(PROJ + "/style.css", css0); srv.close(); console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); console.log("FAIL crashed: " + e.message.split("\n").slice(0, 4).join(" ")); process.exit(2); });
