import fs from 'node:fs';

const extraPath = new URL('./content/extra.json', import.meta.url);
const extra = fs.existsSync(extraPath) ? JSON.parse(fs.readFileSync(extraPath, 'utf8')) : { words: [], syllables: [] };
export const extraWords = extra.words || [];

const initialSyllables = {
  b: [['ba', '八'], ['bo', '波'], ['bi', '笔'], ['bu', '不'], ['bai', '白'], ['bei', '杯'], ['bao', '包'], ['ban', '班']],
  p: [['pa', '趴'], ['po', '坡'], ['pi', '皮'], ['pu', '扑'], ['pai', '拍'], ['pei', '陪'], ['pao', '跑'], ['pan', '盘']],
  m: [['ma', '妈'], ['mo', '摸'], ['mi', '米'], ['mu', '木'], ['mai', '买'], ['mei', '妹'], ['mao', '猫'], ['man', '慢']],
  f: [['fa', '发'], ['fo', '佛'], ['fu', '夫'], ['fei', '飞'], ['fou', '否'], ['fan', '饭'], ['fen', '分'], ['fang', '方']],
  d: [['da', '大'], ['de', '的'], ['di', '弟'], ['du', '读'], ['dai', '袋'], ['dao', '刀'], ['dou', '豆'], ['dan', '蛋']],
  t: [['ta', '他'], ['te', '特'], ['ti', '踢'], ['tu', '土'], ['tai', '台'], ['tao', '桃'], ['tou', '头'], ['tan', '谈']],
  n: [['na', '拿'], ['ne', '呢'], ['ni', '你'], ['nu', '努'], ['nv', '女'], ['nai', '奶'], ['nao', '脑'], ['nan', '南']],
  l: [['la', '拉'], ['le', '了'], ['li', '里'], ['lu', '路'], ['lv', '绿'], ['lai', '来'], ['lao', '老'], ['lan', '蓝']],
  g: [['ga', '嘎'], ['ge', '哥'], ['gu', '鼓'], ['gai', '该'], ['gao', '高'], ['gou', '狗'], ['gan', '干'], ['gang', '缸']],
  k: [['ka', '卡'], ['ke', '科'], ['ku', '哭'], ['kai', '开'], ['kao', '考'], ['kou', '口'], ['kan', '看'], ['kang', '康']],
  h: [['ha', '哈'], ['he', '喝'], ['hu', '湖'], ['hai', '海'], ['hao', '好'], ['hou', '猴'], ['han', '汗'], ['hang', '航']],
  j: [['ji', '鸡'], ['jia', '家'], ['jie', '姐'], ['jiao', '脚'], ['jiu', '九'], ['jian', '尖'], ['jin', '金'], ['jiang', '江']],
  q: [['qi', '七'], ['qia', '掐'], ['qie', '切'], ['qiao', '桥'], ['qiu', '球'], ['qian', '千'], ['qin', '亲'], ['qiang', '枪']],
  x: [['xi', '西'], ['xia', '虾'], ['xie', '鞋'], ['xiao', '小'], ['xiu', '休'], ['xian', '先'], ['xin', '心'], ['xiang', '香']],
  zh: [['zha', '扎'], ['zhe', '这'], ['zhi', '只'], ['zhu', '猪'], ['zhai', '摘'], ['zhao', '找'], ['zhou', '舟'], ['zhan', '站']],
  ch: [['cha', '茶'], ['che', '车'], ['chi', '吃'], ['chu', '出'], ['chai', '拆'], ['chao', '超'], ['chou', '抽'], ['chan', '产']],
  sh: [['sha', '沙'], ['she', '蛇'], ['shi', '十'], ['shu', '书'], ['shai', '晒'], ['shao', '少'], ['shou', '手'], ['shan', '山']],
  r: [['re', '热'], ['ri', '日'], ['ru', '入'], ['rao', '绕'], ['rou', '肉'], ['ran', '然'], ['ren', '人'], ['rang', '让']],
  z: [['za', '砸'], ['ze', '则'], ['zi', '字'], ['zu', '足'], ['zai', '在'], ['zao', '早'], ['zou', '走'], ['zan', '赞']],
  c: [['ca', '擦'], ['ce', '册'], ['ci', '次'], ['cu', '粗'], ['cai', '菜'], ['cao', '草'], ['cou', '凑'], ['can', '参']],
  s: [['sa', '撒'], ['se', '色'], ['si', '四'], ['su', '苏'], ['sai', '赛'], ['sao', '扫'], ['sou', '搜'], ['san', '三']],
  y: [['yi', '衣'], ['ya', '鸭'], ['ye', '叶'], ['yao', '腰'], ['you', '优'], ['yan', '烟'], ['yin', '音'], ['yang', '羊'], ['ying', '英'], ['yong', '拥'], ['yu', '鱼'], ['yue', '月'], ['yuan', '圆'], ['yun', '云']],
  w: [['wu', '屋'], ['wa', '蛙'], ['wo', '窝'], ['wai', '歪'], ['wei', '喂'], ['wan', '弯'], ['wen', '温'], ['wang', '汪'], ['weng', '翁']],
};

const finalSyllables = {
  a: [['a', '啊'], ['ba', '八'], ['ma', '妈'], ['fa', '发'], ['da', '大'], ['ta', '他'], ['na', '拿'], ['la', '拉']],
  o: [['o', '喔'], ['bo', '波'], ['po', '坡'], ['mo', '摸'], ['fo', '佛'], ['yo', '哟']],
  e: [['e', '鹅'], ['ge', '哥'], ['ke', '科'], ['he', '喝'], ['zhe', '这'], ['che', '车'], ['she', '蛇'], ['re', '热']],
  i: [['yi', '衣'], ['bi', '笔'], ['pi', '皮'], ['mi', '米'], ['di', '弟'], ['ti', '踢'], ['ni', '你'], ['li', '里']],
  u: [['wu', '屋'], ['bu', '不'], ['pu', '扑'], ['mu', '木'], ['fu', '夫'], ['du', '读'], ['tu', '土'], ['gu', '鼓']],
  v: [['yu', '鱼'], ['nv', '女'], ['lv', '绿'], ['ju', '菊'], ['qu', '区'], ['xu', '需']],
  ai: [['ai', '爱'], ['bai', '白'], ['pai', '拍'], ['mai', '买'], ['dai', '袋'], ['tai', '台'], ['nai', '奶'], ['lai', '来']],
  ei: [['ei', '诶'], ['bei', '杯'], ['pei', '陪'], ['mei', '妹'], ['fei', '飞'], ['dei', '得'], ['lei', '雷'], ['gei', '给']],
  ui: [['wei', '喂'], ['dui', '对'], ['tui', '推'], ['gui', '龟'], ['kui', '亏'], ['hui', '回'], ['shui', '水'], ['rui', '瑞']],
  ao: [['ao', '袄'], ['bao', '包'], ['mao', '猫'], ['dao', '刀'], ['tao', '桃'], ['nao', '脑'], ['lao', '老'], ['gao', '高']],
  ou: [['ou', '鸥'], ['pou', '剖'], ['mou', '某'], ['fou', '否'], ['dou', '豆'], ['tou', '头'], ['lou', '楼'], ['gou', '狗']],
  iu: [['you', '优'], ['niu', '牛'], ['liu', '六'], ['jiu', '九'], ['qiu', '球'], ['xiu', '休'], ['diu', '丢'], ['miu', '谬']],
  ie: [['ye', '爷'], ['bie', '别'], ['pie', '撇'], ['mie', '灭'], ['die', '爹'], ['tie', '贴'], ['nie', '捏'], ['lie', '列']],
  ve: [['yue', '月'], ['nve', '虐'], ['lve', '略'], ['jue', '觉'], ['que', '缺'], ['xue', '雪']],
  er: [['er', '耳'], ['er2', '儿'], ['er3', '而'], ['er4', '二']],
  an: [['an', '安'], ['ban', '班'], ['pan', '盘'], ['man', '慢'], ['fan', '饭'], ['dan', '蛋'], ['nan', '南'], ['lan', '蓝']],
  en: [['en', '恩'], ['ben', '奔'], ['pen', '喷'], ['men', '门'], ['fen', '分'], ['nen', '嫩'], ['gen', '根'], ['ken', '肯']],
  in: [['yin', '音'], ['bin', '宾'], ['pin', '拼'], ['min', '民'], ['nin', '您'], ['lin', '林'], ['jin', '金'], ['qin', '亲']],
  un: [['wen', '温'], ['dun', '吨'], ['tun', '吞'], ['lun', '轮'], ['gun', '滚'], ['kun', '昆'], ['hun', '昏'], ['zhun', '准']],
  vn: [['yun', '云'], ['jun', '军'], ['qun', '群'], ['xun', '寻']],
  ang: [['ang', '昂'], ['bang', '帮'], ['pang', '旁'], ['mang', '忙'], ['fang', '方'], ['dang', '当'], ['tang', '汤'], ['nang', '囊']],
  eng: [['eng', '鞥'], ['beng', '崩'], ['peng', '朋'], ['meng', '梦'], ['feng', '风'], ['deng', '灯'], ['teng', '疼'], ['neng', '能']],
  ing: [['ying', '英'], ['bing', '冰'], ['ping', '平'], ['ming', '明'], ['ding', '丁'], ['ting', '听'], ['ning', '宁'], ['ling', '零']],
  ong: [['dong', '东'], ['tong', '通'], ['nong', '农'], ['long', '龙'], ['gong', '工'], ['kong', '空'], ['hong', '红'], ['zhong', '中']],
  ia: [['ya', '鸭'], ['jia', '家'], ['qia', '掐'], ['xia', '虾'], ['lia', '俩']],
  iao: [['yao', '腰'], ['biao', '标'], ['piao', '飘'], ['miao', '苗'], ['diao', '雕'], ['tiao', '挑'], ['jiao', '脚'], ['xiao', '小']],
  ian: [['yan', '烟'], ['bian', '边'], ['pian', '片'], ['mian', '面'], ['dian', '点'], ['tian', '天'], ['jian', '尖'], ['xian', '先']],
  iang: [['yang', '羊'], ['niang', '娘'], ['liang', '亮'], ['jiang', '江'], ['qiang', '枪'], ['xiang', '香']],
  iong: [['yong', '拥'], ['jiong', '窘'], ['qiong', '穷'], ['xiong', '熊']],
  ua: [['wa', '蛙'], ['gua', '瓜'], ['kua', '夸'], ['hua', '花'], ['zhua', '抓'], ['shua', '刷']],
  uo: [['wo', '窝'], ['duo', '多'], ['tuo', '拖'], ['luo', '落'], ['guo', '锅'], ['kuo', '阔'], ['huo', '火'], ['zhuo', '桌']],
  uai: [['wai', '歪'], ['guai', '乖'], ['kuai', '快'], ['huai', '怀'], ['zhuai', '拽'], ['chuai', '揣'], ['shuai', '帅']],
  uan: [['wan', '弯'], ['duan', '端'], ['tuan', '团'], ['luan', '乱'], ['guan', '关'], ['kuan', '宽'], ['huan', '欢'], ['chuan', '船']],
  uang: [['wang', '汪'], ['guang', '光'], ['kuang', '筐'], ['huang', '黄'], ['zhuang', '庄'], ['chuang', '窗'], ['shuang', '双']],
  ueng: [['weng', '翁']],
  van: [['yuan', '圆'], ['juan', '捐'], ['quan', '圈'], ['xuan', '宣']],
};

function displaySyllable(raw) {
  return raw.replace(/v/g, 'ü').replace(/\d+$/, '');
}

function toItems(table, sound) {
  return (table[sound] || []).map(([raw, speak]) => {
    const shown = displaySyllable(raw);
    return {
      id: `syl-${sound}-${raw}`,
      text: shown,
      speak,
      pinyin: shown,
      sound,
      level: 'syllable',
      color: '#f3e8cf',
      mark: shown,
    };
  });
}

const syllableCache = new Map(
  [...Object.keys(initialSyllables), ...Object.keys(finalSyllables)].map((sound) => [
    sound,
    [
      ...toItems(initialSyllables[sound] ? initialSyllables : finalSyllables, sound),
      ...(extra.syllables || []).filter((item) => item.sound === sound),
    ],
  ]),
);

export function syllablesFor(soundId) {
  return [...(syllableCache.get(soundId) || [])];
}

export function allSyllables() {
  return [...syllableCache.keys()].flatMap((sound) => syllablesFor(sound));
}
