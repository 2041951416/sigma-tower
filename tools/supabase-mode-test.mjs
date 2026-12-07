import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9335;
const USER_DATA = "C:\\Users\\20419\\AppData\\Local\\Temp\\edge-supabase-sigma";
try { rmSync(USER_DATA, { recursive: true, force: true }); } catch {}

const proc = spawn(EDGE, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${USER_DATA}`,
  "--window-size=1440,1200",
  "http://127.0.0.1:8765/"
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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || "eval error");
  return r.result?.value;
};
await send("Runtime.enable");
await send("Page.enable");
for (let i = 0; i < 60; i += 1) {
  if (await evalJs("document.querySelectorAll('.user-card').length === 2")) break;
  await wait(200);
}

console.log("supabase global:", await evalJs("typeof window.supabase?.createClient"));
await evalJs(`localStorage.setItem('sigma-tower-supabase', JSON.stringify({
  url: 'https://example.supabase.co',
  key: 'fake-key-for-ui-test-1234567890'
})); location.reload();`);

let sawOnboarding = false;
for (let i = 0; i < 50; i += 1) {
  if (await evalJs("!!document.querySelector('.onboarding-card')")) { sawOnboarding = true; break; }
  await wait(250);
}
console.log("onboarding rendered:", sawOnboarding);
console.log("onboarding title:", await evalJs("document.querySelector('.onboarding-card h1')?.textContent"));
console.log("error text:", await evalJs("document.querySelector('.onboarding-error')?.textContent || '(none yet)'"));
console.log("submit disabled:", await evalJs("document.querySelector('[data-action=\"onboard-submit\"]')?.disabled"));
await wait(3000);
console.log("error text after retry:", await evalJs("document.querySelector('.onboarding-error')?.textContent || '(none)'"));
console.log("submit disabled after:", await evalJs("document.querySelector('[data-action=\"onboard-submit\"]')?.disabled"));
console.log("mode label:", await evalJs("document.querySelector('#modeLabel')?.textContent"));

const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(
  "C:\\Users\\20419\\sigma-tower\\preview-onboarding.png",
  Buffer.from(shot.data, "base64")
);
console.log("screenshot saved: preview-onboarding.png");
ws.close();
proc.kill();
