const { groups, sounds } = require('../data/words.js');
const serverIds = require('../data/server-ids.js');
const config = require('../config.js');

const mark = (parts, target) => parts.map((text, i) => ({ text, on: i === target }));

function getSound(id) {
  const sound = sounds[id];
  if (!sound) return null;
  return {
    ...sound,
    words: sound.words.map((w) => ({
      ...w,
      serverId: (serverIds[id] || {})[w.text] || '',
      audio: config.demoAudio ? w.audio : '',
      chars: mark(Array.from(w.text), w.target),
      syllables: mark(w.pinyin.split(' '), w.target),
    })),
  };
}

module.exports = { groups, getSound };
