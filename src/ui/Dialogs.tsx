import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import * as R from "../../shared/rules.ts";
import { FEATURE_NAMES, TURN_SECONDS_OPTIONS, type RoomFeatures } from "../../shared/protocol.ts";
import type { Color } from "../../shared/types.ts";
import { draftStarted, myTeam, seriesOf } from "../derive.ts";
import { setState, toast, useApp, type Dialog } from "../store.ts";
import { importJson, renameTeam, setRoomFeature } from "../actions.ts";
import { connect, createRoom, inviteUrl, leave, onlineAvailable } from "../online.ts";
import { setVolume } from "../music.ts";

const close = () => setState({ dialog: null });

function Sheet({ title, children, wide = false }: { title: string; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // 用 useLayoutEffect：弹窗一画出来就能按 Esc 关掉。useEffect 要等下一帧才挂监听，刚打开就按 Esc 会没反应。
  useLayoutEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>("input, button.btn-gold, button");
    first?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  return (
    <div class="backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div class="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} class={o.value === value ? "on" : ""} onClick={() => onChange(o.value)} type="button">
          {o.label}
        </button>
      ))}
    </div>
  );
}

function NameField({ value, onInput }: { value: string; onInput: (v: string) => void }) {
  return (
    <label class="field">
      <span>你的队名</span>
      <input class="search" maxLength={18} value={value} placeholder="比如：AG超玩会" onInput={(e) => onInput((e.target as HTMLInputElement).value)} />
    </label>
  );
}

const FEATURE_HINTS: Record<keyof RoomFeatures, string> = {
  review: "BP 结束后按职业赛数据点评每一手",
  pool: "英雄卡上的版本强度标记，预选时的职业赛 BP 率",
};

/** 一个功能开关。disabled 时显示原因。 */
function FeatureSwitch({ k, checked, disabled, reason, onChange }: { k: keyof RoomFeatures; checked: boolean; disabled?: boolean; reason?: string; onChange: (v: boolean) => void }) {
  return (
    <label class={`switch ${disabled ? "locked" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <span>
        <strong>{FEATURE_NAMES[k]}</strong>
        <small>{reason ?? FEATURE_HINTS[k]}</small>
      </span>
    </label>
  );
}

function saveName(name: string): void {
  const clean = R.cleanName(name, "");
  setState((s) => ({ prefs: { ...s.prefs, name: clean } }));
}

function OnlineDialog() {
  const prefs = useApp((s) => s.prefs);
  const [name, setName] = useState(prefs.name);
  const [side, setSide] = useState<Color>("blue");
  const [seconds, setSeconds] = useState<number>(30);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [features, setFeatures] = useState<RoomFeatures>({ review: prefs.review, pool: prefs.pool });

  if (!onlineAvailable()) {
    return (
      <Sheet title="联机对战">
        <p>联机需要服务器。打开部署好的网站（kpl.studywam.com），或者在项目里运行 <code>npm run dev</code> 后用本地地址打开。</p>
        <p>直接双击打开的本地文件只能单机。</p>
        <div class="actions"><button class="btn" onClick={close}>知道了</button></div>
      </Sheet>
    );
  }
  const join = () => {
    const m = code.trim().match(/[?&]room=([A-Za-z0-9]{6})/);
    const c = (m ? m[1]! : code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (c.length !== 6) return toast("房间号是 6 位");
    saveName(name);
    close();
    connect(c, "auto");
  };
  return (
    <Sheet title="联机对战" wide>
      <p class="lead">和朋友各管一边打完 BO7。服务器当裁判：只有轮到的一方能选，撤销要对方同意，输的一方选下一局的边。</p>
      <NameField value={name} onInput={setName} />
      <div class="online-grid">
        <section class="online-card">
          <h3>开房间</h3>
          <div class="field"><span>第一局我方</span>
            <Segmented label="第一局我方" value={side} onChange={setSide} options={[{ value: "blue", label: "执蓝" }, { value: "red", label: "执红" }]} />
          </div>
          <div class="field"><span>每步限时</span>
            <Segmented label="每步限时" value={seconds} onChange={setSeconds} options={TURN_SECONDS_OPTIONS.map((v) => ({ value: v, label: v ? `${v} 秒` : "不限" }))} />
          </div>
          <p class="hint">超时：Ban 作废，Pick 随机选一个能选的英雄。</p>
          <div class="field"><span>房间功能（BP 开始后只能关，不能再开）</span>
            {(["pool", "review"] as const).map((k) => (
              <FeatureSwitch key={k} k={k} checked={features[k]} onChange={(v) => setFeatures({ ...features, [k]: v })} />
            ))}
          </div>
          <button class="btn btn-gold" disabled={busy} onClick={async () => {
            setBusy(true);
            saveName(name);
            if (await createRoom(seconds, side, features)) setState({ dialog: { kind: "room" } });
            setBusy(false);
          }}>{busy ? "创建中…" : "创建房间"}</button>
        </section>
        <section class="online-card">
          <h3>进房间</h3>
          <label class="field"><span>房间号或邀请链接</span>
            <input class="search code" maxLength={120} value={code} placeholder="6 位房间号" onInput={(e) => setCode((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === "Enter") join(); }} />
          </label>
          <p class="hint">有空位自动坐下，满了就观战。</p>
          <button class="btn btn-blue" onClick={join}>进入房间</button>
        </section>
      </div>
      <div class="actions"><button class="btn" onClick={close}>取消</button></div>
    </Sheet>
  );
}

/** 打开邀请链接时先问名字，一键进入。 */
function JoinDialog({ code }: { code: string }) {
  const prefs = useApp((s) => s.prefs);
  const [name, setName] = useState(prefs.name);
  const go = () => { saveName(name); close(); connect(code, "auto"); };
  return (
    <Sheet title={`进入房间 ${code}`}>
      <p class="lead">朋友邀请你联机 BP。填个队名就能开始。</p>
      <NameField value={name} onInput={setName} />
      <div class="actions">
        <button class="btn" onClick={() => { close(); leave(false); }}>先不进</button>
        <button class="btn btn-gold" onClick={go}>进入房间</button>
      </div>
    </Sheet>
  );
}

function RoomDialog() {
  const online = useApp((s) => s.online);
  const series = useApp(seriesOf);
  const me = useApp(myTeam);
  if (!online) return null;
  const room = online.room;
  const url = inviteUrl(online.code);
  const game = R.currentGame(series);
  const seat = (t: "A" | "B") => {
    const info = room?.seats[t];
    const color = game.sides.blue === t ? "执蓝" : "执红";
    return (
      <li class={`seat ${info?.online ? "on" : ""}`}>
        <i class="dot" />
        <strong>{info ? info.name : "空位"}</strong>
        <span>{t} 队，本局{color}{me === t ? "（你）" : ""}</span>
        {info && !info.online && <em>离线</em>}
      </li>
    );
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("邀请链接已复制，发给对手就行");
    } catch {
      toast("复制失败，长按链接手动复制", "warn");
    }
  };
  return (
    <Sheet title={`房间 ${online.code}`}>
      {online.seat === "spectator" ? <p class="lead">你在观战。</p> : !room?.seats.B || !room?.seats.A ? <p class="lead">把链接发给对手，对方打开就能进来。</p> : null}
      <div class="invite">
        <input class="search" readOnly value={url} onFocus={(e) => (e.target as HTMLInputElement).select()} />
        <button class="btn btn-gold" onClick={copy}>复制邀请链接</button>
      </div>
      <ul class="seats">
        {seat("A")}
        {seat("B")}
      </ul>
      <RoomFeatureSwitches />
      <p class="hint">观战 {room?.spectators ?? 0} 人，每步限时 {room?.settings.turnSeconds ? `${room.settings.turnSeconds} 秒` : "不限"}。房间 24 小时没人操作会自动删除。</p>
      <div class="actions">
        <button class="btn danger" onClick={() => { close(); leave(); }}>离开房间</button>
        <button class="btn" onClick={close}>关闭</button>
      </div>
    </Sheet>
  );
}

/** 房间里的功能开关：房主开局前随便改，开局后只能关；其他人只能看。 */
function RoomFeatureSwitches() {
  const features = useApp((s) => s.online?.room?.settings.features);
  const me = useApp(myTeam);
  const started = useApp(draftStarted);
  if (!features) return null;
  const host = me === "A";
  return (
    <div class="field">
      <span>房间功能{host ? (started ? "（BP 已开始：只能关，不能再开）" : "（BP 开始前可以随意改）") : "（由房主设置）"}</span>
      {(["pool", "review"] as const).map((k) => {
        const locked = !host || (started && !features[k]);
        const reason = !host ? (features[k] ? "已开启" : "已关闭") : started && !features[k] ? "BP 已开始，关了就不能再开" : undefined;
        return <FeatureSwitch key={k} k={k} checked={features[k]} disabled={locked} reason={reason} onChange={(v) => setRoomFeature(k, v)} />;
      })}
    </div>
  );
}

function SettingsDialog() {
  const prefs = useApp((s) => s.prefs);
  const online = useApp((s) => Boolean(s.online));
  const set = (patch: Partial<typeof prefs>) => setState((s) => ({ prefs: { ...s.prefs, ...patch } }));
  return (
    <Sheet title="设置">
      {online ? (
        <RoomFeatureSwitches />
      ) : (
        <div class="field"><span>单机功能</span>
          {(["pool", "review"] as const).map((k) => (
            <FeatureSwitch key={k} k={k} checked={prefs[k]} onChange={(v) => set({ [k]: v })} />
          ))}
        </div>
      )}
      <label class="switch">
        <input type="checkbox" checked={prefs.ai} onChange={(e) => set({ ai: (e.target as HTMLInputElement).checked })} />
        <span>
          <strong>AI 教练评审</strong>
          <small>打开后，BP 结束的页面里会有「让 AI 评审这一局」按钮。只有点了按钮才会请求 DeepSeek。</small>
        </span>
      </label>
      <label class="switch">
        <input type="checkbox" checked={prefs.images} onChange={(e) => set({ images: (e.target as HTMLInputElement).checked })} />
        <span>
          <strong>显示英雄头像</strong>
          <small>关掉后只显示文字，网络差时更快。</small>
        </span>
      </label>
      <label class="field">
        <span>音乐音量 {Math.round(prefs.musicVolume * 100)}%</span>
        <input type="range" min={0} max={100} value={Math.round(prefs.musicVolume * 100)} onInput={(e) => setVolume(Number((e.target as HTMLInputElement).value) / 100)} />
      </label>
      <div class="actions"><button class="btn btn-gold" onClick={close}>完成</button></div>
    </Sheet>
  );
}

function ConfirmDialog({ d }: { d: Extract<Dialog, { kind: "confirm" }> }) {
  return (
    <Sheet title={d.title}>
      <p>{d.message}</p>
      <div class="actions">
        <button class="btn" onClick={() => { close(); d.onCancel?.(); }}>{d.cancel ?? "取消"}</button>
        <button class={`btn ${d.danger ? "danger" : "btn-gold"}`} onClick={() => { close(); d.onConfirm(); }}>{d.confirm}</button>
      </div>
    </Sheet>
  );
}

function RenameDialog({ team }: { team: "A" | "B" }) {
  const series = useApp(seriesOf);
  const [name, setName] = useState(series.teams[team].name);
  const done = () => { close(); renameTeam(team, name); };
  return (
    <Sheet title={`给 ${team} 队改名`}>
      <label class="field"><span>队名</span>
        <input class="search" maxLength={18} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === "Enter") done(); }} />
      </label>
      <div class="actions"><button class="btn" onClick={close}>取消</button><button class="btn btn-gold" onClick={done}>保存</button></div>
    </Sheet>
  );
}

function ImportDialog() {
  const [text, setText] = useState("");
  const readFile = async (file: File | undefined) => { if (file) setText(await file.text()); };
  return (
    <Sheet title="导入记录">
      <p>选一个之前导出的 JSON 文件，或者把内容粘贴进来。导入会替换当前的单机进度。</p>
      <input type="file" accept="application/json,.json" onChange={(e) => readFile((e.target as HTMLInputElement).files?.[0])} />
      <textarea class="search" rows={6} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} placeholder="{ ... }" />
      <div class="actions"><button class="btn" onClick={close}>取消</button><button class="btn btn-gold" disabled={!text.trim()} onClick={() => { if (importJson(text)) close(); }}>导入</button></div>
    </Sheet>
  );
}

export function Dialogs() {
  const dialog = useApp((s) => s.dialog);
  if (!dialog) return null;
  switch (dialog.kind) {
    case "online": return <OnlineDialog />;
    case "join": return <JoinDialog code={dialog.code} />;
    case "room": return <RoomDialog />;
    case "settings": return <SettingsDialog />;
    case "confirm": return <ConfirmDialog d={dialog} />;
    case "rename": return <RenameDialog team={dialog.team} />;
    case "import": return <ImportDialog />;
  }
}

