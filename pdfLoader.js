import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";


const folderPath = "./pdf_file_test";
const outputFolder = "./output_txt";

if (!fs.existsSync(outputFolder)) {
    fs.mkdirSync(outputFolder);
}

const fontsPath = path.resolve("node_modules/pdfjs-dist/standard_fonts");
const cmapsPath = path.resolve("node_modules/pdfjs-dist/cmaps");

export async function extractPdfText(filePath) {
    try {
        const data = new Uint8Array(fs.readFileSync(filePath));
        const loadingTask = pdfjs.getDocument({
            data,
            standardFontDataUrl: pathToFileURL(fontsPath).href + "/",
            cMapUrl: pathToFileURL(cmapsPath).href + "/",
            cMapPacked: true,
            disableFontFace: true, 
        });

        const pdfDoc = await loadingTask.promise;
        let digitalText = "";

        for (let i = 1; i <= pdfDoc.numPages; i++) {
            const page = await pdfDoc.getPage(i);
            const content = await page.getTextContent();

            const rows = {};
            const yTolerance = 2; 

            content.items.forEach(item => {
                const rawY = item.transform[5];

                let foundY = Object.keys(rows).find(y => Math.abs(y - rawY) <= yTolerance);
                
                if (!foundY) {
                    foundY = rawY;
                    rows[foundY] = [];
                }
                rows[foundY].push(item);
            });

            const sortedY = Object.keys(rows).sort((a, b) => b - a);

            let pageText = "";
            for (const y of sortedY) {
                const rowItems = rows[y].sort((a, b) => a.transform[4] - b.transform[4]);

                const cleanRow = rowItems
                    .map(item => item.str)
                    .join(" ")
                    .replace(/[^\x20-\x7E]/g, "") 
                    .trim();

                if (cleanRow.length > 0) {
                    pageText += cleanRow + "\n";
                }
            }
            digitalText += `--- PAGINA ${i} ---\n${pageText}\n\n`;
        }

        return digitalText;

    } catch (error) {
        console.error(`❌ Errore in ${path.basename(filePath)}:`, error.message);
        return "";
    }
}

async function run() {
    if (!fs.existsSync(folderPath)) {
        console.error("Cartella input non trovata!");
        return;
    }

    const files = fs.readdirSync(folderPath).filter((f) => f.toLowerCase().endsWith(".pdf"));

    for (const file of files) {
        const fullPath = path.join(folderPath, file);
        console.log(`\n--- Estrazione Digitale: ${file} ---`);
        
        const extractedText = await extractPdfText(fullPath); 

        if (extractedText) {
            const outputFileName = file.replace(/\.pdf$/i, ".txt");
            const outputPath = path.join(outputFolder, outputFileName);
            fs.writeFileSync(outputPath, extractedText, "utf8");
            console.log(`✅ Salvato in: ${outputPath}`);
        }
    }
    console.log("\n✨ Finito!");
}
