#!/usr/bin/env node
// Checks the project against Google's technical rules before an upload. No dependencies, needs Node 18 or newer.
//   node tools/release/check-play.mjs            the source tree
//   node tools/release/check-play.mjs --ci       the same, for the workflow (the key comes from secrets)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), CI = process.argv.includes("--ci");
const read = (f) => { try { return fs.readFileSync(path.join(R, f), "utf8"); } catch { return ""; } };
const SKIP = new Set(["node_modules", ".git", "build", ".gradle", ".cxx", "dist", "release", "web-dist", ".idea", ".kotlin"]);
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(f, out); } else if (e.isFile()) out.push(f); } return out; };
const rel = (f) => path.relative(R, f).replace(/\\/g, "/");
let bad = 0, warn = 0;
const head = (t) => console.log("\n" + t), ok = (c, t, fix = "") => { if (!c) bad++; console.log((c ? "  ok    " : "  FAIL  ") + t + (!c && fix ? "\n        " + fix : "")); }, note = (c, t, fix = "") => { if (!c) warn++; console.log((c ? "  ok    " : "  check ") + t + (!c && fix ? "\n        " + fix : "")); };

const gradle = read("app/build.gradle.kts"), top = read("build.gradle.kts"), main = read("app/src/main/AndroidManifest.xml").replace(/<!--[\s\S]*?-->/g, ""), files = walk(R);
const num = (re, s = gradle) => +(s.match(re)?.[1] || 0);

head("Build");
ok(num(/targetSdk\s*=\s*(\d+)/) >= 36, `target API level ${num(/targetSdk\s*=\s*(\d+)/)} (Google Play asks for 36)`); ok(num(/compileSdk\s*=\s*(\d+)/) >= 36, "compiled against API level 36");
const vc = num(/versionCode\s*=\s*(\d+)/); ok(vc > 0 && vc < 2100000000, `version code ${vc}, version name ${gradle.match(/versionName\s*=\s*"([^"]+)"/)?.[1]}`);
ok(/isMinifyEnabled = true/.test(gradle) && /isShrinkResources = true/.test(gradle), "R8 and resource shrinking are on for releases"); ok(!/signingConfigs\.getByName\("debug"\)/.test(gradle), "releases are never signed with the debug key");
ok(!/isDebuggable\s*=\s*true/.test(gradle) && !/android:debuggable/.test(main), "releases are not debuggable"); ok(/com\.android\.application"\) version "8\.(1[1-9]|[2-9]\d)|version "9\./.test(top), "Android Gradle plugin supports API level 36");
const libs = files.filter((f) => /jniLibs[\\/](arm64-v8a|x86_64)[\\/].*\.so$/.test(f)), small = libs.filter((f) => { const b = fs.readFileSync(f); if (b[4] !== 2) return false;   /* a 32-bit helper (proot loader) */ const off = Number(b.readBigUInt64LE(32)), size = b.readUInt16LE(54), n = b.readUInt16LE(56); for (let i = 0; i < n; i++) { const p = off + i * size; if (b.readUInt32LE(p) === 1 && b.readBigUInt64LE(p + 48) < 16384n) return true; } return false; });
ok(libs.length > 0 && !small.length, `16 KB memory pages: ${libs.length} prebuilt 64-bit libraries are aligned`, small.map(rel).join(", ")); ok(num(/ndkVersion = "(\d+)/) >= 28, "own native code is built with NDK 28 or newer (16 KB by default)");
ok(["arm64-v8a", "armeabi-v7a", "x86_64"].every((a) => gradle.includes(a)), "64-bit versions of all native code are included");

head("Permissions and components (Google Play build)");
const perms = [...main.matchAll(/uses-permission[^>]*android:name="android\.permission\.([A-Z_]+)"/g)].map((m) => m[1]);
const special = ["MANAGE_EXTERNAL_STORAGE", "REQUEST_INSTALL_PACKAGES", "QUERY_ALL_PACKAGES", "SYSTEM_ALERT_WINDOW", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO", "ACCESS_FINE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "READ_SMS", "SEND_SMS", "READ_CONTACTS", "READ_CALL_LOG", "CAMERA", "RECORD_AUDIO", "USE_EXACT_ALARM", "USE_FULL_SCREEN_INTENT", "READ_PHONE_STATE", "GET_ACCOUNTS"].filter((p) => perms.includes(p));
ok(!special.length, "no permission that needs a special approval: " + perms.join(", "), special.join(", "));
const comps = main.match(/<(activity|service|receiver|provider)\b[^>]*>/g) || []; ok(comps.length && comps.every((c) => /android:exported="(true|false)"/.test(c)), `all ${comps.length} components say whether other apps may use them`);
ok(comps.filter((c) => /exported="true"/.test(c)).every((c) => /MainActivity/.test(c) || /android:permission=/.test(c)), "only the main screen and the protected documents provider are open to other apps");
const nsc = read("app/src/main/res/xml/network_security_config.xml"); ok(/base-config[^>]*cleartextTrafficPermitted="false"/.test(nsc) && !/usesCleartextTraffic="true"/.test(main), "HTTPS only (plain http is allowed for localhost previews)");
ok(/PROPERTY_SPECIAL_USE_FGS_SUBTYPE/.test(main) && /foregroundServiceType="specialUse"/.test(main), "the foreground service has a type and says what it is for"); ok(/allowBackup="false"/.test(main), "app data is not copied to cloud backups");

head("Code");
const kt = files.filter((f) => f.endsWith(".kt")), ksrc = kt.map((f) => fs.readFileSync(f, "utf8")).join("\n");
const pis = [...ksrc.matchAll(/PendingIntent\.get(Activity|Service|Broadcast)\(/g)]; ok(pis.every((m) => /FLAG_IMMUTABLE/.test(ksrc.slice(m.index, m.index + 420))), `all ${pis.length} PendingIntents are immutable`);
ok(!/allow(File|UniversalAccessFromFileURLs|FileAccessFromFileURLs)Access\w*\s*=\s*true|setAllowFileAccess\(true\)/.test(ksrc), "WebViews cannot read files"); ok(!/DexClassLoader|PathClassLoader|InMemoryDexClassLoader/.test(ksrc), "no app code is loaded at run time"); ok(!/MODE_WORLD_(READ|WRIT)EABLE/.test(ksrc), "no world-readable files");
const text = files.filter((f) => /\.(kt|kts|js|mjs|cjs|jsx|json|xml|properties|toml|sh|bat|yml|html|md|java)$/.test(f) && fs.statSync(f).size < 3e6 && !/[\\/]vendor[\\/]/.test(f));
const SECRET = /AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|sk-ant-api\d\d-[\w-]{40,}|sk-proj-[\w-]{40,}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{60,}|xox[bp]-[\w-]{20,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----\s*\n[A-Za-z0-9+/=]{40}/; const leaks = text.filter((f) => SECRET.test(fs.readFileSync(f, "utf8"))).map(rel);
ok(!leaks.length, `no API keys or private keys in ${text.length} source files`, leaks.join(", ")); const keys = files.filter((f) => /\.(jks|keystore|p12|pfx|pepk)$/.test(f)).map(rel); ok(!keys.length, "no key files inside the project", keys.join(", "));
ok(fs.existsSync(path.join(R, "app/src/play/assets/rootfs/aarch64.rootfs")), "the Linux base system is part of the app, not a download");

head("Store listing");
const L = "fastlane/metadata/android/en-US/", len = (f) => [...read(L + f).trim()].length;
for (const [f, max, name] of [["title.txt", 30, "app name"], ["short_description.txt", 80, "short description"], ["full_description.txt", 4000, "full description"], [`changelogs/${vc}.txt`, 500, "release notes"]]) ok(len(f) > 0 && len(f) <= max, `${name}: ${len(f)} of ${max} characters`, L + f);
const png = (f) => { try { const b = fs.readFileSync(path.join(R, L, f)); return b.readUInt32BE(0) === 0x89504e47 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: b[25], size: b.length } : null; } catch { return null; } };
const ic = png("images/icon.png"); ok(ic?.w === 512 && ic.h === 512 && ic.type === 6 && ic.size <= 1048576, "app icon 512 × 512, 32-bit PNG, under 1 MB"); const fg = png("images/featureGraphic.png"); ok(fg?.w === 1024 && fg.h === 500 && fg.type === 2, "feature graphic 1024 × 500, 24-bit PNG without transparency");
for (const [dir, name, need] of [["phoneScreenshots", "phone screenshots", true], ["sevenInchScreenshots", "7-inch tablet screenshots", false], ["tenInchScreenshots", "10-inch tablet screenshots", false]]) { let l = []; try { l = fs.readdirSync(path.join(R, L, "images", dir)).filter((f) => f.endsWith(".png")); } catch { /* none */ } const g = l.map((f) => png(`images/${dir}/${f}`)); if (need || l.length) ok(l.length >= 2 && l.length <= 8 && g.every((i) => i && Math.min(i.w, i.h) >= 320 && Math.max(i.w, i.h) <= 3840 && Math.max(i.w, i.h) <= 2 * Math.min(i.w, i.h) && i.size <= 8388608), `${l.length} ${name}, sizes are allowed`); }

head("Yours to fill in");
const site = process.env.CODEFORGE_SITE_URL || read("gradle.properties").match(/^CODEFORGE_SITE_URL=(.*)$/m)?.[1]?.trim() || ""; ok(/^https:\/\/[^/]+\.[^/]+/.test(site) && !site.endsWith("/"), "address of your website: " + (site || "not set"), "Put it in gradle.properties: CODEFORGE_SITE_URL=https://your-site.example  (the app links to /privacy and sends AI reports to /report)");
const cfg = read("website/public/site-config.js"), filled = (k) => !!cfg.match(new RegExp(`^\\s*${k}:\\s*"([^"]+)"`, "m")); note(filled("developerName"), "developer name on the privacy page", "website/public/site-config.js: developerName"); note(filled("contactEmail"), "contact e-mail on the privacy page", "website/public/site-config.js: contactEmail");
if (!CI) ok(fs.existsSync(path.join(os.homedir(), "codeforge-keys", "keystore.properties")) || fs.existsSync(path.join(R, "keystore.properties")) || !!process.env.CF_KEYSTORE_FILE, "upload key", "Run tools/release/make-keystore (.bat on Windows, .sh on Mac and Linux). Once is enough.");
console.log(bad ? `\n${bad} to fix before you can upload${warn ? `, ${warn} more to look at` : ""}.` : `\nReady to build${warn ? `, ${warn} more to look at` : ""}.`); process.exit(bad ? 1 : 0);
