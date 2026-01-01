// src/es/search.ts
import { esClient, ES_INDEX } from "./client";

type SearchParams = {
  q?: string;
  account?: string;
  folder?: string;
  page?: number;
  size?: number;
};

export async function searchEmails(params: SearchParams) {
  const { q = "", account, folder, page = 1, size = 20 } = params;
  const must: any[] = [];

  if (q && q.trim() !== "") {
    must.push({
      multi_match: {
        query: q,
        fields: ["subject^3", "body", "from", "to"]
      }
    });
  }

  if (account) must.push({ term: { account } });
  if (folder) must.push({ term: { folder } });

  const query =
    must.length > 0 ? { bool: { must } } : { match_all: {} };

  const from = Math.max(0, (page - 1) * size);

  try {
    const resp = await esClient.search({
      index: ES_INDEX,
      body: {
        from,
        size,
        sort: [{ date: { order: "desc" } }],
        query
      }
    });

    const body = (resp as any).body ?? resp;
    const hitsArr = (body.hits?.hits ?? []).map((h: any) => ({
      _id: h._id,
      ...h._source
    }));
    const total =
      typeof body.hits?.total === "object"
        ? body.hits.total.value ?? 0
        : body.hits?.total ?? 0;

    return { total, hits: hitsArr };
  } catch (err) {
    console.error("[ES] searchEmails failed:", err);
    throw err;
  }
}
