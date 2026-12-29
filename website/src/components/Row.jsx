import { useId, useState } from "react";
import { url } from "../lib/site.js";

/** A phone screenshot in a light and a dark version; the page shows the one that fits its theme. */
export function Phone({ name, alt, eager = false, className = "" }) {
  const p = { width: 412, height: 860, decoding: "async", loading: eager ? "eager" : "lazy" };
  return (<div className={"phone " + className}>
    <img className="only-light" src={url(`assets/v9/${name}-light.webp`)} alt={alt} {...p} />
    <img className="only-dark" src={url(`assets/v9/${name}-dark.webp`)} alt={alt} {...p} />
  </div>);
}

/** One feature: text on one side, a phone on the other, and captions under it that switch the picture. */
export default function Row({ id, title, text, shots, link, flip }) {
  const [i, setI] = useState(0); const uid = useId();
  const key = (e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!d) return; e.preventDefault(); const k = (i + d + shots.length) % shots.length; setI(k); document.getElementById(`${uid}-${k}`)?.focus(); };
  return (<section id={id} className={"row" + (flip ? " flip" : "")}><div className="wrap">
    <div className="row-text"><h2>{title.map((l) => <span key={l}>{l}</span>)}</h2><p>{text}</p>{link}</div>
    <div className="row-view">
      <div id={`${uid}-p`} role="tabpanel" aria-label={shots[i].label} className="row-phones">{shots.map((s, n) => <div key={s.name} className={"row-shot" + (n === i ? " on" : "")} aria-hidden={n !== i}><Phone name={s.name} alt={n === i ? s.alt : ""} /></div>)}</div>
      <div className="caps" role="tablist" aria-label="Choose a picture">{shots.map((s, n) => <button key={s.name} id={`${uid}-${n}`} role="tab" type="button" aria-selected={n === i} aria-controls={`${uid}-p`} tabIndex={n === i ? 0 : -1} onClick={() => setI(n)} onKeyDown={key}>{s.label}</button>)}</div>
    </div>
  </div></section>);
}
