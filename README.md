# 塔台 · SIGMA TOWER

> 两个人的空域，别让队友独自坠机。

一个给两个朋友用的「自律/戒断监督」小工具：每天 10 秒报备 **西格玛** / **起飞犯罪** / **SOS 高危**，用塔台梗、连击和互相支援把坚持变得好玩。

## 在线地址

- 应用：**https://2041951416.github.io/sigma-tower/**
- 源码：**https://github.com/2041951416/sigma-tower**

当前已连接 Supabase 项目 `icbnygtjyanoikmljvci`，真实双人同步可用。

> 预览图只保留在本地项目目录（`preview-*.png`），不随仓库推送；直接打开部署地址即可看实际界面。

## 现在能玩什么

- 双人主面板：阿伟 / 小陈两张机长卡，实时显示今日状态、连击、最佳纪录、段位
- 一键打卡：西格玛 / 起飞犯罪 / SOS 高危
- 动态塔台播报：根据两人状态、连击、时间生成不同文案
- 打卡结果梗 + 可选的「黑匣子」备注
- 个人西格玛连击、双人西格玛、编队出勤
- 30 天双人热力图
- 支援话术（不补刀，只递水）
- 邀请房间 / 复制链接
- 设置、资料编辑、导出 JSON、重置演示
- PWA：可安装到桌面，离线缓存

> 默认是**本地演示模式**：数据存在浏览器 localStorage，方便先看交互和文案。
> 在 `config.js` 填入 Supabase URL + anon key（或在设置里连接），就会自动切换到**真实双人同步**。

## 快速运行

在项目目录起一个静态服务器（不要直接双击 `index.html`，ES module 在 `file://` 下会被浏览器拦截）：

```powershell
cd C:\Users\20419\sigma-tower
python -m http.server 8765
```

浏览器打开：

```text
http://localhost:8765
```

演示技巧：

- 点「演示视角」切换阿伟 / 小陈，模拟两个人。
- 开两个浏览器标签页，一个用阿伟、一个用小陈；打卡后另一个标签页会通过 `storage` 事件自动更新（演示本地同步）。
- 点「重置演示数据」可以回到初始状态。
- 已配置 Supabase 后，如果想强制预览本地演示，打开 `http://localhost:8765/?demo=1`。

## 部署到 GitHub Pages

GitHub Pages 可以免费托管这个静态前端：

1. 在 GitHub 新建一个仓库（public 即可；数据不在仓库里）。
2. 把 `C:\Users\20419\sigma-tower` 里的文件推上去（至少包括 `index.html`、`styles.css`、`app.js`、`memes.js`、`config.js`、`lib/supabase.js`、`manifest.webmanifest`、`sw.js`、`icon.svg`）。
3. 仓库 **Settings → Pages → Build and deployment → Deploy from a branch**，选择 `main` / root。
4. 等 1–2 分钟，访问 `https://你的用户名.github.io/仓库名/`。

PWA 和 service worker 在 GitHub Pages 的 HTTPS 下可以正常工作。`start_url: "./"` 和相对路径已经处理了仓库子路径。

> 如果仓库是 private，GitHub Pages 需要付费计划；前端代码本身不含秘密，public 仓库没问题。

## 真实双人同步：GitHub Pages + Supabase

**GitHub Pages 只能托管静态网页，不能存两个人的共享数据。** 推荐用 Supabase 做数据层，前端仍然放 GitHub Pages：

```
GitHub Pages（静态前端）  <──HTTPS──>  Supabase（Postgres + Auth + Realtime + RLS）
```

### 方案优势

- 免费额度对 2 个用户完全够用。
- 不需要自己买服务器、写后端 API。
- RLS 行级权限：只有同一房间的两个人能读写。
- Realtime：对方打卡/支援后，页面实时更新。
- 匿名登录：不用注册邮箱，打开就能用；V1 可加邮箱 magic link 找回身份。

### 接入步骤（约 5 分钟）

1. 在 [supabase.com](https://supabase.com) 新建一个免费项目。
2. 打开 **SQL Editor**，把 `supabase-schema.sql` 全部粘贴执行。
3. 打开 **Authentication → Providers → Anonymous sign-ins**，启用匿名登录。
4. 复制 **Project URL** 和 **anon public key**。
5. 把这两个值填到 `config.js`（填好两个值就会自动进入真实模式）：

```js
window.APP_CONFIG = {
  supabaseUrl: "https://xxxx.supabase.co",
  supabaseAnonKey: "eyJ..."
};
```

也可以不改文件：在演示版页面点 **设置 → 连接 Supabase**，把 URL 和 anon key 粘进去，页面会保存到本机并自动切换到真实模式。正式部署给两个人用时，建议直接写进 `config.js`，这样对方打开网页就能进入 onboarding。

6. 两个人都打开同一个部署地址：
   - 第一个人点「创建塔台」，得到 8 位房间码；
   - 第二个人点「加入塔台」，输入房间码，或直接打开邀请链接。

> 真实模式下，**同一个浏览器里的两个普通标签页属于同一个匿名账号**。要模拟两个人，请用两个不同浏览器、一个无痕窗口，或两台设备。

### 已实现的前端能力

- 匿名登录 `signInAnonymously()`；
- 自动恢复本机已有房间；
- 创建 / 加入房间（Supabase RPC：`create_room` / `join_room`）；
- 拉取 `members` / `checkins` / `nudges`；
- 订阅 Realtime：对方打卡、支援、改名、加入时自动刷新；
- 打卡 `upsert` 到 `checkins`（同一天可更正）；
- 支援 `insert` 到 `nudges`；
- 资料修改通过 `update_profile` RPC；
- 断线/切回页面时自动刷新；
- 设置里可连接 / 断开 Supabase，或回到本地演示。

### 验证状态

- 本地演示模式、打卡、支援、切换视角、单人等待队友：已用 Edge 无头浏览器跑过交互测试。
- **真实 Supabase 双浏览器 E2E 已通过**（2026-12-07，项目 `icbnygtjyanoikmljvci`）：
  - 两个独立浏览器匿名登录
  - A 创建房间 / B 加入
  - Realtime members
  - A 打卡西格玛 → B 实时看到
  - B 发送支援 → A 实时收到
- 测试房间的清理 SQL：

```sql
delete from public.rooms where code in ('8270AA52', '2041C68E');
```

- 真实模式增加了订阅状态提示与 30 秒兜底轮询，极端情况下漏掉 Realtime 事件也会在 30 秒内补上。

### 安全说明

- 前端只放 **anon public key**，它是公开的；权限由 RLS 控制。
- **绝对不要把 `service_role` key 放到前端或 GitHub。**
- 房间码 8 位随机，最多 2 人；两个人各自只能写自己的打卡。
- 匿名身份存在浏览器里；清缓存/换设备会丢失身份。V1 建议加邮箱 magic link。

## 项目结构

```
sigma-tower/
├─ index.html               页面骨架
├─ styles.css               深色玻璃 + 霓虹塔台风格
├─ app.js                   状态、渲染、交互、本地/Supabase 数据层
├─ memes.js                 动态梗文案库（段位/破功/双人/支援）
├─ config.js                Supabase 配置（默认本地演示）
├─ lib/supabase.js          本地 vendored Supabase JS（避免 CDN 依赖）
├─ supabase-schema.sql      Supabase 表、RPC、RLS、Realtime
├─ PRODUCT.md               产品方案（定位/机制/路线图/指标/风险）
├─ manifest.webmanifest     PWA manifest
├─ sw.js                    service worker（network-first 缓存）
├─ icon.svg                 应用图标
└─ tools/
   ├─ smoke-test.mjs        Edge 无头交互冒烟测试
   ├─ mobile-check.mjs      390px 移动端布局检查
   └─ supabase-mode-test.mjs Supabase 模式/错误路径检查
```

## 文案与产品原则

- **不羞辱、不制造焦虑**：破功也有尊严，重点是“明天复飞”。
- **诚实 > 完美**：编队出勤和西格玛连击分开计算，破功后不要消失。
- **SOS 不是失败**：高危状态是求救，不是背叛。
- **不涉露骨内容**：全部用航空/算法/多巴胺隐喻。
- **不替代医疗建议**：如果行为已经带来明显痛苦，建议寻求专业帮助。

## 下一步

1. 建一个 Supabase 免费项目，执行 `supabase-schema.sql`，开启 Anonymous sign-ins。
2. 把 Project URL + anon key 填入 `config.js`（或页面设置）。
3. 部署到 GitHub Pages，两个人打开同一个地址，创建/加入房间实测。
4. V1：周报、提醒、分享卡片、数据导出/删除、邮箱身份恢复。

更完整的产品思路见 `PRODUCT.md`。
