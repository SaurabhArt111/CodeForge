// Takes the product screenshots from the real interface: website, guide (agents), README and the Google Play listing all use these.
// Starts its own dev host and a stand-in AI service, so nothing else has to run and no key is needed.
//   NODE_PATH=$(npm root -g) node tools/e2e/product-shots.js <outDir>      → <outDir>/<name>-<light|dark>.png
const { chromium } = require("playwright"); const fs = require("fs"), http = require("http"), path = require("path"), { spawn } = require("child_process");
const OUT = path.resolve(process.argv[2] || "shots"), ROOT = "/tmp/cf-shots", D = ROOT + "/home/corner-bakery", PORT = 8785, AI = 8786; fs.mkdirSync(OUT, { recursive: true });

const FILES = {
  "index.html": `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Corner Bakery</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header>
    <h1>Corner Bakery</h1>
    <p>Fresh bread, every morning.</p>
  </header>
  <main>
    <h2>Today</h2>
    <ul id="menu"></ul>
    <a class="button" href="#order">Order ahead</a>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
  "style.css": `:root {
  --crust: #a3541a;
  --dough: #fff6e9;
}
body {
  margin: 0;
  font: 17px/1.5 system-ui;
  background: var(--dough);
  color: #3a2415;
}
header { background: var(--crust); color: #fff; padding: 28px 22px; }
h1 { margin: 0; font-size: 32px; }
header p { margin: 4px 0 0; }
main { padding: 12px 22px 40px; }
ul { list-style: none; padding: 0; }
li { display: flex; justify-content: space-between; padding: 11px 0; border-bottom: 1px solid #ead8bf; }
.button { display: inline-block; margin-top: 10px; padding: 12px 20px; background: var(--crust); color: #fff; border-radius: 8px; text-decoration: none; }
`,
  "app.js": `const menu = [
  { name: "Sourdough", price: 4.5 },
  { name: "Rye loaf", price: 3.8 },
  { name: "Cinnamon roll", price: 2.4 },
];

const list = document.querySelector("#menu");
for (const item of menu) {
  const li = document.createElement("li");
  li.append(item.name, " ", item.price.toFixed(2));
  list.append(li);
}
`,
  "README.md": "# Corner Bakery\n\nThe website of a small bakery.\n",
};
const HOURS = `    <h2>Opening hours</h2>\n    <p>Monday to Saturday, 7 to 18</p>\n`;
const write = (dir = D) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); for (const [f, t] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, f), t); };

const ai = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", async () => {
  const j = JSON.parse(b); let at = -1; j.messages.forEach((m, i) => { if (m.role === "user" && typeof m.content === "string") at = i; }); const steps = j.messages.slice(at + 1).filter((m) => m.role === "assistant").length, task = j.messages[at].content;
  const ev = [{ type: "message_start" }]; let i = 0;
  const text = (t) => { ev.push({ type: "content_block_start", index: i, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: i, delta: { type: "text_delta", text: t } }, { type: "content_block_stop", index: i++ }); };
  const tool = (name, input) => { ev.push({ type: "content_block_start", index: i, content_block: { type: "tool_use", id: "t" + Math.random().toString(36).slice(2), name, input: {} } }, { type: "content_block_delta", index: i, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } }, { type: "content_block_stop", index: i++ }); };
  if (/opening hours/i.test(task)) {
    if (steps === 0) { text("I will look at the page first."); tool("read_file", { path: "index.html" }); }
    else if (steps === 1) { text("The hours fit best above the order button."); tool("edit_file", { path: "index.html", old_string: '    <a class="button"', new_string: HOURS + '    <a class="button"' }); }
    else if (steps === 2) tool("edit_file", { path: "style.css", old_string: "main { padding", new_string: "h2 { margin: 24px 0 4px; }\nmain { padding" });
    else text("Done. The page now shows your opening hours, Monday to Saturday from 7 to 18.");
  } else if (/prices/i.test(task)) { text("Checking the menu."); if (!steps) tool("read_file", { path: "app.js" }); }
  else text("All three pages load and every link works.");
  ev.push({ type: "message_stop" }); if (/prices/i.test(task) && steps) await new Promise((r) => setTimeout(r, 60000).unref());
  res.writeHead(200, { "content-type": "text/event-stream" }); for (const e of ev) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); res.end();
}); });

const imp = { run: (p, id) => p.evaluate(async (i) => { (await import("/js/ui/commands.js")).run(i); }, id), clean: (p) => p.evaluate(() => { document.querySelectorAll(".toast").forEach((e) => e.remove()); }) };
async function boot(browser, theme, size = { width: 412, height: 860 }, { tips = false, open = "index.html" } = {}) {
  const mobile = size.width < 700; fs.rmSync(ROOT + "/cf", { recursive: true, force: true }); fs.mkdirSync(ROOT + "/cf"); write();
  fs.writeFileSync(ROOT + "/cf/settings.json", JSON.stringify({ "ui.appearance": theme, "ui.tips": tips, "editor.minimap": false, "editor.wordWrap": "off", "ai.provider": "anthropic" }));
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: mobile, isMobile: mobile, colorScheme: theme }); const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`); await page.waitForFunction(() => window.__cfReady, null, { timeout: 60000 });
  await page.evaluate(async (port) => { const { N } = await import("/js/core/bridge.js"); await N.secret.set("ai.anthropic", "demo"); (await import("/js/features/agentcore.js")).PROVIDERS.anthropic.base = "http://127.0.0.1:" + port; }, AI);
  await page.evaluate(async () => { const { N } = await import("/js/core/bridge.js"); for (const s of await N.live.list()) await N.live.stop(s.port); (await import("/js/features/live.js")).refresh(); });
  if (open) { await page.evaluate(async ([d, f]) => { await (await import("/js/main.js")).openFolder(d); await (await import("/js/ui/editor.js")).openFile(d + "/" + f); }, [D, open]); await page.waitForSelector(".monaco-editor .view-line"); await page.waitForTimeout(900); }
  return { ctx, page, snap: async (name) => { await imp.clean(page); await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}/${name}-${theme}.png` }); console.log(name, theme); } };
}
const type = async (page, lines) => { for (const l of lines) { await page.evaluate(async (t) => { await (await import("/js/ui/terminal.js")).write(t + "\r"); }, l); await page.waitForTimeout(650); } await page.evaluate(() => document.activeElement?.blur?.()); };
const PROMPT = `cd ${D}; export PS1='\\[\\e[32m\\]corner-bakery\\[\\e[0m\\] $ '; clear`;

const SCENES = {
  editor: async ({ snap }) => snap("editor"),
  preview: async ({ page, snap }) => { await page.click("#btn-run"); await page.waitForTimeout(700); const c = page.locator(".ctx-item").first(); if (await c.count()) await c.click(); await page.evaluate(async () => { document.getElementById("panel").style.setProperty("--panel-h", "500px"); (await import("/js/core/settings.js")).settings.state.panelHeight = 500; }); await page.waitForTimeout(2600); await snap("preview"); },
  search: async ({ page, snap }) => { await page.click('#bottomnav [data-nav="explorer"]'); await page.click('#side-nav [data-view="search"]'); await page.waitForTimeout(400); await page.fill("#view-search input", "bakery"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500); await page.evaluate(() => document.activeElement?.blur?.()); await snap("search"); },
  terminal: async ({ page, snap }) => { await page.evaluate(async () => (await import("/js/ui/panel.js")).show("terminal")); await page.waitForSelector("#panel .xterm-screen, .sheet .xterm-screen"); await page.waitForTimeout(900); await type(page, [PROMPT, "ls", "node -e \"console.log(6 * 7)\"", "wc -l *"]); await snap("terminal"); },
  termmode: async ({ page, snap }) => { await imp.run(page, "app.terminalMode"); await page.waitForTimeout(800); await page.click('#termmode .tm-card button:has-text("Android shell")').catch(() => {}); await page.waitForSelector("#termmode .term-body.on .xterm"); await page.waitForTimeout(800); await type(page, [PROMPT, "ls -l", "git --version", "node --version", "python3 --version"]); await snap("termmode"); },
  agents: async ({ page, snap }) => {
    await imp.run(page, "agents.open"); await page.waitForSelector("#agents .ag-newbox"); await page.fill(".ag-newbox .ag-input", "Add the opening hours to the page: Monday to Saturday, 7 to 18"); await page.evaluate(() => document.activeElement?.blur?.()); await snap("agents-new");
    await page.click(".ag-go"); await page.waitForSelector(".ag-ask"); await page.waitForTimeout(500); await snap("agents-ask");
    await page.click(".ag-yes"); await page.waitForTimeout(500); await page.waitForSelector(".ag-ask"); await page.click(".ag-yes"); await page.waitForSelector('.ag-reply:has-text("Done.")'); await page.click(".ag-changes-btn"); await page.waitForTimeout(400); await page.click(".ag-file summary"); await page.waitForTimeout(500); await snap("agents-changes");
  },
  list: async ({ page, snap }) => {
    await imp.run(page, "agents.open"); await page.waitForSelector("#agents .ag-newbox"); const task = async (t) => { if (!(await page.isVisible(".ag-newbox"))) { await page.click(".ag-back"); await page.click(".ag-new"); } await page.fill(".ag-newbox .ag-input", t); await page.click(".ag-go"); await page.waitForTimeout(900); };
    await task("Check that every link works"); await task("Update the prices on the menu"); await task("Add the opening hours to the page"); await page.waitForSelector(".ag-ask"); if (await page.isVisible(".ag-back")) await page.click(".ag-back"); await snap("agents-list");
  },
};
const TIPS = {
  welcome: async ({ page, snap }) => { await page.evaluate(() => { const st = document.createElement("style"); st.id = "nocall"; st.textContent = ".callout{display:none}"; document.head.append(st); }); await page.waitForTimeout(500); await snap("welcome"); await page.evaluate(() => document.getElementById("nocall").remove()); },
  tour: async ({ page, snap }) => { await page.waitForSelector(".callout .co-btn.primary"); await page.click(".callout .co-btn.primary"); for (let i = 0; i < 9; i++) { await page.waitForTimeout(400); if (/agent/i.test(await page.textContent(".callout .co-title"))) break; await page.click(".callout .co-btn.primary"); } await snap("tour"); },
  what: async ({ page, snap }) => { await page.keyboard.press("Escape"); await page.evaluate(async ([d]) => { await (await import("/js/main.js")).openFolder(d); await (await import("/js/ui/editor.js")).openFile(d + "/index.html"); }, [D]); await page.waitForTimeout(1500); await page.keyboard.press("Escape"); await imp.run(page, "help.what"); await page.waitForSelector(".co-what"); await page.click("#btn-run"); await page.waitForTimeout(400); await snap("what"); },
};
const DESK = async ({ page, snap }) => {
  await page.evaluate(async () => (await import("/js/ui/panel.js")).show("terminal")); await page.waitForTimeout(1300); await type(page, [PROMPT, "ls", "wc -l *"]); await snap("desktop");
  await imp.run(page, "agents.open"); await page.waitForSelector("#agents .ag-newbox"); await page.fill(".ag-newbox .ag-input", "Add the opening hours to the page: Monday to Saturday, 7 to 18"); await page.click(".ag-go"); await page.waitForSelector(".ag-ask"); await page.click(".ag-yes"); await page.waitForTimeout(500); await page.waitForSelector(".ag-ask"); await page.click(".ag-changes-btn").catch(() => {}); await page.waitForTimeout(400); await snap("desktop-agents");
};

(async () => {
  fs.mkdirSync(ROOT + "/home", { recursive: true });
  const host = spawn("node", [path.join(__dirname, "../devhost/server.js"), "--root", ROOT, "--port", String(PORT)], { stdio: "ignore" }); await new Promise((r) => ai.listen(AI, "127.0.0.1", r)); await new Promise((r) => setTimeout(r, 1500));
  const browser = await chromium.launch(); let bad = 0; const only = process.argv[3]?.split(",");
  const go = async (name, fn, s) => { try { await fn(s); } catch (e) { bad++; console.log("FAIL", name, e.message.split("\n")[0]); await s.page.screenshot({ path: `${OUT}/_fail-${name}.png` }); } };
  try {
    for (const theme of ["light", "dark"]) {
      for (const [n, fn] of Object.entries(SCENES)) { if (only && !only.includes(n)) continue; const s = await boot(browser, theme); await go(n, fn, s); await s.ctx.close(); }
      if (!only || only.includes("tips")) { const s = await boot(browser, theme, undefined, { tips: true, open: null }); for (const [n, fn] of Object.entries(TIPS)) await go(n, fn, s); await s.ctx.close(); }
      if (!only || only.includes("desk")) { const s = await boot(browser, theme, { width: 1280, height: 800 }); await go("desk", DESK, s); await s.ctx.close(); }
    }
  } finally { await browser.close(); host.kill(); ai.close(); }
  console.log(bad ? bad + " failed" : "done → " + OUT); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
