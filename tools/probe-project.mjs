import { spawn } from "node:child_process";
import { rmSync } from "node:fs";

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
const APP = process.env.APP_URL || "http://127.0.0.1:8765/";
if (!URL || !KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_ANON_KEY env vars first.");
  process.exit(1);
}

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9336;
const USER_DATA = "C:\\Users\\20419\\AppData\\Local\\Temp\\edge-probe-sigma";
try { rmSync(USER_DATA, { recursive: true, force: true }); } catch {}

const proc = spawn(EDGE, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${USER_DATA}`,
  "--window-size=1440,1200",
  APP
], { stdio: "ignore" });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
let lastPages = [];
for (let i = 0; i < 160; i += 1) {
  try {
    const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    lastPages = pages;
    const host = new URL(APP).host;
    page =
      pages.find((p) => p.url?.includes(host) && p.webSocketDebuggerUrl) ||
      pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
    if (page?.webSocketDebuggerUrl) break;
  } catch {}
  await wait(250);
}
if (!page) {
  console.error("No page target. Targets:", lastPages.map((p) => p.url));
  process.exit(1);
}
console.log("page target:", page.url);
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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || "eval error");
  return r.result?.value;
};
await send("Runtime.enable");
await send("Page.enable");
for (let i = 0; i < 60; i += 1) {
  if (await evalJs("document.querySelectorAll('.user-card').length === 2")) break;
  await wait(200);
}

await evalJs(`localStorage.setItem('sigma-tower-supabase', ${JSON.stringify(
  JSON.stringify({ url: URL, key: KEY })
)}); localStorage.removeItem('sigma-tower-demo'); location.reload();`);

for (let i = 0; i < 80; i += 1) {
  if (await evalJs("!!document.querySelector('.onboarding-card')")) break;
  await wait(250);
}
console.log("onboarding rendered:", await evalJs("!!document.querySelector('.onboarding-card')"));
console.log("initial error:", await evalJs("document.querySelector('.onboarding-error')?.textContent || '(none)'"));
console.log("submit disabled:", await evalJs("document.querySelector('[data-action=\"onboard-submit\"]')?.disabled"));

// Let auth finish (or fail)
for (let i = 0; i < 60; i += 1) {
  const state = await evalJs(`({
    disabled: document.querySelector('[data-action="onboard-submit"]')?.disabled,
    err: document.querySelector('.onboarding-error')?.textContent || ''
  })`);
  if (!state.disabled || state.err) break;
  await wait(300);
}
console.log("after auth error:", await evalJs("document.querySelector('.onboarding-error')?.textContent || '(none)'"));
console.log("after auth disabled:", await evalJs("document.querySelector('[data-action=\"onboard-submit\"]')?.disabled"));

// Switch to join tab, then probe with a deliberately invalid room code.
await evalJs("document.querySelector('[data-action=\"onboard-tab\"][data-tab=\"join\"]')?.click()");
await wait(150);
await evalJs(`(() => {
  const n = document.querySelector('#onboardName');
  const c = document.querySelector('#onboardCode');
  if (n) n.value = 'Probe';
  if (c) c.value = 'INVALID1';
  document.querySelector('[data-action="onboard-submit"]')?.click();
})()`);
for (let i = 0; i < 60; i += 1) {
  const err = await evalJs("document.querySelector('.onboarding-error')?.textContent || ''");
  if (err && !err.includes("正在")) {
    console.log("join probe error:", err);
    break;
  }
  await wait(300);
}
console.log("final submit disabled:", await evalJs("document.querySelector('[data-action=\"onboard-submit\"]')?.disabled"));
console.log("mode label:", await evalJs("document.querySelector('#modeLabel')?.textContent"));

ws.close();
proc.kill();
