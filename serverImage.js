import "dotenv/config";
import express from "express";
import cors from "cors";
import fs from "fs";

import { GoogleGenAI } from "@google/genai";
import { embedText } from "./embedding.js";
import { searchVector } from "./vectorDB.js";

const app = express();
app.use(express.json());


app.use(
  cors({
    origin: ["http://localhost", "http://localhost/bot_plugin/"],
  }),
);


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

function loadImageDB() {
  if (!fs.existsSync("./ImageDB.jsonl")) return [];

  const lines = fs
    .readFileSync("./ImageDB.jsonl", "utf-8")
    .split("\n")
    .filter(Boolean);

  return lines
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

const imageDB = loadImageDB();


async function pickBestImage(question) {
  const queryEmbedding = await embedText(question);

  let scored = [];

  for (const img of imageDB) {
    if (!img.embedding || img.embedding.length === 0) continue;

    const score = cosineSimilarity(queryEmbedding, img.embedding);

    scored.push({ img, score });
  }

  scored.sort((a, b) => b.score - a.score);

  const best = scored[0];

  console.log("🧠 BEST SCORE:", best?.score);

  if (!best || best.score < 0.80) {
    console.log("❌ nessuna immagine sopra 80%");
    return [];
  }

  return [best.img];
}

function cosineSimilarity(a, b) {
  const dot = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const magA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const magB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dot / (magA * magB);
}

async function generateAnswer(question, context, images) {

  let imagePart = null;

  if (images && images.length > 0) {
    const buffer = fs.readFileSync(images[0].image);
    const base64 = buffer.toString("base64");

    imagePart = {
      inlineData: {
        mimeType: "image/png",
        data: base64,
      },
    };
  }

  const prompt = `
Usa SOLO le informazioni nei documenti.

Devi:
- Rispondere alla domanda

CONTENUTO:
${context}

DOMANDA:
${question}
`;

  const parts = [{ text: prompt }];

  if (imagePart) {
    parts.push(imagePart);
  }

  const res = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: "user",
        parts,
      },
    ],
  });

  return (
    res.candidates?.[0]?.content?.parts?.[0]?.text ||
    "Nessuna risposta generata"
  );
}


app.post("/chat", authMiddleware, async (req, res) => {
  try {
    const { question } = req.body;

    if (!question) {
      return res.status(400).json({ error: "Missing question" });
    }

    console.log(" Question:", question);


    const queryEmbedding = await embedText(question);


    const results = await searchVector(queryEmbedding, 5);

    if (!results || results.length === 0) {
      return res.json({
        answer: "Non ho trovato informazioni nei documenti.",
        images: [],
        tokens_used: 0,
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


    const images = await pickBestImage(question);

    const formattedImages = images.map((img) => {
      const buffer = fs.readFileSync(img.image);
      const base64 = buffer.toString("base64");

      return {
        image: `data:image/png;base64,${base64}`,
        description: img.description,
      };
    });

    const answer = await generateAnswer(question, context, images);

    console.log("VECTOR RESULTS:", results);
    console.log(" IMAGE DB SIZE:", imageDB.length);
    return res.json({
      answer,
      images: formattedImages,
      tokens_used: Math.ceil(answer.length / 4),
    });
  } catch (err) {
    console.error(" ERROR:", err);
    return res.status(500).json({ error: "Server crash" });
  }
});



app.listen(3000, () => {
  console.log(" Server running on http://localhost:3000");
});
