// POST /report: receives "Report this reply" from the app (js/features/report.js). Used on Netlify; server/index.js does the same elsewhere.
// Every report is written to the function log. Set REPORT_WEBHOOK (Slack, Discord, or any URL that accepts JSON) to be told at once.
const FIELDS = { reason: 40, note: 1000, reply: 4000, model: 120, app: 60 };
export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  const form = new URLSearchParams((await req.text()).slice(0, 20000));
  if (form.get("form-name") !== "ai-report" || !form.get("reason")) return new Response("Bad request", { status: 400 });
  const report = { at: new Date().toISOString() }; for (const [k, max] of Object.entries(FIELDS)) report[k] = (form.get(k) || "").slice(0, max);
  console.log("AI report " + JSON.stringify(report));
  const hook = process.env.REPORT_WEBHOOK, text = `CodeForge AI report: ${report.reason}\nModel: ${report.model}\nApp: ${report.app}\nNote: ${report.note || "-"}\n\n${report.reply.slice(0, 1500)}`;
  if (hook) await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, content: text.slice(0, 1900) }) }).catch((e) => console.error("webhook", e.message));
  return new Response("Thank you", { status: 200 });
};
export const config = { path: "/report" };
