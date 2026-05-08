import fs from "fs";

const INPUT = "./db.json";
const OUTPUT = "./db.jsonl";

const readStream = fs.createReadStream(INPUT, { encoding: "utf-8" });
const writeStream = fs.createWriteStream(OUTPUT, { flags: "w" });

let buffer = "";

readStream.on("data", chunk => {
  buffer += chunk;

  let parts = buffer.split("},");
  buffer = parts.pop(); 

  for (let part of parts) {
    part = part.trim();

    if (!part.endsWith("}")) part += "}";

    try {
      const obj = JSON.parse(part);
      writeStream.write(JSON.stringify(obj) + "\n");
    } catch (e) {
    }
  }
});

readStream.on("end", () => {
  console.log("✅ Conversione streaming completata");
});