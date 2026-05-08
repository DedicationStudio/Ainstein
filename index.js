import "dotenv/config";
import readline from "readline";
import { GoogleGenerativeAI } from "@google/generative-ai";
import path from "path";
import fs from "fs";
import crypto from "crypto";

import { extractPdfText } from "./pdfLoader.js";
import { embedText } from "./embedding.js";
import {
  chunkText,
  saveItem,
  loadIDs,
  searchSimilarStream,
} from "./vectorStore.js";

const ai = new GoogleGenerativeAI(process.env.GOOGLE_CLOUD_API_KEY);
const MODELS = "models/gemini-flash-lite-latest";
const PROCESSED_FILES_PATH = "./processed_files.json";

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
  console.log("📂 Lettura cartella PDF...");
  const folderPath = "./pdf_file_test";

  if (!fs.existsSync(folderPath)) {
    console.log("❌ Cartella pdf_file_test non trovata!");
    return false;
  }

  const files = fs.readdirSync(folderPath).filter((f) => f.endsWith(".pdf"));
  const processedFiles = loadProcessedFiles();
  const existingIds = await loadIDs();

  console.log(
    `📄 PDF totali: ${files.length} | Già elaborati: ${processedFiles.length}`,
  );

  for (const file of files) {
    if (processedFiles.includes(file)) {
      console.log(`⏩ Saltato (già in memoria): ${file}`);
      continue;
    }

    const fullPath = path.join(folderPath, file);
    console.log(`\n📘 Inizio elaborazione intelligente: ${file}`);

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
        const item = { id, text: chunk, embedding, source: file };

        saveItem(item);
        existingIds.add(id);

        console.log(`🔄 ${file} | chunk ${i + 1}/${chunks.length} ✅`);
        await sleep(100);
      } catch (err) {
        console.log("❌ Errore embedding:", err.message);
        success = false;
        if (err.message.includes("429")) {
          console.log("⛔ Quota API raggiunta. Attendo 60 secondi...");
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
  return true;
}

async function generateAnswer(question, context) {
  const model = ai.getGenerativeModel({ model: MODELS });
  const prompt = `Sei un esperto meccanico Aprilia. 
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

  const res = await model.generateContent(prompt);
  return res.response.text();
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});
const ask = (q) => new Promise((r) => rl.question(q, r));

async function chat() {
  const ok = await buildDatabase();
  if (!ok) return;

  console.log(
    "\n🤖 Il tuo assistente d'officina è pronto. Scrivi 'exit' per uscire.\n",
  );

  while (true) {
    const question = await ask("Tu: ");
    if (question.toLowerCase() === "exit") break;

    try {
      const queryEmbedding = await embedText(question);
      const results = await searchSimilarStream(queryEmbedding, 45);

      let context = results
        .map((r) => `[FILE: ${r.source}] [CONTENUTO]: ${r.text}`)
        .join("\n\n");
      const answer = await generateAnswer(question, context);
      console.log(`\nAI: ${answer}\n`);
    } catch (err) {
      console.log("❌ Errore durante la chat:", err.message);
    }
  }
  rl.close();
}

chat();
