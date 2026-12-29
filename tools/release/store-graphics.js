// Draws the images of the Google Play listing from the screenshots of tools/e2e/product-shots.js.
//   NODE_PATH=$(npm root -g) node tools/release/store-graphics.js <folder with the screenshots>
const { chromium } = require("playwright"); const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const R = path.join(__dirname, "../.."), S = path.resolve(process.argv[2]), OUT = path.join(R, "fastlane/metadata/android/en-US/images");
const uri = (f, t) => `data:${t};base64,${fs.readFileSync(f).toString("base64")}`, shot = (n) => uri(path.join(S, n + ".png"), "image/png");
const font = uri(path.join(R, "website/public/assets/fonts/HankenGrotesk.woff2"), "font/woff2");
const CSS = `@font-face{font-family:H;src:url(${font});font-weight:100 900}*{box-sizing:border-box;margin:0}body{font-family:H;overflow:hidden;position:relative}
.ph{background:#0e0f10;border-radius:78px;padding:18px;position:absolute;box-shadow:0 40px 90px -30px #0008}.ph img{display:block;width:100%;border-radius:62px}
.co{position:absolute;background:#2b2a29;color:#fbfaf8;padding:24px 30px;font-size:36px;line-height:1.25;font-weight:600}.co svg{position:absolute;fill:#2b2a29;top:calc(100% - 1px)}`;
// text, picture, background, [callout text, left, top, tail points right?]
const SHOTS = [
  ["Build it on<br>your phone", "preview-light", "#0b74c9", "#fff", null],
  ["An agent that<br>asks first", "agents-ask-light", "#f5f6f7", "#17181a", ["You see every change<br>before it happens", 90, 1130, true]],
  ["A real Linux<br>terminal", "termmode-dark", "#17181a", "#fff", null],
  ["New to coding?<br>Take the tour", "tour-light", "#0b74c9", "#fff", null],
  ["Tap anything to<br>see what it does", "what-light", "#f5f6f7", "#17181a", null],
  ["Several tasks<br>at the same time", "agents-list-dark", "#17181a", "#fff", null],
  ["Search your<br>whole project", "search-light", "#0b74c9", "#fff", null],
  ["Start with<br>a few taps", "welcome-light", "#f5f6f7", "#17181a", null],
];
const tail = (right) => `<svg width="170" height="90" style="left:${right ? 190 : 20}px" viewBox="0 0 170 90"><path d="${right ? "M0 0L170 90L80 0Z" : "M90 0L0 90L170 0Z"}"/></svg>`;
(async () => {
  const b = await chromium.launch(), page = await (await b.newContext({ deviceScaleFactor: 1 })).newPage();
  const draw = async (w, h, bg, html, file) => { await page.setViewportSize({ width: w, height: h }); await page.setContent(`<style>${CSS}body{width:${w}px;height:${h}px;background:${bg}}</style>${html}`); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); fs.mkdirSync(path.dirname(file), { recursive: true }); await page.screenshot({ path: file }); };
  fs.rmSync(path.join(OUT, "phoneScreenshots"), { recursive: true, force: true });
  for (const [i, [text, img, bg, ink, co]] of SHOTS.entries())
    await draw(1080, 1920, bg, `<h1 style="position:absolute;left:0;right:0;top:92px;text-align:center;color:${ink};font-size:100px;line-height:1.04;font-weight:600;letter-spacing:-.035em">${text}</h1><div class="ph" style="left:150px;width:780px;top:356px"><img src="${shot(img)}"></div>${co ? `<div class="co" style="left:${co[1]}px;top:${co[2]}px">${co[0]}${tail(co[3])}</div>` : ""}`, path.join(OUT, "phoneScreenshots", `${i + 1}.png`));
  for (const dir of ["sevenInchScreenshots", "tenInchScreenshots"]) { fs.mkdirSync(path.join(OUT, dir), { recursive: true }); for (const [i, n] of ["desktop-light", "desktop-agents-light", "desktop-dark", "desktop-agents-dark"].entries()) fs.copyFileSync(path.join(S, n + ".png"), path.join(OUT, dir, `${i + 1}.png`)); }
  await draw(1024, 500, "#0b74c9", `<div style="position:absolute;left:64px;top:122px;color:#fff"><div style="font-size:78px;font-weight:600;letter-spacing:-.04em;line-height:1">CodeForge</div><div style="font-size:35px;line-height:1.28;margin-top:22px;font-weight:450">Code editor, Linux terminal<br>and AI agents on Android</div></div>
    <div class="ph" style="left:668px;top:120px;width:290px;padding:9px;border-radius:36px"><img style="border-radius:28px" src="${shot("preview-light")}"></div><div class="co" style="left:492px;top:334px;font-size:23px;padding:14px 18px">Live preview<svg width="110" height="62" style="left:92px" viewBox="0 0 110 70"><path d="M0 0L110 70L56 0Z"/></svg></div>`, path.join(OUT, "featureGraphic.png"));
  // Google Play rounds the corners itself: the icon is a full square
  await draw(512, 512, "#007acc", `<svg width="512" height="512" viewBox="0 0 108 108" style="display:block"><path d="M40 41L26 54L40 67M68 41L82 54L68 67M58 38L50 70" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`, path.join(OUT, "icon.png"));
  await b.close();
  execFileSync("python3", ["-c", "import sys;from PIL import Image\no=sys.argv[1]\nImage.open(o+'/icon.png').convert('RGBA').save(o+'/icon.png',optimize=True)\nImage.open(o+'/featureGraphic.png').convert('RGB').save(o+'/featureGraphic.png',optimize=True)", OUT]);
  console.log("done → " + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
