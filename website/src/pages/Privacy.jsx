import { config } from "../lib/site.js";

const UPDATED = "29 December 2026";
export default function Privacy() {
  const c = config(); const who = c.developerName || "the CodeForge project";
  const mail = c.contactEmail ? <a href={"mailto:" + c.contactEmail}>{c.contactEmail}</a> : c.githubUrl ? <a href={c.githubUrl + "/issues"}>the issue tracker on GitHub</a> : "the project page";
  return (<>
    <section className="page-head"><div className="wrap prose">
      <h1>Privacy policy</h1>
      <p className="sub" style={{ margin: 0 }}>CodeForge has no accounts, no ads and no analytics. Your projects stay on your device unless you send them somewhere yourself.</p>
    </div></section>
    <section><div className="wrap prose">
      <p>This policy covers the CodeForge app for Android, the web editor and this website. They are published by {who}. Last updated: {UPDATED}.</p>
      <h2>What stays with you</h2>
      <p>Projects, settings, AI conversations, terminal history and crash reports are stored on your device (app) or in your browser (web editor). CodeForge has no server that receives them.</p>
      <h2>What leaves your device, and when</h2>
      <p>Only when you use one of these features:</p>
      <ul>
        <li><strong>AI features.</strong> Your message, the files or selections you attach, and what an agent reads while it works on your task go to the AI service you chose, with your own key. The service handles them under its own privacy policy. CodeForge is not in between.</li>
        <li><strong>Reporting an AI reply.</strong> If you choose “Report this reply” and send it, we receive the reason, your note, the reply (you can leave it out), the name of the model and the app version. We use this only to look into the report, and delete it within 12 months. It is not linked to you.</li>
        <li><strong>Git and GitHub.</strong> Cloning, pulling and pushing contact the server of your repository. If you sign in to GitHub, the access token is stored on your device.</li>
        <li><strong>Extensions, packages and Linux.</strong> Searching or installing contacts Open VSX, npm, PyPI or the servers of the Linux system, which see your IP address like any website does.</li>
        <li><strong>Previews and links.</strong> Pages you open load what they contain.</li>
      </ul>
      <p>We do not sell data, and we do not share it with anyone for advertising.</p>
      <h2>Security</h2>
      <p>In the Android app, API keys and tokens are encrypted with a key held by the Android Keystore. The web editor keeps them in browser storage, which protects them less. Connections to the services above use HTTPS. You can lock the app with a PIN or your fingerprint.</p>
      <h2>Permissions on Android</h2>
      <ul>
        <li><strong>Internet and network state</strong>, for the features above.</li>
        <li><strong>Notifications</strong> (optional), to show running terminals and finished tasks.</li>
        <li><strong>Foreground service and wake lock</strong>, so that terminals, servers and agents you started keep running while you use another app. A notification with a stop button is shown the whole time.</li>
        <li><strong>Biometrics</strong> (optional), for the app lock. The app only learns whether it matched.</li>
        <li><strong>Vibration</strong>, for touch feedback.</li>
        <li><strong>Storage on Android 8 to 10</strong> (optional), to open folders. The APK from this website can also ask for “All files access” on newer versions. The Google Play version cannot; it uses the system folder picker.</li>
      </ul>
      <h2>Deleting your data</h2>
      <p>Settings → Storage clears projects and caches one by one. Uninstalling the app, or clearing the site data in your browser, removes everything. Export what you want to keep first. For data held by an AI service or a Git host, ask that service.</p>
      <h2>This website</h2>
      <p>It sets no cookies and has no analytics. The hosting provider may keep short-lived access logs with IP addresses to keep the service running. Your choice of light or dark is stored in your browser.</p>
      <h2>Children</h2>
      <p>CodeForge is a tool for developers and learners and is not directed at children under 13.</p>
      <h2>Changes and contact</h2>
      <p>If this policy changes, the new version appears here with a new date. Questions or requests: {mail}.</p>
    </div></section>
  </>);
}
