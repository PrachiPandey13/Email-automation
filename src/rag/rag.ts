// src/rag/rag.ts
import { queryVectors } from "./vectorStore";
import { chatCompletion } from "./utils";
import { getEmailById } from "../es/client";

const TOP_K = Number(process.env.RAG_TOP_K ?? 4);

/**
 * Suggest replies for an email stored in Elasticsearch (by ES id).
 * Returns { suggestions: string[], context: Array<{id,text,score}> }
 */
export async function suggestRepliesForEmail(esId: string) {
  if (!esId) throw new Error("missing_es_id");
  console.log(`[RAG] suggestRepliesForEmail called for id=${esId}`);

  // 1) fetch email doc from ES using helper
  const doc = await getEmailById(esId);
  if (!doc) {
    console.warn(`[RAG] email not found id=${esId}`);
    throw new Error("email_not_found");
  }

  // 2) retrieve relevant context from vector store (subject + body)
  const queryText = `${doc.subject ?? ""}\n\n${(doc.body ?? "").slice(0, 2000)}`;
  const hits = await queryVectors(queryText, TOP_K);
  const contextText = hits
    .map((h: any, i: number) => `Context ${i + 1} (score=${(h.score ?? 0).toFixed(3)}):\n${h.text}`)
    .join("\n\n");

  // 3) System prompt with instructions and product/outreach agenda preamble
  const system = `You are an assistant that writes concise, professional email replies for outreach. Use the provided context to craft a helpful reply. If the lead is interested, include a meeting booking link whenever appropriate. Keep replies short and polite.`;

  // 4) Build user prompt
  const userMessage = `
Email received:
From: ${doc.from}
Subject: ${doc.subject}
Body: ${doc.body}

Relevant context:
${contextText}

Task: Write 2 suggested short reply options (label them "Option 1" and "Option 2"). If the lead explicitly asks to book a meeting or shows intent, include the meeting booking link: https://cal.com/example
Keep each suggestion <= 60 words. Provide only the suggestion text (do not include analysis).
`;

  // 5) Ask the LLM (chatCompletion handles fallback when OPENAI_API_KEY is missing)
  const assistantText = await chatCompletion(system, [{ role: "user", content: userMessage }]);

  // 6) Parse assistant output into suggestions (robust splitting)
  // Accept formats like:
  // "Option 1: ...\nOption 2: ..." OR numbered lists or just two paragraphs.
  let suggestions: string[] = [];

  // Try to split by common "Option" markers first
  const byOption = assistantText.split(/\bOption\s*\d[:\)\-]?\b/i).map(s => s.trim()).filter(Boolean);
  if (byOption.length >= 2) {
    suggestions = byOption.slice(0, 2).map(s => s.replace(/^[:\-\)\.\s]+/, "").trim());
  } else {
    // fallback: split by double newlines into paragraphs
    const paras = assistantText.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
    if (paras.length >= 2) {
      suggestions = paras.slice(0, 2);
    } else {
      // last fallback: split by single newlines and group lines into two suggestions
      const lines = assistantText.split(/\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length >= 2) {
        suggestions = [lines.slice(0, Math.ceil(lines.length / 2)).join(" "), lines.slice(Math.ceil(lines.length / 2)).join(" ")].slice(0, 2);
      } else if (assistantText && assistantText.trim().length > 0) {
        suggestions = [assistantText.trim()];
      } else {
        // final fallback canned responses
        suggestions = [
          "Option 1: Thank you for your interest — I'm available for a quick call. Please book a slot here: https://cal.com/example",
          "Option 2: Appreciate your message. I'm free to discuss — you can book here: https://cal.com/example"
        ];
      }
    }
  }

  // ensure we have at least 1 suggestion
  if (!suggestions || suggestions.length === 0) {
    suggestions = [
      "Option 1: Thank you — please book here: https://cal.com/example",
      "Option 2: Great — you can book a slot here: https://cal.com/example"
    ];
  }

  // trim suggestions and ensure they are short
  suggestions = suggestions.map((s) => s.replace(/\s+/g, " ").trim()).slice(0, 2);

  return {
    suggestions,
    context: hits
  };
}
