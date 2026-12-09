import {
  tierFor,
  sigmaLinesFor,
  takeoffLinesFor,
  SOS_LINES,
  BRIEFING_LINES,
  NUDGES,
  pick,
  fill
} from "./memes.js";

/* ------------------------------------------------------------------ */
/* Constants & state                                                   */
/* ------------------------------------------------------------------ */

const STORE_KEY = "sigma-tower-v1";
const IDENTITY_KEY = "sigma-tower-identity";
const SUPABASE_CONF_KEY = "sigma-tower-supabase";
const DEMO_FLAG_KEY = "sigma-tower-demo";
const MAX_FEED = 14;
const USER_COLORS = ["#0a84ff", "#30b0c7"];

const STATUS_META = {
  sigma: { label: "西格玛", cls: "sigma", emoji: "🛡️" },
  takeoff: { label: "起飞犯罪", cls: "takeoff", emoji: "💥" },
  sos: { label: "SOS 高危", cls: "sos", emoji: "⚠️" },
  none: { label: "待报备", cls: "none", emoji: "…" }
};

const $ = (sel, root = document) => root.querySelector(sel);

const supabaseConfig = readSupabaseConfig();
const storeMode = supabaseConfig ? "supabase" : "demo";

let supabaseClient = null;
let authUser = null;
let roomChannel = null;
let refreshTimer = null;
let roomRefreshing = false;
let pendingRefresh = false;

let onboardTab = "create";
let onboardName = "";
let onboardEmoji = "🦍";
let onboardCode = "";
let onboardBusy = false;
let onboardError = "";

let authTab = "login";
let authEmail = "";
let authPassword = "";
let authBusy = false;
let authError = "";
let authNotice = "";

let heatmapMode = (() => {
  try {
    return localStorage.getItem("sigma-tower-heatmap-mode") || "future";
  } catch {
    return "future";
  }
})();

const queryRoom = new URLSearchParams(location.search).get("room") || "";
if (queryRoom) {
  onboardTab = "join";
  onboardCode = queryRoom.trim().toUpperCase();
}

let state = storeMode === "demo" ? loadState() : emptyState();
if (storeMode === "demo") {
  try {
    // Persist the first-run seed so refresh/two tabs share the same demo data.
    if (!localStorage.getItem(STORE_KEY)) saveState();
  } catch {}
}
let currentUserId =
  storeMode === "demo"
    ? sessionStorage.getItem(IDENTITY_KEY) || state.users[0]?.id
    : null;
if (storeMode === "demo" && !state.users.some((u) => u.id === currentUserId)) {
  currentUserId = state.users[0].id;
}

/* ------------------------------------------------------------------ */
/* Date helpers                                                        */
/* ------------------------------------------------------------------ */

function formatDay(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function addDays(day, delta) {
  const d = parseDay(day);
  d.setDate(d.getDate() + delta);
  return formatDay(d);
}

function daysAgo(n) {
  return addDays(formatDay(), -n);
}

function formatDateCN(day = formatDay()) {
  const d = parseDay(day);
  const week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 周${week}`;
}

function shortDay(day) {
  const d = parseDay(day);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function relativeTime(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Date.now() - then;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  return shortDay(formatDay(new Date(then)));
}

/* ------------------------------------------------------------------ */
/* Seed / persistence                                                  */
/* ------------------------------------------------------------------ */

function emptyState() {
  return {
    version: 1,
    room: null,
    users: [],
    checkins: [],
    nudges: [],
    createdAt: new Date().toISOString()
  };
}

function readSupabaseConfig() {
  try {
    if (new URLSearchParams(location.search).get("demo") === "1") return null;
    if (localStorage.getItem(DEMO_FLAG_KEY) === "1") return null;
    const stored = JSON.parse(localStorage.getItem(SUPABASE_CONF_KEY) || "null");
    if (stored?.url && stored?.key) {
      return {
        url: String(stored.url).trim().replace(/\/+$/, ""),
        key: String(stored.key).trim()
      };
    }
  } catch {}
  const cfg = window.APP_CONFIG || {};
  // If both values are present, go live automatically. Leave them empty to
  // stay in the local demo. (The old demoMode flag is no longer required.)
  if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
    return {
      url: String(cfg.supabaseUrl).trim().replace(/\/+$/, ""),
      key: String(cfg.supabaseAnonKey).trim()
    };
  }
  return null;
}

function seedState() {
  const users = [
    { id: "u1", name: "阿伟", emoji: "🦍", color: "#c8ff4d", tag: "机长 A" },
    { id: "u2", name: "小陈", emoji: "🐧", color: "#4de1ff", tag: "机长 B" }
  ];
  const checkins = [];
  const plans = {
    u1: { takeoff: new Set([daysAgo(16), daysAgo(9)]), sos: new Set([daysAgo(6)]) },
    u2: { takeoff: new Set([daysAgo(13), daysAgo(4)]), sos: new Set() }
  };
  for (const user of users) {
    for (let offset = 30; offset >= 1; offset -= 1) {
      const day = daysAgo(offset);
      if (offset === 18 && user.id === "u2") continue;
      let status = "sigma";
      if (plans[user.id].takeoff.has(day)) status = "takeoff";
      else if (plans[user.id].sos.has(day)) status = "sos";
      checkins.push({
        id: `seed-${user.id}-${day}`,
        userId: user.id,
        day,
        status,
        note: "",
        tags: [],
        createdAt: new Date(parseDay(day).getTime() + 20 * 3600 * 1000).toISOString(),
        updatedAt: null
      });
    }
  }
  const nudgeDay = daysAgo(2);
  return {
    version: 1,
    room: { code: "SIGMA-42", name: "双人塔台", createdAt: new Date().toISOString() },
    users,
    checkins,
    nudges: [
      {
        id: "seed-nudge-1",
        fromUserId: "u2",
        toUserId: "u1",
        message: "明天复飞，塔台等你。",
        createdAt: new Date(parseDay(nudgeDay).getTime() + 21 * 3600 * 1000).toISOString()
      }
    ],
    createdAt: new Date().toISOString()
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return seedState();
    const parsed = JSON.parse(raw);
    if (!parsed?.users?.length || !Array.isArray(parsed.checkins)) return seedState();
    parsed.nudges = Array.isArray(parsed.nudges) ? parsed.nudges : [];
    parsed.room = parsed.room || { code: "SIGMA-42", name: "双人塔台" };
    return parsed;
  } catch {
    return seedState();
  }
}

function saveState() {
  if (storeMode !== "demo") return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {}
}

function resetDemo() {
  if (storeMode !== "demo") {
    toast("真实模式的数据在 Supabase，不能本地重置");
    return;
  }
  state = seedState();
  currentUserId = state.users[0].id;
  sessionStorage.setItem(IDENTITY_KEY, currentUserId);
  saveState();
  closeModal();
  render();
  toast("演示数据已重置");
}

/* ------------------------------------------------------------------ */
/* Domain helpers                                                      */
/* ------------------------------------------------------------------ */

function getUser(id) {
  return state.users.find((u) => u.id === id);
}

function getPartner(userId) {
  return state.users.find((u) => u.id !== userId) || state.users[0];
}

function getCheckin(userId, day = formatDay()) {
  return state.checkins.find((c) => c.userId === userId && c.day === day) || null;
}

function statusOf(userId, day = formatDay()) {
  return getCheckin(userId, day)?.status || "none";
}

function computeStreak(userId, endDay = formatDay()) {
  const todayCheckin = getCheckin(userId, endDay);
  if (todayCheckin?.status === "takeoff") return 0;
  let day = endDay;
  if (!todayCheckin || todayCheckin.status === "sos") {
    day = addDays(endDay, -1);
  }
  let n = 0;
  while (true) {
    const c = getCheckin(userId, day);
    if (!c) break;
    if (c.status === "sigma") {
      n += 1;
      day = addDays(day, -1);
      continue;
    }
    // SOS is a support state, not a failure: it does not break the streak.
    if (c.status === "sos") {
      day = addDays(day, -1);
      continue;
    }
    break;
  }
  return n;
}

function computeBestStreak(userId) {
  const rows = state.checkins
    .filter((c) => c.userId === userId)
    .sort((a, b) => a.day.localeCompare(b.day));
  let best = 0;
  let cur = 0;
  let prev = null;
  for (const c of rows) {
    if (c.status === "takeoff") {
      cur = 0;
      prev = c.day;
      continue;
    }
    if (c.status === "sos") {
      // grace day: neither adds nor breaks the sigma run
      prev = c.day;
      continue;
    }
    cur = prev && addDays(prev, 1) === c.day ? cur + 1 : 1;
    best = Math.max(best, cur);
    prev = c.day;
  }
  return best;
}

function duoAttendanceStreak() {
  if (state.users.length < 2) return 0;
  const t = formatDay();
  const bothToday = state.users.every((u) => getCheckin(u.id, t));
  let day = bothToday ? t : addDays(t, -1);
  let n = 0;
  while (state.users.every((u) => getCheckin(u.id, day))) {
    n += 1;
    day = addDays(day, -1);
  }
  return n;
}

function duoSigmaStreak() {
  if (state.users.length < 2) return 0;
  const t = formatDay();
  const statuses = state.users.map((u) => statusOf(u.id, t));
  if (statuses.includes("takeoff")) return 0;
  let day = statuses.every((s) => s === "sigma") ? t : addDays(t, -1);
  let n = 0;
  while (state.users.every((u) => statusOf(u.id, day) === "sigma")) {
    n += 1;
    day = addDays(day, -1);
  }
  return n;
}

function todayAttendance() {
  const t = formatDay();
  return state.users.filter((u) => getCheckin(u.id, t)).length;
}

function lastDays(userId, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const day = addDays(formatDay(), -i);
    out.push({ day, status: statusOf(userId, day) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Meme builders                                                       */
/* ------------------------------------------------------------------ */

function briefingFor() {
  const t = formatDay();
  if (state.users.length < 2) {
    const line = pick(`${t}|waiting`, BRIEFING_LINES.waiting);
    return { key: "waiting", title: line.title, body: line.body, tag: "等待队友" };
  }
  const statuses = state.users.map((u) => statusOf(u.id, t));
  const hour = new Date().getHours();
  const values = { duoDays: duoAttendanceStreak() };
  let key;

  if (statuses.includes("sos")) {
    key = "sos";
    const user = state.users.find((u) => statusOf(u.id, t) === "sos");
    values.name = user.name;
    values.other = getPartner(user.id).name;
  } else if (statuses.every((s) => s === "takeoff")) {
    key = "bothTakeoff";
  } else if (statuses.every((s) => s === "sigma")) {
    key = "bothSigma";
  } else if (statuses.includes("takeoff")) {
    key = "oneTakeoff";
    const user = state.users.find((u) => statusOf(u.id, t) === "takeoff");
    values.name = user.name;
    values.other = getPartner(user.id).name;
  } else if (statuses.includes("sigma")) {
    key = "oneSigma";
    const user = state.users.find((u) => statusOf(u.id, t) === "sigma");
    values.name = user.name;
    values.other = getPartner(user.id).name;
  } else if (hour >= 22 || hour < 3) {
    key = "lateNight";
  } else if (hour >= 6 && hour < 11) {
    key = "morning";
  } else {
    key = "none";
  }

  const line = pick(`${t}|${key}|${statuses.join("")}`, BRIEFING_LINES[key]);
  return {
    key,
    title: fill(line.title, values),
    body: fill(line.body, values),
    tag: briefingTag(key)
  };
}

function briefingTag(key) {
  return {
    none: "今日待报备",
    oneSigma: "一人已报备",
    bothSigma: "双机编队",
    oneTakeoff: "单机失联",
    bothTakeoff: "双机失联",
    sos: "高危预警",
    lateNight: "夜间警戒",
    morning: "早班机",
    waiting: "等待队友"
  }[key] || "今日空域";
}

function buildCheckinMeme(user, status, previousStreak) {
  const t = formatDay();
  if (status === "takeoff") {
    const line = pick(
      `${t}|${user.id}|takeoff|${previousStreak}`,
      takeoffLinesFor(previousStreak)
    );
    return {
      ...line,
      status,
      streak: 0,
      previousStreak,
      tier: tierFor(0)
    };
  }

  if (status === "sos") {
    const line = pick(`${t}|${user.id}|sos`, SOS_LINES);
    const streak = computeStreak(user.id, t);
    return { ...line, status, streak, tier: tierFor(streak) };
  }

  const streak = computeStreak(user.id, t);
  const line = pick(`${t}|${user.id}|sigma|${streak}`, sigmaLinesFor(streak));
  return { ...line, status, streak, tier: tierFor(streak) };
}

function checkinEvent(c) {
  const user = getUser(c.userId);
  if (!user) return null;
  if (c.status === "sigma") {
    return {
      emoji: user.emoji,
      avatarUrl: user.avatarUrl || null,
      name: user.name,
      color: user.color,
      text: "报备西格玛 +1。今日空域干净。",
      cls: "sigma",
      at: c.createdAt
    };
  }
  if (c.status === "takeoff") {
    return {
      emoji: user.emoji,
      avatarUrl: user.avatarUrl || null,
      name: user.name,
      color: user.color,
      text: "的航班坠毁。已如实报备，明天复飞。",
      cls: "takeoff",
      at: c.createdAt
    };
  }
  return {
    emoji: user.emoji,
    avatarUrl: user.avatarUrl || null,
    name: user.name,
    color: user.color,
    text: "发出 SOS。塔台已清空跑道。",
    cls: "sos",
    at: c.createdAt
  };
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function avatarMarkup(user, extraClass = "") {
  if (!user) return "…";
  if (user.avatarUrl) {
    return `<img class="${extraClass}" src="${escapeAttr(user.avatarUrl)}" alt="${escapeAttr(
      user.name || "机长"
    )} 的头像" loading="lazy" />`;
  }
  return user.emoji || "🦍";
}

function hasRoom() {
  return Boolean(state.room && state.users.length > 0);
}

function render() {
  if (storeMode === "supabase") {
    if (!authUser) {
      hideOnboarding();
      renderAuth();
      return;
    }
    if (!hasRoom()) {
      hideAuth();
      renderOnboarding();
      return;
    }
  }
  hideAuth();
  hideOnboarding();
  renderHeader();
  renderBriefing();
  renderUsers();
  renderCheckin();
  renderHeatmap();
  renderFeed();
}

function renderAuth() {
  const root = $("#authRoot");
  if (!root) return;
  hideOnboarding();
  document.body.classList.add("auth-active");
  const busy = authBusy;
  const tab = authTab;
  const disabled = busy ? "disabled" : "";
  const modeEl = $("#modeLabel");
  if (modeEl) modeEl.textContent = busy ? "Supabase · 正在连接…" : "Supabase · 登录 / 注册";

  root.innerHTML = `
    <div class="auth-backdrop">
      <div class="auth-card">
        <div class="auth-brand">
          <span class="brand-mark">◈</span>
          <div><strong>塔台</strong><span>SIGMA TOWER</span></div>
        </div>
        <h1>${tab === "login" ? "登录塔台" : "注册账号"}</h1>
        <p class="auth-lead">账号绑定你的数据。换设备登录后，房间、连击和打卡记录都会回来。</p>
        <div class="seg auth-tabs">
          <button class="seg-btn ${tab === "login" ? "active" : ""}" data-action="auth-tab" data-tab="login" ${disabled}>登录</button>
          <button class="seg-btn ${tab === "register" ? "active" : ""}" data-action="auth-tab" data-tab="register" ${disabled}>注册</button>
        </div>
        <label class="field">
          <span>邮箱</span>
          <input id="authEmail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="${escapeAttr(
            authEmail
          )}" ${disabled} />
        </label>
        <label class="field">
          <span>密码${tab === "register" ? "（至少 6 位）" : ""}</span>
          <input id="authPassword" type="password" autocomplete="${
            tab === "register" ? "new-password" : "current-password"
          }" placeholder="••••••••" value="${escapeAttr(authPassword)}" ${disabled} />
        </label>
        ${authError ? `<p class="auth-error">${escapeHtml(authError)}</p>` : ""}
        ${authNotice ? `<div class="notice ok">${escapeHtml(authNotice)}</div>` : ""}
        <button class="btn btn-primary auth-submit" data-action="auth-submit" ${disabled}>
          ${busy ? "正在连接…" : tab === "login" ? "登录" : "注册并进入"}
        </button>
        <p class="auth-foot">账号只用于你和队友的房间同步；不公开、不展示邮箱。</p>
        <button class="text-btn auth-guest" data-action="auth-guest" ${disabled}>先以游客身份体验（数据仅此设备）</button>
        <button class="text-btn auth-guest" data-action="auth-demo">回到本地演示</button>
      </div>
    </div>
  `;
}

function hideAuth() {
  const root = $("#authRoot");
  if (root) root.innerHTML = "";
  document.body.classList.remove("auth-active");
}

function captureAuthInputs() {
  const email = $("#authEmail")?.value;
  const password = $("#authPassword")?.value;
  if (email !== undefined) authEmail = email.trim();
  if (password !== undefined) authPassword = password;
}

function renderOnboarding() {
  const root = $("#onboardingRoot");
  if (!root) return;
  hideAuth();
  document.body.classList.add("onboarding-active");
  const busy = onboardBusy;
  const tab = onboardTab;
  const title = tab === "create" ? "建一座两人的塔台" : "加入队友的塔台";
  const lead =
    tab === "create"
      ? "先创建房间，把 8 位房间码发给你的搭子。"
      : "输入队友给你的 8 位房间码。";
  const disabled = busy ? "disabled" : "";

  const modeEl = $("#modeLabel");
  if (modeEl) {
    modeEl.textContent = onboardBusy
      ? "正在连接 Supabase…"
      : "Supabase · 等待进入塔台";
  }

  root.innerHTML = `
    <div class="onboarding-backdrop">
      <div class="onboarding-card glass">
        <div class="onboarding-brand">
          <span class="brand-mark">◈</span>
          <div><strong>塔台</strong><span>SIGMA TOWER</span></div>
        </div>
        <h1>${title}</h1>
        <p class="onboarding-lead">${lead}</p>
        <div class="seg onboarding-tabs">
          <button class="seg-btn ${tab === "create" ? "active" : ""}" data-action="onboard-tab" data-tab="create" ${disabled}>创建塔台</button>
          <button class="seg-btn ${tab === "join" ? "active" : ""}" data-action="onboard-tab" data-tab="join" ${disabled}>加入塔台</button>
        </div>
        ${
          tab === "join"
            ? `<label class="field"><span>房间码</span><input id="onboardCode" maxlength="8" value="${escapeAttr(
                onboardCode
              )}" placeholder="例如 ABCD1234" autocomplete="off" ${disabled}></label>`
            : ""
        }
        <div class="onboard-row">
          <label class="field"><span>你的代号</span><input id="onboardName" maxlength="12" value="${escapeAttr(
            onboardName
          )}" placeholder="阿伟" autocomplete="nickname" ${disabled}></label>
          <label class="field onboard-emoji"><span>Emoji</span><input id="onboardEmoji" maxlength="4" value="${escapeAttr(
            onboardEmoji
          )}" placeholder="🦍" ${disabled}></label>
        </div>
        ${onboardError ? `<p class="onboarding-error">${escapeHtml(onboardError)}</p>` : ""}
        <button class="btn btn-primary onboarding-submit" data-action="onboard-submit" ${disabled}>
          ${busy ? "正在建立航线…" : tab === "create" ? "创建并进入" : "加入塔台"}
        </button>
        <p class="onboarding-foot">账号或游客 · 最多两人 · 只有房间内可见</p>
        <button class="text-btn onboarding-demo" data-action="onboard-demo">先回本地演示</button>
      </div>
    </div>
  `;
}

function hideOnboarding() {
  const root = $("#onboardingRoot");
  if (root) root.innerHTML = "";
  document.body.classList.remove("onboarding-active");
}

function captureOnboardInputs() {
  const name = $("#onboardName")?.value;
  const emoji = $("#onboardEmoji")?.value;
  const code = $("#onboardCode")?.value;
  if (name !== undefined) onboardName = name.trim();
  if (emoji !== undefined) onboardEmoji = emoji.trim() || "🦍";
  if (code !== undefined) onboardCode = code.trim().toUpperCase();
}

function renderHeader() {
  const dateEl = $("#dateLine");
  if (dateEl) dateEl.textContent = formatDateCN();
  const modeEl = $("#modeLabel");
  if (modeEl) {
    if (storeMode === "supabase") {
      if (!state.room) {
        modeEl.textContent = "正在连接 Supabase…";
      } else if (authUser?.is_anonymous) {
        modeEl.textContent = "Supabase · 游客设备未绑定";
      } else {
        modeEl.textContent = "Supabase · 账号已登录";
      }
    } else {
      modeEl.textContent = "双人编队在线 · 本地演示";
    }
  }
  const roomEl = $("#roomCodeTop");
  if (roomEl) roomEl.textContent = state.room?.code || "—";
}

function renderBriefing() {
  const b = briefingFor();
  $("#briefingTitle").textContent = b.title;
  $("#briefingBody").textContent = b.body;
  $("#briefingTag").textContent = b.tag;
  $("#duoCombo").textContent = `编队出勤 ${duoAttendanceStreak()} 天 · 双人西格玛 ${duoSigmaStreak()} 天`;
  $("#duoDays").textContent = duoAttendanceStreak();
  $("#duoSigmaDays").textContent = duoSigmaStreak();
  $("#todayAttendance").textContent = `${todayAttendance()}/2`;
}

function renderUsers() {
  const t = formatDay();
  let html = state.users
    .map((user) => {
      const status = statusOf(user.id, t);
      const meta = STATUS_META[status];
      const streak = computeStreak(user.id, t);
      const best = computeBestStreak(user.id);
      const tier = tierFor(streak);
      const isMe = user.id === currentUserId;
      const days = lastDays(user.id, 7)
        .map(
          (d) =>
            `<span class="day-dot ${d.status}" title="${shortDay(d.day)} · ${
              STATUS_META[d.status].label
            }"></span>`
        )
        .join("");

      return `
        <article class="user-card ${meta.cls} ${isMe ? "is-me" : ""}" style="--accent:${user.color}">
          <div class="user-top">
            <div class="avatar">${avatarMarkup(user)}</div>
            <div class="user-meta">
              <h3>${escapeHtml(user.name)} ${isMe ? '<span class="you">当前视角</span>' : ""}</h3>
              <span class="user-tag">${escapeHtml(user.tag || "机长")}</span>
            </div>
            <span class="status-pill ${meta.cls}">${meta.emoji} ${meta.label}</span>
          </div>

          <div class="streak-row">
            <div class="streak-number">${streak}<small>天</small></div>
            <div class="streak-copy">
              <strong>${tier.name}</strong>
              <span>最佳 ${best} 天 · 当前连续</span>
            </div>
            <span class="tier-chip" style="--tier:${tier.color}">${tier.short}</span>
          </div>

          <div class="week-dots">${days}</div>

          <div class="user-actions">
            ${
              isMe
                ? `<button class="btn btn-primary" data-action="open-checkin">
                     ${status === "none" ? "今日打卡" : "更正记录"}
                   </button>`
                : `<button class="btn btn-ghost" data-action="nudge" data-user="${user.id}">
                     🆘 支援 ${escapeHtml(user.name)}
                   </button>
                   ${
                     storeMode === "demo"
                       ? `<button class="btn btn-quiet" data-action="view-user" data-user="${user.id}" title="演示模式：切换视角">
                            切到 TA 的视角
                          </button>`
                       : ""
                   }`
            }
          </div>
        </article>
      `;
    })
    .join("");

  if (state.users.length < 2) {
    html += `
      <article class="user-card waiting-card">
        <div class="waiting-icon">🛰️</div>
        <h3>等待队友进塔台</h3>
        <p>把房间号 <strong>${escapeHtml(state.room.code)}</strong> 发给你的搭子。两个人到齐，编队才会开始记录。</p>
        <button class="btn btn-primary" data-action="open-invite">邀请队友</button>
      </article>
    `;
  }

  $("#userCards").innerHTML = html;
}

function renderCheckin() {
  const t = formatDay();
  const me = getUser(currentUserId);
  const checkin = getCheckin(me.id, t);
  const meta = STATUS_META[checkin?.status || "none"];
  const tier = tierFor(computeStreak(me.id, t));

  const viewSwitch =
    storeMode === "demo"
      ? `<div class="view-switch"><span>演示视角</span><div class="seg">${state.users
          .map(
            (u) =>
              `<button class="seg-btn ${u.id === currentUserId ? "active" : ""}" data-action="switch-user" data-user="${u.id}">${u.emoji} ${escapeHtml(u.name)}</button>`
          )
          .join("")}</div></div>`
      : `<div class="view-switch"><span>当前身份</span><strong class="view-name">${avatarMarkup(
          me
        )} ${escapeHtml(me.name)}</strong>${
          authUser?.is_anonymous
            ? `<button class="text-btn" data-action="open-settings">未绑定账号 · 去绑定</button>`
            : ""
        }</div>`;

  let body;
  if (checkin) {
    body = `
      <div class="checkin-done ${meta.cls}">
        <div class="done-icon">${meta.emoji}</div>
        <div class="done-copy">
          <span class="kicker">TODAY LOGGED</span>
          <h3>今日已报备：${meta.label}</h3>
          <p>${checkin.note ? escapeHtml(checkin.note) : "黑匣子未填写。诚实报备本身就是胜利。"}</p>
        </div>
        <button class="btn btn-ghost" data-action="open-checkin">更正记录</button>
      </div>
    `;
  } else {
    body = `
      <div class="checkin-actions">
        <button class="checkin-btn sigma" data-action="quick-checkin" data-status="sigma">
          <span class="checkin-emoji">🛡️</span>
          <span class="checkin-title">西格玛</span>
          <span class="checkin-sub">守住了，今天没起飞</span>
        </button>
        <button class="checkin-btn takeoff" data-action="quick-checkin" data-status="takeoff">
          <span class="checkin-emoji">💥</span>
          <span class="checkin-title">起飞犯罪</span>
          <span class="checkin-sub">没忍住，坦白从宽</span>
        </button>
        <button class="checkin-btn sos" data-action="quick-checkin" data-status="sos">
          <span class="checkin-emoji">⚠️</span>
          <span class="checkin-title">SOS 高危</span>
          <span class="checkin-sub">我在边缘，需要塔台</span>
        </button>
      </div>
      <p class="checkin-hint">一键报备，之后可更正。诚实比完美重要。</p>
    `;
  }

  $("#checkinPanel").innerHTML = `
    <div class="section-head checkin-head">
      <div>
        <span class="kicker">DAILY CHECK-IN</span>
        <h2>今日打卡 · ${escapeHtml(me.name)}</h2>
      </div>
      ${viewSwitch}
    </div>
    ${body}
  `;
}

function renderHeatmap() {
  const today = formatDay();
  const futureMode = heatmapMode !== "history";
  const days = [];
  if (futureMode) {
    // 20 days of history + today + 9 future days: checked-in days stay left,
    // future days sit to the right of today.
    for (let i = -20; i <= 9; i += 1) days.push(addDays(today, i));
  } else {
    for (let i = 29; i >= 0; i -= 1) days.push(addDays(today, -i));
  }

  const labels = days
    .map((d, i) => {
      if (d === today) return `<span class="heat-label today-label">今天</span>`;
      if (i % 5 === 0 || i === days.length - 1) {
        return `<span class="heat-label">${shortDay(d)}</span>`;
      }
      return `<span class="heat-label"></span>`;
    })
    .join("");

  const rows = state.users
    .map((user) => {
      const cells = days
        .map((d) => {
          if (d > today) {
            return `<span class="heat-cell future" title="${shortDay(d)} · 未来" aria-label="${shortDay(
              d
            )} 未来"></span>`;
          }
          const status = statusOf(user.id, d);
          const meta = STATUS_META[status];
          return `<span class="heat-cell ${meta.cls} ${
            d === today ? "today" : ""
          }" title="${shortDay(d)} · ${escapeHtml(user.name)} · ${
            meta.label
          }" aria-label="${shortDay(d)} ${meta.label}"></span>`;
        })
        .join("");
      return `
        <div class="heat-user" style="--accent:${user.color}">
          <span class="heat-avatar">${avatarMarkup(user)}</span>
          <span>${escapeHtml(user.name)}</span>
        </div>
        ${cells}
      `;
    })
    .join("");

  const toggle = $("#heatmapToggle");
  if (toggle) {
    toggle.textContent = futureMode ? "过去 → 未来" : "近 30 天历史";
    toggle.title = "切换时间轴：过去 → 未来 / 近 30 天历史";
  }

  $("#heatmap").innerHTML = `
    <div class="heatmap-scroll">
      <div class="heatmap-grid">
        <div class="heat-corner">${futureMode ? "过去 → 未来" : "近 30 天"}</div>
        ${labels}
        ${rows}
      </div>
    </div>
  `;
}

function toggleHeatmap() {
  heatmapMode = heatmapMode === "future" ? "history" : "future";
  try {
    localStorage.setItem("sigma-tower-heatmap-mode", heatmapMode);
  } catch {}
  renderHeatmap();
  toast(heatmapMode === "future" ? "已切到：过去 → 未来" : "已切到：近 30 天历史");
}

function renderFeed() {
  const events = [];
  for (const c of state.checkins) {
    const ev = checkinEvent(c);
    if (ev) events.push({ type: "checkin", ...ev });
  }
  for (const n of state.nudges) {
    const from = getUser(n.fromUserId);
    const to = getUser(n.toUserId);
    if (!from || !to) continue;
    events.push({
      type: "nudge",
      emoji: from.emoji,
      avatarUrl: from.avatarUrl || null,
      name: from.name,
      color: from.color,
      text: `给 ${to.name} 发送塔台通讯：「${n.message}」`,
      cls: "nudge",
      at: n.createdAt
    });
  }
  events.sort((a, b) => new Date(b.at) - new Date(a.at));
  const list = events.slice(0, MAX_FEED);

  $("#feedList").innerHTML = list.length
    ? list
        .map(
          (ev) => `
        <div class="feed-item">
          <div class="feed-avatar" style="--accent:${ev.color || "#0a84ff"}">${
            ev.avatarUrl
              ? `<img src="${escapeAttr(ev.avatarUrl)}" alt="" loading="lazy" />`
              : ev.emoji
          }</div>
          <div class="feed-copy">
            <p><strong>${escapeHtml(ev.name)}</strong> ${escapeHtml(ev.text)}</p>
            <span class="feed-time">${relativeTime(ev.at)}</span>
          </div>
          <span class="feed-dot ${ev.cls}"></span>
        </div>
      `
        )
        .join("")
    : `<div class="empty-state">塔台通讯静默中。今天还没人打卡，去按第一个按钮。</div>`;
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function setIdentity(userId) {
  if (storeMode !== "demo") {
    toast("真实模式下每个人只登录自己的账号");
    return;
  }
  if (!state.users.some((u) => u.id === userId)) return;
  currentUserId = userId;
  sessionStorage.setItem(IDENTITY_KEY, userId);
  render();
  toast(`已切换到 ${getUser(userId).name} 的视角`);
}

async function quickCheckin(status) {
  const t = formatDay();
  const user = getUser(currentUserId);
  if (!user) return;
  const existing = getCheckin(user.id, t);
  const previousStreak = computeStreak(user.id, addDays(t, -1));

  if (storeMode === "supabase") {
    const { error } = await supabaseClient.from("checkins").upsert(
      {
        room_id: state.room.id,
        user_id: authUser.id,
        day: t,
        status,
        note: existing?.note || "",
        tags: existing?.tags || [],
        updated_at: new Date().toISOString()
      },
      { onConflict: "room_id,user_id,day" }
    );
    if (error) {
      toast("报备失败：" + error.message);
      return;
    }
    await refreshRoom();
  } else {
    if (existing) {
      existing.status = status;
      existing.updatedAt = new Date().toISOString();
    } else {
      state.checkins.push({
        id: `c-${user.id}-${t}-${Date.now()}`,
        userId: user.id,
        day: t,
        status,
        note: "",
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: null
      });
    }
    saveState();
    render();
  }

  const meme = buildCheckinMeme(user, status, previousStreak);
  openResultModal(meme, existing ? "记录已更正" : "已报备");
}

function openCheckinConfirm() {
  const user = getUser(currentUserId);
  const existing = getCheckin(user.id);
  openModal(`
    <div class="modal-head">
      <span class="kicker">CHECK-IN</span>
      <button class="modal-close" data-action="close-modal" aria-label="关闭">×</button>
    </div>
    <h2>${existing ? "更正今日记录" : "今日打卡"}</h2>
    <p class="modal-lead">一键报备，之后还可以更正。塔台只看诚实，不做审判。</p>
    <div class="confirm-grid">
      <button class="confirm-btn sigma" data-action="quick-checkin" data-status="sigma">
        <span>🛡️</span><strong>西格玛</strong><small>守住了</small>
      </button>
      <button class="confirm-btn takeoff" data-action="quick-checkin" data-status="takeoff">
        <span>💥</span><strong>起飞犯罪</strong><small>没忍住</small>
      </button>
      <button class="confirm-btn sos" data-action="quick-checkin" data-status="sos">
        <span>⚠️</span><strong>SOS 高危</strong><small>需要支援</small>
      </button>
    </div>
  `);
}

function openResultModal(meme, kicker) {
  const me = getUser(currentUserId);
  const checkin = getCheckin(me.id);
  const tier = meme.tier;
  const note = checkin?.note || "";
  openModal(`
    <div class="modal-head">
      <span class="kicker">${escapeHtml(kicker)}</span>
      <button class="modal-close" data-action="close-modal" aria-label="关闭">×</button>
    </div>
    <div class="result-icon ${meme.status}">${STATUS_META[meme.status].emoji}</div>
    <h2 class="result-title">${escapeHtml(meme.title)}</h2>
    <p class="result-body">${escapeHtml(meme.body)}</p>
    <div class="result-stats">
      <div><strong>${meme.streak}</strong><span>当前连续</span></div>
      <div><strong>${computeBestStreak(me.id)}</strong><span>最佳纪录</span></div>
      <div><strong>${tier.name}</strong><span>当前段位</span></div>
    </div>
    <label class="field">
      <span>黑匣子（可选）</span>
      <textarea id="noteInput" rows="2" placeholder="触发场景：熬夜 / 无聊 / 压力 / 独处 / 刷手机…">${escapeHtml(note)}</textarea>
    </label>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-action="copy-result">复制播报</button>
      <button class="btn btn-ghost" data-action="save-note">保存备注</button>
      <button class="btn btn-primary" data-action="close-modal">收工</button>
    </div>
  `);
}

async function saveNote() {
  const input = $("#noteInput");
  if (!input) return;
  const c = getCheckin(currentUserId);
  if (!c) return;
  const note = input.value.trim();

  if (storeMode === "supabase") {
    const { error } = await supabaseClient
      .from("checkins")
      .update({ note, updated_at: new Date().toISOString() })
      .eq("id", c.id);
    if (error) {
      toast("保存失败：" + error.message);
      return;
    }
    await refreshRoom();
  } else {
    c.note = note;
    c.updatedAt = new Date().toISOString();
    saveState();
    render();
  }
  toast("黑匣子已保存");
}

function copyResult() {
  const c = getCheckin(currentUserId);
  if (!c) return;
  const user = getUser(currentUserId);
  const meme = buildCheckinMeme(user, c.status, computeStreak(user.id, addDays(formatDay(), -1)));
  const text = `【塔台播报】${meme.title}\n${meme.body}\n—— ${user.name} · 连续 ${meme.streak} 天 · 编队第 ${duoAttendanceStreak()} 天`;
  copyText(text);
}

function openNudgeModal(toUserId) {
  const to = getUser(toUserId);
  const from = getUser(currentUserId);
  if (!to || !from || to.id === from.id) return;
  openModal(`
    <div class="modal-head">
      <span class="kicker">TOWER COMMS</span>
      <button class="modal-close" data-action="close-modal" aria-label="关闭">×</button>
    </div>
    <h2>支援 ${escapeHtml(to.name)}</h2>
    <p class="modal-lead">不补刀，只递水。选一句发过去，或者自己写。</p>
    <div class="nudge-list">
      ${NUDGES.map(
        (n) =>
          `<button class="nudge-item" data-action="send-nudge" data-user="${to.id}" data-message="${escapeAttr(n)}">${escapeHtml(n)}</button>`
      ).join("")}
    </div>
    <label class="field">
      <span>自定义通讯</span>
      <input id="customNudge" type="text" maxlength="80" placeholder="写一句只有你们懂的暗号…" />
    </label>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
      <button class="btn btn-primary" data-action="send-custom-nudge" data-user="${to.id}">发送</button>
    </div>
  `);
}

async function sendNudge(toUserId, message) {
  const to = getUser(toUserId);
  const from = getUser(currentUserId);
  if (!to || !from || to.id === from.id || !message) return;

  if (storeMode === "supabase") {
    const { error } = await supabaseClient.from("nudges").insert({
      room_id: state.room.id,
      from_user: authUser.id,
      to_user: to.id,
      message
    });
    if (error) {
      toast("发送失败：" + error.message);
      return;
    }
    await refreshRoom();
  } else {
    state.nudges.unshift({
      id: `n-${Date.now()}`,
      fromUserId: from.id,
      toUserId: to.id,
      message,
      createdAt: new Date().toISOString()
    });
    saveState();
    render();
  }
  closeModal();
  toast(`已发送给 ${to.name}`);
}

function openInviteModal() {
  const link = `${location.origin}${location.pathname}?room=${encodeURIComponent(state.room.code)}`;
  openModal(`
    <div class="modal-head">
      <span class="kicker">INVITE</span>
      <button class="modal-close" data-action="close-modal" aria-label="关闭">×</button>
    </div>
    <h2>邀请队友进塔台</h2>
    <p class="modal-lead">两人一间塔台。把房间号或链接发给你的搭子。</p>
    <div class="invite-code">
      <span>ROOM CODE</span>
      <strong>${escapeHtml(state.room.code)}</strong>
      <button class="btn btn-primary" data-action="copy-invite" data-link="${escapeAttr(link)}">复制邀请链接</button>
    </div>
    ${
      storeMode === "supabase"
        ? `<div class="notice ok">
             <strong>已连接 Supabase。</strong>
             房间数据会实时同步；只有你们两人能看见。把链接发给搭子，对方打开后输入代号即可加入。
           </div>`
        : `<div class="notice">
             <strong>当前是本地演示模式。</strong>
             数据存在这台设备的浏览器里，链接发给朋友不会同步。
             点设置 → 连接 Supabase，就能切换成真实双人同步。
           </div>`
    }
    <div class="modal-actions">
      <button class="btn btn-ghost" data-action="copy-code">复制房间号</button>
      <button class="btn btn-primary" data-action="close-modal">知道了</button>
    </div>
  `);
}

function accountSection() {
  if (!authUser) return "";
  if (authUser.is_anonymous) {
    return `
      <div class="settings-block">
        <h3>账号</h3>
        <span class="account-badge">匿名设备 · 未绑定</span>
        <p class="muted">绑定邮箱后，房间、连击、打卡记录都会跟着账号走；换设备用邮箱登录即可恢复。</p>
        <label class="field">
          <span>邮箱</span>
          <input id="bindEmail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" />
        </label>
        <label class="field">
          <span>密码（至少 6 位）</span>
          <input id="bindPassword" type="password" autocomplete="new-password" placeholder="••••••••" />
        </label>
        <button class="btn btn-primary" data-action="bind-email">绑定邮箱，保留数据</button>
        <p class="muted">如果 Supabase 开启了邮箱确认，绑定后会收到确认邮件；点击后完成。</p>
      </div>
    `;
  }
  const confirmed = Boolean(authUser.email_confirmed_at);
  return `
    <div class="settings-block">
      <h3>账号</h3>
      <span class="account-badge ${confirmed ? "bound" : ""}">${
        confirmed ? "已绑定" : "待邮箱确认"
      } · ${escapeHtml(authUser.email || "邮箱账号")}</span>
      <p class="muted">换设备时用这个邮箱登录，房间和打卡数据会自动恢复。</p>
      <button class="btn btn-ghost" data-action="sign-out">退出登录</button>
    </div>
  `;
}

function openSettingsModal() {
  const me = getUser(currentUserId);
  const isReal = storeMode === "supabase";
  openModal(`
    <div class="modal-head">
      <span class="kicker">SETTINGS</span>
      <button class="modal-close" data-action="close-modal" aria-label="关闭">×</button>
    </div>
    <h2>塔台设置</h2>
    <div class="settings-block">
      <div class="profile-row">
        <button class="avatar" data-action="pick-avatar" title="从相册更换头像" aria-label="更换头像">
          ${avatarMarkup(me)}
        </button>
        <div class="profile-copy">
          <h3>${escapeHtml(me?.name || "机长")}</h3>
          <p>点击头像从相册上传，会自动裁剪成 256×256。</p>
        </div>
        <input id="avatarInput" type="file" accept="image/*" hidden />
      </div>
      <label class="field">
        <span>我的代号</span>
        <input id="settingsName" type="text" maxlength="12" value="${escapeAttr(me?.name || "")}" />
      </label>
      <label class="field">
        <span>我的 Emoji</span>
        <input id="settingsEmoji" type="text" maxlength="4" value="${escapeAttr(me?.emoji || "🦍")}" />
      </label>
      <button class="btn btn-primary" data-action="save-profile">保存资料</button>
    </div>

    ${isReal && authUser ? accountSection() : ""}

    <div class="settings-block">
      <h3>连接方式</h3>
      ${
        isReal
          ? `<p class="muted">已连接 Supabase，实时同步中。房间码 <strong class="inline-code">${escapeHtml(state.room?.code || "—")}</strong>。</p>
             <p class="muted">${
               authUser?.is_anonymous
                 ? "当前是游客设备身份；绑定邮箱后换设备也能找回数据。"
                 : "数据已跟邮箱账号绑定，换设备登录同一账号即可恢复。"
             }</p>
             <button class="btn btn-ghost" data-action="disconnect-supabase">断开，回本地演示</button>`
          : `<p class="muted">当前为本地演示，数据只在这台设备。接上 Supabase 就能和队友实时同步。</p>
             <button class="btn btn-primary" data-action="open-supabase-setup">连接 Supabase</button>`
      }
    </div>

    ${
      isReal
        ? ""
        : `<div class="settings-block">
             <h3>演示控制</h3>
             <p class="muted">切换视角可以模拟两位机长；真实产品里每个人只登录自己的账号。</p>
             <div class="seg">
               ${state.users
                 .map(
                   (u) =>
                     `<button class="seg-btn ${u.id === currentUserId ? "active" : ""}" data-action="switch-user" data-user="${u.id}">${u.emoji} ${escapeHtml(u.name)}</button>`
                 )
                 .join("")}
             </div>
           </div>`
    }

    <div class="settings-block">
      <h3>数据</h3>
      <div class="modal-actions left">
        <button class="btn btn-ghost" data-action="export-data">导出 JSON</button>
        ${isReal ? "" : `<button class="btn btn-danger" data-action="reset-demo">重置演示数据</button>`}
      </div>
      <p class="muted">${
        isReal
          ? "数据存储在 Supabase，由行级权限保护，只有房间内两人能读写。"
          : "当前数据仅保存在本机 localStorage。接上 Supabase 后会切换为云端实时同步。"
      }</p>
    </div>

    <div class="modal-actions">
      <button class="btn btn-primary" data-action="close-modal">关闭</button>
    </div>
  `);
}

function openSupabaseSetupModal() {
  const stored = (() => {
    try {
      return JSON.parse(localStorage.getItem(SUPABASE_CONF_KEY) || "null");
    } catch {
      return null;
    }
  })();
  const cfg = stored || window.APP_CONFIG || {};
  openModal(`
    <div class="modal-head">
      <span class="kicker">SUPABASE</span>
      <button class="modal-close" data-action="close-modal" aria-label="关闭">×</button>
    </div>
    <h2>连接 Supabase</h2>
    <p class="modal-lead">在 Supabase 新建免费项目，执行 <code>supabase-schema.sql</code>，然后填这两个值。anon key 是公开密钥，可以放前端。</p>
    <label class="field">
      <span>Project URL</span>
      <input id="supabaseUrl" type="url" placeholder="https://xxxx.supabase.co" value="${escapeAttr(
        cfg.supabaseUrl || ""
      )}" />
    </label>
    <label class="field">
      <span>anon public key</span>
      <input id="supabaseKey" type="text" placeholder="eyJhbGciOi..." value="${escapeAttr(
        cfg.supabaseAnonKey || ""
      )}" />
    </label>
    <div class="notice">
      <strong>还需要两步：</strong>SQL Editor 执行 <code>supabase-schema.sql</code>；Authentication → Providers 打开 <strong>Anonymous sign-ins</strong>。
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
      <button class="btn btn-primary" data-action="save-supabase">保存并连接</button>
    </div>
    <button class="text-btn" data-action="disconnect-supabase">清除本机 Supabase 配置，回本地演示</button>
  `);
}

function saveSupabaseSetup() {
  const url = $("#supabaseUrl")?.value.trim().replace(/\/+$/, "");
  const key = $("#supabaseKey")?.value.trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    toast("Project URL 应以 https:// 开头");
    return;
  }
  if (!key || key.length < 20) {
    toast("anon key 看起来不完整");
    return;
  }
  localStorage.setItem(SUPABASE_CONF_KEY, JSON.stringify({ url, key }));
  localStorage.removeItem(DEMO_FLAG_KEY);
  location.reload();
}

function disconnectSupabase() {
  if (!confirm("断开后会回到本地演示模式，云端数据不会被删除。确定？")) return;
  localStorage.removeItem(SUPABASE_CONF_KEY);
  localStorage.setItem(DEMO_FLAG_KEY, "1");
  location.reload();
}

async function saveProfile() {
  const name = $("#settingsName")?.value.trim();
  const emoji = $("#settingsEmoji")?.value.trim();
  if (!name) return;

  if (storeMode === "supabase") {
    const { error } = await supabaseClient.rpc("update_profile", {
      p_display_name: name.slice(0, 12),
      p_emoji: (emoji || "🦍").slice(0, 4)
    });
    if (error) {
      toast("保存失败：" + error.message);
      return;
    }
    await refreshRoom();
  } else {
    const me = getUser(currentUserId);
    if (me) {
      me.name = name.slice(0, 12);
      if (emoji) me.emoji = emoji.slice(0, 4);
    }
    saveState();
    render();
  }
  toast("资料已更新");
}

function pickAvatar() {
  const input = $("#avatarInput");
  if (input) input.click();
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片无法解码（可能是 HEIC，请换 JPG/PNG）"));
    };
    img.src = url;
  });
}

async function fileToAvatar(file) {
  if (!file) throw new Error("没有选择图片");
  if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
  if (file.size > 12 * 1024 * 1024) throw new Error("图片太大，请小于 12MB");
  const img = await loadImageFromFile(file);
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const scale = Math.max(size / img.width, size / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  return { dataUrl, blob };
}

async function handleAvatarFile(file) {
  const me = getUser(currentUserId);
  if (!me || !file) return;
  let avatar;
  try {
    avatar = await fileToAvatar(file);
  } catch (err) {
    toast(err.message);
    return;
  }

  if (storeMode === "demo") {
    me.avatarUrl = avatar.dataUrl;
    saveState();
    render();
    closeModal();
    openSettingsModal();
    toast("头像已更新");
    return;
  }

  try {
    const path = `${authUser.id}/avatar-${Date.now()}.jpg`;
    const { error } = await supabaseClient.storage
      .from("avatars")
      .upload(path, avatar.blob, { contentType: "image/jpeg", upsert: true });
    if (error) throw error;
    const { data } = supabaseClient.storage.from("avatars").getPublicUrl(path);
    const avatarUrl = data?.publicUrl;
    if (!avatarUrl) throw new Error("没有拿到头像地址");

    const { error: rpcError } = await supabaseClient.rpc("update_profile", {
      p_display_name: me.name,
      p_emoji: me.emoji,
      p_avatar_url: avatarUrl
    });
    if (rpcError) throw rpcError;

    await refreshRoom();
    closeModal();
    openSettingsModal();
    toast("头像已更新");
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("bucket")) {
      toast("头像存储桶未创建：先执行 supabase-migration-v2.sql");
    } else if (msg.toLowerCase().includes("avatar_url") || msg.includes("Could not find the function")) {
      toast("数据库还没加头像字段：先执行 supabase-migration-v2.sql");
    } else {
      toast("头像上传失败：" + msg);
    }
  }
}

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sigma-tower-${formatDay()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast("数据已导出");
}

/* ------------------------------------------------------------------ */
/* Supabase data layer                                                 */
/* ------------------------------------------------------------------ */

async function initSupabase() {
  if (!supabaseClient) {
    if (!window.supabase?.createClient) {
      throw new Error("Supabase 库没有加载，检查 lib/supabase.js");
    }
    supabaseClient = window.supabase.createClient(supabaseConfig.url, supabaseConfig.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Needed for email confirmation / magic links returning with tokens.
        detectSessionInUrl: true
      }
    });
  }
  return restoreSession();
}

async function restoreSession() {
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;
  const session = data?.session;
  if (session?.user) {
    authUser = session.user;
    currentUserId = authUser.id;
    return authUser;
  }
  authUser = null;
  currentUserId = null;
  return null;
}

function authRedirectUrl() {
  return `${location.origin}${location.pathname}${location.search}`;
}

async function signInEmail() {
  if (authBusy) return;
  captureAuthInputs();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)) {
    authError = "请输入有效邮箱。";
    renderAuth();
    return;
  }
  if (authPassword.length < 6) {
    authError = "密码至少 6 位。";
    renderAuth();
    return;
  }

  authBusy = true;
  authError = "";
  authNotice = "";
  renderAuth();

  try {
    await initSupabase();
    if (authTab === "register") {
      const { data, error } = await supabaseClient.auth.signUp({
        email: authEmail,
        password: authPassword,
        options: { emailRedirectTo: authRedirectUrl() }
      });
      if (error) throw error;
      if (data.session?.user) {
        authUser = data.user;
        currentUserId = authUser.id;
        authBusy = false;
        await restoreMembership();
      } else {
        authBusy = false;
        authNotice = "注册成功。请到邮箱点击确认链接，然后回来登录。";
        renderAuth();
      }
      return;
    }

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: authEmail,
      password: authPassword
    });
    if (error) throw error;
    authUser = data.user;
    currentUserId = authUser.id;
    authBusy = false;
    await restoreMembership();
  } catch (err) {
    authBusy = false;
    authError = humanizeAuthError(err);
    renderAuth();
  }
}

async function signInGuest() {
  if (authBusy) return;
  authBusy = true;
  authError = "";
  authNotice = "";
  renderAuth();
  try {
    await initSupabase();
    const { data, error } = await supabaseClient.auth.signInAnonymously();
    if (error) throw error;
    if (!data.session?.user) throw new Error("游客登录失败");
    authUser = data.session.user;
    currentUserId = authUser.id;
    authBusy = false;
    await restoreMembership();
  } catch (err) {
    authBusy = false;
    authError = humanizeAuthError(err);
    renderAuth();
  }
}

async function bindEmail() {
  const email = $("#bindEmail")?.value.trim();
  const password = $("#bindPassword")?.value || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    toast("请输入有效邮箱");
    return;
  }
  if (password.length < 6) {
    toast("密码至少 6 位");
    return;
  }
  try {
    const { data, error } = await supabaseClient.auth.updateUser(
      { email, password },
      { emailRedirectTo: authRedirectUrl() }
    );
    if (error) throw error;
    if (data?.user) authUser = data.user;
    if (data?.user?.email_confirmed_at || !data?.user?.is_anonymous) {
      toast("邮箱已绑定，数据继续保留");
    } else {
      toast("确认邮件已发送，点击邮件里的链接即可完成绑定");
    }
    closeModal();
    render();
    openSettingsModal();
  } catch (err) {
    toast("绑定失败：" + humanizeAuthError(err));
  }
}

async function signOutAccount() {
  if (!authUser || authUser.is_anonymous) {
    toast("匿名设备不能直接退出；请先绑定邮箱");
    return;
  }
  if (!confirm("退出后需要邮箱重新登录；房间数据不会删除。确定？")) return;
  try {
    await supabaseClient.auth.signOut();
  } catch {}
  authUser = null;
  currentUserId = null;
  state = emptyState();
  try {
    if (roomChannel) supabaseClient.removeChannel(roomChannel);
  } catch {}
  closeModal();
  renderAuth();
  toast("已退出登录");
}

function humanizeAuthError(err) {
  const msg = String(err?.message || err || "");
  const lower = msg.toLowerCase();
  if (lower.includes("invalid login credentials")) return "邮箱或密码不对。";
  if (lower.includes("email not confirmed")) return "邮箱还没确认，请先点邮件里的确认链接。";
  if (lower.includes("user already registered")) return "这个邮箱已注册，直接登录即可。";
  if (lower.includes("password should be at least")) return "密码至少 6 位。";
  if (lower.includes("rate limit") || lower.includes("too many")) return "操作太频繁，稍后再试。";
  if (lower.includes("signups not allowed") || lower.includes("email signups")) {
    return "Supabase 关闭了邮箱注册：Authentication → Providers → Email 开启。";
  }
  if (lower.includes("anonymous sign-ins are disabled") || lower.includes("anonymous")) {
    return "Supabase 未开启匿名登录：Authentication → Providers → Anonymous sign-ins。";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "连不上 Supabase：检查网络和 Project URL。";
  }
  if (lower.includes("invalid api key") || lower.includes("apikey")) {
    return "anon key 不对：到 Supabase → Settings → API 复制 anon public key。";
  }
  return msg || "操作失败，请重试。";
}

async function restoreMembership() {
  if (!authUser) {
    authBusy = false;
    renderAuth();
    return false;
  }
  const { data, error } = await supabaseClient
    .from("members")
    .select("room_id")
    .eq("user_id", authUser.id)
    .limit(1);
  if (error) throw error;

  if (data?.length) {
    await loadRoom(data[0].room_id);
    return true;
  }

  onboardBusy = false;
  onboardError = "";
  renderOnboarding();
  return false;
}

async function fetchRoomMembers(roomId) {
  let res = await supabaseClient
    .from("members")
    .select("user_id, display_name, emoji, avatar_url, created_at")
    .eq("room_id", roomId)
    .order("created_at", { ascending: true });
  // Avatar storage is an additive migration; keep the app usable before it runs.
  if (res.error && String(res.error.message || "").includes("avatar_url")) {
    res = await supabaseClient
      .from("members")
      .select("user_id, display_name, emoji, created_at")
      .eq("room_id", roomId)
      .order("created_at", { ascending: true });
  }
  return res;
}

async function loadRoom(roomId) {
  const [roomRes, membersRes, checkinsRes, nudgesRes] = await Promise.all([
    supabaseClient.from("rooms").select("id, code, name").eq("id", roomId).single(),
    fetchRoomMembers(roomId),
    supabaseClient
      .from("checkins")
      .select("id, user_id, day, status, note, tags, created_at, updated_at")
      .eq("room_id", roomId)
      .order("day", { ascending: true }),
    supabaseClient
      .from("nudges")
      .select("id, from_user, to_user, message, created_at")
      .eq("room_id", roomId)
      .order("created_at", { ascending: false })
      .limit(50)
  ]);

  const firstError =
    roomRes.error || membersRes.error || checkinsRes.error || nudgesRes.error;
  if (firstError) throw firstError;
  if (!roomRes.data) throw new Error("房间不存在，或当前账号没有权限");
  if (!membersRes.data?.length) throw new Error("你还不是这个房间的成员");

  const users = membersRes.data.map((m, i) => ({
    id: m.user_id,
    name: m.display_name,
    emoji: m.emoji || "🦍",
    avatarUrl: m.avatar_url || null,
    color: USER_COLORS[i % USER_COLORS.length],
    tag: i === 0 ? "机长 A" : "机长 B"
  }));
  if (!users.some((u) => u.id === authUser.id)) {
    throw new Error("身份与房间不匹配，请重新登录");
  }

  state = {
    version: 1,
    room: { id: roomRes.data.id, code: roomRes.data.code, name: roomRes.data.name },
    users,
    checkins: (checkinsRes.data || []).map((c) => ({
      id: c.id,
      userId: c.user_id,
      day: c.day,
      status: c.status,
      note: c.note || "",
      tags: c.tags || [],
      createdAt: c.created_at,
      updatedAt: c.updated_at
    })),
    nudges: (nudgesRes.data || []).map((n) => ({
      id: n.id,
      fromUserId: n.from_user,
      toUserId: n.to_user,
      message: n.message,
      createdAt: n.created_at
    })),
    createdAt: new Date().toISOString()
  };

  currentUserId = authUser.id;
  onboardBusy = false;
  onboardError = "";
  setupRealtime(roomId);
  render();
}

async function refreshRoom() {
  if (storeMode !== "supabase" || !state.room?.id || !authUser) return;
  if (roomRefreshing) {
    pendingRefresh = true;
    return;
  }
  roomRefreshing = true;

  try {
    const roomId = state.room.id;
    const [membersRes, checkinsRes, nudgesRes] = await Promise.all([
      fetchRoomMembers(roomId),
      supabaseClient
        .from("checkins")
        .select("id, user_id, day, status, note, tags, created_at, updated_at")
        .eq("room_id", roomId)
        .order("day", { ascending: true }),
      supabaseClient
        .from("nudges")
        .select("id, from_user, to_user, message, created_at")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false })
        .limit(50)
    ]);

    const firstError = membersRes.error || checkinsRes.error || nudgesRes.error;
    if (firstError) throw firstError;

    const users = (membersRes.data || []).map((m, i) => ({
      id: m.user_id,
      name: m.display_name,
      emoji: m.emoji || "🦍",
      avatarUrl: m.avatar_url || null,
      color: USER_COLORS[i % USER_COLORS.length],
      tag: i === 0 ? "机长 A" : "机长 B"
    }));

    if (!users.some((u) => u.id === authUser.id)) {
      state = emptyState();
      currentUserId = null;
      onboardError = "你已经被移出这个房间。";
      renderOnboarding();
      return;
    }

    state.users = users;
    state.checkins = (checkinsRes.data || []).map((c) => ({
      id: c.id,
      userId: c.user_id,
      day: c.day,
      status: c.status,
      note: c.note || "",
      tags: c.tags || [],
      createdAt: c.created_at,
      updatedAt: c.updated_at
    }));
    state.nudges = (nudgesRes.data || []).map((n) => ({
      id: n.id,
      fromUserId: n.from_user,
      toUserId: n.to_user,
      message: n.message,
      createdAt: n.created_at
    }));
    currentUserId = authUser.id;
    render();
  } catch (err) {
    console.warn("refreshRoom failed", err);
  } finally {
    roomRefreshing = false;
    if (pendingRefresh) {
      pendingRefresh = false;
      refreshRoom();
    }
  }
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => refreshRoom(), 180);
}

function setupRealtime(roomId) {
  if (!supabaseClient) return;
  if (roomChannel) {
    supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }
  window.__sigmaRealtimeStatus = "connecting";
  roomChannel = supabaseClient
    .channel(`room:${roomId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "checkins", filter: `room_id=eq.${roomId}` },
      scheduleRefresh
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "nudges", filter: `room_id=eq.${roomId}` },
      scheduleRefresh
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "members", filter: `room_id=eq.${roomId}` },
      scheduleRefresh
    )
    .subscribe((status) => {
      window.__sigmaRealtimeStatus = status;
      const modeEl = $("#modeLabel");
      if (modeEl && storeMode === "supabase" && state.room) {
        modeEl.textContent =
          status === "SUBSCRIBED"
            ? `Supabase 实时同步 · ${state.room.code}`
            : `Supabase 连接中 · ${state.room.code}`;
      }
    });
}

async function submitOnboarding() {
  if (onboardBusy) return;
  captureOnboardInputs();

  if (!onboardName) {
    onboardError = "先给自己起个代号。";
    renderOnboarding();
    return;
  }
  if (onboardTab === "join" && !onboardCode) {
    onboardError = "输入队友的 8 位房间码。";
    renderOnboarding();
    return;
  }

  onboardBusy = true;
  onboardError = "";
  renderOnboarding();

  try {
    await restoreSession();
    if (!authUser) {
      onboardBusy = false;
      renderAuth();
      return;
    }
    let roomId;

    if (onboardTab === "create") {
      const { data, error } = await supabaseClient.rpc("create_room", {
        p_display_name: onboardName,
        p_emoji: onboardEmoji || "🦍"
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      roomId = row?.room_id;
    } else {
      const { data, error } = await supabaseClient.rpc("join_room", {
        p_code: onboardCode,
        p_display_name: onboardName,
        p_emoji: onboardEmoji || "🐧"
      });
      if (error) throw error;
      roomId = Array.isArray(data) ? data[0] : data;
    }

    if (!roomId) throw new Error("房间创建失败，请重试");
    await loadRoom(roomId);
  } catch (err) {
    onboardBusy = false;
    onboardError = humanizeSupabaseError(err);
    renderOnboarding();
  }
}

function humanizeSupabaseError(err) {
  const msg = String(err?.message || err || "");
  const lower = msg.toLowerCase();
  if (msg.includes("ROOM_NOT_FOUND")) return "房间码不存在，检查一下那 8 位码。";
  if (msg.includes("ROOM_FULL")) return "这个塔台已经满员（最多两人）。";
  if (msg.includes("NAME_REQUIRED")) return "先填一个代号。";
  if (lower.includes("anonymous sign-ins are disabled") || lower.includes("anonymous")) {
    return "Supabase 还没启用匿名登录：Authentication → Providers → Anonymous sign-ins。";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "连不上 Supabase：检查 Project URL、网络，以及项目是否已暂停。";
  }
  if (lower.includes("invalid api key") || lower.includes("apikey")) {
    return "anon key 不对：到 Supabase → Settings → API 复制 anon public key。";
  }
  if (lower.includes("relation") || lower.includes("does not exist")) {
    return "数据库表还没创建：先在 SQL Editor 执行 supabase-schema.sql。";
  }
  if (lower.includes("could not find the function") || lower.includes("schema cache")) {
    return "数据库函数还没创建：先执行 supabase-schema.sql，等几秒 schema cache 刷新后再试。";
  }
  if (lower.includes("permission denied")) {
    return "权限不足：确认 supabase-schema.sql 里的 GRANT 和 RLS 都已执行。";
  }
  if (lower.includes("ambiguous")) {
    return "数据库函数版本有冲突：重新执行 supabase-schema.sql 里的 create_room 函数。";
  }
  return "塔台连接失败：" + msg;
}

function goDemoMode() {
  localStorage.setItem(DEMO_FLAG_KEY, "1");
  localStorage.removeItem(SUPABASE_CONF_KEY);
  location.reload();
}

/* ------------------------------------------------------------------ */
/* Modal / toast / clipboard                                           */
/* ------------------------------------------------------------------ */

function openModal(html, opts = {}) {
  const root = $("#modalRoot");
  root.innerHTML = `
    <div class="modal-backdrop" data-action="backdrop">
      <div class="modal ${opts.wide ? "wide" : ""}" role="dialog" aria-modal="true">
        ${html}
      </div>
    </div>
  `;
  document.body.classList.add("modal-open");
  const focusEl = root.querySelector("textarea, input, button");
  if (focusEl) setTimeout(() => focusEl.focus(), 30);
}

function closeModal() {
  $("#modalRoot").innerHTML = "";
  document.body.classList.remove("modal-open");
}

function toast(message) {
  const root = $("#toastRoot");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.classList.add("show"), 10);
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 250);
  }, 2200);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制到剪贴板");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast("已复制到剪贴板");
  }
}

/* ------------------------------------------------------------------ */
/* Utilities                                                           */
/* ------------------------------------------------------------------ */

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttr(str) {
  return escapeHtml(str).replaceAll("`", "&#96;");
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;

  if (action === "backdrop") {
    if (e.target === target) closeModal();
    return;
  }
  if (action === "close-modal") {
    closeModal();
    return;
  }
  if (action === "open-checkin") {
    openCheckinConfirm();
    return;
  }
  if (action === "quick-checkin") {
    quickCheckin(target.dataset.status);
    return;
  }
  if (action === "save-note") {
    saveNote();
    return;
  }
  if (action === "copy-result") {
    copyResult();
    return;
  }
  if (action === "nudge") {
    openNudgeModal(target.dataset.user);
    return;
  }
  if (action === "send-nudge") {
    sendNudge(target.dataset.user, target.dataset.message);
    return;
  }
  if (action === "send-custom-nudge") {
    const input = $("#customNudge");
    sendNudge(target.dataset.user, input?.value.trim());
    return;
  }
  if (action === "switch-user" || action === "view-user") {
    setIdentity(target.dataset.user);
    closeModal();
    return;
  }
  if (action === "open-invite") {
    openInviteModal();
    return;
  }
  if (action === "open-settings") {
    openSettingsModal();
    return;
  }
  if (action === "copy-invite") {
    copyText(target.dataset.link);
    return;
  }
  if (action === "copy-code") {
    copyText(state.room.code);
    return;
  }
  if (action === "save-profile") {
    saveProfile();
    return;
  }
  if (action === "export-data") {
    exportData();
    return;
  }
  if (action === "reset-demo") {
    if (confirm("重置演示数据？本机当前的打卡记录会被清空。")) resetDemo();
    return;
  }
  if (action === "auth-tab") {
    captureAuthInputs();
    authTab = target.dataset.tab === "register" ? "register" : "login";
    authError = "";
    authNotice = "";
    renderAuth();
    return;
  }
  if (action === "auth-submit") {
    signInEmail();
    return;
  }
  if (action === "auth-guest") {
    signInGuest();
    return;
  }
  if (action === "auth-demo") {
    goDemoMode();
    return;
  }
  if (action === "bind-email") {
    bindEmail();
    return;
  }
  if (action === "sign-out") {
    signOutAccount();
    return;
  }
  if (action === "pick-avatar") {
    pickAvatar();
    return;
  }
  if (action === "toggle-heatmap") {
    toggleHeatmap();
    return;
  }
  if (action === "onboard-tab") {
    captureOnboardInputs();
    onboardTab = target.dataset.tab === "join" ? "join" : "create";
    onboardError = "";
    renderOnboarding();
    return;
  }
  if (action === "onboard-submit") {
    submitOnboarding();
    return;
  }
  if (action === "onboard-demo") {
    goDemoMode();
    return;
  }
  if (action === "open-supabase-setup") {
    openSupabaseSetupModal();
    return;
  }
  if (action === "save-supabase") {
    saveSupabaseSetup();
    return;
  }
  if (action === "disconnect-supabase") {
    disconnectSupabase();
    return;
  }
});

document.addEventListener("change", (e) => {
  if (e.target?.id === "avatarInput" && e.target.files?.[0]) {
    handleAvatarFile(e.target.files[0]);
    e.target.value = "";
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});

$("#accountBtn").addEventListener("click", openSettingsModal);
$("#inviteBtn").addEventListener("click", openInviteModal);
$("#settingsBtn").addEventListener("click", openSettingsModal);
$("#refreshFeed").addEventListener("click", () => {
  renderFeed();
  toast("塔台通讯已刷新");
});

window.addEventListener("storage", (e) => {
  if (storeMode !== "demo") return;
  if (e.key !== STORE_KEY) return;
  state = loadState();
  if (!state.users.some((u) => u.id === currentUserId)) {
    currentUserId = state.users[0].id;
  }
  render();
  toast("队友更新了打卡数据");
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && storeMode === "supabase" && state.room) scheduleRefresh();
});

window.addEventListener("focus", () => {
  if (storeMode === "supabase" && state.room) scheduleRefresh();
});

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  if (storeMode === "supabase") {
    authBusy = true;
    renderAuth();
    try {
      await initSupabase();
      if (!authUser) {
        authBusy = false;
        renderAuth();
      } else {
        await restoreMembership();
      }
    } catch (err) {
      authBusy = false;
      authError = humanizeAuthError(err);
      renderAuth();
    }
  } else {
    render();
  }

  // Realtime is the primary path, but a cheap poll makes the two-person app
  // resilient to missed websocket events or a sleeping tab.
  setInterval(() => {
    if (storeMode === "supabase" && state.room && !document.hidden) {
      refreshRoom();
    }
  }, 30000);

  window.addEventListener("online", () => {
    if (storeMode === "supabase" && state.room) refreshRoom();
  });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

boot();
