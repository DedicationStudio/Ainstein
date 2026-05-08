import fs from "fs";
import readline from "readline";
import { QdrantClient } from "@qdrant/js-client-rest";

const client = new QdrantClient({
  url: "http://localhost:6333",
});

const COLLECTION = "documents";

async function ensureCollection(vectorSize) {

  const collections = await client.getCollections();

  const exists = collections.collections.find(
    c => c.name === COLLECTION
  );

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

async function migrate() {

  console.log("🚀 MIGRATION START");

  const rl = readline.createInterface({
    input: fs.createReadStream("./db.jsonl"),
    crlfDelay: Infinity,
  });

  let first = true;
  let count = 0;

  for await (const line of rl) {

    if (!line.trim()) continue;

    let item;

    try {
      item = JSON.parse(line);
    } catch {
      continue;
    }

    if (!item.embedding || !item.text) continue;

    if (first) {
      await ensureCollection(item.embedding.length);
      first = false;
    }

    try {

      await client.upsert(COLLECTION, {
        points: [
          {
            id: item.id,
            vector: item.embedding,
            payload: {
              text: item.text,
              source: item.source,
            },
          },
        ],
      });

      count++;

      if (count % 50 === 0) {
        console.log(`✅ Migrati: ${count}`);
      }

    } catch (err) {
      console.log("❌ insert error:", err.message);
    }
  }

  console.log("🎉 DONE:", count);
}

migrate();