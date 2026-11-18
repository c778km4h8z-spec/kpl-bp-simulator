// 英雄名单：名称、职业、可走分路（第一个是主位置）、官方 id、头像地址、互斥家族。
// 这是全站唯一的英雄名单来源；规则、界面、服务器都从这里读。
import type { Lane } from "./types.ts";

export type Role = "坦克" | "战士" | "刺客" | "法师" | "射手" | "辅助";

export interface Hero {
  name: string;
  roles: Role[];
  lanes: Lane[];
  id: number;
  icon: string;
  /** 同一家族的英雄在同一队同一局只能选一个（元流之子的五种形态）。 */
  family: string;
}

function h(name: string, roles: Role[], lanes: Lane[], id: number, icon = "", family = ""): Hero {
  return { name, roles, lanes, id, icon, family };
}

export const HEROES: readonly Hero[] = Object.freeze([
  h("廉颇", ["坦克"], ["top","roam"], 105, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/csLOp1dL.png"),
  h("小乔", ["法师"], ["mid"], 106, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/paTVVlNq.png"),
  h("赵云", ["战士","刺客"], ["jungle","top"], 107, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/9xqbsAQC.png"),
  h("墨子", ["法师","坦克"], ["mid","roam"], 108, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/Za4OlJ6t.png"),
  h("妲己", ["法师"], ["mid"], 109, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/dYxuS6IA.png"),
  h("嬴政", ["法师"], ["mid"], 110),
  h("孙尚香", ["射手"], ["farm"], 111, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/BmY46Zgb.png"),
  h("鲁班七号", ["射手"], ["farm"], 112, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/0VBMiUN5.png"),
  h("庄周", ["辅助","坦克"], ["roam","top"], 113, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/UZC54GWu.png"),
  h("刘禅", ["辅助","坦克"], ["roam"], 114, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/i8WMjP6d.png"),
  h("高渐离", ["法师"], ["mid"], 115, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/QWFCuWNn.png"),
  h("阿轲", ["刺客"], ["jungle"], 116, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/IUMPYUy4.png"),
  h("钟无艳", ["战士","坦克"], ["top","roam"], 117, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/D1f9UN1O.png"),
  h("孙膑", ["辅助"], ["roam"], 118, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/1zkBQ1l1.png"),
  h("扁鹊", ["法师"], ["mid"], 119, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/YmpeG9H2.png"),
  h("白起", ["坦克"], ["top","roam"], 120, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/uY7c38Tt.png"),
  h("芈月", ["法师","战士"], ["top","mid"], 121, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/eHvcCJb0.png"),
  h("吕布", ["战士","坦克"], ["top"], 123, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/dXLF2kE7.png"),
  h("周瑜", ["法师"], ["mid"], 124, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/kqkpA18w.png"),
  h("夏侯惇", ["坦克","战士"], ["top","jungle","roam"], 126, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/23rrkYYy.png"),
  h("甄姬", ["法师"], ["mid"], 127, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/gqPEOybC.png"),
  h("曹操", ["战士"], ["top","jungle"], 128),
  h("典韦", ["战士"], ["jungle","top"], 129, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/y6IMFSlI.png"),
  h("宫本武藏", ["战士"], ["jungle","top"], 130, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/jgvSlz3u.png"),
  h("李白", ["刺客"], ["jungle"], 131, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/k3w1wjDA.png"),
  h("马可波罗", ["射手"], ["farm"], 132, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/48d8GxkP.png"),
  h("狄仁杰", ["射手"], ["farm"], 133, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/XTSDAJkR.png"),
  h("达摩", ["战士"], ["top","jungle"], 134, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/9u997w0x.png"),
  h("项羽", ["坦克"], ["top","roam"], 135, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/FLyy9J46.png"),
  h("武则天", ["法师"], ["mid"], 136),
  h("老夫子", ["战士"], ["top"], 139, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/UhQkVUBi.png"),
  h("关羽", ["战士"], ["top"], 140, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/V5e2k18Z.png"),
  h("貂蝉", ["法师"], ["mid"], 141, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/qFBebEbk.png"),
  h("安琪拉", ["法师"], ["mid"], 142, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/wjaExUFU.png"),
  h("程咬金", ["坦克","战士"], ["top"], 144),
  h("露娜", ["刺客","法师"], ["jungle"], 146, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/hz3BqNue.png"),
  h("姜子牙", ["法师","辅助"], ["mid","roam"], 148, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/km2HzQ71.png"),
  h("刘邦", ["坦克"], ["top","roam"], 149, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/bVHGeH45.png"),
  h("韩信", ["刺客"], ["jungle"], 150, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/QTcSGEgM.png"),
  h("王昭君", ["法师"], ["mid"], 152, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/lhZtGJlg.png"),
  h("兰陵王", ["刺客"], ["jungle","roam"], 153, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/hwk1ad6d.png"),
  h("花木兰", ["战士","刺客"], ["top"], 154, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/p4dfuWXS.png"),
  h("张良", ["法师"], ["mid","roam"], 156, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/cNugkXGO.png"),
  h("不知火舞", ["法师","刺客"], ["mid"], 157, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/4jaM0F19.png"),
  h("娜可露露", ["刺客"], ["jungle"], 162, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/H9WAmWdN.png"),
  h("橘右京", ["战士","刺客"], ["top","jungle"], 163, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/8e9WRFgL.png"),
  h("亚瑟", ["战士","坦克"], ["top"], 166, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/YTBrsBIg.png"),
  h("孙悟空", ["刺客","战士"], ["jungle"], 167, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/Go3mMeu4.png"),
  h("牛魔", ["辅助","坦克"], ["roam"], 168),
  h("后羿", ["射手"], ["farm"], 169, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/S5isJokI.png"),
  h("刘备", ["战士"], ["jungle"], 170, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/argPlTxR.png"),
  h("张飞", ["辅助","坦克"], ["roam"], 171, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/w0QS7N1L.png"),
  h("李元芳", ["射手"], ["farm","jungle"], 173, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/6dGNjKTe.png"),
  h("虞姬", ["射手"], ["farm"], 174, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/Ku5RzFmQ.png"),
  h("钟馗", ["法师","辅助"], ["roam","mid"], 175, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/wRGzV266.png"),
  h("杨戬", ["战士"], ["top","jungle"], 178, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/LntokS4z.png"),
  h("哪吒", ["战士"], ["top","jungle"], 180, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/WDh84DWg.png"),
  h("干将莫邪", ["法师"], ["mid"], 182, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/ui5UKQex.png"),
  h("雅典娜", ["战士","坦克"], ["jungle","top"], 183, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/BEh6QC3Q.png"),
  h("蔡文姬", ["辅助"], ["roam"], 184, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/kQXkW7ab.png"),
  h("太乙真人", ["辅助","坦克"], ["roam"], 186),
  h("东皇太一", ["辅助","坦克"], ["roam"], 187, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/PRcq49iS.png"),
  h("鬼谷子", ["辅助"], ["roam"], 189, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/AXjJlMvi.png"),
  h("诸葛亮", ["法师"], ["mid","jungle"], 190, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/XDnXeq3x.png"),
  h("大乔", ["辅助"], ["roam"], 191, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/IEPtzR5z.png"),
  h("黄忠", ["射手"], ["farm"], 192, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/LNECT7PW.png"),
  h("铠", ["战士","坦克"], ["top","jungle"], 193, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/xUdtJiLO.png"),
  h("苏烈", ["坦克","战士"], ["roam","top"], 194),
  h("百里玄策", ["刺客"], ["jungle"], 195, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/keW8Hfo0.png"),
  h("百里守约", ["射手","刺客"], ["farm"], 196, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/4bUKKH66.png"),
  h("公孙离", ["射手"], ["farm"], 199, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/hF8AFVqh.png"),
  h("女娲", ["法师"], ["mid"], 179, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/E39kxNsD.png"),
  h("梦奇", ["坦克","法师"], ["top","jungle"], 198, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/Ym7KcrIW.png"),
  h("明世隐", ["辅助"], ["roam"], 501, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/ubeT1R84.png"),
  h("裴擒虎", ["刺客","战士"], ["jungle"], 502, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/XlRczGYM.png"),
  h("杨玉环", ["法师","辅助"], ["mid","roam"], 176, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/r97AVgaV.png"),
  h("弈星", ["法师"], ["mid"], 197, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/RLA5jvBk.png"),
  h("狂铁", ["战士"], ["top"], 503, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/F3A0JkoT.png"),
  h("米莱狄", ["法师"], ["mid"], 504, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/orlOit3f.png"),
  h("元歌", ["刺客"], ["top","mid"], 125, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/en5o11rK.png"),
  h("孙策", ["战士","坦克"], ["top","jungle"], 510, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/Te1nmDGP.png"),
  h("司马懿", ["刺客","法师"], ["mid","jungle"], 137, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/sU3BsR6P.png"),
  h("盾山", ["辅助","坦克"], ["roam"], 509),
  h("伽罗", ["射手"], ["farm"], 508, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/g0jHNDf6.png"),
  h("沈梦溪", ["法师"], ["mid"], 312),
  h("李信", ["战士"], ["top"], 507, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/mWSBbpVr.png"),
  h("上官婉儿", ["法师","刺客"], ["mid"], 513, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/zyA68GFr.png"),
  h("嫦娥", ["法师","坦克"], ["mid","jungle"], 515),
  h("猪八戒", ["坦克","战士"], ["top","jungle"], 511),
  h("盘古", ["战士"], ["jungle","top"], 529),
  h("瑶", ["辅助"], ["roam"], 505, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/uHnzeJbu.png"),
  h("云中君", ["刺客"], ["jungle"], 506, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/bwygx1aS.png"),
  h("曜", ["战士"], ["top","jungle"], 522, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/xw0HrvxD.png"),
  h("马超", ["战士","刺客"], ["top","jungle"], 518),
  h("西施", ["法师"], ["mid"], 523, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/MjBadKpJ.png"),
  h("鲁班大师", ["辅助","坦克"], ["roam"], 525),
  h("蒙犽", ["射手"], ["farm"], 524, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/vhBTA9jh.png"),
  h("镜", ["刺客"], ["jungle"], 531, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/HVRw4cpB.png"),
  h("蒙恬", ["战士","坦克"], ["top"], 527),
  h("阿古朵", ["坦克","辅助"], ["jungle","roam"], 533, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/TYN9rh81.png"),
  h("夏洛特", ["战士"], ["top"], 536, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/iIwO0Kwk.png"),
  h("澜", ["刺客"], ["jungle"], 528, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/02i6M2YK.png"),
  h("司空震", ["战士","法师"], ["top","jungle","mid"], 537),
  h("艾琳", ["射手","法师"], ["farm"], 155, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/joVNQWhw.png"),
  h("云缨", ["战士","刺客"], ["jungle","top"], 538, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/diRuUQDV.png"),
  h("金蝉", ["法师","辅助"], ["mid","roam"], 540),
  h("暃", ["刺客"], ["jungle"], 542, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/m8aOqFQE.png"),
  h("桑启", ["辅助"], ["roam"], 534, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/ionwVFtV.png"),
  h("戈娅", ["射手"], ["farm"], 548),
  h("海月", ["法师"], ["mid"], 521, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/iIdXNhQ5.png"),
  h("赵怀真", ["战士"], ["top","jungle"], 544),
  h("莱西奥", ["射手"], ["farm"], 545, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/nnafEHV0.png"),
  h("姬小满", ["战士"], ["top"], 564, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/FsGXCnH1.png"),
  h("亚连", ["战士"], ["top"], 514, "https://camp.honorofkings.com/social/game/src/image_hero_head_128*128/Ek9OHopQ.png"),
  h("朵莉亚", ["辅助"], ["roam"], 159, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/tfvb3IJf.png"),
  h("海诺", ["法师","战士"], ["mid","top"], 563, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/YO6iwLAg.jpg"),
  h("敖隐", ["射手"], ["farm"], 519, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/OzH2TSZN.jpg"),
  h("大司命", ["战士","刺客"], ["jungle"], 517, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/ue6KY05b.png"),
  h("少司缘", ["辅助"], ["roam"], 577, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/Qdvu6qgO.png"),
  h("影", ["战士","刺客"], ["top","jungle"], 558, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/ioDVAbAf.jpg"),
  h("苍", ["射手"], ["farm"], 177, "https://camp.honorofkings.com/camp/admin/default/sJURXorM.png"),
  h("空空儿", ["辅助"], ["roam"], 550, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/550/550.jpg"),
  h("元流之子(坦克)", ["坦克"], ["top","jungle","roam"], 581, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/581/581.jpg", "yuanliu"),
  h("元流之子(法师)", ["法师"], ["mid"], 582, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/582/582.jpg", "yuanliu"),
  h("元流之子(射手)", ["射手"], ["farm"], 584, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/584/584.jpg", "yuanliu"),
  h("元流之子(辅助)", ["辅助"], ["roam"], 585, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/585/585.jpg", "yuanliu"),
  h("元流之子(刺客)", ["刺客"], ["jungle"], 583, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/583/583.jpg", "yuanliu"),
  h("蚩奼", ["战士","刺客","射手"], ["top","jungle","farm"], 172, "https://camp.honorofkings.com/camp/admin/hero/head_128-128/lkU98jAV.png"),
  h("孙权", ["法师","射手"], ["farm"], 151, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/151/151.jpg"),
  h("大禹", ["辅助","坦克"], ["roam"], 188, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/188/188.jpg"),
  h("心魔六耳", ["刺客","战士"], ["jungle","top"], 549, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/549/549.jpg"),
  h("卢雅那", ["射手"], ["farm"], 547, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/547/547.jpg"),
  h("王维", ["法师"], ["mid"], 138, "https://game.gtimg.cn/images/yxzj/img201606/heroimg/138/138.jpg"),
]);

/** 旧名、别名 → 正式名。搜索和读旧存档都会用到。 */
export const HERO_ALIASES: Readonly<Record<string, string>> = Object.freeze({"成吉思汗":"苍","六耳":"心魔六耳","卢雅娜":"卢雅那","蚩姹":"蚩奼"});

const byName = new Map(HEROES.map((hero) => [hero.name, hero]));

export function canonicalName(name: string): string {
  return HERO_ALIASES[name] ?? name;
}
export function heroByName(name: string | null | undefined): Hero | null {
  if (!name) return null;
  return byName.get(canonicalName(name)) ?? null;
}
export function aliasesOf(name: string): string[] {
  return Object.entries(HERO_ALIASES).filter(([, to]) => to === name).map(([from]) => from);
}
