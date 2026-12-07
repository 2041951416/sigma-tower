import { spawn } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9333;
const USER_DATA = "C:\\Users\\20419\\AppData\\Local\\Temp\\edge-smoke-sigma";
const URL = "http://127.0.0.1:8765/?demo=1";

try { rmSync(USER_DATA, { recursive: true, force: true }); } catch {}

const proc = spawn(
  EDGE,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${USER_DATA}`,
    "--window-size=1440,2200",
    URL
  ],
  { stdio: "ignore" }
);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPageTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const pages = await res.json();
      const page = pages.find((p) => p.type === "page" && p.url.includes("127.0.0.1:8765"));
      if (page?.webSocketDebuggerUrl) return page;
    } catch {}
    await wait(250);
  }
  throw new Error("CDP page target not found");
}

const page = await getPageTarget();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
};

function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const res = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text || "Runtime exception");
  }
  return res.result?.value;
}

await send("Runtime.enable");
await send("Page.enable");

for (let i = 0; i < 60; i += 1) {
  const ready = await evalJs(
    "document.readyState === 'complete' && document.querySelectorAll('.user-card').length === 2"
  );
  if (ready) break;
  await wait(200);
}

const log = (label, value) => console.log(`${label}: ${value}`);

log("title", await evalJs("document.title"));
log("briefing", await evalJs("document.querySelector('#briefingTitle')?.textContent"));
log("cards", await evalJs("document.querySelectorAll('.user-card').length"));
log("checkin buttons", await evalJs("document.querySelectorAll('.checkin-btn').length"));
log("me status before", await evalJs("document.querySelector('.user-card.is-me .status-pill')?.textContent"));

await evalJs("document.querySelector('[data-action=\"quick-checkin\"][data-status=\"sigma\"]')?.click()");
await wait(250);
log("result modal", await evalJs("document.querySelector('.modal h2')?.textContent"));
log("result body", await evalJs("document.querySelector('.result-body')?.textContent"));
log("result stats", await evalJs("document.querySelector('.result-stats')?.innerText.replace(/\\n/g,' | ')"));

await evalJs(
  "const t=document.querySelector('#noteInput'); if(t){t.value='今晚早点睡'; document.querySelector('[data-action=\"save-note\"]')?.click();}"
);
await wait(200);
await evalJs("document.querySelector('[data-action=\"close-modal\"]')?.click()");
await wait(150);
log("me status after", await evalJs("document.querySelector('.user-card.is-me .status-pill')?.textContent"));
log("me streak after", await evalJs("document.querySelector('.user-card.is-me .streak-number')?.innerText"));

await evalJs("document.querySelector('.seg-btn[data-user=\"u2\"]')?.click()");
await wait(200);
log("current view", await evalJs("document.querySelector('.checkin-head h2')?.textContent"));
log("partner nudge exists", await evalJs("!!document.querySelector('[data-action=\"nudge\"][data-user=\"u1\"]')"));

await evalJs("document.querySelector('[data-action=\"nudge\"][data-user=\"u1\"]')?.click()");
await wait(150);
log("nudge modal", await evalJs("document.querySelector('.modal h2')?.textContent"));
await evalJs("document.querySelector('[data-action=\"send-nudge\"]')?.click()");
await wait(200);
log("feed top", await evalJs("document.querySelector('#feedList')?.innerText.split('\\n').slice(0,4).join(' / ')"));

const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(
  "C:\\Users\\20419\\sigma-tower\\preview-interaction.png",
  Buffer.from(shot.data, "base64")
);
console.log("screenshot saved: preview-interaction.png");

// Single-member room path: waiting for a partner should render gracefully.
await evalJs(`(() => {
  const s = JSON.parse(localStorage.getItem('sigma-tower-v1'));
  s.users = s.users.filter((u) => u.id === 'u1');
  s.checkins = s.checkins.filter((c) => c.userId === 'u1');
  s.nudges = [];
  localStorage.setItem('sigma-tower-v1', JSON.stringify(s));
  sessionStorage.setItem('sigma-tower-identity', 'u1');
  location.reload();
})()`);
for (let i = 0; i < 40; i += 1) {
  const ready = await evalJs("document.querySelectorAll('.user-card').length >= 1");
  if (ready) break;
  await wait(200);
}
log("single briefing", await evalJs("document.querySelector('#briefingTitle')?.textContent"));
log("waiting card", await evalJs("!!document.querySelector('.waiting-card')"));
log("duo days (solo)", await evalJs("document.querySelector('#duoDays')?.textContent"));

ws.close();
proc.kill();
