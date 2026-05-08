import { QdrantClient } from "@qdrant/js-client-rest";

export const client = new QdrantClient({
  url: "http://localhost:6333",
});

const COLLECTION = "documents";

export async function initCollection(vectorSize) {
  const collections = await client.getCollections();

  const exists = collections.collections.find(c => c.name === COLLECTION);

  if (!exists) {
    await client.createCollection(COLLECTION, {
      vectors: {
        size: vectorSize,
        distance: "Cosine",
      },
    });

    console.log("📦 Collection creata");
  }
}

export async function upsertVector(id, vector, payload) {
  await client.upsert(COLLECTION, {
    points: [
      {
        id,
        vector,
        payload,
      },
    ],
  });
}

export async function searchVector(vector, limit = 5) {
  const res = await client.search(COLLECTION, {
    vector,
    limit,
    with_payload: true,
  });

  return res;
}