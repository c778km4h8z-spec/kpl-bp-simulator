import { render } from "preact";
import * as R from "../shared/rules.ts";
import { Root } from "./ui/App.tsx";
import { getState, setState } from "./store.ts";
import { connect, testHooks } from "./online.ts";
import "./styles.css";

const params = new URLSearchParams(location.search);

// 测试接口只在 ?test=1 时挂出来。
if (params.has("test")) Object.assign(window, { __KPL__: { getState, setState, testHooks, R } });

// 打开邀请链接：存过队名就直接进，没存过先问一下名字。
const code = (params.get("room") || "").toUpperCase();
if (/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
  if (getState().prefs.name) connect(code, "auto");
  else setState({ dialog: { kind: "join", code } });
}

render(<Root />, document.getElementById("app")!);
