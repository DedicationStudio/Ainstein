import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GOOGLE_CLOUD_API_KEY,
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cache = new Map();

export async function embedText(text) {
  const res = await ai.models.embedContent({
    model: "models/gemini-embedding-001",
    contents: text,
  });

  return res.embeddings[0].values;
}

export async function safeEmbedText(text, retries = 5) {
  if (cache.has(text)) {
    return cache.get(text);
  }

  for (let i = 0; i < retries; i++) {
    try {
      const embedding = await embedText(text);

      cache.set(text, embedding);

      await sleep(300);

      return embedding;
    } catch (err) {
      const wait = 2000 * (i + 1);

      console.log(`⏳ Retry ${i + 1}/${retries} tra ${wait}ms`);

      await sleep(wait);

      if (err.message.includes("429")) {
        throw err;
      }

      if (i === retries - 1) {
        console.log("❌ Embedding fallito");
        return null;
      }
    }
  }
}