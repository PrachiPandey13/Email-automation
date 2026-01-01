// src/index.ts
import devRouter from "./routes/dev";
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import bodyParser from "body-parser";
import cors from "cors";

import client, { ES_INDEX, ensureIndex } from "./es/client";
import { searchEmails } from "./es/search";
import { injectTestEmail } from "./pipeline/inject";

const app = express();
app.use(bodyParser.json());

// Allow frontend dev server (Vite) and local testing
app.use(cors({ origin: process.env.FRONTEND_ORIGIN ?? "http://localhost:5173" }));

app.use("/dev", devRouter);
console.log("[SERVER] /dev routes mounted");

const PORT = process.env.PORT ? Number(process.env.PORT) : 5000;

app.get("/health", (req, res) => res.json({ status: "ok" }));

/**
 * Search emails using Elasticsearch.
 * Query params:
 *  - q (string) : full-text query
 *  - account (string) : filter by account
 *  - folder (string) : filter by folder
 *  - page, size : pagination
 */
app.get("/emails", async (req, res) => {
  try {
    const q = String(req.query.q ?? "");
    const account = req.query.account ? String(req.query.account) : undefined;
    const folder = req.query.folder ? String(req.query.folder) : undefined;
    const page = Number(req.query.page ?? 1);
    const size = Number(req.query.size ?? 20);

    const hits = await searchEmails({ q, account, folder, page, size });
    res.json(hits);
  } catch (err) {
    console.error("Search error:", err);
    res.status(500).json({ error: "search_failed" });
  }
});

/**
 * Test-only endpoint to inject a synthetic email into the pipeline.
 * Body: { account, folder, subject, from, to, body, date, messageId? }
 */
app.post("/test/new-email", async (req, res) => {
  try {
    await injectTestEmail(req.body);
    res.json({ status: "injected" });
  } catch (err) {
    console.error("inject error:", err);
    res.status(500).json({ error: "inject_failed" });
  }
});

/**
 * Temporary quick-suggest (dev) — returns a deterministic suggestion immediately.
 * Useful for demo when RAG/OpenAI keys are not configured.
 */
app.post("/dev/quick-suggest/:id", (req, res) => {
  const id = req.params.id;
  console.log("[DEV QUICK SUGGEST] id=", id);
  return res.json({
    ok: true,
    suggestion: "Thanks — I'm available. Book here: https://cal.com/example",
  });
});

/**
 * RAG — suggest replies for an email by ES id.
 * POST /emails/:id/suggest
 *
 * Uses lazy import so we only load RAG code when endpoint is called.
 * Robustly fetches the email by ES _id first, then by messageId field.
 * Falls back to a deterministic reply if anything fails.
 */
app.post("/emails/:id/suggest", async (req, res) => {
  try {
    const { id } = req.params;

    // 1) Try to fetch by ES _id
    let doc: any = null;
    try {
      const getRes: any = await (client as any).get({ index: ES_INDEX, id });
      doc = (getRes && (getRes._source ?? getRes.body?._source)) || null;
    } catch (_getErr) {
      // ignore — fallback to search by messageId
    }

    // 2) If not found, fallback to searching by messageId field
    if (!doc) {
      try {
        const sr: any = await (client as any).search({
          index: ES_INDEX,
          body: { query: { match: { messageId: id } } },
          size: 1,
        });

        const hits =
          sr && (sr.hits?.hits ?? sr.body?.hits?.hits)
            ? sr.hits?.hits ?? sr.body?.hits?.hits
            : [];

        if (hits.length > 0) {
          doc = hits[0]._source ?? hits[0].body?._source;
        }
      } catch (searchErr) {
        console.warn(
          "[SUGGEST] search by messageId failed:",
          (searchErr as any)?.message ?? searchErr
        );
      }
    }

    if (!doc) {
      return res.status(404).json({ error: "email_not_found" });
    }

    // 3) Prepare email content for RAG
    const emailText = doc.body ?? doc._raw_payload?.body ?? "";

    // 4) Try dynamic RAG module
    try {
      const ragMod = await import("./rag/rag");
      const anyRag = ragMod as any;

      const fn =
        anyRag.suggestReply ??
        anyRag.suggestRepliesForEmail ??
        anyRag.generateSuggestion ??
        anyRag.default;

      if (typeof fn === "function") {
        const suggestionResult = await fn({
          id,
          subject: doc.subject,
          body: emailText,
          from: doc.from,
        });

        const suggestionText =
          suggestionResult?.suggestion ??
          suggestionResult?.text ??
          suggestionResult ??
          null;

        if (suggestionText) {
          return res.json({ ok: true, suggestion: suggestionText });
        }
      }
    } catch (ragErr) {
      console.warn(
        "[SUGGEST] RAG module failed or not configured:",
        (ragErr as any)?.message ?? ragErr
      );
    }

    // 5) Final fallback reply (guaranteed)
    const fallback =
      "Thanks for your message — I'm available for a call. Please book here: https://cal.com/example";
    return res.json({ ok: true, suggestion: fallback });
  } catch (err: any) {
    console.error("RAG suggest error:", err);
    res.status(500).json({ error: err?.message ?? "suggest_failed" });
  }
});

app.listen(PORT, async () => {
  console.log(`Server running at http://localhost:${PORT}`);
  try {
    await ensureIndex();
    console.log("ES index ready");
  } catch (e) {
    console.error("ES index setup failed:", e);
  }

  // IMAP guard: only start IMAP if explicitly allowed (env var)
  const disableImap =
    process.env.DISABLE_IMAP === "1" ||
    (process.env.DISABLE_IMAP ?? "").toLowerCase() === "true";

  if (disableImap) {
    console.log("[IMAP] IMAP disabled via DISABLE_IMAP; skipping IMAP startup.");
    return;
  }

  // Dynamic import so IMAP module is only loaded when allowed
  try {
    const imapMod = await import("./imap/imapSync");
    if (typeof (imapMod as any).startImapSyncForAll === "function") {
      (imapMod as any)
        .startImapSyncForAll()
        .catch((e: any) =>
          console.error("[IMAP] startImapSyncForAll failed:", e)
        );
      console.log("[IMAP] startImapSyncForAll invoked");
    } else {
      console.warn("[IMAP] startImapSyncForAll not found - skipping IMAP");
    }
  } catch (e) {
    console.error("[IMAP] dynamic import failed:", e);
  }
});
