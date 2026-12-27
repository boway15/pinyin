import { createRequire } from 'node:module';

const { pinyin } = createRequire(import.meta.url)('pinyin-pro');

export function plainPinyin(s) {
  return String(s || '').toLowerCase().replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function toneOf(py) {
  const s = String(py || '').normalize('NFD');
  if (s.includes('\u0304')) return 1;
  if (s.includes('\u0301')) return 2;
  if (s.includes('\u030c')) return 3;
  if (s.includes('\u0300')) return 4;
  return 0;
}

function splitPinyin(py) {
  const s = plainPinyin(py);
  const m = s.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/);
  const initial = m ? m[1] : '';
  let final = s.slice(initial.length);
  if (initial === 'y') {
    final = { yi: 'i', yu: 'v', yue: 've', yuan: 'van', yun: 'vn', you: 'iu', yong: 'iong', yin: 'in', ying: 'ing', yo: 'o' }[s]
      || 'i' + final;
  } else if (initial === 'w') {
    final = { wu: 'u', wei: 'ui', wen: 'un' }[s] || 'u' + final;
  } else if (['j', 'q', 'x'].includes(initial) && final.startsWith('u')) {
    final = 'v' + final.slice(1);
  } else if (['z', 'c', 's', 'zh', 'ch', 'sh', 'r'].includes(initial) && final === 'i') {
    final = '-i';
  }
  return { initial, final };
}

const partners = {
  b: 'p', p: 'b', m: 'n', f: 'h', d: 't', t: 'd', n: 'l', l: 'n', g: 'k', k: 'g', h: 'f',
  j: 'q', q: 'j', x: 's', z: 'zh', c: 'ch', s: 'sh', zh: 'z', ch: 'c', sh: 's', r: 'l', y: 'w', w: 'y',
  a: 'o', o: 'e', e: 'o', i: 'v', u: 'v', v: 'i', ai: 'ei', ei: 'ai', ui: 'iu', ao: 'ou', ou: 'ao',
  iu: 'ui', ie: 've', ve: 'ie', er: 'e', an: 'ang', ang: 'an', en: 'eng', eng: 'en', in: 'ing', ing: 'in',
  un: 'ong', ong: 'un', vn: 'in', ia: 'ua', iao: 'ao', ian: 'iang', iang: 'ian', iong: 'ong',
  ua: 'uo', uo: 'ua', uai: 'ui', uan: 'uang', uang: 'uan', ueng: 'eng', van: 'uan',
};

const display = (s) => String(s || '').replace(/v/g, 'ü');

// Common, child-friendly characters used to teach the four tones.
const commonToneChars = [
  '妈麻马爸八拔把巴包宝抱猫毛帽喵苗秒妙鸡集挤记七骑起气西习洗细猪竹主住书熟鼠树吃池尺翅衣姨椅意移蚁蛙娃瓦袜弯玩晚万温文稳问汪王往望花滑话画猜才彩菜白百拜杯北贝美每妹梅优游友右椰爷也夜叶央羊养样鸭牙亚清青晴请庆生绳省剩翻反饭因音银引印云运圆园远院翁嗡鱼雨玉羽遇约月雪学靴汤糖躺趟拿哪那留柳六溜锅国果过哥格个喝河盒贺呼湖虎户搭达打大低笛底第突图土兔拍牌派坡婆破扑葡谱铺摸魔抹飞肥分粉笨门人认热三伞散子字坐左昨东懂动灯等星醒眼烟天田甜先现想香象向家加假价虾下夏圈全选风朋梦龙红工空同桶冬通钟种中虫',
  '妈麻马爸八拔把花画书鼠树鸡鱼雨衣鸭牙娃袜猫狗鸟兔熊羊牛猪苹果桃梨瓜米豆蛋奶糖饼球车船飞机星月云雪风山石水火草叶朵哥姐弟妹爷一七三上下不东两个中么九也习买了事二五些亮人什今他以们件休会住作你便候做儿元先公六关兴再写冷几出分到前包医十千午半卖去友口只叫可号司吃同名后吗吧听呢和哪唱商喂喜喝四回国在坐块士外多大天太女她好子字学孩它宜客家对小少岁工市师常年床开影很得忙怎息您想我房手打找文新日早时明昨是晚有朋服期本条来杯校样桌椅欢歌正气汉没漂点热爱玩现班生电男白百的看真睡知租穿第系给老能脑茶菜西要见视觉认识话语说请读课谁谢贵起超边还这道那都里钟钱问间院零非面题饭高万丈为乐交介从但位体准别动右告周咖啊啡因地场备夫头妻始姓完室就左己已希帮店往忘快思情意慢懂所拿教旁旅晴最望楼次步每比泳洗游然留眼着睛票离站笑笔等篮累红绍经绿网考肉自舒舞色药虽表裤让记诉词试走足跑跟路跳踢身过运近进远送铁错长门阴颜馆黑',
  '且世业丢主久乎于伞信借假健像全共其典养冒冬冰决净凉凌刚初刮刷刻力办加务助努勺化北区单南卡卫历参又双发叔受变句史合向员咱响啤嘴园图坚城境声处复夏奇如姨婚季安定实容宾封尝层居屋展差带干平应康张当心必怕急怪总惯感愿戏成或才扫护报担拍择持挺换据接提搬收放故数料斤方旧易春更末李束板极查根梯检楚概段毛求汽沙河泉法注活海清渴满演澡激灯炼烧照爬片物特环理瓶甜用界瘦盘目直相短矮矿码碗礼秋种空突答筷简算箱糕级纸练终结绩羽者而耳聊聪育胖脏脚脸腿般节蓝蕉行街衫衬被裙角解言议讲该调赛越趣轻较辆迎迟适选遇遍邮邻重铅银锻闻阳阿附除难需静鞋音页须顾饮饱饺饿香骑鲜黄与专严丰丽举之乒乓乘乡乱争互亚产京亲仅仍仔付价任份众优伙估低何使例供保俩修倍倒值停偶傅傲允兄光克免入具内农况减刀切划列则判利剧剩功励勇匙博印危即却厂厅厉压厌厕厚原厨及反取另台各否吸吹味呼命咳咸品售喊嗯嗽困围土圾址垃基堂堵塑填增夜够失奋奖套姑娘存孙寄密富寒察导将尊尔尤尽巧巴巾帅帽幅并幸幽广庆序底度座庭建弃弄式引弹强彩待律微忆志忽怀态性恐恼悉悔惊惜愉慕懒戚戴户扔扬扰批技折抬抱拉拒招拾挂指按授掉排推摄播操擦支改效敢散敲整断族无既晨普景暂暑暖术杂材村松林染柿标格案桥桶梦棒森棵植歉止此母毕氏民永汁汗江污汤油泼洋洲流济浪消深温漫烟烤烦熟父牌猜琴甚由申疑登皮盐盒省研破础硕确示社祝禁福秀科秒积程稍究窗竞竟章童符笨签管篇籍粗精紧约纪线组细绝继续缺美羞羡翻耐职联聘聚肚肤肯背胳脱脾膊膏至航艺获萄落著葡虎虑血袋装观规警计订讨许论证评译诚详误谅谈谊象貌负责败账货质购费贺资赚赢赶趟距躺转输辛辣达连迷递通逛速邀郊部酸醒释量金针钢钥键镜闹阅队际降险陪随青项顺顿预频食餐馒首骄验默鼓鼻龄',
  '丁丑串临义乌井代伟传伯伴伸余依兰兽军冲凤凭创制券剑劳势匆升华协卢古吉启吴吼呀吨呜咬哑哗哨团圆坛坝坞坡坦垂型垒培堆塔塞墙夸夹夺奈奉奏奥妙妥妨委娱婆婴孔孝孤宁宇守宋宏宗官宝宣宫宴宽宿寸寻寿射尖尘尚尺尾局屈属岂岗岛岩岭岸峰崩川州巡巨币布帐帕幕幼庄库庙府异弥弯归录形征徐德忌忠忧念怒怖怜恋恒恩恭恰恳恶悄悦悲惹愁愈战截扁扇扎扑托扣执扩扭扮扯扶承抄抓投抗抖拌拐拓拖拘拜拥拦拨括拳拼挑挖挤挥挨挪损捡捧捷掌探掩插握揭援搭携摆摇摊撑撒撞救斑斗斜斥斧旗旦显晓晶智暗暴曾替朝木未朱朴朽杆杉杜杨杰构枝枪枫枯架柏某柔柜柳柴栏核梅梳棉棋模横橘橙欠欧欲武歪毫池汪沃沉沟治沿泡波泥泪泰派浅测浓浮涂涨液淋淘淡混添渐渔港湖湾湿源滑滴漏潮灵灾灿炉炒炊炎烫煮燕爽版牡牵犀犬状犹狂狐狮独狼猴献玄率玉王珍甘田甲番盆盈益盖盼盾眉瞧砖磁磨祖神私称移稳稻立竹笛笼筋筑类粉粒粮紫纯纲纳纵纹纺织绕绘络统维编缘缩罗罚翁翅肝肠肺胃胜胡腾臂臭致舟良芽苗范茄苔茎荒荣荷莲萌萝营藏藤虫虾蚁蚊蚕蛙蜂蜜蝴蝶螃蟹补览触训讯设访诗谱贝贡财贤贯赞赤趋跃跨踩轮软载辅辈辉辨迁迈返追退透逐途遥配采野钻铃锁闪闭闯闲闷闸阵阶阻陆陈限隐隔集雷雾露靠顶顷领颈颗额飘驶驾鸣鹅鹰麦齐齿龙龟骂摸魔抹肥匪踏滩毯啦喇叭洒雅瓦窝靴圈劝旋晕君群舔喵翘焦嚼溜绣纠刘丘铜洪哄拢弓控充葱丛胸雄庸穷邓耕坑绳逢冯缝碰棚猛蒙英硬令俺蛮凡胆刊砍含善占端款奔喷恨敦滚昆昏魂唇润勤敏贫兵昂榜芒盲党挡囊郎扛杭赏嚷桑嗓央抢梁酿皇晃慌霜旺哦喔玻薄墨佛呃蛾割阁壳禾遮舌蛇舍泽侧册涩勒讷藕鸥兜搂篓喉轴肘昼抽凑搜邹椰憋撇灭爹跌叠碟贴捏裂猎烈卸歇岳穴虐略饵',
];
const lessFriendly = new Set('骂匪聘悔厌血冤冤鬼死病哭痛疼苦酒毒');
// Replace unsuitable or uncommon characters in single-character lessons.
const friendlyReplacements = new Map(Object.entries({
  操: ['草'], 鞥: ['灯'], 虐: ['雪'], 匪: [], 佛: ['飞', '坡'], 讷: ['奶'],
  掐: ['虾', '秋'], 砸: ['早'], 哀: ['爱'], 剖: ['头'], 撇: ['贴'], 崩: ['风'],
  烟: ['眼'], 窘: ['兄'], 冤: ['圆'], 枪: ['墙'], 哭: ['裤'],
  刀: ['高'], 灭: ['蝶'], 迂: ['鱼'], 略: ['缺'], 血: ['雪'], 死: [], 杀: [],
  鬼: [], 毒: [], 骂: [], 疼: [], 痛: [], 酒: [], 病: [],
}));
const excludedChars = new Set([...friendlyReplacements.keys(), '尸', '坟', '赌', '剑']);

const preferredToneSets = {
  z: '租昨左坐', ong: '通同桶痛', n: '妮泥你逆', ei: '杯北贝',
  ui: '威围尾喂', ou: '收手受', ve: '靴学雪', en: '身神婶',
  van: '圈全犬劝', o: '坡婆破', e: '歌格个', k: '科可客',
  v: '居橘举句', ian: '千前浅欠', ao: '包宝抱',
};
const commonRank = new Map();
commonToneChars.forEach((group, i) => { for (const c of group) if (!commonRank.has(c)) commonRank.set(c, i); });

export function buildCurriculum(library, isolatedSpeech) {
  const chars = new Set();
  for (const g of Object.values(library.guides)) chars.add(g.char);
  for (const s of library.syllables) for (const c of s.speak || '') chars.add(c);
  for (const w of library.words) for (const c of w.text) chars.add(c);

  const cache = new Map();
  function reading(ch) {
    if (!cache.has(ch)) {
      const py = pinyin(ch);
      const all = pinyin(ch, { multiple: true, type: 'array' });
      cache.set(ch, { ch, py, base: plainPinyin(py), tone: toneOf(py), ambiguous: all.length > 1, ...splitPinyin(py) });
    }
    return cache.get(ch);
  }
  const byPinyin = new Map();
  for (const ch of chars) {
    if (!/^\p{Script=Han}$/u.test(ch) || excludedChars.has(ch)) continue;
    const r = reading(ch);
    if (!r.tone) continue;
    const old = byPinyin.get(r.py);
    if (!old || (old.ambiguous && !r.ambiguous)) byPinyin.set(r.py, r);
  }

  // Keep supplemental characters limited to tone lessons.
  const toneByPinyin = new Map(byPinyin);
  const toneValue = (r) => {
    const rank = commonRank.get(r.ch);
    return (rank === undefined ? 0 : [4, 3, 2, 1][rank]) - (lessFriendly.has(r.ch) ? 2 : 0) - (r.ambiguous ? 0.3 : 0);
  };
  for (const ch of commonRank.keys()) {
    if (excludedChars.has(ch)) continue;
    const r = reading(ch);
    if (!r.tone) continue;
    const old = toneByPinyin.get(r.py);
    if (!old || toneValue(r) > toneValue(old)) toneByPinyin.set(r.py, r);
  }
  const toneBases = new Map();
  for (const r of toneByPinyin.values()) {
    if (!toneBases.has(r.base)) toneBases.set(r.base, [null, null, null, null]);
    toneBases.get(r.base)[r.tone - 1] = r;
  }

  const lessons = {};
  const discrimination = {};
  const all = [];
  const add = (item) => { all.push(item); return item.id; };

  function single(sound, r, id, lesson) {
    const item = {
      id, text: r.py, speak: r.ch, pinyin: r.py, sound, level: 'syllable',
      mark: r.py, color: '#f3e8cf', lesson,
    };
    if (lesson === 'tones') item.tone = r.tone;
    if (lesson === 'blend') {
      const p = splitPinyin(r.py);
      item.blend = {
        initial: p.initial,
        final: p.final === '-i' ? 'i' : display(p.final),
        initialAudio: p.initial ? library.guides[p.initial]?.audioId || null : null,
        finalAudio: p.final && p.final !== '-i' ? library.guides[p.final]?.audioId || null : null,
      };
      if (['j', 'q', 'x', 'y'].includes(p.initial) && p.final.startsWith('v')) {
        item.blend.note = `${p.initial} 和 ü 相拼，ü 上面的两点要省略。`;
      } else if (p.initial === 'y' || p.initial === 'w') {
        item.blend.note = `${p.initial} 开头的音节，注意拼写：${r.py}。`;
      } else if (p.initial && ['iu', 'ui', 'un'].includes(p.final)) {
        item.blend.note = `和声母相拼时，${{ iu: 'iou', ui: 'uei', un: 'uen' }[p.final]} 写成 ${p.final}。`;
      } else if (p.final === '-i') {
        item.blend.note = '这里的 i 是整体认读音节的一部分，不读作衣。';
      }
    }
    return add(item);
  }

  function candidates(sound) {
    const result = [];
    const seen = new Set();
    const push = (ch, py) => {
      if (!ch || !py || !/^\p{Script=Han}$/u.test(ch)) return;
      const spoken = isolatedSpeech(ch, py);
      if (!spoken || pinyin(spoken) !== py) return;
      const addCandidate = (r) => {
        if (!r.tone || seen.has(r.py) || excludedChars.has(r.ch)) return false;
        const p = splitPinyin(r.py);
        const matches = sound.kind === 'initial' ? p.initial === sound.id : p.final === sound.id;
        if (!matches) return false;
        seen.add(r.py);
        result.push(r);
        return true;
      };
      if (excludedChars.has(spoken) || excludedChars.has(ch)) {
        const replacements = friendlyReplacements.get(spoken) || friendlyReplacements.get(ch) || [];
        for (const replacement of replacements) {
          const r = reading(replacement);
          if (addCandidate(r)) break;
        }
        return;
      }
      addCandidate(reading(spoken));
    };
    const g = library.guides[sound.id];
    if (g) push(g.char, g.pinyin);
    for (const s of library.syllables.filter((x) => x.sound === sound.id)) {
      const ch = s.ttsText || s.speak;
      if (ch && [...ch].length === 1) {
        const py = toneOf(s.pinyin) ? s.pinyin : pinyin(ch);
        push(ch, py);
      }
    }
    for (const w of library.words.filter((x) => x.sound === sound.id)) {
      const cs = [...w.text];
      const ps = String(w.pinyin).split(/\s+/);
      const i = Number.isInteger(w.targetIndex) ? w.targetIndex : cs.indexOf(w.mark);
      push(cs[i], ps[i]);
    }
    return result;
  }

  const pools = new Map(library.sounds.map((s) => [s.id, candidates(s)]));

  for (const sound of library.sounds) {
    const id = sound.id;
    const pool = pools.get(id);
    const g = library.guides[id];
    const first = pool[0];
    if (!first) throw new Error(`没有可用于分步学习的音节：${id}`);
    const singleId = single(id, first, `lesson-${id}-single`, 'single');

    const bases = new Set(pool.map((r) => r.base));
    for (const [base, tones] of toneBases) {
      const r = tones.find(Boolean);
      if (!r) continue;
      const matches = sound.kind === 'initial' ? r.initial === sound.id : r.final === sound.id;
      if (matches) bases.add(base);
    }
    let best = null;
    for (const base of bases) {
      const tones = toneBases.get(base) || [null, null, null, null];
      const present = tones.filter(Boolean);
      const count = present.length;
      if (!count) continue;
      const values = present.map(toneValue);
      const quality = values.reduce((sum, v) => sum + v, 0) / count + Math.min(...values) * 0.6;
      if (!best || count > best.count || (count === best.count && quality > best.quality + 1e-8)) {
        best = { base, tones: [...tones], count, quality };
      }
    }
    if (preferredToneSets[id]) {
      const preferred = [null, null, null, null];
      for (const ch of preferredToneSets[id]) {
        const r = reading(ch);
        const matches = sound.kind === 'initial' ? r.initial === sound.id : r.final === sound.id;
        if (r.tone && matches) preferred[r.tone - 1] = r;
      }
      if (preferred.some(Boolean)) best = { tones: preferred };
    }
    const tones = best.tones.filter(Boolean).map((r) => single(id, r, `lesson-${id}-tone-${r.tone}`, 'tones'));

    const blends = [];
    const used = new Set();
    const ordered = [...pool].sort((a, b) => {
      if (sound.kind === 'initial') return 0;
      return Number(!a.initial) - Number(!b.initial);
    });
    for (const r of ordered) {
      if (blends.length >= 4) break;
      const key = sound.kind === 'initial' ? r.base : (r.initial || r.base);
      if (used.has(key)) continue;
      used.add(key);
      blends.push(single(id, r, `lesson-${id}-blend-${blends.length + 1}`, 'blend'));
    }

    const words = library.words.filter((w) => w.sound === id);
    const shortWords = words.filter((w) => [...w.text].length >= 2 && [...w.text].length <= 3);
    const source = shortWords.length >= 4 ? shortWords : words;
    const templates = [
      { prefix: '我会说', py: 'wǒ huì shuō' },
      { prefix: '我们来说', py: 'wǒ men lái shuō' },
      { prefix: '请跟我说', py: 'qǐng gēn wǒ shuō' },
      { prefix: '我喜欢说', py: 'wǒ xǐ huan shuō' },
    ];
    const sentences = [];
    const seenWords = new Set();
    for (const w of source) {
      if (sentences.length >= templates.length) break;
      if (seenWords.has(w.text)) continue;
      seenWords.add(w.text);
      const t = templates[sentences.length];
      const index = Number.isInteger(w.targetIndex) ? w.targetIndex : [...w.text].indexOf(w.mark);
      const item = {
        id: `lesson-${id}-sentence-${sentences.length + 1}`,
        text: t.prefix + w.text,
        pinyin: `${t.py} ${w.pinyin}`,
        sound: id,
        level: 'sentence',
        lesson: 'sentences',
        mark: w.mark,
        targetIndex: [...t.prefix].length + Math.max(0, index),
        color: w.color || '#f3e8cf',
      };
      if (w.emoji) item.emoji = w.emoji;
      sentences.push(add(item));
    }
    lessons[id] = {
      single: [singleId], tones, blend: blends, sentences,
      missingTones: [1, 2, 3, 4].filter((t) => !best.tones[t - 1]),
      guide: g?.audioId || null,
    };
  }

  for (const sound of library.sounds) {
    const id = sound.id;
    const otherId = partners[id];
    const other = library.sounds.find((s) => s.id === otherId);
    if (!other) continue;
    const a = pools.get(id);
    const b = pools.get(otherId);
    const pairs = [];
    const usedA = new Set();
    const usedB = new Set();
    for (let k = 0; k < 3; k++) {
      let best = null;
      for (let i = 0; i < a.length; i++) {
        if (usedA.has(a[i].py)) continue;
        for (let j = 0; j < b.length; j++) {
          if (usedB.has(b[j].py) || a[i].base === b[j].base) continue;
          const x = a[i], y = b[j];
          let score = 0;
          if (sound.kind === 'initial') {
            if (x.final === y.final) score += 10;
          } else if (x.initial === y.initial) score += 10;
          if (x.tone === y.tone) score += 5;
          if (!x.ambiguous) score += 1;
          if (!y.ambiguous) score += 1;
          score -= (i + j) * 0.01;
          if (!best || score > best.score) best = { x, y, score };
        }
      }
      if (!best) break;
      usedA.add(best.x.py);
      usedB.add(best.y.py);
      pairs.push(best);
    }
    const questions = [];
    pairs.forEach((pair, k) => {
      const aid = single(id, pair.x, `lesson-${id}-listen-a${k + 1}`, 'listen');
      const bid = single(otherId, pair.y, `lesson-${id}-listen-b${k + 1}`, 'listen');
      questions.push({ answer: id, item: aid }, { answer: otherId, item: bid });
    });
    discrimination[id] = { sounds: [id, otherId], questions };
  }
  return { lessons, discrimination, items: all };
}
