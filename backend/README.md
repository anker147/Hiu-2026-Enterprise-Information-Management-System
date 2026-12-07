# EIMS 后端（Rust + Axum + SQLite）

接口契约唯一来源：`../docs/openapi.yaml`。本目录只实现契约，不反向定义契约。
契约里 46 个 path / 58 个 operation 已全部实现，无缺失、无多余。

## 运行

```bat
:: 方式一：双击 / 命令行执行（自动补齐 MinGW 与 cargo 的 PATH）
run.bat

:: 方式二：已把 cargo 与 MinGW 加入 PATH 时
cd backend
cargo run
```

默认监听 `http://127.0.0.1:8080`，数据库文件首次启动自动建在 `backend/data/eims.db`。

> 本机 `cargo run` 必须先让 MinGW 进 PATH（`rusqlite` 的 `bundled` 特性要用 gcc 编内联 SQLite），
> 否则链接阶段会失败。`run.bat` 已封装这一步。

### 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `EIMS_ADDR` | `127.0.0.1:8080` | 监听地址 |
| `EIMS_DB` | `backend/data/eims.db` | SQLite 文件路径，测试时可指向临时文件 |
| `EIMS_CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | 允许的前端源，逗号分隔 |
| `EIMS_DISABLE_RESET` | 未设置 | 设置后 `/system/reset-demo` 返回 404（生产演示可关） |
| `RUST_LOG` | `info` | 日志级别 |

## 演示账号

全部口令 `admin123`（与前端 `mock/data.js` 的 `DEMO_PASSWORD` 一致）：

`admin` / `gm` / `manager` / `chentuo` / `hr` / `finance` / `dev` / `jiangli` / `teacher` / `peizhao` / `yunxiu` / `wendi`

`admin` 带 `must_change_pwd=1`，用于验证首次登录强制改密；`qinshu` 为离职账号，登录返回 `403 EMPLOYEE_LEFT`。

## 接口清单（全部已实现）

| 模块 | 方法与路径 | 关键规则 |
|---|---|---|
| 认证 | `POST /auth/login`、`POST /auth/logout`、`GET /auth/me`、`POST /auth/password` | Argon2id；5 次失败锁 10 分钟（429 + `Retry-After`）；改密/停用即吊销会话 |
| 偏好 | `GET/PUT /users/me/preferences` | 局部合并 + 结构校验（`glass` 0.5–1.5、`radius` 三档、`#RRGGBB`） |
| 工作台 | `GET /dashboard/summary` | 四卡按角色裁剪，`capacity` 仅 admin |
| 组织 | `GET/POST /departments`、`PUT/DELETE /departments/{id}` | `count` 支持编制口径；改名由 `dept_id` 外键天然生效；非空部门删除 409 |
| 人员 | `GET/POST /employees`、`GET/PUT /employees/{id}`、`POST /employees/{id}/dismiss`、`PATCH /employees/{id}/account`、`PUT /employees/{id}/avatar`、`GET /avatars/{name}` | 列表永不返回口令；无 `people.manage` 手机号脱敏；调岗/转正/离职自动写 history；停用即时吊销会话；不能停用/降级自己 |
| 审批 | `GET/POST /applications`、`GET/PUT/DELETE /applications/{id}`、`/submit`、`/withdraw`、`/decision` | `inbox` 排除本人；**自审 403 `SELF_REVIEW_FORBIDDEN`**；仅草稿可改/删/提交；提交时才生成 `LV+日期+流水`；驳回必须填意见 |
| 任务 | `GET/POST /tasks`、`GET /tasks/{id}`、`GET/POST /tasks/{id}/reports` | `status` 服务端派生；**仅被指派人可上报 403 `NOT_ASSIGNEE`**；progress=100 自动完成并通知发布人；离职员工任务不进范围列表 |
| 公告 | `GET/POST /notices`、`DELETE /notices/{id}`、`PATCH /notices/{id}/pin`、`POST /notices/{id}/read`、`POST /notices/read-all`、`GET /notifications` | 置顶优先 + 时间倒序；`unread` 按当前用户；撤回为软删除；发布进全员通知中心 |
| 考勤 | `GET /attendance/mine`、`POST /attendance/check-in`、`GET /attendance/overview` | `days` 覆盖整月（含周末/未来）；`summary` 只算已过工作日；重复签到 409；概览 `stats` 按全量名册 |
| 统计 | `GET /stats/{attendance,departments,attendance-abnormal,tasks,applications,monthly}` | 范围跟随 `stats.view`；折线含无数据周末；异常统计为近 30 天且排除已批请假；枚举桶无数据补 0 |
| 资料库 | `GET/POST /files`、`GET /files/summary`、`GET /files/graph`、`GET /files/{id}/raw`、`DELETE /files/{id}`、`POST /folders` | 18 类扩展名白名单 + 20MB + 魔数嗅探；UUID 落盘；下载走会话不暴露裸链；容量 1 GiB，80%/90% 分级 |
| 日志 | `GET /logs` | **只读**，无写入接口；仅 admin（`logs.view`） |
| 搜索 | `GET /search` | 三路聚合每组 4 条；无 `people.view` 时 `employees_allowed=false` |
| 运维 | `POST /system/reset-demo` | 仅 admin；重置后保留当前账号口令、偏好与会话 |

## 结构

```
backend/
  Cargo.toml
  run.bat                   -- 自动补 PATH 后 cargo run
  migrations/001_init.sql   -- 20 张表（可重复执行）
  src/
    main.rs                 -- 启动、CORS、日志
    db.rs                   -- 连接池、建库、data/uploads|avatars 目录
    seed.rs                 -- 演示数据 + reset()
    common.rs               -- 分页、权限断言、员工 DTO、通知、RFC5987
    auth.rs                 -- 口令、会话、鉴权中间件
    perm.rs                 -- 权限矩阵（与 frontend/lib/permissions.js 对齐）
    audit.rs                -- 审计落库（业务接口内部调用）
    error.rs                -- 统一 ErrorResponse
    util.rs                 -- 定长时间格式
    state.rs
    routes/
      auth.rs dashboard.rs prefs.rs
      org.rs people.rs apps.rs tasks.rs notices.rs
      attendance.rs stats.rs files.rs logs.rs search.rs system.rs
```

## 注意

- 分页统一 `?page=&page_size=` → `{ total, items }`；`page_size` 上限 100，越界自动收敛。
- 时间字段全部 `YYYY-MM-DD` / `HH:mm` / `YYYY-MM-DD HH:mm` 定长零填充，前端存在字符串字典序比较。
- 未登记权限点一律拒绝（`perm.rs` fail-closed）；新增路由默认进 `protected` 分组。
- **数据库结构变过**：`applications.type` 改为契约的 `年假/事假/病假/串休/婚假/其他`，`code` 允许 NULL（草稿不占编号）。
  旧库不会被 `CREATE TABLE IF NOT EXISTS` 自动迁移；本地若沿用旧 `eims.db` 请先备份再删除，让服务重建。
- 演示文件会真实落盘到 `data/uploads/`（内容为占位说明文本），因此"下载"不会 404。
- 本机有全局 `HTTP_PROXY` 时，命令行测本地接口请加 `--noproxy '*'`。
