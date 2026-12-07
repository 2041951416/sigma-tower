/**
 * End-to-end Supabase test with two isolated browser profiles.
 *
 * Prereqs:
 *   - config.js points at the real Supabase project
 *   - supabase-schema.sql has been executed
 *   - Anonymous sign-ins are enabled
 *   - local static server on http://127.0.0.1:8765
 *
 * Run: node tools/e2e-supabase.mjs
 */
import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const APP = "http://127.0.0.1:8765/";
const STAMP = Date.now().toString().slice(-6);
const NAME_A = `E2E-A-${STAMP}`;
const NAME_B = `E2E-B-${STAMP}`;

class Browser {
  constructor(label, port) {
    this.label = label;
    this.port = port;
    this.userData = `C:\\Users\\20419\\AppData\\Local\\Temp\\edge-e2e-${label}-${STAMP}`;
    this.proc = null;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
  }

  async start() {
    try { rmSync(this.userData, { recursive: true, force: true }); } catch {}
    this.proc = spawn(EDGE, [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.userData}`,
      "--window-size=1280,1200",
      APP
    ], { stdio: "ignore" });

    let page;
    for (let i = 0; i < 100; i += 1) {
      try {
        const pages = await (await fetch(`http://127.0.0.1:${this.port}/json`)).json();
        page = pages.find((p) => p.type === "page" && p.url.includes("8765"));
        if (page?.webSocketDebuggerUrl) break;
      } catch {}
      await wait(250);
    }
    if (!page) throw new Error(`${this.label}: page target not found`);

    this.ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      }
    };
    await this.send("Runtime.enable");
    await this.send("Page.enable");
    await this.waitFor("document.readyState === 'complete'", 20000);
    return this;
  }

  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (r.exceptionDetails) throw new Error(`${this.label}: ${r.exceptionDetails.text}`);
    return r.result?.value;
  }

  async waitFor(expression, timeout = 30000, interval = 250) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await this.eval(expression);
        if (last) return last;
      } catch {}
      await wait(interval);
    }
    const err = await this.eval(
      "document.querySelector('.onboarding-error')?.textContent || document.body.innerText.slice(0,300)"
    ).catch(() => "");
    throw new Error(`${this.label}: timeout waiting for ${expression} — ${err}`);
  }

  async click(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)})?.click()`);
  }

  async setValue(selector, value) {
    return this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
  }

  async text(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() || ''`);
  }

  async shot(path) {
    const r = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path, Buffer.from(r.data, "base64"));
  }

  stop() {
    try { this.ws?.close(); } catch {}
    try { this.proc?.kill(); } catch {}
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitOnboardingReady(b, timeout = 60000) {
  await b.waitFor("!!document.querySelector('.onboarding-card')", 30000);
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const state = await b.eval(`({
      disabled: document.querySelector('[data-action="onboard-submit"]')?.disabled,
      err: document.querySelector('.onboarding-error')?.textContent || ''
    })`);
    if (state.err) throw new Error(`${b.label}: onboarding error — ${state.err}`);
    if (!state.disabled) return;
    await wait(300);
  }
  throw new Error(`${b.label}: onboarding stayed disabled (auth timeout)`);
}

const results = [];
const pass = (name, extra = "") => {
  results.push({ name, ok: true, extra });
  console.log(`PASS  ${name}${extra ? " — " + extra : ""}`);
};
const warn = (name, extra = "") => {
  results.push({ name, ok: false, extra });
  console.log(`WARN  ${name}${extra ? " — " + extra : ""}`);
};

const A = new Browser("A", 9341);
const B = new Browser("B", 9342);

try {
  console.log("Starting two isolated browsers…");
  await A.start();
  await wait(800);
  await B.start();

  await waitOnboardingReady(A);
  await waitOnboardingReady(B);
  pass("匿名登录 A/B", "两个独立浏览器均拿到 Supabase 匿名会话");

  await A.setValue("#onboardName", NAME_A);
  await A.setValue("#onboardEmoji", "🦍");
  await A.click('[data-action="onboard-submit"]');
  await A.waitFor(
    "document.querySelectorAll('.user-card').length >= 1 && document.querySelector('#roomCodeTop')?.textContent.trim() !== '—'",
    60000
  );
  const roomCode = await A.text("#roomCodeTop");
  pass("创建房间", `room code = ${roomCode}`);
  await A.shot("C:\\Users\\20419\\sigma-tower\\e2e-A-room.png");

  await B.click('[data-action="onboard-tab"][data-tab="join"]');
  await B.waitFor("!!document.querySelector('#onboardCode')", 10000);
  await B.setValue("#onboardName", NAME_B);
  await B.setValue("#onboardEmoji", "🐧");
  await B.setValue("#onboardCode", roomCode);
  await B.click('[data-action="onboard-submit"]');
  await B.waitFor("document.querySelectorAll('.user-card').length === 2", 60000);
  pass("加入房间", `${NAME_B} 加入 ${roomCode}`);

  // Let both realtime channels finish their handshake before checking in.
  await A.waitFor("window.__sigmaRealtimeStatus === 'SUBSCRIBED'", 20000).catch(() => {});
  await B.waitFor("window.__sigmaRealtimeStatus === 'SUBSCRIBED'", 20000).catch(() => {});
  console.log("realtime A:", await A.eval("window.__sigmaRealtimeStatus"));
  console.log("realtime B:", await B.eval("window.__sigmaRealtimeStatus"));

  let membersRealtime = true;
  try {
    await A.waitFor("document.querySelectorAll('.user-card').length === 2", 20000);
    pass("Realtime members", "A 端实时看到队友加入");
  } catch {
    membersRealtime = false;
    warn("Realtime members", "20s 内未实时更新，尝试刷新");
  }
  if (!membersRealtime) {
    await A.eval("location.reload()");
    await A.waitFor("document.querySelectorAll('.user-card').length === 2", 30000);
    warn("Realtime members (fallback)", "刷新后能看到队友，说明数据同步正常但实时事件可能未开");
  }

  await A.click('[data-action="quick-checkin"][data-status="sigma"]');
  await A.waitFor("!!document.querySelector('.result-title')", 30000);
  const memeTitle = await A.text(".result-title");
  await A.click('[data-action="close-modal"]');
  await A.waitFor(
    `[...document.querySelectorAll('.user-card')].some(c => c.innerText.includes(${JSON.stringify(NAME_A)}) && c.querySelector('.status-pill')?.innerText.includes('西格玛'))`,
    30000
  );
  pass("A 打卡西格玛", memeTitle);

  let checkinRealtime = true;
  try {
    await B.waitFor(
      `[...document.querySelectorAll('.user-card')].some(c => c.innerText.includes(${JSON.stringify(NAME_A)}) && c.querySelector('.status-pill')?.innerText.includes('西格玛'))`,
      20000
    );
    pass("Realtime checkins", "B 端实时看到 A 的西格玛状态");
  } catch {
    checkinRealtime = false;
    warn("Realtime checkins", "20s 内未实时更新");
  }
  if (!checkinRealtime) {
    await B.eval("location.reload()");
    await B.waitFor(
      `[...document.querySelectorAll('.user-card')].some(c => c.innerText.includes(${JSON.stringify(NAME_A)}) && c.querySelector('.status-pill')?.innerText.includes('西格玛'))`,
      30000
    );
    warn("Realtime checkins (fallback)", "刷新后能看到打卡，数据正常");
  }
  await B.shot("C:\\Users\\20419\\sigma-tower\\e2e-B-sees-checkin.png");

  await B.eval(`(() => {
    const card = [...document.querySelectorAll('.user-card')].find(c => c.innerText.includes(${JSON.stringify(NAME_A)}));
    card?.querySelector('[data-action="nudge"]')?.click();
  })()`);
  await B.waitFor("document.querySelector('.modal h2')?.textContent.includes('支援')", 10000);
  await B.click('[data-action="send-nudge"]');
  await B.waitFor("!document.querySelector('.modal')", 10000);
  pass("B 发送支援");

  try {
    await A.waitFor("document.querySelector('#feedList')?.innerText.includes(" + JSON.stringify(NAME_B) + ")", 20000);
    pass("Realtime nudges", "A 端实时收到支援");
  } catch {
    warn("Realtime nudges", "20s 内未实时看到支援");
  }

  await A.shot("C:\\Users\\20419\\sigma-tower\\e2e-A-final.png");

  console.log("\nRoom code for cleanup:", roomCode);
  console.log("Cleanup SQL (run in Supabase SQL Editor):");
  console.log(`  delete from public.rooms where code = '${roomCode}';`);
} catch (err) {
  console.error("\nE2E FAILED:", err.message);
  try { await A.shot("C:\\Users\\20419\\sigma-tower\\e2e-A-failure.png"); } catch {}
  try { await B.shot("C:\\Users\\20419\\sigma-tower\\e2e-B-failure.png"); } catch {}
  try {
    console.error("A onboarding error:", await A.text(".onboarding-error"));
    console.error("B onboarding error:", await B.text(".onboarding-error"));
  } catch {}
  for (const b of [A, B]) {
    try {
      const diag = await b.eval(`({
        ready: document.readyState,
        errors: window.__sigmaErrors || [],
        config: window.APP_CONFIG || null,
        supabaseGlobal: typeof window.supabase,
        createClient: typeof window.supabase?.createClient,
        scripts: [...document.scripts].map(s => s.src || 'inline').slice(-5),
        onboardingRoot: !!document.querySelector('#onboardingRoot'),
        onboardingCard: !!document.querySelector('.onboarding-card')
      })`);
      console.error(`${b.label} diag:`, JSON.stringify(diag));
    } catch (e) {
      console.error(`${b.label} diag failed:`, e.message);
    }
  }
} finally {
  A.stop();
  B.stop();
}
