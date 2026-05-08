import "dotenv/config";
import express from "express";
import cors from "cors";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import { GoogleGenerativeAI } from "@google/generative-ai";

import { extractPdfText } from "./pdfLoader.js";
import { embedText } from "./embedding.js";
import {
  chunkText,
  saveItem,
  loadIDs,
  searchSimilarStream,
} from "./vectorStore.js";

const app = express();
app.use(express.json());
app.use(cors({ origin: ["http://localhost", "http://localhost/bot_plugin/"] }));


const ai = new GoogleGenerativeAI(process.env.GOOGLE_CLOUD_API_KEY);
const MODEL_NAME = "models/gemini-flash-lite-latest"; 
const PROCESSED_FILES_PATH = "./processed_files.json";
const PDF_FOLDER = "./pdf_file_test";

const chatHistories = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


function loadProcessedFiles() {
  if (fs.existsSync(PROCESSED_FILES_PATH)) {
    return JSON.parse(fs.readFileSync(PROCESSED_FILES_PATH, "utf-8"));
  }
  return [];
}

function saveProcessedFile(fileName) {
  const processed = loadProcessedFiles();
  if (!processed.includes(fileName)) {
    processed.push(fileName);
    fs.writeFileSync(PROCESSED_FILES_PATH, JSON.stringify(processed, null, 2));
  }
}

function hashText(text) {
  return crypto.createHash("md5").update(text).digest("hex");
}

async function buildDatabase() {
  console.log("📂 Controllo nuovi PDF in corso...");
  if (!fs.existsSync(PDF_FOLDER)) {
    console.log("❌ Cartella pdf_file_test non trovata!");
    return;
  }

  const files = fs.readdirSync(PDF_FOLDER).filter((f) => f.endsWith(".pdf"));
  const processedFiles = loadProcessedFiles();
  const existingIds = await loadIDs();

  for (const file of files) {
    if (processedFiles.includes(file)) continue;

    console.log(`\n📘 Inizio elaborazione intelligente: ${file}`);
    const fullPath = path.join(PDF_FOLDER, file);
    const text = await extractPdfText(fullPath);

    if (!text || text.trim().length < 10) {
      console.log(`⚠️ Impossibile estrarre testo da ${file}`);
      continue;
    }

    const rawChunks = chunkText(text, 1500, 400);
    const chunks = rawChunks.map(c => `DOCUMENTO: ${file}\nCONTENUTO: ${c}`);
    let success = true;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const id = hashText(chunk);
      if (existingIds.has(id)) continue;

      try {
        const embedding = await embedText(chunk);
        saveItem({ id, text: chunk, embedding, source: file });
        existingIds.add(id);
        console.log(`🔄 ${file} | chunk ${i + 1}/${chunks.length} ✅`);
        await sleep(100); 
      } catch (err) {
        console.error(`❌ Errore embedding:`, err.message);
        success = false;
        if (err.message.includes("429")) { 
            console.log("⛔ Quota raggiunta. Pausa...");
            await sleep(60000); 
            i--; 
        }
      }
    }
    if (success) {
        saveProcessedFile(file);
        console.log(`⭐ ${file} memorizzato correttamente.`);
    }
  }
  console.log("\n🚀 Sincronizzazione database completata!");
}

async function rewriteQuery(question, history) {
  if (history.length === 0) return question;
  const model = ai.getGenerativeModel({ model: MODEL_NAME });
  const historyText = history.map(h => `${h.role}: ${h.parts[0].text}`).join("\n");
  const prompt = `Dato lo storico e una nuova domanda, riformula la domanda per essere autonoma.
NON rispondere, limitati a riscriverla.

Storico:
${historyText}

Nuova domanda: ${question}
Domanda riformulata:`;
  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}

async function generateAnswer(question, context, history) {
  const model = ai.getGenerativeModel({ model: MODEL_NAME });
  const chat = model.startChat({ history: history });

  const systemPrompt = `Sei un esperto meccanico Aprilia. 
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
  
CONTESTO:
${context}

DOMANDA: ${question}`;

  const res = await chat.sendMessage(systemPrompt);
  return res.response.text();
}


app.post("/chat", async (req, res) => {
  try {
    const { question, sessionId = "default" } = req.body;
    if (!question) return res.status(400).json({ error: "Missing question" });

    let history = chatHistories.get(sessionId) || [];

    const standaloneQuery = await rewriteQuery(question, history);
    console.log("🔍 Ricerca avanzata per:", standaloneQuery);

    const queryEmbedding = await embedText(standaloneQuery);
    const results = await searchSimilarStream(queryEmbedding, 45); 

    let context = results
      .map((r) => `[FILE: ${r.source}] [CONTENUTO]: ${r.text}`)
      .join("\n\n");

    const answer = await generateAnswer(question, context, history);

    history.push({ role: "user", parts: [{ text: question }] });
    history.push({ role: "model", parts: [{ text: answer }] });
    chatHistories.set(sessionId, history.slice(-10));

    return res.json({
      answer,
      standaloneQuery,
      sources: results.length,
      tokens_approx: Math.ceil(answer.length / 4)
    });

  } catch (err) {
    console.error("❌ ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
});


const PORT = 3000;
app.listen(PORT, async () => {
  console.log(`🚀 API Server running on port ${PORT}`);
  await buildDatabase(); 
});