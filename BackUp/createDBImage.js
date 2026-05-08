import "dotenv/config";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import { embedText } from "../embedding.js";
const ai = new GoogleGenAI({
  apiKey: process.env.GOOGLE_CLOUD_API_KEY,
});

const MODEL = "models/gemini-2.5-flash";

const IMAGE_FOLDER = "./output_images";
const INPUT_JSONL = "./image.jsonl";      
const OUTPUT_JSONL = "./ImageDB.jsonl";   


function hash(text) {
  return crypto.createHash("md5").update(text).digest("hex");
}

function loadProcessed() {
  if (!fs.existsSync(OUTPUT_JSONL)) return new Set();

  const lines = fs.readFileSync(OUTPUT_JSONL, "utf-8")
    .split("\n")
    .filter(Boolean);

  const processed = new Set();

  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (obj.image) processed.add(obj.image);
    } catch (e) {

    }
  }

  return processed;
}

async function analyzeImage(base64, meta) {
  const prompt = `
Analizza questa immagine estratta da un PDF.

Contesto:
- File: ${meta.pdf}
- Pagina: ${meta.page}

Fornisci:
- descrizione dettagliata
- eventuale testo presente (OCR)
- concetti chiave utili per AI

Rispondi in modo strutturato.
`;

  const res = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: "image/png",
              data: base64,
            },
          },
        ],
      },
    ],
  });

  return res.candidates[0].content.parts[0].text;
}

function loadImageList() {
  const lines = fs.readFileSync(INPUT_JSONL, "utf-8").split("\n");
  return lines.filter(Boolean).map(JSON.parse);
}

async function run() {
  const images = loadImageList();
  const processed = loadProcessed();

  console.log(`🖼️ Immagini trovate: ${images.length}`);

  for (let i = 0; i < images.length; i++) {
    const img = images[i];

    try {
      const imagePath = img.image;


      if (processed.has(imagePath)) {
        console.log(`⏭️ già processata: ${imagePath}`);
        continue;
      }

      if (!fs.existsSync(imagePath)) {
        console.log("❌ file non trovato:", imagePath);
        continue;
      }

      const buffer = fs.readFileSync(imagePath);
      const base64 = buffer.toString("base64");

      console.log(`🔍 Analisi ${i + 1}/${images.length}`);

      const description = await analyzeImage(base64, img);

const embedding = await embedText(description);

const record = {
  id: hash(imagePath),
  pdf: img.pdf,
  page: img.page,
  image: imagePath,
  description,
  embedding, 
  type: "image_ai",
};

      fs.appendFileSync(OUTPUT_JSONL, JSON.stringify(record) + "\n");

      processed.add(imagePath);

      console.log("✅ salvato");

    } catch (err) {
      console.log("❌ errore:", err.message);

      if (err.message.includes("429")) {
        console.log("⛔ quota finita → stop");
        break;
      }
    }
  }

  console.log("\n🚀 ImageDB completato!");
}

run();