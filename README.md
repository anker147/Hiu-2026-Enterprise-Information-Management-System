# Hiu EIMS 2026 · 企业信息管理系统

> 深色玻璃拟态 × 液态动效 × 力学可交互的企业信息管理平台。
> Vue 3 + Vite 前端（当前仓库内容）· Rust + SQLite 后端（D1 契约冻结后启动）。
> 7 天课程项目 · AI 辅助开发。

![工作台 Dashboard](docs/screenshots/dashboard.png)

![资料库 · 相关性暗场板](docs/screenshots/files-spectrum.png)

## ✨ 视觉核心件

| 核心件 | 说明 |
|---|---|
| **流体粒子统计卡** | WebGL 流体 shader（FBM/domain-warp）+ 鼠标扰动，4 卡专属冷色配色 |
| **全息文件夹环** | BOLI 式三层拟态文件夹（后板/彩纸/磨砂前袋）+ 拖拽惯性旋转 + 悬停开袋微交互 |
| **资料相关性暗场板** | Control AI 风格任务控制台：紫色光球核心 → 发丝谱线 → 方形中继 → 密集条目 + 详情面板 |
| **关联线仪表盘** | 卡片间业务含义连线，流动虚线 + 数据脉冲 + 端点呼吸 |
| **关系洞察 + 问图谱** | 资料库内：文档的出链/反链/双向/二度关联分析，沿关系链跳转；本地规则问答（孤立文档、双向关联、核心文档…），不调用 AI |
| **微交互全家桶** | iOS 开关、按钮涟漪、铃铛摇摆、任务完成打勾、数字滚动、卡片 3D 倾斜 |

所有特效均带**完整降级链路**（PRD §6.7）：`prefers-reduced-motion` → 特效开关 → 无 WebGL → 低帧率自动降级 → 无 `backdrop-filter` 兜底。

## 🚀 快速开始

**在线预览（无需安装）**：[https://anker147.github.io/Hiu-2026-Enterprise-Information-Management-System/docs/app/](https://anker147.github.io/Hiu-2026-Enterprise-Information-Management-System/docs/app/) —— GitHub Pages 直接托管构建产物（`docs/app/`），数据为全量 mock，无需后端。

本地运行：

```bash
git clone https://github.com/anker147/Hiu-2026-Enterprise-Information-Management-System.git
cd Hiu-2026-Enterprise-Information-Management-System/frontend
npm install
npm run dev        # http://localhost:5173（/api 代理到 localhost:8080）
npm run build      # 产物 dist/，生产将由 Rust 后端托管（单 exe 交付）
```

> Pages 预览更新方式：`cd frontend && npm run build && rm -rf ../docs/app && mkdir -p ../docs/app && cp -r dist/* ../docs/app/`，提交推送后 Pages 自动重建。

演示账号（密码均为 `admin123`，登录页可一键填入）：`admin` 管理员 · `gm` 总经理 · `manager` 部门经理（技术部）· `hr` 人力 · `finance` 财务 · `dev` 程序员 · `teacher` 教师。不同角色看到的菜单、数据和可操作项不同；连续输错 5 次锁定 10 分钟；勾选「记住登录状态」后刷新不掉线。

## 🧭 全站模块（示例数据版）

工作台 · 组织 · 人员 · 任务 · 审批 · 公告 · 考勤 · 统计 · 资料库 · 系统 · 日志 · 个人中心

功能范围覆盖课程作业参考的页面清单（登录、工作台、员工列表与详情、组织架构、请假申请、审批中心、通知公告、权限管理），并打通了核心业务闭环：

| 主线 | 已实现（前端示例数据版） |
|---|---|
| 请假审批 | 发起申请（自动算天数、可带附件、可存草稿）→ 待我审批（通过 / 驳回，驳回必填意见，不能自审）→ 我的申请（查看结果、撤回、再次申请）→ 审批记录与流转轨迹留存；申请人审批后在顶栏通知中心收到结果 |
| 员工全生命周期 | 新建（含登录账号与初始密码）→ 编辑（部门 / 岗位 / 角色变动写入入职记录）→ 离职（二次确认、软删除、账号停用）；详情抽屉含基本信息、岗位、入职记录、请假记录；列表手机号默认脱敏、分页可用 |
| 组织架构 | 卡片 / 表格 / 架构树三种视图，部门新建、编辑、删除（有员工时禁止删除） |
| 任务 | 发布并指派任务 → 被指派人滑杆上报进度 → 100% 自动完成 |
| 公告 | 按类型（通知 / 公告 / 制度 / 活动）发布、置顶、撤回；未读进入通知中心 |
| 权限 | 7 角色权限基线矩阵（PRD §3.3）驱动菜单、按钮与数据范围裁剪；管理员可启停账号、调整角色 |
| 审计 | 登录成败、人员与部门变动、审批裁决、公告与任务操作实时写入操作日志 |

在系统管理页点「恢复示例数据」可把以上操作全部还原。

示例数据统一收敛在 [`frontend/src/mock/data.js`](frontend/src/mock/data.js)（种子）与 `frontend/src/stores/`（各模块 store，改动保存在浏览器 localStorage）——**接 API 后删除 mock 并把 store 动作替换为接口调用**，逐项对照见 [frontend/README.md](frontend/README.md) 的 mock 边界表。

## 📐 设计基准

- 产品需求文档：[`docs/PRD.md`](docs/PRD.md)（v1.2，UI 与功能的唯一基准）
- 第三方代码与素材说明：[`NOTICE.md`](NOTICE.md)
  - 7 角色权限基线（权限点目录 + 角色基线表）
  - 会话认证（HttpOnly Cookie + 可吊销 Session）
  - 文件与资料库模块、安全设计规范（借鉴 [Stella-Esports-System](https://github.com/anker147/Stella-Esports-System)）
- UI 取值唯一来源：`frontend/src/styles/tokens.css`（组件禁止私定主题色值）

## 🗂 仓库结构

```
├─ docs/
│  ├─ PRD.md              # 产品需求文档 v1.2
│  └─ screenshots/        # 页面截图
└─ frontend/              # Vue 3 前端（详见 frontend/README.md）
   ├─ src/styles/         # tokens / glass / motion（设计系统）
   ├─ src/lib/            # 粒子场 / 3D tilt / 流体 shader 引擎 / 权限目录 / 格式化
   ├─ src/components/     # FluidCard / HoloFolderRing / ConnectionLines / GlassDialog…
   ├─ src/pages/          # 12 个模块页 + 星系预览
   ├─ src/mock/           # ⚠ 全站示例数据种子（临时）
   └─ src/stores/         # Pinia：会话 / 组织 / 审批 / 任务 / 公告 / 日志 / 资料库
```

## 👥 团队分工

| 成员 | 职责 |
|---|---|
| 于航 | 项目经理 · PRD · 前端 UI 设计 |
| 李梓溪 | 数据库 |
| 刘金方 · 彭潇潇 | 后端（Rust + SQLite） |
| 刘子涵 | 前端 |
| 薛朵 | 测试 |
| 李庆男 | 文档 |

## 📋 状态与路线

- [x] PRD v1.2 评审稿
- [x] 前端框架 + 设计系统 + 视觉核心件
- [x] 全站示例数据页（12 模块）
- [x] 请假审批、员工、部门、任务、公告的前端业务闭环 + 7 角色权限裁剪（示例数据版）
- [ ] D1：冻结 `docs/API.md`（接口契约）
- [ ] Rust 后端（axum + rusqlite，单 exe 托管前端产物）
- [ ] mock → 真实 API 全量替换
- [ ] 系统测试 · 文档定稿 · 演示

## 📄 说明

仅供课程学习交流使用。示例数据中的企业、人名均为虚构。
