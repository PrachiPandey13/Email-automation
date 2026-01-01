// src/pipeline/inject.ts
import { indexEmail } from "../es/client";
import { classifyEmail } from "../classifier/index";
import { notifyInterested } from "../integrations/notify";

type InjectPayload = {
  account?: string;
  folder?: string;
  subject?: string;
  from?: string | string[];
  to?: string | string[];
  body?: string;
  date?: string;
  messageId?: string;
  // allow any extra fields
  [k: string]: any;
};

type InjectResult =
  | { ok: true; messageId: string; indexed?: any }
  | { ok: false; error: string; details?: any };

/**
 * Accept a small email-like object and index it.
 * Steps:
 *  1. index the raw email,
 *  2. classify the email (best-effort),
 *  3. update the document with classification (best-effort),
 *  4. notify integrations when label === "Interested" (best-effort).
 *
 * Returns a structured result so callers (like /dev/mock-inject) can show useful info.
 */
export async function injectTestEmail(payload: InjectPayload): Promise<InjectResult> {
  const doc: any = {
    account: payload.account ?? "test",
    folder: payload.folder ?? "INBOX",
    subject: payload.subject ?? "Test email",
    from: payload.from ?? "tester@example.com",
    to: payload.to ?? "you@example.com",
    body: payload.body ?? "",
    date: payload.date ?? new Date().toISOString(),
    messageId:
      payload.messageId ??
      `test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    // keep original payload available for debugging
    _raw_payload: { ...payload },
  };

  console.log("[INJECT] preparing to index doc:", {
    messageId: doc.messageId,
    subject: doc.subject,
    account: doc.account,
    folder: doc.folder,
  });

  // simple retry helper for indexing
  async function retry<T>(fn: () => Promise<T>, attempts = 3, delayMs = 300): Promise<T> {
    let lastErr: any;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (e) {
        lastErr = e;
        console.warn(`[INJECT] attempt ${i + 1} failed:`, (e && (e as any).message) || e);
        // exponential-ish backoff
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
      }
    }
    throw lastErr;
  }

  try {
    // 1) index raw email (with retries)
    const indexResponse = await retry(() => indexEmail(doc), 3, 300);
    console.log("[INJECT] indexed raw doc:", doc.messageId, { indexResponse });

    // 2) classify and enrich (best-effort: errors don't block success)
    try {
      const cls = await classifyEmail(doc);
      // normalize classifier return values (defensive)
      const label = (cls && (cls.label ?? cls)) || null;
      const confidence = cls && (cls.confidence ?? null);

      doc.labels = label;
      doc.label_confidence = confidence;

      console.log(`[INJECT] classifier result for ${doc.messageId}:`, { label, confidence });

      // 3) update the indexed document with labels (best-effort retry)
      try {
        const updateResponse = await retry(() => indexEmail(doc), 2, 200);
        console.log("[INJECT] updated doc with labels:", doc.messageId, { updateResponse });
      } catch (uErr) {
        // log but continue
        console.warn("[INJECT] failed to update doc with labels (non-fatal):", uErr);
      }

      // 4) notify integrations if interested (fire-and-forget)
      if (label && String(label).toLowerCase() === "interested") {
        notifyInterested(doc)
          .then(() => console.log("[INJECT] notifyInterested succeeded for", doc.messageId))
          .catch((nErr) => console.warn("[INJECT] notifyInterested failed (non-fatal):", nErr));
      }
    } catch (clsErr) {
      console.warn("[INJECT] classification step failed (non-fatal):", clsErr);
    }

    // final success
    return { ok: true, messageId: doc.messageId, indexed: indexResponse };
  } catch (err) {
    // indexEmail failed after retries -- return structured failure
    console.error("[INJECT] indexEmail failed (fatal):", err);
    return { ok: false, error: "index_failed", details: String(err) };
  }
}
