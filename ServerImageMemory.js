import "dotenv/config";
import express from "express";
import cors from "cors";
import fs from "fs";

import { GoogleGenAI } from "@google/genai";
import { embedText } from "./embedding.js";
import { searchVector } from "./vectorDB.js";
import { GoogleGenerativeAI } from "@google/generative-ai";

const app = express();
app.use(express.json());

app.use(
  cors({
    origin: ["http://localhost", "http://localhost/bot_plugin/"],
  }),
);
const chatHistories = new Map();

function cosineSimilarity(a, b) {
  const dot = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const magA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const magB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dot / (magA * magB);
}
function authMiddleware(req, res, next) {
  const key = req.headers["x-api-key"];

  if (!key || key !== process.env.GOOGLE_CLOUD_API_KEY) {
    return res.status(403).json({ error: "Unauthorized" });
  }

  next();
}

const ai = new GoogleGenerativeAI(process.env.GOOGLE_CLOUD_API_KEY);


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

  if (!best || best.score < 0.8) {
    console.log("❌ nessuna immagine sopra 80%");
    return [];
  }

  return [best.img];
}

async function rewriteQuery(question, history) {
  if (!history || history.length === 0) return question;

  try {
    const model = ai.getGenerativeModel({ model: MODEL });

    const historyText = history
      .map((h) => `${h.role === "user" ? "Utente" : "AI"}: ${h.parts[0].text}`)
      .join("\n");

    const prompt = `
Dato lo storico e una nuova domanda, riformula la domanda per essere autonoma.
NON rispondere, limitati a riscriverla.

STORICO:
${historyText}

NUOVA DOMANDA: ${question}
DOMANDA RIFORMULATA:`;

    const result = await model.generateContent(prompt);
    const rewritten = result.response.text().trim();

    console.log("📝 Query Riformulata:", rewritten);
    return rewritten;
  } catch (err) {
    console.error(
      "⚠️ Errore nel re-writer, uso la domanda originale:",
      err.message,
    );
    return question;
  }
}
async function generateAnswer(question, context, history, images) {
  const model = ai.getGenerativeModel({ model: MODEL });

  const chat = model.startChat({
    history: history,
  });

  const promptText = `
Sei un esperto meccanico Aprilia. 
IMPORTANTE: Nel contesto potresti trovare informazioni per diversi modelli (es. RSV 2003 vs RSV 2004). 
Se la domanda specifica un anno (es. 2003), usa SOLO le informazioni provenienti dai file di quell'epoca.
Se trovi dati contrastanti (es. uno dice 7.500km e l'altro 10.000km), specifica a quale modello/manuale si riferisce ciascun dato.
Usa il CONTESTO fornito per rispondere. 
  
ATTENZIONE SULLE TABELLE DI MANUTENZIONE:
1. La riga "Km x 1000" definisce le colonne: 1=1.000, 10=10.000, 20=20.000, 30=30.000, 40=40.000.
2. Nelle righe successive, i valori (I, R, A, L) sono incolonnati. 
3. Se vedi "Valve clearance (7) A A", le "A" corrispondono alla terza e quinta colonna della tabella.
4. Verifica sempre a quale colonna chilometrica corrisponde ogni simbolo prima di rispondere.
5. Se è presente una nota tra parentesi, come (7), cercala nelle NOTE del contesto.

CONTENUTO DOCUMENTI:
${context}

DOMANDA:
${question}
`;

  const messageParts = [];

  if (images && images.length > 0) {
    try {
      const buffer = fs.readFileSync(images[0].image);
      const base64Data = buffer.toString("base64");

      messageParts.push({
        inlineData: {
          mimeType: "image/png",
          data: base64Data,
        },
      });
    } catch (err) {
      console.error("⚠️ Errore nel caricamento dell'immagine:", err.message);
    }
  }

  messageParts.push({ text: promptText });

  try {
    const res = await chat.sendMessage(messageParts);
    const response = res.response;

    return response.text() || "Nessuna risposta generata";
  } catch (err) {
    console.error("❌ Errore durante sendMessage:", err.message);

    if (err.message.includes("429"))
      return "Errore: Limite API raggiunto. Riprova tra un momento.";

    throw err;
  }
}
app.post("/chat", authMiddleware, async (req, res) => {
  try {
    const { question, sessionId = "default" } = req.body;

    if (!question) {
      return res.status(400).json({ error: "Missing question" });
    }

    console.log(`📩 [Session: ${sessionId}] Domanda ricevuta:`, question);

    let history = chatHistories.get(sessionId) || [];

    const standaloneQuery = await rewriteQuery(question, history);
    console.log("🔍 Query ottimizzata per Docker DB:", standaloneQuery);

    const queryEmbedding = await embedText(standaloneQuery);

    const results = await searchVector(queryEmbedding, 5);

    if (!results || results.length === 0) {
      console.log("⚠️ Nessun match trovato nel database vettoriale.");
    }

    let context = "";
    for (const r of results) {
      const content = r.text || r.payload?.text;
      const source = r.source || r.payload?.source || "Documento";

      if (!content) continue;

      const chunk = `[Fonte: ${source}]\n${content}\n\n`;

      if ((context + chunk).length > 4000) break;
      context += chunk;
    }

    const images = await pickBestImage(standaloneQuery);

    const answer = await generateAnswer(question, context, history, images);

    const formattedImages = images
      .map((img) => {
        try {
          const buffer = fs.readFileSync(img.image);
          return {
            image: `data:image/png;base64,${buffer.toString("base64")}`,
            description: img.description,
          };
        } catch (err) {
          console.error("⚠️ Immagine non trovata su disco:", img.image);
          return null;
        }
      })
      .filter(Boolean);

    history.push({ role: "user", parts: [{ text: question }] });
    history.push({ role: "model", parts: [{ text: answer }] });
    chatHistories.set(sessionId, history.slice(-10)); 

    return res.json({
      answer,
      images: formattedImages,
      standaloneQuery,
      tokens_used: Math.ceil(answer.length / 4),
    });
  } catch (err) {
    console.error("❌ ERROR IN CHAT ENDPOINT:", err);

    if (err.code === "ENOTFOUND" || err.message.includes("fetch failed")) {
      return res
        .status(503)
        .json({ error: "Errore di connessione ai servizi AI di Google." });
    }

    return res.status(500).json({ error: "Server crash o errore interno." });
  }
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server in esecuzione su http://localhost:${PORT}`);
});
