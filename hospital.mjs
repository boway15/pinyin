import fs from 'node:fs';
import { createRequire } from 'node:module';

const { pinyin } = createRequire(import.meta.url)('pinyin-pro');
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const corrections = {
  嘎: 'gā',
  裤子: 'kù zi',
  穿裤子: 'chuān kù zi',
  罐头: 'guàn tou',
  跑得快: 'pǎo de kuài',
  月亮: 'yuè liang',
  弯月亮: 'wān yuè liang',
  木栅栏: 'mù zhà lán',
};

export function buildHospital(file, library, existingItems) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const items = [];
  const guideItems = [];
  const existing = new Map(existingItems.map((item) => [item.id, item]));
  const homophones = new Map();
  const candidates = new Set();
  for (const item of existingItems) {
    for (const ch of item.ttsText || item.speak || item.text || '') candidates.add(ch);
  }
  for (const sheet of data.sheets) {
    for (const section of sheet.sections) {
      for (const ch of section.items) candidates.add(ch);
    }
  }
  for (const ch of candidates) {
    if (!/^\p{Script=Han}$/u.test(ch)) continue;
    const main = pinyin(ch);
    const all = pinyin(ch, { multiple: true, type: 'array' });
    const previous = homophones.get(main);
    if (!previous || (previous.multiple && all.length === 1)) {
      homophones.set(main, { ch, multiple: all.length > 1 });
    }
  }
  function spoken(ch, py) {
    if (!ch || !py || pinyin(ch) === py) return ch;
    return homophones.get(py)?.ch || ch;
  }

  const sheets = data.sheets.map((sheet) => {
    const sound = sheet.sound;
    const guide = library.guides[sound];
    let order = 0;
    const sections = sheet.sections.map((section) => {
      const ids = section.items.trim().split(/\s+/).filter(Boolean).map((text) => {
        const chars = [...text];
        const letter = text === 'K' && sound === 'k';
        let py = corrections[text] || pinyin(text, { type: 'array' }).join(' ');
        if (letter) py = guide.pinyin;
        const parts = py.split(/\s+/);
        const matches = (i) => {
          const p = plain(parts[i]);
          return p.startsWith(sound);
        };
        const expected = Number.isInteger(section.position) ? section.position : 0;
        let index = letter || matches(expected) ? expected : parts.findIndex((_, i) => matches(i));
        if (index < 0) throw new Error(`医院练习单缺少目标音：${sound} ${text}`);
        const id = `hospital-${sound}-${chars.map((c) => c.codePointAt(0).toString(16)).join('-')}`;
        const item = {
          id, text, pinyin: py, sound, level: 'word',
          mark: chars[index], targetIndex: index,
          hospital: sound, hospitalSection: section.id, hospitalOrder: ++order,
        };
        if ((sheet.focus || []).includes(text)) item.hospitalFocus = true;
        if (letter) {
          item.ttsText = guide.char;
        } else if (chars.length === 1) {
          const speech = spoken(text, py);
          if (speech !== text) item.ttsText = speech;
        } else {
          const ch = chars[index];
          const targetPy = parts[index];
          let partId = guide?.audioId;
          const speech = spoken(ch, targetPy);
          if (speech && pinyin(speech) === targetPy) {
            partId = `part-${speech.codePointAt(0).toString(16)}`;
            if (!existing.has(partId)) {
              const part = { id: partId, text: speech, pinyin: targetPy, sound, level: 'guide' };
              existing.set(partId, part);
              guideItems.push(part);
            }
          }
          if (partId) item.partAudioId = partId;
        }
        items.push(item);
        return id;
      });
      return { id: section.id, title: section.title, ids };
    });
    return {
      sound,
      sections,
      focus: items.filter((item) => item.hospital === sound && item.hospitalFocus).map((item) => item.id),
    };
  });
  return { sheets, items, guideItems };
}
