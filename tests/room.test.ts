// 联机房间逻辑：node --test tests/room.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  createRoom, handleMessage, handleDeadline, publicView, isRoomCode, generateRoomCode,
  nextAlarmAt, migrateRoom, allowRoomCreate, ROOM_TTL_MS, type Conn, type Room,
} from "../server/room-core.ts";
import * as R from "../shared/rules.ts";
import { PROTOCOL_VERSION } from "../shared/protocol.ts";
import type { Color } from "../shared/types.ts";

const P = PROTOCOL_VERSION;
const IDS = { A: "client-aaaaaaaa", B: "client-bbbbbbbb", C: "client-cccccccc" };

function seated(turnSeconds = 0, firstSide: Color = "blue") {
  const room = createRoom({ code: "ABC234", now: 1000, turnSeconds, firstSide });
  const a = handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "A", name: "星辰", protocol: P }, 1000);
  const b = handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.B, seat: "auto", name: "夜雨", protocol: P }, 1000);
  const A: Conn = { clientId: IDS.A, seat: a.seat! };
  const B: Conn = { clientId: IDS.B, seat: b.seat! };
  return { room, A, B };
}
function onTurn(ctx: { room: Room; A: Conn; B: Conn }): Conn {
  const step = R.currentStep(ctx.room.state)!;
  return R.currentGame(ctx.room.state).sides[step.team] === "A" ? ctx.A : ctx.B;
}
function act(room: Room, conn: Conn, hero = R.legalHeroes(room.state)[0]!, extra: Record<string, unknown> = {}) {
  return handleMessage(room, conn, { type: "act", hero, version: room.version, ...extra }, 2000);
}
function finish(ctx: { room: Room; A: Conn; B: Conn }) {
  for (let i = 0; R.currentStep(ctx.room.state) && i < 40; i++) assert.ok(act(ctx.room, onTurn(ctx)).changed);
}
function send(room: Room, conn: Conn, msg: Record<string, unknown>) {
  return handleMessage(room, conn, { version: room.version, ...msg } as any, 3000);
}

test("房间号格式与生成", () => {
  assert.ok(isRoomCode(generateRoomCode()));
  assert.ok(!isRoomCode("abc234") && !isRoomCode("ABCD1O") && !isRoomCode(123));
});

test("页面版本不一致时拒绝加入（旧页面缓存 bug 回归）", () => {
  const room = createRoom({ code: "ABC234", now: 0 });
  const old = handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "auto", name: "旧页面" }, 1);
  assert.equal(old.error?.code, "outdated");
  const wrong = handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "auto", protocol: P + 1 }, 1);
  assert.equal(wrong.error?.code, "outdated");
  assert.equal(room.seats.A, null);
});

test("加入：自动分配席位、重连保留席位、满员观战、指定被占席位报错", () => {
  const { room } = seated();
  const again = handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "auto", name: "星辰2", protocol: P }, 5);
  assert.equal(again.seat, "A");
  assert.equal(room.state.teams.A.name, "星辰2");
  const third = handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.C, seat: "auto", protocol: P }, 5);
  assert.equal(third.seat, "spectator");
  assert.equal(handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.C, seat: "B", protocol: P }, 5).error?.code, "seat-taken");
});

test("公开视图不含客户端标识", () => {
  const { room } = seated();
  const view = JSON.stringify(publicView(room, 0, { A: true }));
  assert.ok(!view.includes(IDS.A) && !view.includes(IDS.B));
  assert.equal(publicView(room, 0).protocol, P);
});

test("等对手：单人不能开始", () => {
  const room = createRoom({ code: "ABC234", now: 0 });
  handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "A", protocol: P }, 1);
  assert.equal(act(room, { clientId: IDS.A, seat: "A" }).error?.code, "waiting-opponent");
});

test("回合校验：没轮到、观战、旧版本号、冒用席位都被拒绝", () => {
  const ctx = seated();
  const wrong = onTurn(ctx) === ctx.A ? ctx.B : ctx.A;
  assert.equal(act(ctx.room, wrong).error?.code, "not-your-turn");
  assert.equal(act(ctx.room, { clientId: IDS.C, seat: "spectator" }).error?.code, "not-player");
  assert.equal(handleMessage(ctx.room, onTurn(ctx), { type: "act", hero: "廉颇", version: 99 }, 1).error?.code, "stale");
  assert.equal(act(ctx.room, { clientId: IDS.C, seat: "A" }).error?.code, "not-player");
});

test("同一个 actionId 只执行一次；两边抢同一英雄只成功一次", () => {
  const ctx = seated();
  const first = act(ctx.room, onTurn(ctx), "廉颇", { actionId: "x1" });
  assert.ok(first.changed);
  const dup = handleMessage(ctx.room, ctx.A, { type: "act", hero: "小乔", version: ctx.room.version, actionId: "x1" }, 1);
  assert.ok(dup.duplicate);
  assert.equal(act(ctx.room, onTurn(ctx), "廉颇").error?.code, "hero-unavailable");
});

test("胜方点下一局不再生效：必须由败方选边（败方选边 bug 回归）", () => {
  const ctx = seated();
  finish(ctx);
  assert.equal(send(ctx.room, ctx.A, { type: "choose-side", side: "blue" }).error?.code, "winner-missing");
  assert.ok(send(ctx.room, ctx.B, { type: "set-winner", winner: "B" }).changed);
  // 胜方 B 想替 A 决定。
  assert.equal(send(ctx.room, ctx.B, { type: "choose-side", side: "red" }).error?.code, "not-loser");
  assert.equal(ctx.room.state.gameIndex, 0, "胜方不能推进到下一局");
  assert.equal(send(ctx.room, ctx.A, { type: "next-game" }).error?.code, "unknown-type", "旧的 next-game 消息已取消");
  // 败方 A 选红。
  assert.ok(send(ctx.room, ctx.A, { type: "choose-side", side: "red" }).changed);
  assert.equal(ctx.room.state.gameIndex, 1);
  assert.deepEqual(R.currentGame(ctx.room.state).sides, { blue: "B", red: "A" });
  assert.equal(onTurn(ctx), ctx.B, "换边后蓝方第一手轮到 B");
  assert.equal(ctx.room.undo.length, 0, "进入新局后不能撤回上一局");
});

test("换边后对手能选我上局用过的英雄（G2 无法选英雄 bug 回归）", () => {
  const ctx = seated(0, "red"); // G1：A 执红
  finish(ctx);
  const aG1 = ctx.room.state.games[0]!.red.picks.map((p) => p.hero!);
  send(ctx.room, ctx.A, { type: "set-winner", winner: "B" });
  send(ctx.room, ctx.A, { type: "choose-side", side: "blue" }); // G2：A 执蓝，B 执红
  while (!(R.currentStep(ctx.room.state)!.type === "pick" && R.currentStep(ctx.room.state)!.team === "red")) {
    const hero = R.legalHeroes(ctx.room.state).find((h) => !aG1.includes(h))!;
    assert.ok(act(ctx.room, onTurn(ctx), hero).changed);
  }
  assert.equal(onTurn(ctx), ctx.B);
  assert.ok(act(ctx.room, ctx.B, aG1[0]).changed, "B 应该能选 A 在 G1 用过的英雄");
});

test("完整 BO7 联机：分路只能改自己队，比分到 4 胜结束，可以开新一轮", () => {
  const ctx = seated();
  const winners = ["A", "B", "A", "B", "A", "B", "A"] as const;
  winners.forEach((w, i) => {
    finish(ctx);
    const myColor = R.colorOf(R.currentGame(ctx.room.state), "A");
    assert.ok(send(ctx.room, ctx.A, { type: "lane", pickIndex: 0, lane: "roam" }).changed);
    assert.equal(R.currentGame(ctx.room.state)[myColor].picks[0]!.lane, "roam");
    assert.ok(send(ctx.room, ctx.A, { type: "set-winner", winner: w }).changed);
    if (i < 6) {
      const loser = w === "A" ? ctx.B : ctx.A;
      assert.ok(send(ctx.room, loser, { type: "choose-side", side: i % 2 ? "blue" : "red" }).changed);
    }
  });
  assert.deepEqual(R.phaseOf(ctx.room.state), { kind: "over", champion: "A" });
  assert.equal(R.currentGame(ctx.room.state).mode, "peak");
  assert.ok(send(ctx.room, ctx.B, { type: "new-series" }).changed);
  assert.equal(ctx.room.state.gameIndex, 0);
  assert.equal(ctx.room.state.teams.A.name, "星辰");
});

test("撤销要对方同意；拒绝、收回、自己批准都按规则处理", () => {
  const ctx = seated();
  assert.equal(send(ctx.room, ctx.A, { type: "undo-request" }).error?.code, "nothing-to-undo");
  act(ctx.room, onTurn(ctx), "廉颇");
  assert.ok(send(ctx.room, ctx.A, { type: "undo-request" }).changed);
  assert.equal(act(ctx.room, onTurn(ctx)).error?.code, "undo-pending");
  assert.equal(send(ctx.room, ctx.A, { type: "undo-respond", accept: true }).error?.code, "self-approve");
  assert.ok(send(ctx.room, ctx.B, { type: "undo-respond", accept: false }).changed);
  assert.equal(R.currentGame(ctx.room.state).blue.bans[0], "廉颇");
  send(ctx.room, ctx.A, { type: "undo-request" });
  assert.ok(send(ctx.room, ctx.A, { type: "undo-respond", accept: false }).changed, "申请人可以收回");
  send(ctx.room, ctx.A, { type: "undo-request" });
  assert.ok(send(ctx.room, ctx.B, { type: "undo-respond", accept: true }).changed);
  assert.equal(R.currentGame(ctx.room.state).blue.bans[0], null);
});

test("计时：双方入座才开始；超时 Ban 作废、Pick 随机；撤销待定时暂停", () => {
  const room = createRoom({ code: "ABC234", now: 0, turnSeconds: 30 });
  handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "A", protocol: P }, 0);
  assert.equal(room.deadline, null);
  handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.B, seat: "B", protocol: P }, 0);
  assert.equal(room.deadline, 30_000);
  assert.equal(handleDeadline(room, 29_999).changed, false);
  assert.ok(handleDeadline(room, 30_000).changed);
  assert.equal(R.currentGame(room.state).blue.bans[0], null);
  for (let i = 0; i < 3; i++) handleDeadline(room, room.deadline!);
  const pick = handleDeadline(room, room.deadline!);
  assert.ok(pick.changed && R.currentGame(room.state).blue.picks[0]!.hero);
  handleMessage(room, { clientId: IDS.A, seat: "A" }, { type: "undo-request" }, 40_000);
  assert.equal(room.deadline, null);
  assert.ok(nextAlarmAt(room) > room.updatedAt + ROOM_TTL_MS);
});

test("建房限流：同一地址每分钟最多 10 次", () => {
  let hits: number[] = [];
  for (let i = 0; i < 10; i++) {
    const v = allowRoomCreate(hits, 1000 + i);
    assert.ok(v.ok);
    hits = v.hits;
  }
  assert.equal(allowRoomCreate(hits, 2000).ok, false);
  assert.ok(allowRoomCreate(hits, 70_000).ok);
});

test("旧房间迁移：按颜色存的席位改成队伍，旧状态升到 v4", () => {
  const old = {
    code: "ABC234", createdAt: 0, updatedAt: 0, version: 2, settings: { turnSeconds: 0 },
    seats: { blue: { clientId: IDS.A, name: "星辰" }, red: { clientId: IDS.B, name: "夜雨" } },
    state: { version: 3, gameIndex: 0, teams: { blueName: "星辰", redName: "夜雨" }, games: [{ stepIndex: 0 }] },
    undo: [], pendingUndo: null, deadline: null, recentActions: [],
  };
  const room = migrateRoom(old);
  assert.equal(room.seats.A!.name, "星辰");
  assert.equal((room.seats as any).blue, undefined);
  assert.equal(room.state.version, 4);
  assert.equal(room.settings.firstSide, "blue");
});

test("非法状态不会落盘", () => {
  const ctx = seated();
  finish(ctx);
  send(ctx.room, ctx.A, { type: "set-winner", winner: "A" });
  ctx.room.state.games[1]!.stepIndex = 20; // 人为制造坏数据
  const snapshot = JSON.stringify(ctx.room.state);
  assert.equal(send(ctx.room, ctx.B, { type: "choose-side", side: "blue" }).error?.code, "invalid-state");
  assert.equal(JSON.stringify(ctx.room.state), snapshot);
});

test("房间功能：建房时定；开局前房主可以随便改；开局后只能关不能开；只有房主能改", () => {
  const room = createRoom({ code: "ABC234", now: 0, features: { review: false, pool: true, junk: 1 } });
  assert.deepEqual(room.settings.features, { review: false, pool: true });
  assert.deepEqual(createRoom({ code: "ABC234", now: 0, features: "乱写" }).settings.features, { review: true, pool: true });
  const A: Conn = { clientId: IDS.A, seat: "A" };
  const B: Conn = { clientId: IDS.B, seat: "B" };
  handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.A, seat: "A", protocol: P }, 1);
  // 对手还没进来也能改；开局前可以打开。
  assert.ok(handleMessage(room, A, { type: "set-features", features: { review: true } }, 2).changed);
  assert.equal(room.settings.features.review, true);
  handleMessage(room, { clientId: null, seat: null }, { type: "join", clientId: IDS.B, seat: "B", protocol: P }, 3);
  assert.equal(handleMessage(room, B, { type: "set-features", features: { pool: false } }, 4).error?.code, "not-host");
  assert.ok(handleMessage(room, A, { type: "set-features", features: { pool: false } }, 5).changed, "开局前可以关");
  assert.ok(handleMessage(room, A, { type: "set-features", features: { pool: true } }, 6).changed, "开局前可以再开");
  // 第一手之后算开局。
  assert.ok(handleMessage(room, A, { type: "act", hero: "廉颇", version: room.version }, 7).changed);
  assert.ok(handleMessage(room, A, { type: "set-features", features: { pool: false } }, 8).changed, "开局后可以关");
  const reopen = handleMessage(room, A, { type: "set-features", features: { pool: true } }, 9);
  assert.equal(reopen.error?.code, "feature-locked", "开局后不能再开");
  assert.equal(room.settings.features.pool, false);
  assert.equal(handleMessage(room, A, { type: "set-features", features: { pool: false } }, 10).changed, false, "没变化不广播");
  assert.deepEqual(publicView(room, 0).settings.features, { review: true, pool: false });
});

test("旧房间迁移时补上功能开关", () => {
  const room = migrateRoom({ code: "ABC234", createdAt: 0, updatedAt: 0, version: 1, settings: { turnSeconds: 30 }, seats: { A: null, B: null }, state: {}, undo: [], pendingUndo: null, deadline: null, recentActions: [] });
  assert.deepEqual(room.settings.features, { review: true, pool: true });
});
