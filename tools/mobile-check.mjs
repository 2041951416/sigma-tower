import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9334;
const USER_DATA = "C:\\Users\\20419\\AppData\\Local\\Temp\\edge-mobile-sigma";
try { rmSync(USER_DATA, { recursive: true, force: true }); } catch {}

const proc = spawn(EDGE, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${USER_DATA}`,
  "--window-size=390,2400",
  "http://127.0.0.1:8765/?demo=1"
], { stdio: "ignore" });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 80; i += 1) {
  try {
    const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    page = pages.find((p) => p.type === "page" && p.url.includes("8765"));
    if (page?.webSocketDebuggerUrl) break;
  } catch {}
  await wait(250);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.value;
};
await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 2400,
  deviceScaleFactor: 2,
  mobile: true
});
await send("Page.reload", { ignoreCache: true });
for (let i = 0; i < 60; i += 1) {
  if (await evalJs("document.querySelectorAll('.user-card').length === 2")) break;
  await wait(200);
}
const info = await evalJs(`(() => {
  const q = (s) => document.querySelector(s);
  const rect = (s) => { const el=q(s); if(!el) return null; const r=el.getBoundingClientRect(); return {left:r.left,right:r.right,width:r.width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}; };
  return {
    innerWidth: window.innerWidth,
    outerWidth: window.outerWidth,
    dpr: window.devicePixelRatio,
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    app: rect('.app'),
    topbar: rect('.topbar'),
    hero: rect('.hero'),
    briefing: rect('.briefing'),
    combo: rect('.combo'),
    duoGrid: rect('.duo-grid'),
    userCard: rect('.user-card'),
    checkin: rect('.checkin'),
    checkinBtn: rect('.checkin-btn'),
    history: rect('.history'),
    heatScroll: rect('.heatmap-scroll'),
    heatGrid: rect('.heatmap-grid'),
    feed: rect('.feed')
  };
})()`);
console.log(JSON.stringify(info, null, 2));
const diag = await evalJs(`(() => {
  const s = JSON.parse(localStorage.getItem('sigma-tower-v1'));
  const days = s.checkins.map((c) => c.day).sort();
  return {
    minDay: days[0],
    maxDay: days[days.length - 1],
    n: s.checkins.length,
    firstCells: [...document.querySelectorAll('.heat-cell')].slice(0, 8).map((e) => e.className)
  };
})()`);
console.log("state diag:", JSON.stringify(diag));
const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
writeFileSync("C:\\Users\\20419\\sigma-tower\\preview-mobile.png", Buffer.from(shot.data, "base64"));
console.log("screenshot saved");
ws.close();
proc.kill();
