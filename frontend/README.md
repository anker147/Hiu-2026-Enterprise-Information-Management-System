# Hiu EIMS 前端（frontend/）

深色玻璃拟态 UI 框架，视觉基准 = `docs/PRD.md` 第 6 章（v1.2）。所有取值、动效时长、缓动曲线以 PRD 为准，本 README 只讲结构与边界。

## 运行

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173（/api 代理到 localhost:8080）
npm run build      # 产物 dist/，生产由 Rust 端托管（PRD §2）
```

演示账号（初始密码均为 `admin123`）：`admin` / `gm` / `manager` / `hr` / `finance` / `dev` / `teacher`，分别对应 PRD §3.1 的 7 个角色，登录页可一键填入。菜单、按钮与数据范围按 `lib/permissions.js` 的权限基线裁剪。

内置 `admin` 首次登录会要求修改密码（PRD §4.1），之后请使用新密码；忘记演示密码时在登录页点「重置演示数据」，系统管理页的「恢复示例数据」则保留当前账号的密码。

## 结构

```
src/
├─ styles/
│  ├─ tokens.css     # 唯一取值来源（PRD §6.2），组件禁止私定色值
│  ├─ base.css       # 重置 + 极光光斑背景 + 降级 @supports
│  ├─ glass.css      # 玻璃配方（唯一）+ 按钮/输入/表单栅格/骨架屏
│  └─ motion.css     # 液态动效（路由切换/入场/涟漪/呼吸）+ 降级
├─ lib/
│  ├─ particles.js       # 全局粒子场：60–120 粒子、鼠标视差、45fps 红线自动降级
│  ├─ tilt.js            # v-tilt 指令：卡片 3D 倾斜 ±6° + 流光跟随
│  ├─ countup.js         # 数字滚动 600ms
│  ├─ environment.js     # prefers-reduced-motion 响应式封装
│  ├─ icons.js           # 内联线性图标（零依赖）
│  ├─ permissions.js     # 7 角色目录 + 权限基线矩阵（PRD §3.3）+ scope 裁剪
│  ├─ format.js          # 日期/编号/手机号脱敏/文件大小等格式化
│  ├─ hash.js            # 演示口令 SHA-256 摘要（只存摘要不存明文）
│  ├─ files.js           # 文件校验（白名单 / 20MB / 文件名）+ 头像 canvas 压缩 512×512
│  ├─ csv.js             # CSV 导出（UTF-8 BOM）
│  ├─ pagination.js      # 列表分页（对齐 PRD §7 的 page / page_size / { total, items }）
│  ├─ mockLoad.js        # 模拟接口时延与失败的加载态（骨架屏 / 失败重试）
│  ├─ theme.js           # 系统调色板：6 套预设 + 自定义强调色 / 玻璃浓度 / 圆角三档；
│  │                     #   派生色阶、强调色上的文字按对比度自动取深 / 浅
│  ├─ dashboardWidgets.js # 工作台小组件注册表（区域 / 尺寸档 / 可见条件）+ 布局预设
│  ├─ paneFlash.js       # v-pane-flash 指令：筛选 / 翻页后列表轻量重入
│  ├─ scrollFade.js      # v-scroll-fade 指令：列表溢出时底部渐隐
│  ├─ relevance/graph.js # 资料关联图谱算法（移植自 neural-creator-dashboard）
│  └─ fluid/engine.js    # 流体玻璃 WebGL 引擎（shader 内核来自 fluidglass-ui
│                         #   skill 的 Canonical Fragment Shader，高光色参数化）
├─ components/
│  ├─ FluidCard.vue      # 流体粒子卡片（统计卡底座）：WebGL + CSS 兜底 + 左侧内容遮罩
│  ├─ GlassCard.vue      # 玻璃卡片：tilt + 入场交错 + 流光
│  ├─ GlassDialog.vue    # 玻璃弹窗（原生 <dialog> 顶层渲染，进出场过渡；close 立即触发，closed 在退场后触发；closable=false 不可关闭）
│  ├─ PaneSwitch.vue     # 页内切换动效容器（页签 / 分段器 / 视图切换统一走这里；只补间 transform / opacity）
│  ├─ ThemePanel.vue     # 个性化面板（调色板入口：顶栏按钮 / 个人中心）
│  ├─ DashboardLayoutDialog.vue  # 工作台布局：预设 / 小组件显隐 / 尺寸，按账号保存
│  ├─ ConfirmDialog.vue  # 二次确认（删除/离职/撤回统一走这里）
│  ├─ ForceChangePasswordDialog.vue  # 首次登录强制改密（不可关闭）
│  ├─ UploadDialog.vue   # 资料库上传弹窗（拖拽 + 点击、多选、逐个进度、校验失败标红、失败可重试）
│  ├─ TaskDetail.vue     # 任务详情抽屉（进度 / 基本信息 / 上报 / 上报记录）
│  ├─ GlobalSearch.vue   # 顶栏全局搜索（员工 / 任务 / 公告）
│  ├─ StatCard.vue / DockNav.vue / TopBar.vue（含通知中心）
│  ├─ EmployeeDialog.vue / EmployeeDrawer.vue / DeptDialog.vue       # 人员与部门（含头像上传）
│  ├─ ApprovalDetail.vue / DecisionDialog.vue                        # 审批详情与裁决
│  ├─ LibraryGalaxy.vue   # 资料库关联星系（光球 + 水母分类，可拖拽 / 悬停看详情）：同一组件两档——
│  │                      #   资料库页嵌紧凑档（点击水母筛选分类并滚到列表），/galaxy 整页展示档（带「问星系」）
│  ├─ HoloFolderRing.vue / ConnectionLines.vue / RelevanceInsight.vue   # 视觉核心件（关系洞察 = 关系链 + 问图谱）
│  ├─ RelevanceGraph.vue  # 早期的谱线图，资料库页已改用 LibraryGalaxy；文件保留但当前无引用
│  └─ ParticleField.vue / GlassButton.vue / Segmented.vue / EmptyState.vue / AppToast.vue / AppIcon.vue
│                         # 以及 AppPager（统一分页）/ UserAvatar / SkeletonBlock / ErrorCard / MicroSwitch
├─ pages/                # 12 个模块页：登录 / 工作台 / 组织 / 人员 / 任务 / 审批 / 公告 /
│                        #   考勤 / 统计 / 资料库 / 系统 / 日志 / 个人中心 + /galaxy 星系预览
├─ stores/               # Pinia：app（会话）/ org / approvals / tasks / notices / logs / library /
│                        #   attendance / files / toast / prefs（个人偏好：工作台布局 + 调色板，按账号）
└─ router/               # hash 路由 + 登录守卫 + 按权限点裁剪入口
```

## 个人偏好（调色板 / 工作台布局）

- 调色板（`lib/theme.js` + `ThemePanel.vue`）：6 套深色预设 + 自定义强调色起止，外加玻璃浓度滑杆与圆角三档。默认预设即 PRD §6.2 原值；默认状态下不写入任何行内变量，页面与接入前逐像素一致。换色时把强调色、极光光斑、关联线、强调色上的文字色与派生色阶写到 `<html>` 的行内变量上，所有读取 `tokens.css` 变量的样式随之变化；JS 侧的粒子场（`setPalette`）与流体卡（`setColors`）同步换色。成功 / 警告 / 危险语义色、头像与文件夹的分类色、资料库图谱配色不随调色板变化。
- 工作台小组件（`lib/dashboardWidgets.js` + `DashboardLayoutDialog.vue`）：每张卡在注册表里声明区域与尺寸档；布局预设、显隐、尺寸在欢迎卡上的「布局」里调整。全息文件夹环为固定核心件，待办列至少保留一张；暂未做拖拽换位（注册表已预留 `order`）。
- 两项偏好都按账号保存在 `localStorage` 的 `eims.prefs.v1`，登录页使用默认配色，「重置演示数据」不清除偏好。

## mock 边界（接 API 后删除 `src/mock/data.js` 并把 store 动作替换为接口调用）

示例数据分两层：`src/mock/data.js` 是只读种子；各模块 store 以种子初始化，用户的增删改保存在浏览器 `localStorage`（键名前缀 `eims.`）。公司级口径（编制 32、部门编制、资料库初始水位 91.6%）为示例值；员工、申请、任务、公告、考勤、文件在各 store 之间互相同步。各页面的 UI 已按接口要返回的数据形态定稿，接入时只替换数据来源。

调试开关（仅示例数据阶段，定义在 `index.html`）：控制台执行 `window.__eims.failNext = true` 让下一次模拟请求失败（预览失败重试态），`failUpload = true` 让下一次上传失败，`delay = 800` 调大模拟时延（预览骨架屏）；`window.__errs` 收集运行时错误。

| 位置 | 现状 | 待替换 |
|---|---|---|
| 登录 / 会话 | `stores/app.js`：账号口令校验、5 次失败锁定 10 分钟、记住登录、会话 12h 过期（按登录时间判断，过期回登录页并 toast） | `POST /api/v1/auth/login`（HttpOnly Cookie 会话，`429` 携带剩余秒数），守卫换 401 拦截 |
| 首次登录改密 | 登录态带 `mustChangePwd` 时弹出不可关闭的 `ForceChangePasswordDialog`；建员工可勾选；摘要存员工档案（`lib/hash.js`，仅演示） | 服务端 Argon2id + 旧会话吊销（PRD §4.1 / §8.1） |
| 工作台 | 待审批 / 我的任务 / 公告 / 今日签到 / 容量水位取自 store；加载骨架屏与失败重试由 `lib/mockLoad.js` 模拟；员工总数 32 为编制口径示例值 | `GET /api/v1/dashboard/summary` 等（任一接口失败时该卡显示失败 + 重试） |
| 全局搜索 / 导出 | 顶栏搜索在前端聚合各 store；员工、任务、月度汇总的 CSV 由 `lib/csv.js` 前端生成 | `GET /api/v1/search?q=`；导出可改为服务端生成 |
| 全息文件夹环 | `stores/library.js`（种子 + 自建文件夹存 localStorage） | `GET /api/v1/files/summary`（PRD §4.11） |
| 组织 / 人员 | `stores/org.js`：部门与员工增改（含头像）、离职、账号启停与角色调整；列表的关键字 / 部门 / 职务 / 状态筛选与分页在前端完成 | `/api/v1/departments`、`/api/v1/employees?keyword=&dept_id=&role=&page=&page_size=` |
| 审批 | `stores/approvals.js`：草稿 / 提交 / 撤回 / 通过 / 驳回状态机；三个页签的分页在前端完成 | `/api/v1/applications`（服务端负责状态流转与自审 403） |
| 任务 | `stores/tasks.js`：发布 / 指派、进度上报、指派与完成通知；详情抽屉 `TaskDetail.vue` | `/api/v1/tasks`、`/api/v1/tasks/:id/reports`（非本人上报 403） |
| 公告 | `stores/notices.js`：发布 / 撤回 / 置顶 / 已读；阅读弹窗支持 `?open=<id>` 直达 | `/api/v1/notices`、已读上报接口 |
| 通知角标 | 由未读公告 + 审批结果 + 任务指派 / 完成派生 | 轮询 `GET /api/v1/notifications`（30s，P1） |
| 个人偏好 | `stores/prefs.js`：调色板与工作台布局按账号存 `localStorage`（`eims.prefs.v1`），字段 `{ dashboard, theme }` | `PUT /api/v1/users/me/preferences`（字段保持同名，PRD §4.9 个人中心） |
| 操作日志 | `stores/logs.js`：示例数据 + 本地操作留痕；按域与关键字筛选、分页在前端完成 | 服务端审计落库，前端只读：`GET /api/v1/logs?domain=&keyword=&page=&page_size=` |
| 考勤 | `stores/attendance.js`：真实签到存 localStorage，其余签到按稳定散列派生；概览范围按 `attendance.overview` 的 scope 裁剪 | `GET/POST /api/v1/attendance`（范围由服务端过滤） |
| 统计 | `pages/StatsPage.vue` 由各 store 现算：考勤 / 部门 / 打卡异常 / 任务 / 申请 / 月度汇总 6 个模块，manager 仅本部门，dev / teacher 为个人精简版 | 各聚合接口 `GET /api/v1/stats/...`（前端不做二次计算，PRD §4.8） |
| 资料库 | `stores/files.js`：文件元数据 + 容量水位（种子文件带 `tags` / `refs`，关联星系与关系洞察的连线由它们推导；本地上传的文件暂无标签）；上传为模拟进度（`UploadDialog.vue`）；下载仍为 toast | `GET/POST/DELETE /api/v1/files`（记录含 `tags` / `refs`）、`GET /api/v1/files/:id/raw`（鉴权下载）、`GET /api/v1/files/summary` |
| 资料关联星系 | `lib/relevance/graph.js` 由文件的标签 / 引用建图，`LibraryGalaxy.vue` 渲染；「问你的图谱」是本地规则检索，不调用 AI | 服务端返回节点 / 连边，或提供标签与引用接口 |
| 列表分页 | `lib/pagination.js` + `AppPager.vue` 在前端切片 | 服务端分页（`?page=&page_size=` → `{ total, items }`） |

权限只在前端做展示裁剪（`can(role, perm)`），真实鉴权由服务端执行：默认拒绝、越权统一 403（PRD §3.2 / §8.3）。

## 降级路径（PRD §6.7，均为已实现项）

1. `prefers-reduced-motion: reduce` → 粒子只画一帧、入场/路由动效退化为 ≤160ms 淡入淡出、tilt 禁用；弹窗 / 抽屉 / 滑块 / Dock 指示条同样只做 ≤160ms 透明度过渡，装饰性循环动画（极光、铃铛、徽点脉冲、骨架屏微光等）关闭。规则集中在 `styles/motion.css` 末尾（含页内切换 `.pane-*` 与登录页开屏动效），应用级特效开关 `html.fx-off` 与之同语义
2. 顶栏 ✨ 开关 → 全局特效关闭并持久化（`localStorage eims.effects`）
3. 无 WebGL / 引擎创建失败 → FluidCard 自动切 CSS 渐变兜底
4. 粒子场 3s 均值 < 45fps → 自动切静态星空并 toast 告知
5. 不支持 `backdrop-filter` → 玻璃面板退化为 `rgba(20,26,50,0.85)`（`base.css @supports`）
6. 特效关闭、帧率降级或 reduced-motion → 资料库关联星系的光球与水母视频暂停并停在封面帧；画布连线、拖拽与点击筛选不受影响
