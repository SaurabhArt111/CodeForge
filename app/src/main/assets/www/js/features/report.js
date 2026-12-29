// "Report this reply": lets people flag an AI answer to the developer without leaving the app (Google Play's AI-generated content policy).
// The report goes to the project's website (`info.site`, set at build time with CODEFORGE_SITE_URL). Without a site, or offline,
// it is offered as an e-mail / share text instead. Only what the dialog shows is sent.
import { h } from "../core/util.js";

const REASONS = [["harmful", "Harmful or dangerous"], ["hateful", "Hateful or abusive"], ["sexual", "Sexual content"], ["illegal", "Illegal content"], ["false", "False or misleading"], ["other", "Something else"]];

export async function reportReply(A, { text, provider, model }) {
  const info = A.info?.() || {}; let reason = null;
  const excerpt = String(text || "").slice(0, 4000);
  const chips = REASONS.map(([id, label]) => h("button.chip.rp-reason", { type: "button", onclick: (e) => { reason = id; chips.forEach((c) => c.classList.toggle("on", c === e.currentTarget)); err.textContent = ""; } }, label));
  const noteEl = h("textarea", { rows: 2, placeholder: "Anything to add? (optional)", maxLength: 1000 });
  const withText = h("input", { type: "checkbox", checked: true }), err = h("div.field-error");
  const body = h("div.rp", h("p.modal-text", "What is wrong with this reply?"), h("div.rp-reasons", ...chips), err, noteEl,
    h("label.rp-check", withText, h("span", "Include the reply")),
    h("details.rp-details", h("summary", "What is sent"), h("p.muted", `Your reason and note, the reply (up to 4,000 characters), the model (${provider} · ${model}) and the app version (${info.version || "?"}). Not your prompt, your files or your keys.`)));
  const r = await A.modal({ title: "Report this reply", width: 440, body, buttons: [{ label: "Cancel", value: null }, { label: "Send report", primary: true, value: "send", onClick: () => { if (!reason) { err.textContent = "Choose a reason first"; return false; } } }] });
  if (r !== "send") return false;
  const data = { "form-name": "ai-report", reason, note: noteEl.value.trim(), reply: withText.checked ? excerpt : "", model: `${provider} / ${model}`, app: `${info.version || ""} ${info.channel || ""}`.trim() };
  if (info.site) {
    try {
      const res = await A.N.net.request({ url: info.site.replace(/\/$/, "") + "/report", method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data).toString(), timeoutMs: 15000 });
      if (res.status < 400) { A.toast("Thank you. Your report was sent.", { kind: "success" }); return true; }
    } catch { /* offline: fall through */ }
  }
  const msg = `CodeForge AI report\nReason: ${reason}\nModel: ${data.model}\nApp: ${data.app}\nNote: ${data.note || "-"}\n\n${data.reply}`;
  await A.N.sys.share({ title: "Send report", text: msg }).catch(() => A.N.sys.clipboardSet(msg));
  return true;
}
