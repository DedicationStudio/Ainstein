import "dotenv/config";
import express from "express";
import cors from "cors";

import { GoogleGenAI } from "@google/genai";

import { embedText } from "./embedding.js";
import {
  searchVector,
} from "./vectorDB.js";

const app = express();

app.use(express.json());

app.use(cors({
  origin: ["http://localhost", "http://localhost/bot_plugin/"]
}));

function authMiddleware(req, res, next) {
  const key = req.headers["x-api-key"];

  if (!key || key !== process.env.GOOGLE_CLOUD_API_KEY) {
    return res.status(403).json({ error: "Unauthorized" });
  }

  next();
}

const ai = new GoogleGenAI({
  apiKey: process.env.GOOGLE_CLOUD_API_KEY,
});

const MODEL = "models/gemini-2.5-flash-lite";

async function generateAnswer(question, context) {

  const prompt = `
Usa SOLO le informazioni nei documenti.

CONTENUTO:
${context}

DOMANDA:
${question}
`;

  const res = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }]
      }
    ]
  });

  return res.candidates?.[0]?.content?.parts?.[0]?.text || "Nessuna risposta generata";
}

app.post("/chat", authMiddleware, async (req, res) => {

  try {

    const { question } = req.body;

    if (!question) {
      return res.status(400).json({ error: "Missing question" });
    }

    console.log("📩 Question:", question);

    let queryEmbedding;

    try {
      queryEmbedding = await embedText(question);
    } catch (err) {
      console.error("❌ Embedding error:", err.message);
      return res.status(500).json({ error: "Embedding failed" });
    }

    let results;

    try {
      results = await searchVector(queryEmbedding, 5);
    } catch (err) {
      console.error("❌ Vector search error:", err.message);
      return res.status(500).json({ error: "Search failed" });
    }

    if (!results || results.length === 0) {
      return res.json({
        answer: "Non ho trovato informazioni nei documenti.",
        tokens_used: 0
      });
    }

    let context = "";

    for (const r of results) {

      const text = r?.payload?.text;
      const source = r?.payload?.source || "unknown";

      if (!text) continue;

      const chunk = `[Fonte: ${source}]\n${text}\n\n`;

      if ((context + chunk).length > 4000) break;

      context += chunk;
    }

    let answer;

    try {
      answer = await generateAnswer(question, context);
    } catch (err) {
      console.error("❌ LLM error:", err.message);
      return res.status(500).json({ error: "AI generation failed" });
    }

    return res.json({
      answer,
      tokens_used: Math.ceil(answer.length / 4)
    });

  } catch (err) {
    console.error("❌ CRITICAL ERROR:", err);
    return res.status(500).json({ error: "Server crash" });
  }
});

app.listen(3000, () => {
  console.log("🚀 Server running on http://localhost:3000");
});