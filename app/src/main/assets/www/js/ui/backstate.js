// Android 13+ asks an app beforehand whether it wants the Back button (predictive back). While nothing is open the system keeps it and can
// play its own "back to home" animation; as soon as a dialog, sheet, drawer … opens we take it over. This file only tells the native side which it is.
import { N } from "../core/bridge.js";
import { bus } from "../core/events.js";

export function init({ canBack, native }) {
  if (!native) return;
  let last = null, queued = false;
  const check = () => { queued = false; const v = !!canBack(); if (v !== last) { last = v; N.sys.setBack(v).catch(() => { last = null; }); } };
  const soon = () => { if (!queued) { queued = true; setTimeout(check, 30); } };
  const mo = new MutationObserver(soon);
  mo.observe(document.body, { childList: true, attributes: true, attributeFilter: ["class"] });
  for (const el of [document.getElementById("overlay"), document.getElementById("sidebar"), ...document.querySelectorAll(".sheet")]) if (el) mo.observe(el, { childList: el.id === "overlay", attributes: true, attributeFilter: ["class"] });
  for (const ev of ["kbd:state", "dirty", "agents:shown", "agents:hidden", "panel"]) bus.on(ev, soon);
  N.on("app.resume", () => { last = null; soon(); });
  soon();
}
