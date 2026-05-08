import fs from "fs";

const DB_FILE = "./db.json";

export function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

export function loadDB() {
  if (!fs.existsSync(DB_FILE)) return [];
  return JSON.parse(fs.readFileSync(DB_FILE));
}

export function chunkText(text, size = 1500, overlap = 400) {
  const chunks = [];
  
  if (text.length <= size) {
    return [text];
  }

  let i = 0;
  while (i < text.length) {
    let chunk = text.slice(i, i + size);
    chunks.push(chunk);

    i += (size - overlap);

    if (size <= overlap) break;
  }

  return chunks;
}

function cosineSimilarity(a, b) {
  const dot = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const magA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const magB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dot / (magA * magB);
}

export function searchSimilar(chunks, queryEmbedding, limit = 5) {
  return chunks
    .map(chunk => ({
      ...chunk,
      score: cosineSimilarity(chunk.embedding, queryEmbedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function saveItem(item) {
  fs.appendFileSync("./db.jsonl", JSON.stringify(item) + "\n");
}

import readline from "readline";

export async function loadIDs() {
  if (!fs.existsSync("./db.jsonl")) return new Set();

  const rl = readline.createInterface({
    input: fs.createReadStream("./db.jsonl"),
    crlfDelay: Infinity,
  });

  const ids = new Set();

  for await (const line of rl) {
    if (!line.trim()) continue;

    try {
      const obj = JSON.parse(line);
      ids.add(obj.id);
    } catch {}
  }

  return ids;
}

export async function searchSimilarStream(queryEmbedding, limit = 5) {
  const rl = readline.createInterface({
    input: fs.createReadStream("./db.jsonl"),
    crlfDelay: Infinity,
  });

  const results = [];

  for await (const line of rl) {
    if (!line.trim()) continue;

    try {
      const chunk = JSON.parse(line);

      const score = cosineSimilarity(chunk.embedding, queryEmbedding);

      results.push({ ...chunk, score });

    } catch {}
  }

  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}