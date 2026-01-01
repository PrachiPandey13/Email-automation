// src/rag/utils.ts
import OpenAI from "openai";
import crypto from "crypto";

const OPENAI_KEY = process.env.OPENAI_API_KEY;
const EMB_MODEL = process.env.EMBEDDING_MODEL ?? "text-embedding-3-small";
const DEFAULT_CHAT_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";

/**
 * When OPENAI_API_KEY is present we call the OpenAI SDK.
 * When absent, we use deterministic local fallbacks so the app/demo still works.
 */

let client: OpenAI | null = null;
if (OPENAI_KEY) {
  client = new OpenAI({ apiKey: OPENAI_KEY });
}

/**
 * Deterministic fallback embedding generator:
 * - Hash the text and expand into pseudo-numbers in [-1,1].
 * - Not semantically meaningful but stable across runs (good for dev).
 */
function fallbackEmbedding(text: string, dim = 1536): number[] {
  const h = crypto.createHash("sha256").update(text).digest();
  const vec: number[] = new Array(dim);
  for (let i = 0; i < dim; i++) {
    const byte = h[i % h.length];
    vec[i] = ((byte / 255) * 2 - 1) * 0.5; // small deterministic values
  }
  return vec;
}

/**
 * Create an embedding for given text.
 * Uses OpenAI if key present, otherwise returns deterministic fallback vector.
 */
export async function createEmbedding(text: string): Promise<number[]> {
  if (!text) return [];

  if (!client) {
    // fallback: stable pseudo-embedding
    return fallbackEmbedding(text, 512); // 512 dims for local store (smaller)
  }

  try {
    const resp = await client.embeddings.create({
      model: EMB_MODEL,
      input: text
    });
    const emb = resp.data?.[0]?.embedding as number[] | undefined;
    if (!emb) throw new Error("empty embedding from OpenAI");
    return emb;
  } catch (err) {
    console.error("[RAG] createEmbedding error (OpenAI):", err);
    // fallback so the rest of the pipeline can continue
    return fallbackEmbedding(text, 512);
  }
}

/**
 * Chat completion wrapper.
 * If OpenAI key present, calls the API.
 * Otherwise returns a canned reply using the provided context (safe dev fallback).
 *
 * messages: array of { role, content } where role is usually "user" or "assistant".
 */
export async function chatCompletion(
  systemPrompt: string,
  messages: { role: string; content: string }[],
  model?: string
): Promise<string> {
  const modelToUse = model ?? DEFAULT_CHAT_MODEL;

  if (!client) {
    // Simple canned fallback that uses the last user message and system prompt
    const userMsg = messages.slice().reverse().find((m) => m.role === "user")?.content ?? "";
    // keep it short and deterministic
    const canned = `Option 1: Thanks for reaching out — I'm available. Please book: https://cal.com/example
Option 2: Appreciate the update — I'm free for a quick call. Book here: https://cal.com/example

(Dev fallback used; replace OPENAI_API_KEY to get real suggestions.)`;

    // If user message contains "interested" make the canned responses include the booking link (already done).
    if (userMsg.toLowerCase().includes("interested")) return canned;
    // otherwise return a polite general reply
    return `Option 1: Thanks for your message. I'll follow up shortly.
Option 2: Appreciate your note — can you share a few available times?`;
  }

  try {
    const resp = await client.chat.completions.create({
      model: modelToUse,
      // <--- TypeScript/openai typings are strict; cast to any here to avoid compile-time mismatch
      messages: [{ role: "system", content: systemPrompt }, ...messages] as any,
      max_tokens: 400
    });

    // OpenAI SDK returns text in choices[0].message.content
    const out = resp.choices?.[0]?.message?.content ?? "";
    return out.toString();
  } catch (err) {
    console.error("[RAG] chatCompletion error (OpenAI):", err);
    // fallback to canned message so UX doesn't break
    return `Option 1: Thanks — please book here: https://cal.com/example
Option 2: Great to hear — you can book here: https://cal.com/example`;
  }
}
