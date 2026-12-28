import fs from 'node:fs';

const pictures = JSON.parse(fs.readFileSync(new URL('./content/pictures.json', import.meta.url), 'utf8'));

// Gives each item its own picture: its existing one, then content/pictures.json, then a word with the same text.
export function addPictures(items, words = []) {
  const byText = new Map();
  for (const w of words) if (w.emoji && !byText.has(w.text)) byText.set(w.text, w.emoji);
  for (const item of items) {
    if (item.emoji) continue;
    const text = item.level === 'syllable' ? item.speak : item.text;
    const emoji = pictures[text] || byText.get(text);
    if (emoji) item.emoji = emoji;
  }
}
