// Callouts: the flat speech-bubble help boxes. One polygon per box: a sharp-cornered rectangle whose tail reaches to the thing it
// explains. The tail is short when the target sits right under / over / beside the box, and long and slanted when it is off to one side.
//   const c = show({ target, title, text, actions: [{ label, primary, run }], step: "2 of 5", spotlight: true, onClose });
//   c.close();
// `target` may be an element, a selector or a function; without one the box is centred and has no tail.
import { h, icon, clamp } from "./util.js";

const NS = "http://www.w3.org/2000/svg";
const M = 12;            // distance to the screen edge
let current = null;
export const isOpen = () => !!current;
export const close = (why = "replaced") => current?.close(why);

const resolve = (t) => { const el = typeof t === "function" ? t() : typeof t === "string" ? [...document.querySelectorAll(t)].find(visible) : t; return el && visible(el) ? el : null; };
export function visible(el) { if (!el?.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && getComputedStyle(el).visibility !== "hidden"; }

/**
 * Where the box goes and which way its tail points. Pure geometry, so it can be tested without a page.
 * r = target rect, w/h = box size, W/H = screen. Returns { x, y, side, path, ox, oy, sw, sh } where path is relative to (ox, oy).
 */
export function layout(r, w, hh, W, H, prefer) {
  const room = { bottom: H - r.bottom, top: r.top, right: W - r.right, left: r.left };
  const gapV = 30, gapH = 34;
  const fits = { bottom: room.bottom >= hh + gapV + M, top: room.top >= hh + gapV + M, right: room.right >= w + gapH + M, left: room.left >= w + gapH + M };
  const order = [prefer, "bottom", "top", "right", "left"].filter(Boolean);
  const side = order.find((s) => fits[s]) || (room.bottom >= room.top ? "bottom" : "top");
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let x, y, tx, ty;       // box corner, tail tip
  if (side === "bottom" || side === "top") {
    // the box leans towards the middle of the screen, so a target near an edge gets the long slanted tail
    x = clamp(cx + (W / 2 - cx) * 0.35 - w / 2, M, Math.max(M, W - w - M)); tx = clamp(cx, 6, W - 6);
    if (side === "bottom") { ty = Math.min(r.bottom + 4, H - 24); y = clamp(ty + gapV, M, Math.max(M, H - hh - M)); }
    else { ty = Math.max(r.top - 4, 24); y = clamp(ty - gapV - hh, M, Math.max(M, H - hh - M)); }
  } else {
    y = clamp(cy + (H / 2 - cy) * 0.35 - hh / 2, M, Math.max(M, H - hh - M)); ty = clamp(cy, 6, H - 6);
    if (side === "right") { tx = r.right + 4; x = tx + gapH; } else { tx = r.left - 4; x = tx - gapH - w; }
  }
  const px = Math.round(tx - x), py = Math.round(ty - y);      // tip, relative to the box
  let path;
  if (side === "bottom" || side === "top") {
    const base = clamp(w * 0.16, 26, 52);                       // width of the tail where it leaves the box
    const mid = clamp(px + (w / 2 - px) * 0.42, base / 2 + 14, w - base / 2 - 14);   // pulled towards the middle: that is what slants the tail
    const a = Math.round(mid - base / 2), b = Math.round(mid + base / 2);
    path = side === "bottom" ? `M0 0H${a}L${px} ${py}L${b} 0H${w}V${hh}H0Z` : `M0 0H${w}V${hh}H${b}L${px} ${py}L${a} ${hh}H0Z`;
  } else {
    const base = clamp(hh * 0.24, 20, 40);
    const mid = clamp(py + (hh / 2 - py) * 0.42, base / 2 + 10, hh - base / 2 - 10);
    const a = Math.round(mid - base / 2), b = Math.round(mid + base / 2);
    path = side === "right" ? `M0 0H${w}V${hh}H0V${b}L${px} ${py}L0 ${a}Z` : `M0 0H${w}V${a}L${px} ${py}L${w} ${b}V${hh}H0Z`;
  }
  return { x: Math.round(x), y: Math.round(y), side, path, px, py };
}

export function show({ target = null, title = "", text = "", actions = [], step = "", side, spotlight = false, dismissable = true, yields = false, onClose, className = "" } = {}) {
  close("replaced");
  const before = document.activeElement;
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "co-shape"); svg.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(NS, "path"); svg.append(shape);
  const btns = actions.map((a) => h("button.co-btn" + (a.primary ? ".primary" : ""), { type: "button", onclick: (e) => { e.stopPropagation(); const keep = a.run?.(); if (keep !== true) api.close(a.id || "action"); } }, a.label));
  const box = h("div.co-box", h("div.co-body",
    title ? h("div.co-title", title) : null,
    text instanceof Node ? text : h("div.co-text", text),
    btns.length || step ? h("div.co-foot", step ? h("span.co-step", step) : null, h("span.co-sp"), ...btns) : null),
  dismissable ? h("button.co-x", { type: "button", title: "Close", "aria-label": "Close this tip", onclick: () => api.close("dismissed") }, icon("close")) : null);
  const ring = h("div.co-ring" + (spotlight ? ".dim" : ""));
  const root = h("div.callout" + (className ? "." + className : ""), { role: "dialog", tabIndex: -1, "aria-label": title || "Tip", "aria-live": "polite" }, ring, svg, box);
  document.body.append(root);
  let raf = 0, last = "", dead = false, lost = 0;
  const place = () => {
    if (dead) return;
    if (yields && document.querySelector(".modal-wrap,.qp-wrap,.ctx,.busy")) return api.close("covered");   // a tip never sits on top of a dialog or menu
    const vv = window.visualViewport, W = Math.round(vv?.width || innerWidth), H = Math.round(vv?.height || innerHeight);
    const el = resolve(target); const r = el?.getBoundingClientRect();
    const key = [W, H, r && [r.left, r.top, r.width, r.height].map(Math.round), box.offsetWidth, box.offsetHeight].join();
    if (target && !el) { if (++lost > 45) return api.close("lost"); } else lost = 0;   // the thing it points at went away
    if (key !== last && !(target && !el)) {
      last = key;
      const w = box.offsetWidth, hh = box.offsetHeight;
      if (!el) { box.style.left = Math.round((W - w) / 2) + "px"; box.style.top = Math.round((H - hh) / 2) + "px"; shape.setAttribute("d", `M0 0H${w}V${hh}H0Z`); svg.style.left = box.style.left; svg.style.top = box.style.top; ring.style.display = spotlight ? "" : "none"; ring.style.cssText += ";left:50%;top:50%;width:0;height:0"; root.dataset.side = "none"; }
      else {
        const l = layout(r, w, hh, W, H, side);
        box.style.left = l.x + "px"; box.style.top = l.y + "px"; svg.style.left = l.x + "px"; svg.style.top = l.y + "px"; shape.setAttribute("d", l.path);
        root.style.setProperty("--ox", l.x + l.px + "px"); root.style.setProperty("--oy", l.y + l.py + "px");
        ring.style.display = ""; Object.assign(ring.style, { left: r.left - 3 + "px", top: r.top - 3 + "px", width: r.width + 6 + "px", height: r.height + 6 + "px" });
        root.dataset.side = l.side;
      }
      root.classList.add("ready");
    }
    raf = requestAnimationFrame(place);   // follows its target while sheets, tabs and the keyboard move things around
  };
  const onKey = (e) => {
    if (e.key === "Enter" && document.activeElement === root) { const b = btns.find((x) => x.classList.contains("primary")); if (b) { e.preventDefault(); e.stopPropagation(); b.click(); } return; }
    if (e.key === "Escape" && dismissable) { e.preventDefault(); e.stopPropagation(); api.close("dismissed"); }
  };
  document.addEventListener("keydown", onKey, true);
  const api = {
    root, close(why = "closed") {
      if (dead) return; dead = true; cancelAnimationFrame(raf); document.removeEventListener("keydown", onKey, true);
      if (current === api) current = null; root.remove();
      if (root.contains(document.activeElement) && before?.isConnected) before.focus?.({ preventScroll: true });
      onClose?.(why);
    },
  };
  current = api; place();
  // Enter goes to the main button, but a tip that appears by itself must not take the keyboard away from someone who is typing
  const typing = yields && document.activeElement && document.activeElement !== document.body;
  if (btns.length && !typing) root.focus({ preventScroll: true });   // Enter = the main button, Tab reaches the others
  return api;
}
