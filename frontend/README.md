# Hiu EIMS 前端（frontend/）

深色玻璃拟态 UI 框架，视觉基准 = `docs/PRD.md` 第 6 章（v1.2）。所有取值、动效时长、缓动曲线以 PRD 为准，本 README 只讲结构与边界。

## 运行

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173（/api 代理到 localhost:8080）
npm run build      # 产物 dist/，生产由 Rust 端托管（PRD §2）
```

演示账号（密码均为 `admin123`）：`admin` / `gm` / `manager` / `hr` / `finance` / `dev` / `teacher`，分别对应 PRD §3.1 的 7 个角色，登录页可一键填入。菜单、按钮与数据范围按 `lib/permissions.js` 的权限基线裁剪。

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
│  ├─ format.js          # 日期/编号/手机号脱敏等格式化
│  ├─ hash.js            # 演示口令 SHA-256 摘要（只存摘要不存明文）
│  ├─ relevance/graph.js # 资料关联图谱算法（移植自 neural-creator-dashboard）
│  └─ fluid/engine.js    # 流体玻璃 WebGL 引擎（shader 内核来自 fluidglass-ui
│                         #   skill 的 Canonical Fragment Shader，高光色参数化）
├─ components/
│  ├─ FluidCard.vue      # 流体粒子卡片（统计卡底座）：WebGL + CSS 兜底 + 左侧内容遮罩
│  ├─ GlassCard.vue      # 玻璃卡片：tilt + 入场交错 + 流光
│  ├─ GlassDialog.vue    # 玻璃弹窗（原生 <dialog> 顶层渲染）
│  ├─ ConfirmDialog.vue  # 二次确认（删除/离职/撤回统一走这里）
│  ├─ StatCard.vue / DockNav.vue / TopBar.vue（含通知中心）
│  ├─ EmployeeDialog.vue / EmployeeDrawer.vue / DeptDialog.vue       # 人员与部门
│  ├─ ApprovalDetail.vue / DecisionDialog.vue                        # 审批详情与裁决
│  ├─ HoloFolderRing.vue / ConnectionLines.vue / Relevance*.vue      # 视觉核心件
│  └─ ParticleField.vue / GlassButton.vue / AppToast.vue / AppIcon.vue
├─ pages/                # 12 个模块页：登录 / 工作台 / 组织 / 人员 / 任务 / 审批 / 公告 /
│                        #   考勤 / 统计 / 资料库 / 系统 / 日志 / 个人中心 + /galaxy 星系预览
├─ stores/               # Pinia：app（会话）/ org / approvals / tasks / notices / logs / library / toast
└─ router/               # hash 路由 + 登录守卫 + 按权限点裁剪入口
```

## mock 边界（接 API 后删除 `src/mock/data.js` 并把 store 动作替换为接口调用）

示例数据分两层：`src/mock/data.js` 是只读种子；各模块 store 以种子初始化，用户的增删改保存在浏览器 `localStorage`（键名前缀 `eims.`）。公司级口径（员工 32 / 今日签到 28 / 部门编制）为示例值，人员、申请、任务、公告的列表数据在 store 之间互相同步。

| 位置 | 现状 | 待替换 |
|---|---|---|
| 登录 / 会话 | `stores/app.js login`：账号口令校验、5 次失败锁定 10 分钟、记住登录（localStorage / sessionStorage 会话） | `POST /api/v1/auth/login`（HttpOnly Cookie 会话），守卫换 401 拦截 |
| 改密 / 初始密码 | `lib/hash.js` SHA-256 摘要存于员工档案（仅演示） | 服务端 Argon2id + 会话吊销（PRD §4.1 / §8.1） |
| Dashboard 数据 | 待审批 / 我的任务 / 公告取自 store；员工总数与签到为示例常量 | `GET /api/v1/dashboard/summary` 等 |
| 全息文件夹环 | `stores/library.js`（种子 + 自建文件夹存 localStorage） | `GET /api/v1/files/summary`（PRD §4.11） |
| 组织 / 人员 | `stores/org.js`：部门与员工增改、离职、账号启停与角色调整 | `/api/v1/departments`、`/api/v1/employees` |
| 审批 | `stores/approvals.js`：草稿 / 提交 / 撤回 / 通过 / 驳回状态机 | `/api/v1/applications`（服务端负责状态流转与自审 403） |
| 任务 / 公告 | `stores/tasks.js`、`stores/notices.js` | `/api/v1/tasks`、`/api/v1/notices` |
| 通知角标 | 由未读公告 + 我的申请审批结果派生 | 轮询 `GET /api/v1/notifications`（30s，P1） |
| 操作日志 | `stores/logs.js`：示例数据 + 本地操作留痕 | 服务端审计落库，前端只读 |
| 考勤 / 统计 / 资料库 | `mock/data.js`：attendance / statsCharts / files | 各自 `GET /api/v1/...` |

权限只在前端做展示裁剪（`can(role, perm)`），真实鉴权由服务端执行：默认拒绝、越权统一 403（PRD §3.2 / §8.3）。

## 降级路径（PRD §6.7，均为已实现项）

1. `prefers-reduced-motion: reduce` → 粒子只画一帧、入场/路由动效退化为 ≤160ms 淡入淡出、tilt 禁用
2. 顶栏 ✨ 开关 → 全局特效关闭并持久化（`localStorage eims.effects`）
3. 无 WebGL / 引擎创建失败 → FluidCard 自动切 CSS 渐变兜底
4. 粒子场 3s 均值 < 45fps → 自动切静态星空并 toast 告知
5. 不支持 `backdrop-filter` → 玻璃面板退化为 `rgba(20,26,50,0.85)`（`base.css @supports`）
