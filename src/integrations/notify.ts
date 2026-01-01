// src/integrations/notify.ts
import fetch from "node-fetch";

type EmailDoc = {
  account?: string;
  folder?: string;
  subject?: string;
  from?: string;
  to?: string;
  body?: string;
  date?: string;
  messageId?: string;
  labels?: any;
  label_confidence?: number;
};

const SLACK_WEBHOOK = process.env.SLACK_WEBHOOK_URL; // incoming webhook URL
const GENERIC_WEBHOOK = process.env.WEBHOOK_SITE_URL; // e.g. webhook.site URL

async function safeFetch(url: string, init: any) {
  try {
    const res = await fetch(url, init);
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      console.error(`[NOTIFY] ${url} responded ${res.status}:`, text);
      return { ok: false, status: res.status, body: text };
    }
    return { ok: true, status: res.status, body: text };
  } catch (err) {
    console.error(`[NOTIFY] fetch error for ${url}:`, err);
    return { ok: false, status: 0, body: String(err) };
  }
}

export async function notifySlack(doc: EmailDoc): Promise<{ ok: boolean; status: number; body: string } | null> {
  if (!SLACK_WEBHOOK) {
    console.warn("[NOTIFY] Slack webhook not configured. Skipping Slack notify.");
    return null;
  }

  const snippet = (doc.body ?? "").replace(/\s+/g, " ").slice(0, 300);
  const payload = {
    text: `:email: *New Interested Email*\n*From:* ${doc.from}\n*Subject:* ${doc.subject}\n*Account:* ${doc.account}\n\n${snippet}`
  };

  console.log("[NOTIFY] Sending Slack notification for", doc.messageId ?? "(no-id)");
  return await safeFetch(SLACK_WEBHOOK, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

export async function notifyWebhook(doc: EmailDoc): Promise<{ ok: boolean; status: number; body: string } | null> {
  if (!GENERIC_WEBHOOK) {
    console.warn("[NOTIFY] Generic webhook not configured. Skipping webhook notify.");
    return null;
  }

  const payload = { event: "interested_email", data: doc, ts: new Date().toISOString() };

  console.log("[NOTIFY] Sending generic webhook for", doc.messageId ?? "(no-id)");
  return await safeFetch(GENERIC_WEBHOOK, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

/**
 * Convenience function to call both.
 * Returns an object describing results for debugging.
 */
export async function notifyInterested(doc: EmailDoc) {
  const [slackRes, webhookRes] = await Promise.allSettled([notifySlack(doc), notifyWebhook(doc)]);
  const formatted = {
    slack: slackRes.status === "fulfilled" ? slackRes.value : { ok: false, error: slackRes.reason },
    webhook: webhookRes.status === "fulfilled" ? webhookRes.value : { ok: false, error: webhookRes.reason }
  };
  // Do not throw — notifications are best-effort.
  console.log("[NOTIFY] notifyInterested results:", {
    messageId: doc.messageId,
    slack: formatted.slack?.ok ?? false,
    webhook: formatted.webhook?.ok ?? false
  });
  return formatted;
}
