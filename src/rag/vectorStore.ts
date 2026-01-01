// src/rag/vectorStore.ts
import fs from "fs";
import path from "path";
import { createEmbedding } from "./utils";
import crypto from "crypto";

export type VectorRecord = {
  id: string;
  text: string;
  metadata?: Record<string, any>;
  vector: number[];
};

const STORE_PATH = process.env.VECTOR_STORE_PATH || "./data/vectors.json";
const ABS_STORE_PATH = path.isAbsolute(STORE_PATH) ? STORE_PATH : path.resolve(process.cwd(), STORE_PATH);
const DEFAULT_DIM = 512; // matches fallback embedding dim in utils

function ensureStoreDir() {
  const dir = path.dirname(ABS_STORE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function safeReadFile(filePath: string) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (e) {
    return null;
  }
}

function loadStore(): VectorRecord[] {
  ensureStoreDir();
  if (!fs.existsSync(ABS_STORE_PATH)) return [];
  const raw = safeReadFile(ABS_STORE_PATH);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as VectorRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error("[VSTORE] failed to parse store JSON:", err);
    return [];
  }
}

function saveStore(records: VectorRecord[]) {
  ensureStoreDir();
  try {
    fs.writeFileSync(ABS_STORE_PATH, JSON.stringify(records, null, 2), "utf8");
  } catch (err) {
    console.error("[VSTORE] failed to write store:", err);
    throw err;
  }
}

// vector math helpers
function dot(a: number[], b: number[]) {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
}
function norm(a: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] ?? 0) ** 2;
  return Math.sqrt(s);
}
function cosine(a: number[], b: number[]) {
  if (!a || !b || a.length === 0 || b.length === 0) return 0;
  const d = dot(a, b);
  const na = norm(a);
  const nb = norm(b);
  if (na === 0 || nb === 0) return 0;
  return d / (na * nb);
}

/**
 * Ensure vector has expected dimension by truncating or padding with zeros.
 */
function normalizeVector(vec: number[] | undefined, dim = DEFAULT_DIM): number[] {
  if (!vec || !Array.isArray(vec)) return new Array(dim).fill(0);
  if (vec.length === dim) return vec;
  if (vec.length > dim) return vec.slice(0, dim);
  // pad
  const out = vec.slice();
  while (out.length < dim) out.push(0);
  return out;
}

/**
 * Upsert a text into the vector store (creates embedding and stores it).
 * Returns the record id.
 */
export async function upsertVector(text: string, metadata?: Record<string, any>): Promise<string> {
  if (!text || typeof text !== "string") throw new Error("upsertVector: text is required");
  try {
    const vec = await createEmbedding(text);
    const records = loadStore();
    const id = metadata?.id ?? `doc_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    const normalizedVec = normalizeVector(vec, DEFAULT_DIM);
    const filtered = records.filter((r) => r.id !== id);
    filtered.push({ id, text, metadata, vector: normalizedVec });
    saveStore(filtered);
    console.log(`[VSTORE] upserted id=${id} (text len=${text.length})`);
    return id;
  } catch (err) {
    console.error("[VSTORE] upsertVector error:", err);
    throw err;
  }
}

/**
 * Query the vector store with a string, returns topK matches ordered by score.
 */
export async function queryVectors(queryText: string, topK = 4) {
  if (!queryText) return [];
  try {
    const qvecRaw = await createEmbedding(queryText);
    const qvec = normalizeVector(qvecRaw, DEFAULT_DIM);
    const records = loadStore();
    const scored = records.map((r) => {
      const v = normalizeVector(r.vector, DEFAULT_DIM);
      return { r, score: cosine(qvec, v) };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map((s) => ({ id: s.r.id, text: s.r.text, metadata: s.r.metadata, score: s.score }));
  } catch (err) {
    console.error("[VSTORE] queryVectors error:", err);
    return [];
  }
}

export function listAll() {
  return loadStore();
}

/** Utility: clear the vector store (dangerous) */
export function clearStore() {
  try {
    saveStore([]);
    console.log("[VSTORE] cleared store");
  } catch (err) {
    console.error("[VSTORE] clearStore failed:", err);
  }
}
