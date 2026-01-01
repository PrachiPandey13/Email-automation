// src/classifier/index.ts
/**
 * Simple rule-based classifier.
 * Returns { label: string, confidence: number }.
 *
 * Labels: Interested, Meeting Booked, Not Interested, Spam, Out of Office
 *
 * This is intentionally small and human-readable. You can replace
 * classifyWithLLM(...) with a call to an LLM later.
 */

export type Classification = { label: string; confidence: number };

const KEYWORDS: Record<string, string[]> = {
  Interested: [
    "interested",
    "please share",
    "sounds great",
    "tell me more",
    "sign me up",
    "i'm interested",
    "i am interested",
    "i would like",
    "interested in"
  ],
  "Meeting Booked": [
    "schedule",
    "book",
    "calendar",
    "calendly",
    "when can we",
    "available at",
    "set up a call",
    "let's meet",
    "booked"
  ],
  "Not Interested": [
    "not interested",
    "no thanks",
    "no thank you",
    "unsubscribe",
    "stop",
    "no longer"
  ],
  Spam: ["lottery", "win", "free money", "prize", "buy now", "act now", "click here"],
  "Out of Office": ["out of office", "on leave", "vacation", "away until", "auto-reply"]
};

function normalize(s: string | undefined) {
  return (s ?? "").toLowerCase();
}

/**
 * Rule-based classifier.
 * Returns the top label and a crude confidence between 0.05 and 0.99.
 */
export async function classifyEmail(doc: any): Promise<Classification> {
  const text = normalize(`${doc.subject ?? ""} ${doc.body ?? ""} ${doc.from ?? ""}`);

  // Initialize scores
  const scores: Record<string, number> = {};
  for (const label of Object.keys(KEYWORDS)) scores[label] = 0;

  // Count keyword hits
  for (const [label, kws] of Object.entries(KEYWORDS)) {
    for (const kw of kws) {
      if (text.includes(kw)) scores[label] += 1;
    }
  }

  // Pick the best label
  let bestLabel = "Not Interested";
  let bestScore = -1;
  for (const [label, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestLabel = label;
      bestScore = score;
    }
  }

  // Compute a simple confidence
  const maxPossible = Math.max(1, KEYWORDS[bestLabel].length);
  const confidence = bestScore === 0 ? 0.05 : Math.min(0.99, Number((bestScore / maxPossible).toFixed(2)));

  // If no keywords matched, default to Not Interested with low confidence
  if (bestScore === 0) return { label: "Not Interested", confidence: 0.05 };

  return { label: bestLabel, confidence };
}

/**
 * Placeholder for LLM-based classification (returns rule-based by default).
 */
export async function classifyWithLLM(doc: any): Promise<Classification> {
  return classifyEmail(doc);
}
