export function plainPinyin(s) {
  return String(s ?? '').toLowerCase().trim().replace(/u:/g, 'v')
    .replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[0-9]/g, '');
}

export function parsePinyin(py) {
  const s = plainPinyin(py);
  const m = s.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/);
  const initial = m ? m[1] : '';
  let final = s.slice(initial.length);
  if (initial === 'y' || initial === 'w') {
    const glides = {
      yi: 'i', yin: 'in', ying: 'ing', ya: 'ia', yao: 'iao', ye: 'ie', you: 'iu',
      yan: 'ian', yang: 'iang', yong: 'iong', yu: 'v', yue: 've', yuan: 'van', yun: 'vn',
      wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'ui', wan: 'uan', wen: 'un',
      wang: 'uang', weng: 'ueng',
    };
    if (Object.hasOwn(glides, s)) final = glides[s];
  } else if (!initial) {
    if (s.startsWith('yu')) final = { yu: 'v', yue: 've', yuan: 'van', yun: 'vn' }[s] || s;
    else if (s === 'yong') final = 'iong';
    else if (s === 'you') final = 'iu';
    else if (s.startsWith('yi')) final = s === 'yi' ? 'i' : s.slice(1);
    else if (s.startsWith('y')) final = 'i' + s.slice(1);
    else if (s === 'wu') final = 'u';
    else if (s === 'weng') final = 'ueng';
    else if (s === 'wei') final = 'ui';
    else if (s === 'wen') final = 'un';
    else if (s.startsWith('w')) final = 'u' + s.slice(1);
  } else if (['j', 'q', 'x'].includes(initial) && final.startsWith('u')) {
    final = 'v' + final.slice(1);
  } else if (['z', 'c', 's', 'zh', 'ch', 'sh', 'r'].includes(initial) && final === 'i') {
    final = '-i';
  }
  return { py: String(py ?? ''), plain: s, initial, final };
}
