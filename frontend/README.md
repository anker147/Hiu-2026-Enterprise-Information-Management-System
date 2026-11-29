# Hiu EIMS 前端（frontend/）

深色玻璃拟态 UI 框架，视觉基准 = `docs/PRD.md` 第 6 章（v1.2）。所有取值、动效时长、缓动曲线以 PRD 为准，本 README 只讲结构与边界。

## 运行

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173（/api 代理到 localhost:8080）
npm run build      # 产物 dist/，生产由 Rust 端托管（PRD §2）
```

演示账号：`admin / admin123`（mock 登录，任意非空账号密码也可进）。

## 结构

```
src/
├─ styles/
│  ├─ tokens.css     # 唯一取值来源（PRD §6.2），组件禁止私定色值
│  ├─ base.css       # 重置 + 极光光斑背景 + 降级 @supports
│  ├─ glass.css      # 玻璃配方（唯一）+ 按钮/输入/骨架屏
│  └─ motion.css     # 液态动效（路由切换/入场/涟漪/呼吸）+ 降级
├─ lib/
│  ├─ particles.js       # 全局粒子场：60–120 粒子、鼠标视差、45fps 红线自动降级
│  ├─ tilt.js            # v-tilt 指令：卡片 3D 倾斜 ±6° + 流光跟随
│  ├─ countup.js         # 数字滚动 600ms
│  ├─ environment.js     # prefers-reduced-motion 响应式封装
│  ├─ icons.js           # 内联线性图标（零依赖）
│  └─ fluid/engine.js    # 流体玻璃 WebGL 引擎（shader 内核来自 fluidglass-ui
│                         #   skill 的 Canonical Fragment Shader，高光色参数化）
├─ components/
│  ├─ FluidCard.vue   # 流体粒子卡片（统计卡底座）：WebGL + CSS 兜底 + 左侧内容遮罩
│  ├─ GlassCard.vue   # 玻璃卡片：tilt + 入场交错 + 流光
│  ├─ StatCard.vue    # 统计卡：FluidCard + count-up 大数字
│  ├─ DockNav.vue     # 仿 iOS 悬浮 Dock + spring 指示条
│  ├─ TopBar.vue      # 面包屑/搜索占位/特效开关/通知/头像
│  ├─ ParticleField.vue / GlassButton.vue / AppToast.vue / AppIcon.vue
├─ pages/
│  ├─ LoginPage.vue      # 登录（mock 认证）
│  ├─ DashboardPage.vue  # 工作台 bento 网格（PRD §4.2）
│  └─ PlaceholderPage.vue# 其余 9 个模块占位，等 API.md 契约冻结
├─ stores/  # Pinia：app（特效开关/用户 mock）+ toast
└─ router/  # hash 路由 + 登录守卫 + admin 入口裁剪
```

## mock 边界（全站已铺示例数据，接 API 后删除 `src/mock/data.js` 并替换调用）

所有模块页面（组织/人员/任务/审批/公告/考勤/统计/资料库/日志/个人中心）均使用 `src/mock/data.js` 的示例数据渲染，数据口径与工作台一致（员工 32 / 任务 9 / 待审批 3 / 今日签到 28 / 部门 4）。

| 位置 | 现状 | 待替换 |
|---|---|---|
| 登录 | `stores/app.js mockLogin` + 700ms 假延迟 | `POST /api/v1/auth/login`（HttpOnly Cookie 会话） |
| Dashboard 数据 | 页面内常量数组 | `GET /api/v1/dashboard/summary` 等 |
| 全息文件夹环 | `mock/data.js folders`（工作台与资料库共用） | `GET /api/v1/files/summary`（PRD §4.11 资料库） |
| 各模块列表 | `mock/data.js`：departments/employees/tasks/approvals/notices/attendance/files/logs/statsCharts | 各自 `GET /api/v1/...` |
| 模块内操作 | 审批通过/驳回、签到、发布公告、上报进度 = 本地 state + toast | 各自 POST/PUT |
| 通知角标 | 写死 1 个红点 | 轮询 `GET /api/v1/notifications`（30s，P1） |

## 降级路径（PRD §6.7，均为已实现项）

1. `prefers-reduced-motion: reduce` → 粒子只画一帧、入场/路由动效退化为 ≤160ms 淡入淡出、tilt 禁用
2. 顶栏 ✨ 开关 → 全局特效关闭并持久化（`localStorage eims.effects`）
3. 无 WebGL / 引擎创建失败 → FluidCard 自动切 CSS 渐变兜底
4. 粒子场 3s 均值 < 45fps → 自动切静态星空并 toast 告知
5. 不支持 `backdrop-filter` → 玻璃面板退化为 `rgba(20,26,50,0.85)`（`base.css @supports`）
