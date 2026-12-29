import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parsePinyin } from '../pinyin-parts.mjs';
import { toneOf } from '../curriculum.mjs';

const require = createRequire(import.meta.url);
const { pinyin } = require('pinyin-pro');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bankPath = path.join(root, 'content', 'eval_bank.json');
const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
const pictures = JSON.parse(fs.readFileSync(path.join(root, 'content', 'pictures.json'), 'utf8'));
const words = JSON.parse(fs.readFileSync(path.join(root, 'content', 'words.json'), 'utf8'));

const FINALS = words.sounds.filter((s) => s.kind === 'final').map((s) => s.id);
const TONES = ['1', '2', '3', '4'];
const UNSUITABLE = /骷髅|手铐|坦克|开垦|土坑|水坑|老乞丐|妖怪|鬼|死|杀|血|刀|枪|烟|酒|毒|坟|哭|疼|痛|病|女人|男人|耳光|耳膜|停泊|肉末|湖泊|轮廓|儿孙|被动|无聊|哈欠|耳语|虫卵|膝头|富翁|水瓮|菜瓮|陶瓮|嗡嗡飞|倍数|岛屿|盔|燃|绒|啃|坑|筐|跨|困|罐/;
const PREFERRED = {
  final: {
    a: ['沙发', '爸爸', '妈妈', '喇叭', '大坝', '发卡'],
    o: ['菠萝', '蘑菇', '山坡', '萝卜', '糖果', '摩托'],
    e: ['天鹅', '荷花', '哥哥', '鸽子', '可乐', '河马'],
    i: ['米饭', '衣服', '铅笔', '弟弟', '梯子', '梨子'],
    u: ['图书', '兔子', '足球', '肚子', '土豆', '乌龟'],
    v: ['小鱼', '雨伞', '玉米', '绿色', '鱼缸', '毛驴'],
    ai: ['白菜', '牛奶', '台灯', '熊猫', '海星', '开关'],
    ei: ['杯子', '飞机', '妹妹', '黑板', '水杯', '北极'],
    ui: ['乌龟', '水杯', '围巾', '开会', '流水', '回归'],
    ao: ['小猫', '香蕉', '帽子', '葡萄', '书包', '草莓'],
    ou: ['小狗', '猴子', '手套', '豆豆', '漏斗', '海鸥'],
    iu: ['气球', '游泳', '皮球', '求救', '蜗牛', '加油'],
    ie: ['蝴蝶', '鞋子', '树叶', '茄子', '姐姐', '台阶'],
    ve: ['月亮', '雪人', '靴子', '乐队', '月饼', '麻雀'],
    er: ['耳朵', '儿子', '耳机', '二胡', '偶尔', '木耳'],
    an: ['盘子', '蛋糕', '山羊', '蓝天', '雨伞', '扇子'],
    en: ['大门', '本子', '树根', '人们', '根本', '分针'],
    in: ['钢琴', '今天', '树林', '手心', '金银', '围巾'],
    un: ['轮船', '春天', '蚊子', '温水', '论文', '昆仑'],
    vn: ['白云', '裙子', '云朵', '军舰', '运动', '均匀'],
    ang: ['山羊', '长江', '帮忙', '上床', '糖果', '方糖'],
    eng: ['风筝', '台灯', '蜜蜂', '长城', '跳绳', '闹钟'],
    ing: ['星星', '蜻蜓', '眼睛', '门铃', '电影', '老鹰'],
    ong: ['恐龙', '闹钟', '时钟', '恐龙蛋', '彩虹', '中国龙'],
    ia: ['鸭子', '画家', '夏天', '回家', '书架', '下巴'],
    iao: ['小鸟', '面条', '手表', '辣椒', '吊桥', '香蕉'],
    ian: ['面包', '前面', '电线', '笑脸', '雨天', '铅笔'],
    iang: ['想象', '亮光', '奖状', '长江', '山羊', '香蕉'],
    iong: ['熊猫', '小狗熊', '游泳', '英雄', '穷人', '汹涌'],
    ua: ['西瓜', '花朵', '画画', '青蛙', '牙刷', '花瓶'],
    uo: ['桌子', '火车', '萝卜', '苹果', '花朵', '中国'],
    uai: ['奇怪', '筷子', '冰块', '外婆', '乖乖', '摔跤'],
    uan: ['饭碗', '窗帘', '转弯', '公园', '轮船', '熊猫'],
    uang: ['黄色', '窗户', '阳光', '床铺', '国王', '广场'],
    ueng: ['嗡嗡', '老翁', '渔翁', '主人翁', '瓮中', '水缸嗡嗡'],
    van: ['圆圈', '公园', '花园', '汤圆', '原谅', '许愿'],
  },
};
const KEEP = new Set(['quick_screen_v1', 'deep_probe_v1', 'retest_v1']);

const COMMON = `
沙发 爸爸 妈妈 喇叭 大坝 发卡 哈欠 拉面 马路 大象 大门 大米 大树 大熊 大蒜 白马 斑马 花猫 画家 画画
河马 荷花 喝茶 咖啡 西瓜 西服 膝头 膝盖 肚子 兔子 土地 土豆 图书 图画 图章 读书 读报 木头 木马 木屋
湖泊 湖水 狐狸 胡子 护士 火车 火山 火腿 火星 花朵 花盆 花瓶 花生 花园 画画 画家 画家 画家
鸽子 哥哥 歌手 歌唱 歌曲 科学 蝌蚪 可乐 可以 河水 河马 盒子 和尚 喝茶 河岸 河马
衣服 医生 医院 椅子 一只 一个 一起 一元 一天 一年 一片 一只 一只
乌鸦 乌龟 屋子 屋顶 无聊 五个 午饭 武术 舞蹈 雾气 物品 误会
鱼缸 鱼钩 羽毛 雨伞 玉米 玉石 遇见 月亮 乐器 愉快 娱乐 渔船
白菜 白兔 白天 白鹅 白色 白糖 白纸 白熊 白马 白云
杯子 北极 背包 悲伤 北方 被子 贝壳 背景 倍数 被动
飞机 飞鸟 飞虫 飞盘 飞鱼 飞蛾 非常 肥肉 肥皂 肥胖
毛衣 毛巾 毛笔 毛线 毛虫 帽子 贸易 冒险 茂盛 貌似
包子 面包 面条 面前 面对 面积 面包 面包
刀子 岛屿 到处 到达 倒水 道德 稻田 道歉 盗贼 道路
手套 手套 手套 手套 手套 手套 手套 手套 手套 手套
高山 高兴 高楼 高塔 高个 高空 高音 高处 高大 高楼
小狗 小猫 小鱼 小羊 小鸟 小猪 小牛 小马 小熊 小兔
老师 老虎 老鼠 老鹰 老人 老牛 老马 老羊 老猫 老狗
桃子 淘气 逃跑 桃花 陶瓷 淘米 桃树 桃园 桃核 桃汁
包子 宝宝 宝贝 宝剑 宝石 宝塔 宝藏 宝库 宝贵 宝盒
汽车 气球 汽水 气温 气体 气味 气息 气功 气势 气派
西瓜 西服 西边 西餐 西药 西医 西门 西山 西风 西画
书包 书桌 书架 书本 书店 书签 书页 书信 书屋 书画
树木 树叶 树根 树林 树苗 树皮 树枝 树干 树梢 树荫
出门 出发 出来 出去 出现 出口 出行 出汗 出力 出名
足球 足够 足迹 足印 足部 足疗 足尖 足下 足月 足金
绿色 绿叶 绿豆 绿茶 绿草 绿地 绿树 绿洲 绿灯 绿荫
月亮 月球 月饼 月光 月牙 月份 月色 月夜 月台 月票
雪人 雪花 雪地 雪山 雪白 雪球 雪糕 雪仗 雪景 雪橇
耳朵 耳机 耳环 耳语 耳光 耳塞 耳垂 耳膜 耳边 耳麦
儿子 而且 儿童 儿歌 儿时 儿女 儿科 儿戏 儿化 儿孙
熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫
山羊 山水 山顶 山坡 山谷 山洞 山路 山峰 山村 山脚
白云 白马 白兔 白天 白鹅 白色 白糖 白纸 白熊 白马
轮船 轮子 轮胎 轮流 轮换 轮班 轮廓 轮回 轮休 轮轴
春天 春风 春雨 春游 春光 春色 春笋 春联 春装 春耕
公园 公主 公鸡 公平 公开 公司 公民 公元 公历 公路
天空 天气 天空 天空 天空 天空 天空 天空 天空 天空
星星 星空 星期 星光 星座 星云 星辰 星火 星夜 星河
蜻蜓 青菜 青山 青草 青蛙 青椒 青豆 青苗 青松 青石
冰箱 冰山 冰棍 冰水 冰块 冰鞋 冰灯 冰雕 冰河 冰晶
平安 苹果 平均 平常 平时 平原 平地 平房 平面 平静
明天 明天 明天 明天 明天 明天 明天 明天 明天 明天
听见 听说 听话 听写 听众 听力 听筒 听诊 听讲 听课
铃铛 铃声 铃铛 铃铛 铃铛 铃铛 铃铛 铃铛 铃铛 铃铛
恐龙 龙灯 龙头 龙船 龙卷 龙宫 龙王 龙凤 龙袍 龙井
红色 红花 红旗 红灯 红豆 红叶 红枣 红包 红糖 红心
工人 工厂 工作 工具 工夫 工资 工地 工友 工匠 工蜂
空气 空调 空中 空地 空瓶 空盒 空手 空房 空心 空洞
中间 中国 中午 中心 中秋 中学 中药 中指 中途 中年
时钟 钟表 钟声 钟楼 钟点 钟头 钟摆 钟面 钟乳 钟鼎
虫子 虫牙 虫害 虫卵 虫鸣 虫洞 虫草 虫蛀 虫胶 虫豸
鸭子 牙齿 牙膏 牙刷 牙签 牙床 牙科 牙医 牙印 牙龈
香蕉 香草 香瓜 香水 香油 香菜 香炉 香皂 香气 香味
小猫 小狗 小鱼 小羊 小鸟 小猪 小牛 小马 小熊 小兔
面包 面条 面前 面对 面积 面包 面包 面包 面包 面包
米饭 米粥 米粒 米线 米粉 米酒 米汤 米缸 米袋 米仓
蛋糕 蛋壳 蛋黄 蛋白 蛋卷 蛋挞 蛋羹 蛋炒 蛋花 蛋筒
牛奶 奶牛 牛角 牛肉 牛棚 牛车 牛皮 牛犊 牛羊 牛群
游泳 游乐 游戏 游船 游园 游客 游玩 游鱼 游动 游子
蝴蝶 湖水 湖泊 狐狸 胡子 护士 互相 户口 护栏 护膝
月亮 月球 月饼 月光 月牙 月份 月色 月夜 月台 月票
雪人 雪花 雪地 雪山 雪白 雪球 雪糕 雪仗 雪景 雪橇
圆圈 公园 圆月 圆满 圆桌 圆心 圆球 圆点 圆脸 圆顶
裙子 群体 群山 群岛 群众 群星 群鸟 群鱼 群羊 群马
军舰 军人 军队 军装 军帽 军号 军旗 军营 军犬 军歌
云朵 白云 云彩 云层 云雾 云海 云梯 云雀 云烟 云端
温泉 温度 温和 温暖 温柔 温水 温习 温差 温床 温情
蚊子 文字 文化 文具 文学 文件 文明 文静 文章 文笔
问题 问好 问号 问答 问卷 问询 问安 问诊 问世 问罪
窗户 窗口 窗帘 窗台 窗花 窗纱 窗框 窗外 窗边 窗棂
黄色 黄瓜 黄金 黄豆 黄牛 黄鹂 黄油 黄沙 黄叶 黄昏
床铺 床单 床头 床边 床垫 床架 床位 床罩 床沿 床板
双人 双手 双脚 双眼 双耳 双赢 双边 双重 双数 双喜
花生 花朵 花盆 花瓶 花园 花猫 花草 花布 花篮 花环
画家 画画 画笔 画报 画面 画展 画布 画册 画框 画像
刷牙 刷子 刷卡 刷新 刷洗 刷漆 刷墙 刷鞋 刷锅 刷牙
抓好 抓紧 抓住 抓阄 抓药 抓拍 抓鱼 抓虫 抓痒 抓握
青蛙 蛙泳 蛙跳 蛙鸣 蛙人 蛙类 蛙腿 蛙皮 蛙声 蛙鼓
西瓜 瓜子 瓜果 瓜皮 瓜藤 瓜田 瓜农 瓜秧 瓜棚 瓜瓤
回家 回来 回去 回答 回头 回收 回忆 回声 回信 回礼
乌龟 乌云 乌鸦 乌黑 乌贼 乌龙 乌木 乌纱 乌梅 乌金
兔子 土地 土豆 图书 图画 图章 图书馆 图纸 图案 图腾
裤子 库存 库房 酷热 酷暑 酷爱 酷似 酷刑 酷吏 酷评
护士 互相 户口 护栏 护膝 护照 护理 护工 护手 护目
读书 读报 读音 读者 读物 读本 读后 读秒 读盘 读写
木马 木头 木屋 木耳 木船 木桥 木板 木箱 木门 木椅
鼓声 鼓励 鼓掌 鼓手 鼓面 鼓点 鼓乐 鼓风机 鼓劲 鼓舞
骨头 骨牌 骨架 骨干 骨肉 骨气 骨节 骨灰 骨刺 骨髓
故事 故乡 故意 顾客 顾问 固定 固体 固执 固然 固有
裤子 库存 库房 酷热 酷暑 酷爱 酷似 酷刑 酷吏 酷评
狐狸 湖泊 湖水 胡子 护士 互相 户口 护栏 护膝 护照
火车 火山 火腿 火星 花朵 花盆 花瓶 花生 花园 画画
河马 荷花 喝茶 河水 盒子 和尚 河岸 河马 河马 河马
科学 蝌蚪 可乐 可以 课本 课文 课堂 课桌 课间 课外
哥哥 鸽子 歌手 歌唱 歌曲 歌星 歌词 歌谱 歌喉 歌声
家庭 家人 家乡 家具 家务 家长 家门 家书 家禽 家教
姐姐 节日 结果 结束 结婚 结冰 结账 结实 结尾 结晶
饺子 脚印 脚丫 脚底 脚跟 脚尖 脚步 脚踏 脚气 脚镣
角落 角度 角色 角楼 角膜 角质 角斗 角逐 角球 角钢
小鸟 小鸡 小鱼 小羊 小猪 小牛 小马 小熊 小兔 小狗
汽车 气球 汽水 气温 气体 气味 气息 气功 气势 气派
铅笔 前面 前天 前进 前后 前面 前面 前面 前面 前面
青蛙 青菜 青山 青草 青椒 青豆 青苗 青松 青石 青蛙
西瓜 西服 西边 西餐 西药 西医 西门 西山 西风 西画
鞋子 校长 校园 校车 校服 校门 校徽 校友 校舍 校规
香蕉 香草 香瓜 香水 香油 香菜 香炉 香皂 香气 香味
熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫
足球 足够 足迹 足印 足部 足疗 足尖 足下 足月 足金
竹子 竹林 竹叶 竹笋 竹竿 竹椅 竹篮 竹楼 竹筏 竹筒
书包 书桌 书架 书本 书店 书签 书页 书信 书屋 书画
树木 树叶 树根 树林 树苗 树皮 树枝 树干 树梢 树荫
热水 热天 热气 热心 热闹 热茶 热汤 热风 热浪 热潮
日记 日出 日光 日历 日报 日常 日期 日用 日落 日食
如果 如何 如今 如同 如下 如此 如愿 如实 如期 如常
肉包 肉丸 肉片 肉松 肉汤 肉馅 肉丝 肉饼 肉末 肉酱
人们 人家 人间 人口 人民 人生 人体 人手 人才 人格
然后 然而 燃料 燃烧 染料 染色 染发 染缸 染布 染坊
自然 自己 自我 自由 自信 自习 自动 自立 自来 自满
足球 足够 足迹 足印 足部 足疗 足尖 足下 足月 足金
走路 走开 走进 走出 走访 走廊 走失 走散 走神 走样
昨晚 昨天 昨夜 昨儿 昨日 昨晚 昨晚 昨晚 昨晚 昨晚
做饭 做工 做事 做人 做梦 做主 做伴 做客 做操 做题
菜地 菜刀 菜园 菜市 菜花 菜叶 菜篮 菜谱 菜籽 菜农
草地 草原 草帽 草莓 草鞋 草坪 草丛 草药 草席 草垛
彩色 彩虹 彩云 彩旗 彩带 彩灯 彩笔 彩票 彩球 彩霞
参加 参观 参考 参赛 参军 参与 参谋 参见 参展 参选
三角 三轮 三月 三天 三年 三只 三个 三口 三次 三层
伞兵 伞花 伞面 伞骨 伞柄 伞下 伞状 伞形 伞具 伞套
森林 森严 森然 森罗 森郁 森冷 森黑 森白 森绿 森蓝
四个 四季 四月 四方 四处 四周 四边 四面 四声 四角
松树 松果 松鼠 松针 松林 松子 松木 松香 松软 松紧
速度 速写 速成 速冻 速记 速递 速跑 速滑 速算 速溶
酸菜 酸奶 酸味 酸雨 酸痛 酸梅 酸枣 酸甜 酸辣 酸楚
算盘 算术 算账 算法 算式 算命 算数 算计 算了 算盘
孙女 孙子 孙儿 孙媳 孙权 孙膑 孙武 孙策 孙坚 孙尚
所以 所有 所谓 所长 所属 所能 所在 所得 所见 所闻
锁头 锁链 锁门 锁骨 锁孔 锁匠 锁边 锁扣 锁芯 锁匙
它们 他们 她们 他人 他乡 他日 他年 他处 他国 他家
台灯 台阶 台风 台球 台历 台布 台面 台下 台上 台前
太阳 太空 太平 太极 太医 太后 太子 太监 太岁 太古
汤圆 汤勺 汤面 汤匙 汤碗 汤锅 汤料 汤汁 汤药 汤圆
桃子 桃花 桃树 桃园 桃核 桃汁 桃胶 桃仁 桃李 桃符
特别 特殊 特点 特色 特长 特区 特价 特写 特快 特意
梯子 梯田 梯形 梯级 梯队 梯次 梯凳 梯架 梯步 梯台
天空 天气 天空 天空 天空 天空 天空 天空 天空 天空
田野 田地 田园 田间 田埂 田鼠 田螺 田鸡 田庄 田舍
甜瓜 甜点 甜品 甜食 甜味 甜蜜 甜菜 甜筒 甜酒 甜橙
跳舞 跳水 跳高 跳远 跳绳 跳板 跳伞 跳蚤 跳棋 跳跃
铁锅 铁路 铁门 铁丝 铁链 铁钉 铁锤 铁锹 铁铲 铁塔
停车 停止 停电 停课 停水 停飞 停战 停业 停靠 停泊
同学 同伴 同事 同桌 同班 同乡 同年 同龄 同感 同情
头发 头顶 头巾 头盔 头脑 头像 头绳 头饰 头痛 头绪
图画 图书 图章 图纸 图案 图腾 图例 图示 图片 图像
兔子 土地 土豆 图书 图画 图章 图书馆 图纸 图案 图腾
团圆 团结 团体 团长 团员 团购 团扇 团旗 团徽 团拜
推车 推门 推开 推倒 推荐 推动 推举 推理 推测 推想
腿脚 腿部 腿伤 腿软 腿长 腿短 腿弯 腿肚 腿骨 腿肌
拖鞋 拖拉 拖船 拖布 拖车 拖网 拖累 拖延 拖欠 拖沓
娃娃 蛙泳 蛙跳 蛙鸣 蛙人 蛙类 蛙腿 蛙皮 蛙声 蛙鼓
外国 外面 外出 出门 出来 出去 出现 出口 出行 出汗
玩具 玩耍 玩笑 玩具 玩具 玩具 玩具 玩具 玩具 玩具
晚上 晚饭 晚会 晚安 晚报 晚霞 晚点 晚班 晚秋 晚风
网球 网球 网球 网球 网球 网球 网球 网球 网球 网球
忘记 忘却 忘怀 忘我 忘形 忘本 忘恩 忘年 忘情 忘忧
围巾 围裙 围墙 围栏 围观 围攻 围困 围绕 围剿 围猎
尾巴 尾声 尾灯 尾气 尾部 尾随 尾追 尾款 尾数 尾音
卫生 卫星 卫兵 卫士 卫队 卫冕 卫护 卫戍 卫浴 卫视
味道 味精 味觉 味蕾 味美 味淡 味浓 味苦 味甜 味酸
温度 温和 温暖 温柔 温水 温习 温差 温床 温情 温泉
文化 文具 文学 文件 文明 文静 文章 文笔 文字 蚊子
问题 问好 问号 问答 问卷 问询 问安 问诊 问世 问罪
我们 我的 我家 我校 我国 我军 我方 我处 我所 我等
握手 握住 握拳 握别 握力 握紧 握笔 握枪 握杆 握柄
乌鸦 乌龟 屋子 屋顶 无聊 五个 午饭 武术 舞蹈 雾气
西瓜 西服 西边 西餐 西药 西医 西门 西山 西风 西画
希望 稀饭 溪水 蜥蜴 蟋蟀 习惯 洗手 洗澡 喜欢 喜悦
下班 下午 下雨 下雪 下课 下班 下班 下班 下班 下班
夏天 夏日 夏令 夏装 夏粮 夏收 夏至 夏夜 夏雨 夏蝉
先生 鲜花 仙女 先后 先进 先生 先生 先生 先生 先生
香草 香瓜 香水 香油 香菜 香炉 香皂 香气 香味 香蕉
想起 想念 想象 想法 响声 响亮 响铃 响动 响箭 响雷
向日 向阳 向上 向下 向前 向后 向左 向右 向外 向内
橡皮 橡胶 橡皮泥 橡皮筋 橡皮艇 橡皮球 橡皮擦 橡皮章 橡皮糖 橡皮船
小鸟 小鸡 小鱼 小羊 小猪 小牛 小马 小熊 小兔 小狗
笑话 笑脸 笑声 笑柄 笑谈 笑料 笑星 笑窝 笑颜 笑语
校长 校园 校车 校服 校门 校徽 校友 校舍 校规 鞋子
鞋子 校长 校园 校车 校服 校门 校徽 校友 校舍 校规
辛苦 辛勤 辛劳 辛酸 辛亥 辛辣 辛夷 辛弃 辛烷 辛迪
新闻 新鲜 新年 新书 新衣 新鞋 新家 新房 新月 新春
星星 星空 星期 星光 星座 星云 星辰 星火 星夜 星河
行李 行人 行动 行走 行程 行军 行船 行车 行礼 行医
幸福 幸运 幸好 幸亏 幸免 幸会 幸事 幸灾 幸甚 幸得
熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫 熊猫
休息 修理 修改 修剪 修路 修车 修鞋 修表 修桥 修房
需要 须知 须眉 须臾 须发 须根 须要 须是 须得 须臾
许多 许可 许愿 许诺 许久 许配 许婚 许国 许身 许字
宣布 宣传 宣告 宣誓 宣读 宣讲 宣言 宣战 宣泄 宣纸
旋转 旋风 旋律 旋涡 旋钮 旋梯 旋翼 旋木 旋绕 旋即
学习 学校 学生 学问 学会 学历 学名 学年 学期 学号
雪人 雪花 雪地 雪山 雪白 雪球 雪糕 雪仗 雪景 雪橇
寻找 寻求 寻人 寻宝 寻访 寻觅 寻思 寻根 寻踪 寻呼
训练 驯服 驯养 驯化 驯鹿 驯马 驯兽 驯良 驯顺 驯熟
鸭子 牙齿 牙膏 牙刷 牙签 牙床 牙科 牙医 牙印 牙龈
颜色 颜料 颜面 颜值 颜体 颜筋 颜回 颜渊 颜氏 颜家
眼睛 眼镜 眼泪 眼罩 眼皮 眼球 眼色 眼光 眼神 眼力
燕子 宴会 宴席 宴请 宴客 宴饮 宴乐 宴安 宴飨 宴游
阳光 阳台 杨树 杨柳 杨梅 杨桃 杨花 杨枝 杨叶 杨木
样子 样式 样板 样品 样张 样稿 样机 样衣 样片 样书
要求 邀请 腰包 腰带 腰鼓 腰围 腰椎 腰身 腰花 腰果
摇篮 摇头 摇手 摇船 摇椅 摇晃 摇摆 摇动 摇铃 摇旗
药水 药片 药丸 药膏 药粉 药箱 药瓶 药店 药材 药草
钥匙 要是 要么 要不 要点 要领 要害 要道 要塞 要职
爷爷 也许 也好 也是 也要 也会 也能 也有 也去 也来
夜晚 夜里 夜间 夜空 夜色 夜景 夜市 夜班 夜校 夜光
衣服 医生 医院 椅子 一只 一个 一起 一元 一天 一年
已经 以后 以前 以为 以及 以上 以下 以内 以外 以便
椅子 已经 以后 以前 以为 以及 以上 以下 以内 以外
意思 意见 意义 意识 意外 意思 意思 意思 意思 意思
因为 因此 因而 因果 因缘 因由 因袭 因循 因材 因势
音乐 音节 音响 音调 音符 音阶 音量 音色 音质 音律
银行 银色 银币 银牌 银河 银杏 银耳 银针 银幕 银婚
应该 应当 应允 应承 应诺 应考 应试 应聘 应征 应战
英雄 英国 英俊 英才 英明 英武 英勇 英姿 英杰 英豪
婴儿 樱桃 鹦鹉 鹰爪 鹰眼 鹰巢 鹰犬 鹰扬 鹰隼 鹰击
迎接 迎面 迎春 迎新 迎风 迎战 迎亲 迎宾 迎合 迎候
影子 影响 影院 影片 影集 影迷 影星 影评 影展 影碟
硬币 硬件 硬糖 硬座 硬卧 硬仗 硬汉 硬木 硬盘 硬壳
拥抱 拥有 拥挤 拥护 拥戴 拥军 拥政 拥立 拥入 拥上
永远 永恒 勇气 勇敢 涌现 涌泉 涌动 涌流 涌入 涌出
游泳 游乐 游戏 游船 游园 游客 游玩 游鱼 游动 游子
友好 友谊 友情 友人 友爱 友善 友邦 友军 友邻 友协
有的 有时 有人 有些 有趣 有名 有用 有力 有关 有利
又大 又小 又高 又矮 又快 又慢 又多 又少 又好 又坏
右边 右手 右脚 右眼 右耳 右侧 右岸 右翼 右派 右倾
幼儿 幼苗 幼虫 幼鸟 幼兽 幼林 幼芽 幼教 幼师 幼年
于是 于今 于心 于事 于理 于法 于公 于私 于人 于己
鱼缸 鱼钩 羽毛 雨伞 玉米 玉石 遇见 月亮 乐器 愉快
雨伞 雨衣 雨鞋 雨点 雨滴 雨伞 雨伞 雨伞 雨伞 雨伞
玉米 玉石 遇见 月亮 乐器 愉快 娱乐 渔船 鱼缸 鱼钩
遇见 月亮 乐器 愉快 娱乐 渔船 鱼缸 鱼钩 羽毛 雨伞
原来 原谅 原始 原因 原则 原野 原木 原棉 原油 原煤
圆圈 公园 圆月 圆满 圆桌 圆心 圆球 圆点 圆脸 圆顶
远方 远近 远看 远走 远行 远航 远征 远见 远虑 远亲
愿望 愿意 怨恨 怨言 怨气 怨声 怨妇 怨偶 怨府 怨毒
月亮 月球 月饼 月光 月牙 月份 月色 月夜 月台 月票
乐队 乐器 乐曲 乐团 乐谱 乐章 乐坛 乐迷 乐感 乐音
阅读 阅览 阅兵 阅卷 阅历 阅世 阅人 阅报 阅览室 阅兵式
云朵 白云 云彩 云层 云雾 云海 云梯 云雀 云烟 云端
运动 运气 运送 运输 运算 运用 运行 运转 运河 运动场
酝酿 晕车 晕船 晕倒 晕厥 晕眩 晕头 晕针 晕机 晕浪
允许 允诺 允准 允从 允当 允洽 允文 允武 允执 允恭
杂志 杂技 杂草 杂粮 杂音 杂物 杂货 杂费 杂务 杂念
再见 再次 再三 再说 再来 再去 再会 再版 再生 再造
在家 在校 在场 在座 在职 在位 在世 在行 在意 在理
咱们 赞美 赞扬 赞叹 赞助 赞成 赞赏 赞歌 赞语 赞许
早上 早饭 早晨 早安 早操 早春 早稻 早点 早年 早期
澡盆 澡堂 澡巾 澡豆 澡雪 澡身 澡德 澡瓶 澡房 澡水
灶台 灶火 灶神 灶具 灶坑 灶门 灶膛 灶灰 灶王 灶间
造船 造句 造林 造桥 造屋 造反 造谣 造化 造诣 造福
责任 责备 责怪 责问 责令 责骂 责难 责罚 责成 责己
怎么 怎样 怎奈 怎的 怎生 怎敢 怎能 怎会 怎可 怎肯
增加 增长 增多 增高 增强 增产 增收 增值 增援 增添
赠送 赠品 赠言 赠礼 赠书 赠款 赠阅 赠予 赠别 赠诗
炸弹 炸药 炸雷 炸锅 炸酱 炸鱼 炸鸡 炸糕 炸裂 炸开
眨眼 眨巴 眨眼间 眨眼睛 眨巴眼 眨眼功夫 眨眼之间 眨眼工夫 眨眼一刻 眨眼一瞬
榨菜 榨油 榨汁 榨取 榨干 榨糖 榨床 榨机 榨房 榨季
摘花 摘果 摘菜 摘录 摘要 摘抄 摘记 摘编 摘选 摘取
宅院 宅子 宅门 宅基 宅第 宅邸 宅舍 宅地 宅区 宅园
窄小 窄门 窄路 窄巷 窄口 窄边 窄幅 窄带 窄轨 窄缝
债务 债主 债权 债券 债款 债户 债台 债累 债息 债据
沾水 沾光 沾边 沾染 沾手 沾湿 沾亲 沾惹 沾唇 沾衣
粘贴 粘住 粘连 粘合 粘胶 粘性 粘液 粘膜 粘虫 粘附
展开 展示 展览 展开 展开 展开 展开 展开 展开 展开
站立 站台 站住 站岗 站队 站稳 站直 站票 站点 站牌
战斗 战士 战争 战场 战线 战友 战歌 战鼓 战旗 战马
张开 张嘴 张望 张贴 张扬 张罗 张口 张灯 张挂 张贴
长高 长大 长短 长城 长江 长河 长空 长夜 长途 长跑
掌握 掌声 掌心 掌柜 掌舵 掌勺 掌灯 掌印 掌权 掌故
丈夫 丈量 丈人 丈夫 丈夫 丈夫 丈夫 丈夫 丈夫 丈夫
帐篷 帐子 帐本 帐户 帐号 帐目 帐款 帐房 帐幔 帐帘
障碍 障眼 障蔽 障子 障泥 障扇 障景 障日 障风 障尘
招待 招呼 招手 招贴 招领 招牌 招考 招生 招工 招兵
找人 找钱 找零 找茬 找事 找乐 找补 找齐 找平 找矿
沼泽 沼气 沼地 沼泥 沼虾 沼蛙 沼鸟 沼林 沼湖 沼池
召唤 召集 召见 召开 召回 召募 召之 召祸 召乱 召鬼
照相机 照片 照亮 照顾 照看 照样 照旧 照常 照例 照办
罩子 罩衣 罩衫 罩裤 罩棚 罩网 罩杯 罩袍 罩袖 罩布
这边 这个 这些 这里 这么 这样 这会儿 这下 这时 这次
浙江 浙东 浙西 浙南 浙北 浙中 浙派 浙菜 浙商 浙学
蔗糖 蔗田 蔗农 蔗渣 蔗汁 蔗林 蔗园 蔗苗 蔗叶 蔗秆
真的 真正 真好 真美 真心 真话 真情 真理 真相 真假
珍珠 珍贵 珍惜 珍宝 珍品 珍藏 珍爱 珍视 珍重 珍奇
针灸 针线 针对 针尖 针眼 针脚 针孔 针叶 针织 针剂
侦探 侦察 侦查 侦破 侦缉 侦讯 侦听 侦测 侦知 侦获
枕头 枕巾 枕套 枕木 枕席 枕边 枕骨 枕戈 枕藉 枕石
阵雨 阵地 阵线 阵营 阵容 阵势 阵脚 阵风 阵痛 阵亡
振动 震动 振兴 振奋 振作 振臂 振翅 振奋 振奋 振奋
镇定 镇静 镇压 镇守 镇长 镇纸 镇尺 镇宅 镇邪 镇店
正月 正是 正好 正在 正确 正常 正式 正面 正门 正中
证明 证人 证据 证件 证书 证词 证实 证言 证章 证婚
政策 政府 政治 政党 政权 政局 政协 政委 政绩 政要
之后 之间 之前 之上 之下 之内 之外 之中 之际 之时
支持 支撑 支出 支付 支配 支援 支流 支线 支点 支柱
知道 知识 知心 知己 知音 知情 知足 知错 知名 知晓
织布 织女 织锦 织网 织机 织补 织造 织染 织席 织毛衣
蜘蛛 脂肪 脂粉 脂油 脂膏 脂麻 脂玉 脂粉气 脂粉盒 脂粉香
执行 直接 直线 直到 直达 直接 直接 直接 直接 直接
植物 值日 值班 值得 值钱 值勤 值夜 值守 值星 值周
职业 职务 职责 职工 职员 职位 职场 职级 职称 职能
植物 值日 值班 值得 值钱 值勤 值夜 值守 值星 值周
只好 只是 只有 只要 只管 只顾 只怕 只见 只听 只想
纸张 纸船 纸飞机 纸盒 纸袋 纸币 纸牌 纸鸢 纸扇 纸伞
指导 指挥 手指 指甲 指定 指南 指引 指点 指教 指示
至少 至今 至此 至多 至亲 至交 至宝 至理 至诚 至上
志愿 志向 志气 志趣 志士 志同 志在 志愿军 志愿兵 志愿者
治疗 治国 治病 治安 治理 治水 治学 治家 治本 治标
质量 质地 质问 质朴 质感 质变 质检 质询 质疑 质证
秩序 智力 智慧 智能 智商 智谋 智者 智取 智囊 智齿
中午 中国 中间 中心 中秋 中学 中药 中指 中途 中年
钟表 时钟 钟声 钟楼 钟点 钟头 钟摆 钟面 钟乳 钟鼎
忠诚 忠实 忠心 忠于 忠臣 忠良 忠厚 忠贞 忠言 忠孝
终点 终于 终日 终年 终生 终身 终究 终归 终场 终结
种子 种类 种植 种地 种花 种树 种田 种瓜 种豆 种菜
众多 众人 众生 众望 众口 众目 众所 众怒 众说 众议
重要 重点 重量 重大 重视 重要 重要 重要 重要 重要
周末 周围 周到 周年 周期 周长 周游 周刊 周报 周记
粥饭 粥棚 粥厂 粥店 粥锅 粥碗 粥勺 粥米 粥样 粥少
妯娌 轴心 轴承 轴线 轴距 轴瓦 轴套 轴孔 轴轮 轴对称
肘子 肘弯 肘窝 肘关节 肘后备 肘腋 肘后方 肘后 肘尖 肘肉
咒语 咒骂 咒怨 咒术 咒符 咒印 咒文 咒禁 咒愿 咒诅
皱纹 皱眉 皱褶 皱巴 皱缩 皱胃 皱叶 皱纸 皱布 皱皮
骤雨 骤然 骤变 骤降 骤升 骤停 骤起 骤至 骤冷 骤热
朱红 朱砂 朱笔 朱门 朱雀 朱漆 朱唇 朱颜 朱批 朱墨
珠宝 珍珠 珠子 珠算 珠光 珠帘 珠玉 珠宝 珠宝 珠宝
猪肉 猪圈 猪肝 猪蹄 猪排 猪油 猪鬃 猪倌 猪猡 猪猡
竹子 竹林 竹叶 竹笋 竹竿 竹椅 竹篮 竹楼 竹筏 竹筒
主人 主要 主动 主意 主张 主体 主角 主力 主任 主席
煮饭 煮面 煮粥 煮蛋 煮茶 煮汤 煮饺子 煮面条 煮稀饭 煮玉米
嘱咐 嘱托 嘱咐 嘱咐 嘱咐 嘱咐 嘱咐 嘱咐 嘱咐 嘱咐
注视 注意 注目 注重 注定 注册 注射 注视 注视 注视
祝福 祝愿 祝贺 祝寿 祝酒 祝词 祝辞 祝捷 祝祷 祝告
著名 著作 著者 著述 著录 著名 著名 著名 著名 著名
抓紧 抓住 抓好 抓阄 抓药 抓拍 抓鱼 抓虫 抓痒 抓握
爪子 爪牙 爪哇 爪印 爪痕 爪尖 爪垫 爪钩 爪甲 爪蟾
拽住 拽紧 拽开 拽门 拽绳 拽不动 拽过来 拽过去 拽一把 拽一下
专门 专家 专心 专业 专科 专车 专线 专机 专列 专刊
砖头 砖瓦 砖墙 砖窑 砖厂 砖块 砖雕 砖缝 砖坯 砖茶
转身 转学 转车 转弯 转圈 转身 转身 转身 转身 转身
传记 传说 传奇 传记 传记 传记 传记 传记 传记 传记
赚钱 赚取 赚头 赚得 赚回 赚到 赚足 赚够 赚大钱 赚小钱
装扮 装饰 装修 装扮 装扮 装扮 装扮 装扮 装扮 装扮
壮观 壮丽 壮大 壮实 壮胆 壮志 壮举 壮年 壮族 壮士
状况 状态 状元 状纸 状语 状貌 状告 状子 状词 状物
追赶 追求 追查 追问 追击 追赶 追赶 追赶 追赶 追赶
准备 准时 准确 准许 准点 准考证 准妈妈 准爸爸 准新娘 准新郎
桌子 桌面 桌布 桌椅 桌腿 桌角 桌灯 桌球 桌垫 桌边
捉迷藏 捉虫 捉鱼 捉拿 捉弄 捉摸 捉贼 捉奸 捉刀 捉对
卓越 卓识 卓见 卓著 卓绝 卓然 卓立 卓异 卓尔 卓荦
啄木鸟 啄食 啄米 啄虫 啄壳 啄破 啄开 啄一下 啄两下 啄三下
镯子 镯头 镯环 镯链 镯饰 镯圈 镯面 镯口 镯身 镯脚
仔细 仔细 仔细 仔细 仔细 仔细 仔细 仔细 仔细 仔细
紫色 紫菜 紫藤 紫荆 紫砂 紫外 紫禁 紫檀 紫苏 紫薇
自己 自然 自我 自由 自信 自习 自动 自立 自来 自满
字典 字母 字体 字帖 字画 字迹 字谜 字号 字条 字据
宗教 综合 总结 总是 总要 总有 总会 总能 总该 总得
走路 走开 走进 走出 走访 走廊 走失 走散 走神 走样
足球 足够 足迹 足印 足部 足疗 足尖 足下 足月 足金
祖国 祖父 祖母 祖先 祖宗 祖籍 祖传 祖坟 祖孙 祖辈
组织 组长 组合 组成 组装 组队 组歌 组诗 组画 组稿
嘴巴 最好 最后 最近 最早 最大 最小 最多 最少 最高
昨天 昨晚 昨夜 昨日 昨儿 昨晚 昨晚 昨晚 昨晚 昨晚
左边 左手 左脚 左眼 左耳 左侧 左岸 左翼 左派 左倾
作业 作用 作家 作品 作文 作业 作业 作业 作业 作业
坐下 座位 坐车 坐船 坐飞机 坐火车 坐公交 坐地铁 坐电梯 坐沙发
做到 做饭 做工 做事 做人 做梦 做主 做伴 做客 做操
`;

const extraWords = COMMON.split(/\s+/).map((s) => s.trim()).filter(Boolean);
const existingTexts = new Set(bank.items.filter((item) => KEEP.has(item.pack)).map((item) => item.text));
const used = new Set(existingTexts);

function hanChars(text) {
  return [...String(text)].filter((c) => /\p{Script=Han}/u.test(c));
}

function readings(ch) {
  return pinyin(ch, { multiple: true, type: 'array', toneType: 'symbol' });
}

function primary(ch) {
  return pinyin(ch, { type: 'array', toneType: 'symbol' })[0];
}

function findTarget(text, kind, sound) {
  const chars = hanChars(text);
  const pys = pinyin(chars.join(''), { type: 'array', toneType: 'symbol' });
  const order = kind === 'final' ? [...chars.keys()].reverse() : [...chars.keys()];
  for (const i of order) {
    const parsed = parsePinyin(pys[i]);
    if (kind === 'final' && parsed.final === sound) return { index: i, pinyin: pys.join(' '), char: chars[i] };
    if (kind === 'tone' && String(toneOf(pys[i])) === sound && chars.length === 1) {
      const multi = readings(chars[i]);
      const tones = new Set(multi.map((py) => String(toneOf(py))));
      if (multi.length === 1 || (tones.size === 1 && new Set(multi.map((py) => parsePinyin(py).plain)).size === 1)) {
        return { index: 0, pinyin: pys.join(' '), char: chars[i] };
      }
    }
  }
  return null;
}

function emojiFor(text) {
  return pictures[text] || [...text].map((ch) => pictures[ch]).find(Boolean) || '🌼';
}

function svgFor(id, emoji) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160"><rect width="160" height="160" rx="28" fill="#fff1d6"/><text x="80" y="104" text-anchor="middle" font-size="72">${emoji}</text></svg>\n`;
}

function pick(kind, sound, count, packPrefix) {
  const chosen = [];
  const preferred = (PREFERRED[kind]?.[sound] || []).map((text) => text.replace(/[?]/g, '').trim()).filter(Boolean);
  const pool = [...preferred, ...extraWords, ...Object.keys(pictures)];
  for (const text of pool) {
    if (chosen.length >= count) break;
    if (used.has(text) || UNSUITABLE.test(text)) continue;
    if (kind === 'tone' && hanChars(text).length !== 1) continue;
    if (kind === 'final' && hanChars(text).length < 1) continue;
    const hit = findTarget(text, kind, sound);
    if (!hit) continue;
    used.add(text);
    chosen.push({ text, ...hit });
  }
  return chosen;
}

function itemOf({ id, pack, kind, sound, text, index, py, emoji, primary = true }) {
  const chars = hanChars(text);
  const position = index === 0 ? 'initial' : index === chars.length - 1 ? 'final' : 'medial';
  return {
    id, pack, targetSound: sound, targetKind: kind, position, text, pinyin: py,
    targetIndex: index, vowelContext: kind === 'final' ? sound : '',
    imageUrl: `/assets/eval/${id}.svg`,
    namingPrompt: '看看图片，这是什么？',
    hintPrompt: kind === 'tone' ? '这是一个常用字，请自己说出来。' : '再仔细看看图片，它是什么？',
    acceptableAliases: [], emoji, form: pack.includes('retest') ? 'B' : 'A',
    primary, segment: 1,
  };
}

const packs = {
  full_screen_final_v1: [],
  full_screen_tone_v1: [],
  verify_initial_v1: [],
  verify_final_v1: [],
  verify_tone_v1: [],
  retest_final_v1: [],
  retest_tone_v1: [],
};

const gaps = [];
const assetDir = path.join(root, 'public', 'assets', 'eval');
fs.mkdirSync(assetDir, { recursive: true });

function addPack(pack, kind, sound, count) {
  const found = pick(kind, sound, count, pack);
  if (found.length < count) gaps.push({ pack, kind, sound, have: found.length, need: count });
  found.forEach((row, i) => {
    const id = `${pack}-${sound}-${String(i + 1).padStart(2, '0')}`;
    const emoji = emojiFor(row.text);
    fs.writeFileSync(path.join(assetDir, `${id}.svg`), svgFor(id, emoji));
    const item = itemOf({
      id, pack, kind, sound, text: row.text, index: row.index, py: row.pinyin, emoji,
      primary: i < 2,
    });
    packs[pack].push(item);
  });
}

for (const sound of FINALS) {
  addPack('full_screen_final_v1', 'final', sound, 2);
  addPack('verify_final_v1', 'final', sound, 2);
  addPack('retest_final_v1', 'final', sound, 2);
}
const TONE_WORDS = {
  1: [['高', '🏔️'], ['八', '8️⃣'], ['喵', '🐱'], ['英', '🦅'], ['屋', '🏠'], ['弯', '🌙']],
  2: [['梨', '🍐'], ['驴', '🫏'], ['狼', '🐺'], ['龙', '🐉'], ['人', '🧍'], ['零', '0️⃣']],
  3: [['狗', '🐶'], ['果', '🍎'], ['马', '🐴'], ['手', '✋'], ['米', '🍚'], ['水', '💧']],
  4: [['爸', '👨'], ['树', '🌳'], ['兔', '🐰'], ['月', '🌙'], ['路', '🛣️'], ['豆', '🫘']],
};
for (const sound of TONES) {
  const wordsForTone = TONE_WORDS[sound];
  const packsForTone = [
    ['full_screen_tone_v1', wordsForTone.slice(0, 2)],
    ['verify_tone_v1', wordsForTone.slice(2, 4)],
    ['retest_tone_v1', wordsForTone.slice(4, 6)],
  ];
  for (const [pack, rows] of packsForTone) {
    rows.forEach(([text, emoji], i) => {
      if (used.has(text)) gaps.push({ pack, kind: 'tone', sound, have: i, need: 2, text });
      used.add(text);
      const hit = findTarget(text, 'tone', sound);
      if (!hit) {
        gaps.push({ pack, kind: 'tone', sound, have: i, need: 2, text, reason: 'tone-mismatch' });
        return;
      }
      const id = `${pack}-${sound}-${String(i + 1).padStart(2, '0')}`;
      fs.writeFileSync(path.join(assetDir, `${id}.svg`), svgFor(id, emoji));
      packs[pack].push(itemOf({
        id, pack, kind: 'tone', sound, text, index: 0, py: hit.pinyin, emoji,
      }));
    });
  }
}

// Independent initial verification uses unused words; keep quick/deep/retest untouched.
const INITIALS = ['b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's'];
function initialOfText(text) {
  const chars = hanChars(text);
  if (!chars.length) return null;
  const py = primary(chars[0]);
  const parsed = parsePinyin(py);
  return { sound: parsed.initial, pinyin: pinyin(chars.join(''), { type: 'array', toneType: 'symbol' }).join(' ') };
}
for (const sound of INITIALS) {
  let n = 0;
  for (const text of [...extraWords, ...Object.keys(pictures)]) {
    if (n >= 2) break;
    if (used.has(text) || UNSUITABLE.test(text)) continue;
    const hit = initialOfText(text);
    if (!hit || hit.sound !== sound) continue;
    used.add(text);
    n += 1;
    const id = `verify_initial_v1-${sound}-${String(n).padStart(2, '0')}`;
    const emoji = emojiFor(text);
    fs.writeFileSync(path.join(assetDir, `${id}.svg`), svgFor(id, emoji));
    packs.verify_initial_v1.push(itemOf({
      id, pack: 'verify_initial_v1', kind: 'initial', sound, text, index: 0, py: hit.pinyin, emoji,
    }));
  }
  if (n < 2) gaps.push({ pack: 'verify_initial_v1', kind: 'initial', sound, have: n, need: 2 });
}

bank.version = '3';
bank.items = [
  ...bank.items.filter((item) => KEEP.has(item.pack)),
  ...Object.values(packs).flat(),
];
bank.coverage = {
  finals: FINALS,
  tones: TONES,
  gaps,
  note: gaps.length ? '部分目标材料不足，报告中会标为材料缺口。' : '每个目标都有筛查、独立验证和复评材料。',
};
bank.finalGroups = [
  { id: 'simple', label: '单韵母', sounds: ['a', 'o', 'e', 'i', 'u', 'v'] },
  { id: 'compound', label: '复韵母', sounds: ['ai', 'ei', 'ui', 'ao', 'ou', 'iu', 'ie', 've', 'er'] },
  { id: 'front-nasal', label: '前鼻韵母', sounds: ['an', 'en', 'in', 'un', 'vn'] },
  { id: 'back-nasal', label: '后鼻韵母', sounds: ['ang', 'eng', 'ing', 'ong'] },
  { id: 'medial', label: '带介音韵母', sounds: ['ia', 'iao', 'ian', 'iang', 'iong', 'ua', 'uo', 'uai', 'uan', 'uang', 'ueng', 'van'] },
];
bank.toneGroups = [{ id: 'tones', label: '四声', sounds: TONES }];

fs.writeFileSync(bankPath, `${JSON.stringify(bank, null, 2)}\n`);
console.log(JSON.stringify({
  items: bank.items.length,
  packs: Object.fromEntries(Object.entries(packs).map(([k, v]) => [k, v.length])),
  gaps,
}, null, 2));
