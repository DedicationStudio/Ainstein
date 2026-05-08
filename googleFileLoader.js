import { GoogleAIFileManager } from "@google/generative-ai/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import fs from "fs";
import path from "path";
import "dotenv/config";

const fileManager = new GoogleAIFileManager(process.env.GOOGLE_CLOUD_API_KEY);
const genAI = new GoogleGenerativeAI(process.env.GOOGLE_CLOUD_API_KEY);

export async function extractPdfText(filePath) {
  const fileName = path.basename(filePath);
  
  try {
    console.log(`📤 Caricamento su Google File API: ${fileName}...`);
    
    const uploadResult = await fileManager.uploadFile(filePath, {
      mimeType: "application/pdf",
      displayName: fileName,
    });

    let file = await fileManager.getFile(uploadResult.file.name);
    while (file.state === "PROCESSING") {
      process.stdout.write(".");
      await new Promise((resolve) => setTimeout(resolve, 2000));
      file = await fileManager.getFile(uploadResult.file.name);
    }

    if (file.state === "FAILED") throw new Error("Elaborazione Google fallita.");
    console.log("\n✅ Analisi Google completata.");

    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const result = await model.generateContent([
      {
        fileData: {
          mimeType: file.mimeType,
          fileUri: file.uri,
        },
      },
      { text: "Trascrivi integralmente il testo di questo manuale. Mantieni i dati tecnici, i valori numerici e le tabelle. Non aggiungere commenti, restituisci solo il contenuto del documento." },
    ]);

    return result.response.text();
  } catch (error) {
    console.error(`❌ Errore Google API per ${fileName}:`, error.message);
    return null;
  }
}