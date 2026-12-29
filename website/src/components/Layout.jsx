import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { config, url } from "../lib/site.js";
import { ThemePicker } from "./Theme.jsx";

export const Arrow = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>);
export const DownloadIcon = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 20h16" /></svg>);

/** The one main button of the site: Google Play once the listing is live, the download page until then. */
export function GetButton({ small = false }) {
  const c = config(); const cls = "btn primary" + (small ? " small" : "");
  return c.playStoreUrl ? <a className={cls} href={c.playStoreUrl}>{small ? "Google Play" : "Get it on Google Play"}</a> : <Link className={cls} to="/download">{small ? "Get the app" : "Get the Android app"}</Link>;
}

export default function Layout() {
  const c = config(); const { pathname, hash } = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => {   // scroll to #sections and reset on page change
    if (hash && !hash.includes(":")) { const t = document.getElementById(hash.slice(1)); if (t) { t.scrollIntoView(); return; } }
    if (!pathname.startsWith("/code")) window.scrollTo(0, 0);
  }, [pathname, hash]);
  useEffect(() => setMenu(false), [pathname, hash]);
  return (<>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top"><div className="wrap">
      <Link className="brand" to="/"><img src={url("assets/logo.svg")} alt="" width="28" height="28" />CodeForge</Link>
      <nav id="site-navigation" className={menu ? "open" : ""} aria-label="Main">
        <NavLink to="/features">Features</NavLink><NavLink to="/guide">Guide</NavLink><NavLink to="/docs">Docs</NavLink><NavLink to="/updates">What’s new</NavLink>
        <a href={url("app/")}>Web editor</a>
      </nav>
      <GetButton small />
      <button className="nav-toggle" type="button" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} aria-controls="site-navigation" onClick={() => setMenu((v) => !v)}><i /><i /></button>
    </div></header>
    <main id="main"><Outlet /></main>
    <footer className="foot"><div className="wrap">
      <div className="foot-top">
        <div className="foot-brand"><Link className="brand" to="/"><img src={url("assets/logo.svg")} alt="" width="28" height="28" />CodeForge</Link><p>A code editor with a Linux terminal and AI agents, for your phone and your browser.</p></div>
        <nav className="foot-cols" aria-label="Footer">
          <div><h3>Product</h3><Link to="/download">Android app</Link><a href={url("app/")}>Web editor</a><Link to="/features">Features</Link><Link to="/updates">What’s new</Link></div>
          <div><h3>Learn</h3><Link to="/guide">Guide</Link><Link to="/docs">Docs</Link><Link to="/blog">Blog</Link></div>
          <div><h3>Project</h3>{c.githubUrl ? <a href={c.githubUrl}>GitHub</a> : null}<Link to="/code">Source code</Link><Link to="/about">About</Link><Link to="/privacy">Privacy policy</Link></div>
        </nav>
      </div>
      <div className="foot-end"><span>CodeForge {c.version}. Open source under the MIT license.</span><ThemePicker /></div>
    </div></footer>
  </>);
}
