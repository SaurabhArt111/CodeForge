// The same flat speech bubble the app uses for its help (app/src/main/assets/www/js/core/callout.js), as a static element for pages.
// `tail` says where it points: a short triangle under or over the box, or the long slanted one.
const TAILS = {
  "down": "M52 0 L66 26 L82 0Z", "up": "M52 26 L66 0 L82 26Z",
  "down-left": "M36 0 L0 40 L64 0Z", "down-right": "M36 0 L100 40 L64 0Z", "up-left": "M36 40 L0 0 L64 40Z", "up-right": "M36 40 L100 0 L64 40Z",
};
export default function Callout({ tail = "down", title, children, className = "", style }) {
  const long = tail.includes("-"), up = tail.startsWith("up");
  const svg = <svg className={"co-tail" + (up ? " up" : "") + (long ? " long" : "") + (tail.endsWith("right") ? " right" : "")} viewBox={long ? "0 0 100 40" : "0 0 134 26"} aria-hidden="true"><path d={TAILS[tail]} /></svg>;
  return (<div className={"co " + className} style={style}>{up ? svg : null}<div className="co-in">{title ? <b>{title}</b> : null}{children ? <span>{children}</span> : null}</div>{up ? null : svg}</div>);
}
