// src/es/client.ts
import { Client } from "@elastic/elasticsearch";

const ES_HOST = process.env.ES_HOST ?? "http://localhost:9200";
export const ES_INDEX = process.env.ES_INDEX ?? "emails";

export const esClient = new Client({ node: ES_HOST });

/**
 * Ensure the ES index exists with expected mappings.
 */
export async function ensureIndex(): Promise<void> {
  const idx = ES_INDEX;
  try {
    const existsResp = await esClient.indices.exists({ index: idx });
    // client v8 may return { body: true } or boolean true depending on call shape
    const exists = (existsResp as any).body === true || existsResp === true;
    if (exists) {
      console.log(`[ES] index "${idx}" already exists`);
      return;
    }

    console.log(`[ES] creating index "${idx}"`);
    await esClient.indices.create({
      index: idx,
      body: {
        mappings: {
          properties: {
            account: { type: "keyword" },
            folder: { type: "keyword" },
            from: { type: "text", fields: { keyword: { type: "keyword" } } },
            to: { type: "text" },
            subject: { type: "text" },
            body: { type: "text" },
            date: { type: "date" },
            messageId: { type: "keyword" },
            labels: { type: "keyword" },
            label_confidence: { type: "float" }
          }
        }
      }
    });
    console.log(`[ES] index "${idx}" created`);
  } catch (err) {
    console.error(`[ES] ensureIndex failed for "${idx}":`, err);
    throw err;
  }
}

/**
 * Index (or update) an email document.
 * Uses doc.messageId as ES id if provided.
 */
export async function indexEmail(doc: any): Promise<void> {
  if (!doc) throw new Error("indexEmail called with empty doc");
  if (!doc.messageId) {
    doc.messageId = `no-msgid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  try {
    console.log(`[ES] indexing id=${doc.messageId} index=${ES_INDEX}`);
    await esClient.index({
      index: ES_INDEX,
      id: doc.messageId,
      document: doc,
      refresh: "true"
    });
    console.log("[ES] indexed id=", doc.messageId);
  } catch (err) {
    console.error(`[ES] indexEmail failed id=${doc.messageId}:`, err);
    throw err;
  }
}

/**
 * Helper: fetch an email by ES id (used by RAG)
 */
export async function getEmailById(id: string) {
  try {
    const resp = await esClient.get({ index: ES_INDEX, id });
    return (resp as any).body?._source ?? null;
  } catch (err: any) {
    // If not found return null, otherwise rethrow
    if (err?.meta?.statusCode === 404) return null;
    throw err;
  }
}
export default esClient;

