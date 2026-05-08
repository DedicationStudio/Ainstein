import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

async function estraiTestoAvanzato(path) {
    const loadingTask = pdfjs.getDocument(path);
    const pdf = await loadingTask.promise;
    let fullText = "";

    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const strings = content.items.map(item => item.str);
        fullText += strings.join(" ") + "\n";
    }
    
    console.log("CONTENUTO ESTRATTO:\n", fullText);
}

estraiTestoAvanzato("./pdf_file/08_YMS_JP.pdf");
