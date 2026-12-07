// 塔台 · SIGMA TOWER — meme copy engine
// All copy is playful, non-explicit, and anti-shame. Aviation metaphors only.

export const TIERS = [
  { min: 100, key: "century", name: "百日巡航", short: "传说", color: "#f4ff9e" },
  { min: 30, key: "legend", name: "戒色仙人", short: "仙人", color: "#c8ff4d" },
  { min: 14, key: "captain", name: "西格玛机长", short: "机长", color: "#b7f34a" },
  { min: 7, key: "cruise", name: "巡航高度", short: "巡航", color: "#8fe8ff" },
  { min: 3, key: "stable", name: "空域稳定", short: "稳定", color: "#4de1ff" },
  { min: 1, key: "observe", name: "塔台观察期", short: "观察", color: "#ffd166" },
  { min: 0, key: "reset", name: "重启航线", short: "重启", color: "#ff8a7a" }
];

export function tierFor(streak) {
  return TIERS.find((t) => streak >= t.min) || TIERS[TIERS.length - 1];
}

export const SIGMA_LINES = {
  1: [
    { title: "跑道清空", body: "第 1 天。别小看今天，所有巡航都是从一次拒绝开始的。" },
    { title: "申请被驳回", body: "多巴胺塔台申请放行，被你驳回。干得漂亮，明天继续。" },
    { title: "今日零起飞", body: "塔台记录：未检测到起飞行为。保持空域干净。" }
  ],
  3: [
    { title: "空域稳定", body: "连续 3 天零起飞。你的多巴胺正在办理离职手续。" },
    { title: "方向盘回手", body: "3 天。不是硬忍，是你开始拿回方向盘。" },
    { title: "塔台建议", body: "把最容易破功的那个 App 挪到第二屏。物理隔离比发誓好用。" }
  ],
  7: [
    { title: "一周零事故", body: "西格玛男人的驾驶舱，连短视频都进不来。" },
    { title: "巡航高度", body: "7 天，塔台给你倒杯茶。别飘，继续飞。" },
    { title: "证据确凿", body: "一周了。你已经证明：冲动不是命令，只是建议。" }
  ],
  14: [
    { title: "西格玛机长", body: "两周。队友说：这人最近眼神都清澈了。" },
    { title: "塔台提醒", body: "14 天。别在庆功宴上点开那个链接。" },
    { title: "稳定输出", body: "两周零起飞。你现在的状态，比任何鸡汤都硬。" }
  ],
  30: [
    { title: "戒色仙人", body: "30 天。塔台建议颁发「年度最佳机长」，你说：基操勿 6。" },
    { title: "算法脱钩", body: "一个月。你已经不是戒色，是戒掉了被算法牵着走。" },
    { title: "黑匣子", body: "30 天，传说级。请把这份稳定感存进黑匣子。" }
  ],
  100: [
    { title: "百日巡航", body: "100 天。塔台全体起立。你已经把「坚持」飞成了肌肉记忆。" },
    { title: "传说落地", body: "三位数。建议把今天的日历裱起来，但别骄傲，空域每天都要重新清。" }
  ]
};

export function sigmaLinesFor(streak) {
  const keys = [100, 30, 14, 7, 3, 1];
  const k = keys.find((n) => streak >= n) || 1;
  return SIGMA_LINES[k];
}

export const TAKEOFF_LINES = {
  reset: [
    { title: "航班已坠毁", body: "黑匣子显示：「再刷一个视频就睡。」明日复飞，塔台不记仇。" },
    { title: "起飞犯罪 +1", body: "别删记录，诚实比完美更有用。明天重新申请航线。" },
    { title: "迫降成功", body: "坠机不可怕，可怕的是从此不回塔台。明天见。" }
  ],
  short: [
    { title: "航线中断", body: "连续几天的航线断了。塔台不说话，只递给你一张新的航班申请表。" },
    { title: "复盘时间", body: "是无聊、熬夜，还是压力？找到那个按钮，才能拆掉它。" },
    { title: "别消失", body: "一次坠落不等于整段航程作废。回来打卡，就是复飞的第一步。" }
  ],
  medium: [
    { title: "巡航后迫降", body: "一周以上的航线中断。塔台广播：这不是归零，是数据。明天重新起飞。" },
    { title: "记录还在", body: "那些天的记录不会消失，它证明你做到过。现在，再做一次。" },
    { title: "塔台不补刀", body: "队友已收到坠机通知。允许失败，不允许消失。" }
  ],
  long: [
    { title: "传奇航线迫降", body: "两周以上的巡航记录中断。塔台全体起立：能飞这么远，你已经不是以前的你。" },
    { title: "黑匣子已回收", body: "别用一次坠落否定整段航程。复飞，塔台给你清跑道。" },
    { title: "高度不会骗人", body: "你曾经飞到过那里，说明你有这个能力。明天再飞一次。" }
  ]
};

export function takeoffLinesFor(previousStreak) {
  if (previousStreak >= 14) return TAKEOFF_LINES.long;
  if (previousStreak >= 7) return TAKEOFF_LINES.medium;
  if (previousStreak >= 3) return TAKEOFF_LINES.short;
  return TAKEOFF_LINES.reset;
}

export const SOS_LINES = [
  { title: "SOS 已收到", body: "塔台已清空跑道：离开当前房间，喝口水，做 20 个深蹲，给队友发消息。" },
  { title: "高危预警", body: "这不是失败，是你在求救。塔台在线，队友也在。" },
  { title: "先别做决定", body: "把手机放到客厅，去洗把脸。5 分钟后再回来。" },
  { title: "塔台陪你", body: "现在不需要赢一整年，只需要赢过接下来的 10 分钟。" }
];

export const BRIEFING_LINES = {
  none: [
    { title: "今日航班尚未报备", body: "两位机长，请选择：西格玛 or 起飞犯罪。塔台等你们。" },
    { title: "塔台呼叫", body: "今日空域状态未知。请两位机长尽快报备，别让队友猜。" }
  ],
  oneSigma: [
    { title: "{name} 已报备：西格玛", body: "塔台正在等待 {other} 的航班动态。别让队友一个人守塔。" },
    { title: "{name} 今日零起飞", body: "{other}，塔台呼叫，请回复今日状态。" }
  ],
  bothSigma: [
    { title: "双机编队，零事故", body: "两架航班均安全降落。编队飞行第 {duoDays} 天，继续保持。" },
    { title: "今日空域干净", body: "两位机长都选择了西格玛。塔台给两位倒杯茶。" }
  ],
  oneTakeoff: [
    { title: "{name} 的航班已坠毁", body: "塔台提醒：别嘲讽，递一句「明天复飞」。{other}，你的任务是递水，不是补刀。" },
    { title: "{name} 今日起飞犯罪", body: "{other}，塔台建议：发一句「别消失，继续打卡」。这比十句说教有用。" }
  ],
  bothTakeoff: [
    { title: "双机同时失联", body: "塔台建议：今晚 23:00 前把手机交给对方保管，明早 6 点重新申请航线。" },
    { title: "今日空域双坠", body: "允许失败，不允许消失。明天一起复飞，塔台给你们留跑道。" }
  ],
  sos: [
    { title: "收到 {name} 的 SOS", body: "塔台已清空跑道。{other} 请立即支援：别讲道理，先陪他离开当前环境。" }
  ],
  lateNight: [
    { title: "夜间高危时段", body: "塔台提醒：现在把手机放到够不着的地方，比发誓有用。" },
    { title: "红眼航班预警", body: "深夜是坠机高发时段。去睡觉，明天的你会感谢现在的你。" }
  ],
  morning: [
    { title: "早班机已就位", body: "今天的第一杯水，先于第一条短视频。报备你的状态，塔台开始记录。" }
  ],
  waiting: [
    { title: "塔台还差一位机长", body: "把房间号发给你的搭子。两个人到齐，编队才会开始记录。" },
    { title: "单机待命", body: "空域已清空，只等队友进塔台。先报备今天的你，也算起飞前的检查。" }
  ]
};

export const NUDGES = [
  "明天复飞，塔台等你。",
  "别消失，打卡比完美重要。",
  "今晚 23:00 前把手机放客厅。",
  "20 个深蹲，立刻。",
  "你已经走到这里了，别在最后一公里坠机。",
  "需要聊聊就发消息，不评判。",
  "去洗把脸，回来还是机长。",
  "塔台不补刀，只递水。"
];

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pick(seed, arr) {
  if (!arr || arr.length === 0) return null;
  return arr[hashString(String(seed)) % arr.length];
}

export function fill(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) =>
    values[key] === undefined ? `{${key}}` : values[key]
  );
}
