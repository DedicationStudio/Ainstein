import fs from "fs";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GOOGLE_CLOUD_API_KEY,
});

const audioFile = "audio.wav";

export async function speechToText() {
  const audio = fs.readFileSync(audioFile);

  const res = await ai.models.generateContent({
    model: "models/gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: "audio/wav",
              data: audio.toString("base64"),
            },
          },
          {
            text: "trascrivi l'audio in italiano",
          },
        ],
      },
    ],
  });

  return res.candidates[0].content.parts[0].text;
}