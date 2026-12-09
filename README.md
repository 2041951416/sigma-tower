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
- 30 天双人热力图：可切换「过去 → 未来 / 近 30 天历史」；默认把过去放左、今天居中、未来放右
- **账号注册 / 邮箱登录**：数据跟账号绑定，换设备登录可恢复；旧的游客设备在设置里绑定邮箱即可保留数据
- **从头像相册上传**：自动裁剪 256×256，存 Supabase Storage，双人卡片/热力图/动态同步显示
- 支援话术（不补刀，只递水）
- 邀请房间 / 复制链接
- 设置、资料编辑、导出 JSON、重置演示
- **明亮 iOS 玻璃皮肤 + 动效**：hero 入场、按钮高光、卡片悬浮、背景极光；支持「减少动态效果」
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
2. 把 `C:\Users\20419\sigma-tower` 里的文件推上去（至少包括 `index.html`、`styles.css`、`skin.css`、`app.js`、`memes.js`、`config.js`、`lib/supabase.js`、`manifest.webmanifest`、`sw.js`、`icon.svg`）。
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
- **邮箱账号 + 游客模式**：注册后数据跟账号走；游客可先体验，之后在设置里绑定邮箱保留数据。
- **头像 Storage**：`avatars` 公共桶，写入只允许本人目录。

### 接入步骤（约 5 分钟）

1. 在 [supabase.com](https://supabase.com) 新建一个免费项目。
2. 打开 **SQL Editor**，把 `supabase-schema.sql` 全部粘贴执行。
   - 如果是**已经部署过**的旧项目，额外执行 `supabase-migration-v2.sql`（头像字段、头像桶、三参数 `update_profile`）。
3. **Authentication → Providers → Email** 保持开启（邮箱注册/登录）。
   - 想注册后立刻登录：关闭 **Confirm email**；
   - 保留邮箱确认：到 **Authentication → URL Configuration**，把 `https://2041951416.github.io/sigma-tower/` 加入 Site URL 和 Redirect URLs。本项目注册/绑定时会把当前页面作为 `emailRedirectTo`。
4. **Authentication → Providers → Anonymous sign-ins** 可选：开启后游客可以先体验；不开启就只允许邮箱账号。
5. 复制 **Project URL** 和 **anon public key**。
6. 把这两个值填到 `config.js`（填好两个值就会自动进入真实模式）：

```js
window.APP_CONFIG = {
  supabaseUrl: "https://xxxx.supabase.co",
  supabaseAnonKey: "eyJ..."
};
```

也可以不改文件：在演示版页面点 **设置 → 连接 Supabase**，把 URL 和 anon key 粘进去，页面会保存到本机并自动切换到真实模式。正式部署给两个人用时，建议直接写进 `config.js`，这样对方打开网页就能进入 onboarding。

7. 两个人都打开同一个部署地址：
   - 各自用邮箱注册 / 登录（或先用游客模式）；
   - 第一个人点「创建塔台」，得到 8 位房间码；
   - 第二个人点「加入塔台」，输入房间码，或直接打开邀请链接。

> 同一个浏览器里的两个普通标签页属于同一个账号；要模拟两个人，请用两个不同浏览器、无痕窗口或两台设备。

### 账号与头像

- 新用户：登录页用邮箱 + 密码注册；注册后创建/加入房间。
- 已有游客数据：设置 → 账号 → **绑定邮箱，保留数据**。Supabase 更新的是同一个 `user_id`，房间和打卡不会丢。
- 换设备：用同一邮箱登录，`members` / `checkins` 自动恢复。
- 邮箱确认：如果 Supabase 开着 Confirm email，注册/绑定后会收到确认邮件；点链接回到本站即可。若不想多一步，可在 Supabase 关闭 Confirm email。
- 头像：设置 → 点击头像从相册选择；前端裁剪 256×256，上传 `avatars/<user_id>/...`，写回 `members.avatar_url`。

### 已实现的前端能力

- 邮箱注册 / 登录（`signUp` / `signInWithPassword`）；游客模式保留；
- 游客绑定邮箱（`updateUser` 同一 user_id，数据不迁移）；
- 自动恢复本机已有房间；换设备登录恢复数据；
- 创建 / 加入房间（Supabase RPC：`create_room` / `join_room`）；
- 拉取 `members` / `checkins` / `nudges`；
- 订阅 Realtime：对方打卡、支援、改名、换头像、加入时自动刷新；
- 打卡 `upsert` 到 `checkins`（同一天可更正）；
- 支援 `insert` 到 `nudges`；
- 资料/头像修改通过 `update_profile` RPC + Storage；
- 断线/切回页面时自动刷新；
- 设置里可连接 / 断开 Supabase，或回到本地演示；
- 飞行记录：`过去 → 未来`（过去左、今天居中、未来右）与 `近 30 天历史` 可切换，偏好存本机。

### 验证状态

- 2026-12-09：明亮 iOS 玻璃皮肤、`过去 → 未来 / 近 30 天历史` 切换、本地头像上传、打卡弹窗、移动端 390px 无横向溢出，已用 Edge + Playwright 跑过；无控制台错误。
- 2026-12-09：真实 Supabase 登录页/注册页/游客进入 onboarding 已验证（游客会创建匿名 Auth 用户，不写房间/打卡）。
- **邮箱注册、游客绑定邮箱、Storage 头像上传**需要先完成 Supabase 的 Email provider 配置和 `supabase-migration-v2.sql`；当前尚未做真实邮箱/Storage 的端到端测试。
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
- 邮箱账号由 Supabase Auth 管理；游客身份仍存在浏览器里，清缓存/换设备会丢失，**请先在设置里绑定邮箱**。
- 头像桶是公开读取的（只有拿到具体 URL 才能看到）；写入只允许本人 `user_id` 目录。不要上传敏感图片。

## 项目结构

```
sigma-tower/
├─ index.html               页面骨架
├─ styles.css               基础布局与组件
├─ skin.css                 明亮 iOS 玻璃皮肤 + 动效
├─ app.js                   状态、渲染、交互、认证/头像/本地/Supabase 数据层
├─ memes.js                 动态梗文案库（段位/破功/双人/支援）
├─ config.js                Supabase 配置（默认本地演示）
├─ lib/supabase.js          本地 vendored Supabase JS（避免 CDN 依赖）
├─ supabase-schema.sql      Supabase 表、RPC、RLS、Realtime、头像桶
├─ supabase-migration-v2.sql 旧项目升级（头像字段/桶/三参数 update_profile）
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

1. 建一个 Supabase 免费项目，执行 `supabase-schema.sql`；已有项目执行 `supabase-migration-v2.sql`。
2. 开启 Email provider；需要游客模式时再开启 Anonymous sign-ins。
3. 把 Project URL + anon key 填入 `config.js`（或页面设置）。
4. 部署到 GitHub Pages；两个人用邮箱注册/登录，创建/加入房间实测。
5. 已有游客数据：先在设置里绑定邮箱，再测试换设备登录和头像上传。
6. V1：周报、提醒、分享卡片、数据导出/删除、邮箱找回密码。

更完整的产品思路见 `PRODUCT.md`。
