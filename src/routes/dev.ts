// src/routes/dev.ts
import express from "express";
import { injectTestEmail } from "../pipeline/inject"; // adjust path if needed

const router = express.Router();

/**
 * POST /dev/mock-inject
 * Body: JSON email payload containing at least messageId (recommended), subject, from, body
 *
 * Example:
 * {
 *   "messageId": "demo-1",
 *   "subject": "Interested in partnership",
 *   "from": "partner@example.com",
 *   "body": "Hi — we'd like to partner with you. Are you available for a quick call?"
 * }
 */
router.post("/mock-inject", async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || typeof payload !== "object") {
      return res.status(400).json({ ok: false, error: "missing body payload" });
    }

    // call pipeline
    const result = await injectTestEmail(payload);

    if (result && (result as any).ok === false) {
      // pipeline returned a structured failure
      return res.status(500).json({ ok: false, error: (result as any).error, details: (result as any).details });
    }

    return res.json({ ok: true, result });
  } catch (err) {
    console.error("[/dev/mock-inject] unexpected error:", err);
    return res.status(500).json({ ok: false, error: String(err) });
  }
});

export default router;
