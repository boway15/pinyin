import fs from 'node:fs';
import path from 'node:path';

export function loadEvaluationContent(root) {
  const file = path.join(root, 'content', 'eval_bank.json');
  const bank = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { version: '1', groups: [], segments: [], items: [], minimalPairs: {}, sentences: {} };
  const speech = [];
  const add = (item) => { speech.push(item); return item.id; };

  for (const item of bank.items || []) {
    add({ id: item.id, text: item.text, pinyin: item.pinyin, sound: item.targetSound, level: 'guide', evaluation: true });
    add({ id: `${item.id}-name`, text: item.namingPrompt || '看看图片，这是什么？', pinyin: '', sound: item.targetSound, level: 'guide', evaluation: true, instruction: true });
    if (item.hintPrompt) add({ id: `${item.id}-hint`, text: item.hintPrompt, pinyin: '', sound: item.targetSound, level: 'guide', evaluation: true, instruction: true });
    item.namingAudioId = `${item.id}-name`;
    item.hintAudioId = item.hintPrompt ? `${item.id}-hint` : null;
  }
  for (const [sound, pairs] of Object.entries(bank.minimalPairs || {})) {
    pairs.forEach((pair, i) => {
      for (const side of ['a', 'b']) {
        const part = pair[side];
        if (!part) continue;
        part.id = add({ id: `pair-${sound}-${i}-${side}`, text: part.text, pinyin: part.pinyin, sound, level: 'guide', evaluation: true });
      }
    });
  }
  for (const [sound, sentences] of Object.entries(bank.sentences || {})) {
    sentences.forEach((s, i) => {
      s.id = add({ id: `daily-${sound}-sentence-${i}`, text: s.text, pinyin: s.pinyin, sound, level: 'sentence', targetIndex: s.targetIndex, daily: true });
    });
  }
  const prompts = {
    welcome: '我们一起来读一读。慢慢说，不着急。',
    repeat: '现在听一听，再跟着说一次。',
    good: '你说完啦，我们得到了一颗小星星。',
    rest: '这一小节完成了，可以休息一下，也可以继续。',
    finish: '今天的小测验完成啦，谢谢你认真说给我听。',
    listen: '听一听，找出你听到的图片。',
    daily: '我们开始今天的练习吧。',
    independent: '看看图片，试着自己说一说。',
  };
  bank.prompts = {};
  for (const [key, text] of Object.entries(prompts)) {
    bank.prompts[key] = { id: add({ id: key === 'welcome' ? 'eval-prompt-welcome-read' : `eval-prompt-${key}`, text, pinyin: '', sound: 'b', level: 'guide', evaluation: true, instruction: true }), text };
  }
  return { bank, speech };
}
