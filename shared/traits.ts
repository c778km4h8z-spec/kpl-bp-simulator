// 英雄战术特征：给「赛后体检」和 AI 评审用。
// 标签沿用旧版评审里人工整理的 TACTIC_TAGS，伤害类型沿用旧版机制画像；
// 这里只描述英雄"擅长什么"，不打分。改这里不影响 BP 规则。
import { HEROES } from "./heroes.ts";

export type Tag =
  | "front" | "engage" | "control" | "counter" | "protect"
  | "burst" | "dps" | "poke" | "reach" | "mobility"
  | "split" | "wave" | "objective" | "sustain" | "early" | "late";

export const TAG_LABELS: Readonly<Record<Tag, string>> = {
  front: "前排", engage: "开团", control: "控制", counter: "反开", protect: "保护",
  burst: "爆发", dps: "持续输出", poke: "消耗", reach: "切后", mobility: "机动",
  split: "带线", wave: "清线", objective: "拿资源", sustain: "续航", early: "前期强", late: "后期强",
};

/** ap 法术为主，ad 物理为主，mix 混合。 */
export type DamageType = "ap" | "ad" | "mix";

export interface Traits {
  tags: Tag[];
  damage: DamageType;
  /** 人工核对过的特殊机制，没有就是空字符串。 */
  note: string;
}

function t(tags: string, damage: DamageType, note = ""): Traits {
  return { tags: tags ? (tags.split(" ") as Tag[]) : [], damage, note };
}

export const TRAITS: Readonly<Record<string, Traits>> = {
  "廉颇": t("front engage control counter", "ad"),
  "小乔": t("burst poke wave", "ap", "范围击飞、远程消耗、团战持续输出"),
  "赵云": t("mobility early", "ad", "龙鸣冲锋、多段位移、打野开团"),
  "墨子": t("control counter poke", "ap", "远程控制、炮击探草、抓单威慑、阵地消耗、保护进场"),
  "妲己": t("burst", "ap"),
  "嬴政": t("dps poke wave late", "ap"),
  "孙尚香": t("burst dps late", "ad", "翻滚强化、远程爆发、后期点塔"),
  "鲁班七号": t("dps wave objective late", "ad"),
  "庄周": t("front counter protect", "ap", "群体解控、控制免疫、减伤"),
  "刘禅": t("front engage control", "ad"),
  "高渐离": t("burst wave", "ap"),
  "阿轲": t("burst", "ad"),
  "钟无艳": t("front engage control", "ad"),
  "孙膑": t("counter protect sustain", "ap", "群体加速、伤害回溯抬血、范围沉默"),
  "扁鹊": t("dps objective sustain", "ap"),
  "白起": t("front engage control reach", "ad"),
  "芈月": t("dps split sustain", "ap"),
  "吕布": t("front engage late", "ad"),
  "周瑜": t("control dps poke wave objective early", "ap"),
  "夏侯惇": t("front engage", "ad", "远程开团、真实护盾、打野转线"),
  "甄姬": t("control counter wave", "ap", "范围冰冻、河道团控、低成本反开"),
  "曹操": t("split sustain", "ad", "多段位移、大招续航、边线牵制"),
  "典韦": t("dps sustain", "ad"),
  "宫本武藏": t("reach mobility split", "ad"),
  "李白": t("burst mobility", "ad"),
  "马可波罗": t("dps poke mobility objective", "ad"),
  "狄仁杰": t("dps objective", "ad"),
  "达摩": t("engage", "ad"),
  "项羽": t("front engage control counter protect", "ad"),
  "武则天": t("control poke wave", "ap"),
  "老夫子": t("split", "ad"),
  "关羽": t("engage reach mobility split", "ad", "冲锋姿态、侧翼推人、高速转线"),
  "貂蝉": t("dps sustain late", "ap"),
  "安琪拉": t("burst wave", "ap"),
  "程咬金": t("front split sustain", "ad"),
  "露娜": t("dps mobility late", "ap"),
  "姜子牙": t("control counter protect poke wave", "ap"),
  "刘邦": t("front protect reach split", "ad"),
  "韩信": t("mobility", "ad"),
  "王昭君": t("control counter wave", "ap", "范围冰冻、暴风雪封区、反开清线"),
  "兰陵王": t("burst reach early", "ad"),
  "花木兰": t("mobility split", "ad"),
  "张良": t("control", "ap", "压制控制、快速清线、抓单配合"),
  "不知火舞": t("burst reach mobility early", "ap", "多段位移、扇子探草、瞬间切后"),
  "娜可露露": t("burst reach", "ad"),
  "橘右京": t("early", "ad", "远程拔刀、多段突进、边野摇摆"),
  "亚瑟": t("front split", "ad"),
  "孙悟空": t("burst", "ad"),
  "牛魔": t("front engage control counter protect", "ad"),
  "后羿": t("dps objective late", "ad", "远程开团、多目标持续输出"),
  "刘备": t("objective early", "ad"),
  "张飞": t("front engage control counter protect", "ad", "变身前排、群体击退、护盾保护"),
  "李元芳": t("dps objective", "ad"),
  "虞姬": t("poke", "ad"),
  "钟馗": t("engage control reach", "ap", "远程强制位移、草丛与视野压迫"),
  "杨戬": t("sustain", "ad", "远程标记、真实伤害、持续续航"),
  "哪吒": t("engage reach split", "ad"),
  "干将莫邪": t("burst poke wave late", "ap"),
  "雅典娜": t("engage mobility reach", "ad"),
  "蔡文姬": t("counter protect sustain", "ap"),
  "太乙真人": t("front engage counter protect", "ap", "复活保护、闪现控制、低经济开团"),
  "东皇太一": t("front engage control early", "ap"),
  "鬼谷子": t("engage control reach", "ap"),
  "诸葛亮": t("burst", "ap"),
  "大乔": t("counter protect reach", "ap"),
  "黄忠": t("dps wave objective late", "ad"),
  "铠": t("front split late", "ad"),
  "苏烈": t("front engage control counter", "ad", "复活被动、范围击飞、边缘探视野"),
  "百里玄策": t("burst reach mobility early", "ad"),
  "百里守约": t("burst poke", "ad"),
  "公孙离": t("dps mobility objective early", "ad", "多段位移、击落飞行物、伞位回收"),
  "女娲": t("control poke wave late", "ap", "矩阵封锁、全图传送、远程清线"),
  "梦奇": t("front split sustain", "ap"),
  "明世隐": t("protect", "ap"),
  "裴擒虎": t("mobility objective early", "ad", "人虎形态、前期入侵、双形态抓边"),
  "杨玉环": t("sustain", "ap"),
  "弈星": t("control counter poke wave", "ap"),
  "狂铁": t("early", "ad", "能量强化、护盾换血、近身持续战"),
  "米莱狄": t("wave", "ap"),
  "元歌": t("burst reach mobility", "ad"),
  "孙策": t("engage reach mobility split wave", "ad"),
  "司马懿": t("burst reach mobility", "ap"),
  "盾山": t("front engage control counter protect reach", "ad", "举盾封锁、投掷开团、塔下保护"),
  "伽罗": t("dps poke wave objective late", "ad"),
  "沈梦溪": t("poke wave early", "ap", "远程炮击、快速清线、全图支援"),
  "李信": t("split wave", "ad"),
  "上官婉儿": t("burst reach mobility", "ap"),
  "嫦娥": t("objective", "ap"),
  "猪八戒": t("front engage sustain early", "ad"),
  "盘古": t("early", "ad"),
  "瑶": t("protect", "ap"),
  "云中君": t("mobility objective early", "ad"),
  "曜": t("mobility split", "ad"),
  "马超": t("reach mobility split early", "ad", "拾枪突刺、高机动边线、绕后收割"),
  "西施": t("control counter poke", "ap"),
  "鲁班大师": t("engage control counter protect reach", "ap", "远程拉人、链路保护、先手开团"),
  "蒙犽": t("dps poke wave objective", "ad"),
  "镜": t("burst reach mobility", "ad", "镜像领域、多段换位、收割重置"),
  "蒙恬": t("front engage", "ad"),
  "阿古朵": t("front objective", "ap", "快速控野、球球冲锋、低经济开团"),
  "夏洛特": t("mobility split", "ad", "减伤霸体、多段突进、边线单挑"),
  "澜": t("burst reach mobility", "ad"),
  "司空震": t("dps split sustain late", "mix", "雷电连招、空中压制、边线带线"),
  "艾琳": t("dps late", "mix", "混合伤害、灵活走位、持续追击"),
  "云缨": t("dps mobility early", "ad"),
  "金蝉": t("control counter", "ap"),
  "暃": t("burst reach mobility", "ad"),
  "桑启": t("counter protect sustain", "ap"),
  "戈娅": t("dps mobility", "ad", "沙舟位移、范围减速、持续风筝"),
  "海月": t("control counter reach wave", "ap", "单点领域、远程控制、边线牵制"),
  "赵怀真": t("front engage", "ad", "招架反击、吸收飞行物、反开"),
  "莱西奥": t("dps poke", "ad", "腾空、烟雾隐匿、范围炮击"),
  "姬小满": t("engage mobility split early", "ad"),
  "亚连": t("mobility split", "ad"),
  "朵莉亚": t("control counter protect sustain", "ap"),
  "海诺": t("poke sustain late", "ap", "远近形态、回溯保命、持续消耗"),
  "敖隐": t("burst dps mobility objective late", "ad", "龙形态切换、远程消耗、自保飞行"),
  "大司命": t("engage burst reach mobility objective early", "ad", "标记收割、墙体机动、持续追击"),
  "少司缘": t("control counter protect sustain", "ap", "远程控制、治疗与增益、低经济联动"),
  "影": t("reach mobility", "ad", "印记收割、短距突进、持续追击"),
  "苍": t("dps late", "ad", "召唤狼群、远程持续输出、阵地压制"),
  "空空儿": t("mobility", "ad", "分身换位、窃取装备、短窗突进、低经济游走"),
  "元流之子(坦克)": t("front engage", "ad", "高容错前排、近身控制、低经济承伤"),
  "元流之子(法师)": t("burst poke", "ap", "远程消耗、范围清线、阵地限制"),
  "元流之子(射手)": t("dps", "ad", "远程持续输出、安全射程、后期压塔"),
  "元流之子(辅助)": t("control protect", "ap", "远程保护、低经济控制、阵地限制"),
  "元流之子(刺客)": t("burst reach mobility", "ad", "短窗爆发、切后追击、高执行上限"),
  "蚩奼": t("dps mobility", "ad", "远程持续输出、范围减速、安全撤离"),
  "孙权": t("poke late", "ap"),
  "大禹": t("front", "ad"),
  "心魔六耳": t("burst reach mobility early", "ad"),
  "卢雅那": t("dps mobility late", "ad", "环刃切割、翻墙机动、火蛇致盲"),
  "王维": t("", "ap"),
};

const EMPTY: Traits = { tags: [], damage: "ad", note: "" };
export function traitsOf(name: string | null | undefined): Traits {
  return (name && TRAITS[name]) || EMPTY;
}

// 名单变了却忘了补特征时，在开发期直接报错。
for (const hero of HEROES) if (!TRAITS[hero.name]) throw new Error(`缺少英雄特征：${hero.name}`);
