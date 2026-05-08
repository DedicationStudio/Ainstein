/**
 * Divide il testo in blocchi
 */
export function chunkText(text, size = 1000) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

/**
 * ricerca semplice per parole chiave
 */
export function searchChunks(chunks, query, limit = 5) {
  const q = query.toLowerCase();

  return chunks
    .filter(chunk => chunk.toLowerCase().includes(q))
    .slice(0, limit);
}