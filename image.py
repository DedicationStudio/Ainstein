import fitz  # PyMuPDF
import os
import json

INPUT_DIR = "pdf_file_test - Copia"
OUTPUT_DIR = "output_images"
JSONL_PATH = "image.jsonl"

os.makedirs(OUTPUT_DIR, exist_ok=True)

# reset file JSONL
open(JSONL_PATH, "w").close()

for pdf_file in os.listdir(INPUT_DIR):
    if not pdf_file.endswith(".pdf"):
        continue

    pdf_path = os.path.join(INPUT_DIR, pdf_file)
    doc = fitz.open(pdf_path)

    for page_index in range(len(doc)):
        page = doc[page_index]

        images = page.get_images(full=True)

        for img_index, img in enumerate(images):
            xref = img[0]

            try:
                pix = fitz.Pixmap(doc, xref)

                # se ha trasparenza → converti in RGB
                if pix.alpha:
                    pix = fitz.Pixmap(fitz.csRGB, pix)

                image_name = f"{pdf_file}_p{page_index}_img{img_index}.png"
                image_path = os.path.join(OUTPUT_DIR, image_name)

                pix.save(image_path)
                pix = None

                record = {
                    "id": f"{pdf_file}_p{page_index}_img{img_index}",
                    "pdf": pdf_file,
                    "page": page_index,
                    "image": image_path,
                    "type": "embedded_image"
                }

                with open(JSONL_PATH, "a", encoding="utf-8") as f:
                    f.write(json.dumps(record) + "\n")

            except Exception as e:
                print(f"Errore immagine {pdf_file} pagina {page_index}: {e}")

print("DONE")