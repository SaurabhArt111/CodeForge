const { chromium } = require("playwright"); const fs = require("fs");
/** The tour offer and one-time tips would cover what the suites click on; v90.js, which tests them, passes tips: true. */
function noTips() { const f = "/tmp/cf-dev/cf/settings.json"; let s = {}; try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch { /* first start */ } if (!("ui.tips" in s)) { fs.mkdirSync("/tmp/cf-dev/cf", { recursive: true }); fs.writeFileSync(f, JSON.stringify({ ...s, "ui.tips": false })); } }
async function launch({ mobile = false, url = "http://127.0.0.1:8780/", tips = false } = {}) {
  if (!tips) noTips();
  const browser = await chromium.launch();
  const ctx = await browser.newContext(mobile ? { viewport: { width: 412, height: 860 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(m.type() + ": " + m.text()); });
  page.on("pageerror", (e) => logs.push("pageerror: " + e.message));
  page.on("requestfailed", (r) => logs.push("reqfail: " + r.url()));
  page.on("response", (r) => { if (r.status() >= 400) logs.push(`http ${r.status()}: ${r.url()}`); });
  await page.goto(url);
  return { browser, ctx, page, logs };
}
module.exports = { launch };
