import { Link } from "react-router-dom";
import { config, url, useApk } from "../lib/site.js";
import { Arrow, GetButton } from "../components/Layout.jsx";
import Callout from "../components/Callout.jsx";
import Row, { Phone } from "../components/Row.jsx";

const Get = ({ href, to, name, text, soon }) => {
  const inner = <><span><b>{name}</b><span>{text}</span></span>{soon ? null : <Arrow />}</>;
  return soon ? <div className="get off">{inner}</div> : to ? <Link className="get" to={to}>{inner}</Link> : <a className="get" href={href}>{inner}</a>;
};

export default function Home() {
  const c = config(); const apk = useApk();
  return (<>
    <section className="hero"><div className="wrap">
      <h1>Build it on your phone</h1>
      <p className="lede">A real code editor with a Linux terminal, live preview and AI agents. Free, open source, and made for a screen that fits in your hand.</p>
      <div className="hero-cta"><GetButton /><a className="textlink" href={url("app/")}>Or try it in your browser <Arrow /></a></div>
      <div className="stage">
        <Phone name="agents-ask" alt="An AI agent shows a change to a file and asks for permission" className="side left" eager />
        <Phone name="preview" alt="A web page and its code on a phone, the page updates while you type" className="mid" eager />
        <Phone name="terminal" alt="A Linux terminal on a phone" className="side right" eager />
        <Callout tail="down-right" className="c1" title="It asks first">You see every change before it happens.</Callout>
        <Callout tail="down-left" className="c2" title="Real Linux">Node, Python and Git, without root.</Callout>
      </div>
      <ul className="facts"><li>Free and MIT licensed</li><li>No account</li><li>No ads, no tracking</li><li>Android 8 and newer</li></ul>
    </div></section>

    <Row id="editor" title={["A real editor.", "Not a text box."]} text="It is built on Monaco, the editor inside VS Code. You get completions, multiple cursors, search across the whole project and formatting. An extra row of keys adds what phone keyboards leave out. Tap ▶ and your page appears, and follows along while you type."
      shots={[{ name: "editor", label: "Editor", alt: "HTML code with colours and line numbers" }, { name: "preview", label: "Live preview", alt: "The page being edited, shown above its code" }, { name: "search", label: "Search", alt: "Search results across the files of a project" }]} />

    <Row flip id="agents" title={["Hand over the task.", "Keep the last word."]} text="The Agents window is a place for whole jobs: “add dark mode”, “find the bug”, “write the tests”. Several agents can work at the same time, each in its own project. They show you their plan and ask before they touch a file. If you do not like the result, undo it with one tap."
      link={<p className="row-note">You bring your own key from Anthropic, OpenAI, Google or another service, or run a local model. Claude Code, Codex and Gemini CLI work too.</p>}
      shots={[{ name: "agents-new", label: "New task", alt: "Describing a task for an agent and choosing project, mode and permissions" }, { name: "agents-ask", label: "Approve", alt: "An agent asks whether it may change a file, with the change shown" }, { name: "agents-changes", label: "Review", alt: "The list of changed files with an undo button" }]} />

    <Row id="terminal" title={["Linux in", "your pocket."]} text="Set it up once, with no root and no computer. After that you can install Node, Python, Git, compilers and thousands of other packages. Dev servers keep running while you switch apps. Terminal mode turns the whole screen into a terminal."
      shots={[{ name: "terminal", label: "Terminal", alt: "A shell under the editor" }, { name: "termmode", label: "Terminal mode", alt: "A full-screen terminal with session tabs" }]} />

    <Row flip id="help" title={["New to this?", "Just tap."]} text="CodeForge explains itself. A one-minute tour shows you around, tips appear the moment they are useful, and “What is this?” tells you what any button does. A short list of first steps takes you from an empty screen to a page that runs."
      link={<p className="row-note"><Link className="textlink" to="/guide">Read the guide <Arrow /></Link></p>}
      shots={[{ name: "tour", label: "Tour", alt: "A callout pointing at the Agents button during the tour" }, { name: "what", label: "What is this?", alt: "A callout that explains the Run button" }, { name: "welcome", label: "First steps", alt: "The welcome page with a list of first steps" }]} />

    <section className="plain"><div className="wrap narrow">
      <h2>App or browser?</h2>
      <p className="sub">It is the same editor in both. A browser cannot run Linux programs, so that part needs the app.</p>
      <div className="tablewrap"><table>
        <thead><tr><td /><th scope="col">Android app</th><th scope="col">Web editor</th></tr></thead>
        <tbody>
          <tr><th scope="row">Terminal</th><td>Full Linux</td><td>Small built-in shell</td></tr>
          <tr><th scope="row">Preview</th><td>Live server, npm run dev</td><td>Live server for HTML, React and TypeScript</td></tr>
          <tr><th scope="row">AI agents</th><td>Built-in agent and command-line agents</td><td>Built-in agent</td></tr>
          <tr><th scope="row">Your files</th><td>On your device</td><td>In your browser</td></tr>
          <tr><th scope="row">API keys</th><td>Encrypted by Android</td><td>In browser storage</td></tr>
        </tbody>
      </table></div>
    </div></section>

    <section className="plain"><div className="wrap narrow">
      <h2>Questions</h2>
      <details><summary>What does it cost?</summary><p>Nothing. The AI features need a key from a service that you choose, and that service may charge you for what you use.</p></details>
      <details><summary>Can I learn to code with it?</summary><p>Yes. Start a “Web page” project, change a word and tap ▶. The first steps on the start screen take you through it.</p></details>
      <details><summary>Where does my code go?</summary><p>It stays on your device. CodeForge has no server that stores your projects. When you use an AI service or push to Git, your code goes there, and only then.</p></details>
      <details><summary>Can I move work between the browser and the app?</summary><p>Yes. “Transfer to another CodeForge” in the File menu packs your projects into one file that the other side can open. API keys are never in it.</p></details>
    </div></section>

    <section className="end"><div className="wrap narrow">
      <h2>Get CodeForge</h2>
      <div className="gets">
        <Get name="Google Play" text={c.playStoreUrl ? "Phones and tablets" : "Coming soon"} href={c.playStoreUrl} soon={!c.playStoreUrl} />
        <Get name="Android APK" text={apk ? "Install it yourself" : "Every download option"} to="/download" />
        <Get name="Web editor" text="Nothing to install" href={url("app/")} />
        <Get name="Source code" text="MIT licensed" href={c.githubUrl || url("code")} />
      </div>
    </div></section>
  </>);
}
