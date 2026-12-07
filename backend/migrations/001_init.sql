-- =============================================================================
-- Hiu EIMS 数据库结构（SQLite）
-- 契约来源：docs/openapi.yaml
-- 约定：
--   1) 日期 `YYYY-MM-DD`、时刻 `HH:mm`、时间戳 `YYYY-MM-DD HH:mm`，全部定长零填充，
--      因为前端大量使用字符串字典序比较与排序（见 AGENTS.md 与接口清单）。
--   2) 所有软删除用状态位（employees.state='离职'），不做物理删除，保证审计链完整。
--   3) 外键 ON DELETE RESTRICT，避免误删主数据；部门改名由服务端级联写 employees.dept_id
--      的展示名快照（接口同时返回 dept 名称，按契约由服务端维护）。
-- =============================================================================

PRAGMA foreign_keys = ON;

-- 部门 -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL UNIQUE,
    location      TEXT    NOT NULL DEFAULT '',
    duty          TEXT    NOT NULL DEFAULT '',
    leader        TEXT    NOT NULL DEFAULT '',
    -- planned=1 时 count 取 planned_count（编制口径，不随档案浮动）
    planned       INTEGER NOT NULL DEFAULT 0,
    planned_count INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT    NOT NULL
);

-- 员工 / 账号 ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employees (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT    NOT NULL,
    role            TEXT    NOT NULL CHECK (role IN ('admin','gm','manager','hr','finance','dev','teacher')),
    role_label      TEXT    NOT NULL DEFAULT '',
    dept_id         INTEGER REFERENCES departments(id) ON DELETE RESTRICT,
    position        TEXT    NOT NULL DEFAULT '',
    state           TEXT    NOT NULL DEFAULT '在职' CHECK (state IN ('在职','试用期','离职')),
    hired           TEXT    NOT NULL,
    username        TEXT    UNIQUE,
    phone           TEXT,
    email           TEXT,
    avatar          TEXT,
    account_state   TEXT    NOT NULL DEFAULT 'enabled' CHECK (account_state IN ('enabled','disabled')),
    must_change_pwd INTEGER NOT NULL DEFAULT 0,
    -- Argon2id PHC 字符串；未配置账号时为 NULL（该员工不能登录）
    password_hash   TEXT,
    pwd_changed_at  TEXT,
    dismissed_at    TEXT,
    dismiss_note    TEXT,
    created_at      TEXT    NOT NULL,
    updated_at      TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_employees_dept  ON employees(dept_id);
CREATE INDEX IF NOT EXISTS idx_employees_state ON employees(state);

-- 入职 / 岗位变动记录（员工详情抽屉的 history） ------------------------------
CREATE TABLE IF NOT EXISTS employee_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    at          TEXT    NOT NULL,
    text        TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_emp_history ON employee_history(employee_id, at);

-- 会话 ----------------------------------------------------------------------
-- 只存 token 的 SHA-256 摘要，库被读走也无法直接冒用 Cookie
CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT    PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    created_at  TEXT    NOT NULL,
    expires_at  TEXT    NOT NULL,
    ip          TEXT,
    user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_emp ON sessions(employee_id);

-- 登录失败计数（5 次锁 10 分钟，契约里的 429 + Retry-After） -----------------
CREATE TABLE IF NOT EXISTS login_attempts (
    username     TEXT    PRIMARY KEY,
    fails        INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    updated_at   TEXT    NOT NULL
);

-- 个人偏好（工作台布局 + 主题），按账号保存 ----------------------------------
CREATE TABLE IF NOT EXISTS preferences (
    employee_id INTEGER PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
    data_json   TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
);

-- 审批（请假五类 + 其他） ----------------------------------------------------
-- 类型取值与 docs/openapi.yaml 的 LeaveType 枚举严格一致；
-- 早期草稿曾用「请假/加班/报销/外出」，已在迁移里改回契约枚举。
CREATE TABLE IF NOT EXISTS applications (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    -- 草稿不占编号（NULL），提交时才生成 LV+YYYYMMDD+三位流水
    code          TEXT    UNIQUE,
    applicant_id  INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    type          TEXT    NOT NULL CHECK (type IN ('年假','事假','病假','串休','婚假','其他')),
    start_date    TEXT    NOT NULL,
    end_date      TEXT    NOT NULL,
    days          INTEGER NOT NULL DEFAULT 0,
    reason        TEXT    NOT NULL DEFAULT '',
    attachment_id INTEGER,
    status        TEXT    NOT NULL DEFAULT '草稿'
                          CHECK (status IN ('草稿','待审批','已通过','已驳回','已撤回')),
    approver_id   INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    comment       TEXT,
    created_at    TEXT    NOT NULL,
    submitted_at  TEXT,
    decided_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_app_status    ON applications(status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_app_applicant ON applications(applicant_id);

CREATE TABLE IF NOT EXISTS application_timeline (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    at             TEXT    NOT NULL,
    actor          TEXT    NOT NULL,
    action         TEXT    NOT NULL,
    comment        TEXT
);
CREATE INDEX IF NOT EXISTS idx_timeline_app ON application_timeline(application_id, at);

-- 任务 ----------------------------------------------------------------------
-- 注意：status 是派生值（已完成 / 已逾期 / 进行中），由服务端按 progress 与 due 现算，
-- 前端也独立算一遍，库里不落冗余状态列，避免两边口径漂移。
CREATE TABLE IF NOT EXISTS tasks (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    title          TEXT    NOT NULL,
    content        TEXT    NOT NULL DEFAULT '',
    assignee_id    INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    publisher_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    start_date     TEXT    NOT NULL,
    due            TEXT    NOT NULL,
    progress       INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    note           TEXT,
    created_at     TEXT    NOT NULL,
    last_report_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, due);

CREATE TABLE IF NOT EXISTS task_reports (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    at         TEXT    NOT NULL,
    progress   INTEGER NOT NULL CHECK (progress BETWEEN 0 AND 100),
    note       TEXT
);
CREATE INDEX IF NOT EXISTS idx_task_reports ON task_reports(task_id, at);

-- 公告 ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notices (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT    NOT NULL,
    content      TEXT    NOT NULL DEFAULT '',
    type         TEXT    NOT NULL CHECK (type IN ('通知','公告','制度','活动')),
    pinned       INTEGER NOT NULL DEFAULT 0,
    dept_id      INTEGER REFERENCES departments(id) ON DELETE SET NULL,
    publisher_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    at           TEXT    NOT NULL,
    created_at   TEXT    NOT NULL,
    revoked_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_notices_at ON notices(pinned DESC, at DESC);

CREATE TABLE IF NOT EXISTS notice_reads (
    notice_id   INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    read_at     TEXT    NOT NULL,
    PRIMARY KEY (notice_id, employee_id)
);

-- 通知中心（P1，前端 30s 轮询 /notifications） --------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    kind        TEXT    NOT NULL,                    -- assign / done / approval / notice
    title       TEXT    NOT NULL,
    ref_type    TEXT,
    ref_id      INTEGER,
    at          TEXT    NOT NULL,
    read        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_notif_emp ON notifications(employee_id, at);

-- 考勤 ----------------------------------------------------------------------
-- 每人每天最多一条；state 由服务端按 HH:mm 与 09:00 判定（late 另算，不在库里冗余）
CREATE TABLE IF NOT EXISTS attendance (
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date        TEXT    NOT NULL,
    time        TEXT    NOT NULL,
    PRIMARY KEY (employee_id, date)
);
CREATE INDEX IF NOT EXISTS idx_att_date ON attendance(date);

-- 资料库 --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS folders (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    cat          TEXT    NOT NULL DEFAULT '',
    bytes        INTEGER NOT NULL DEFAULT 0,
    owner_id     INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    at           TEXT    NOT NULL,
    storage_path TEXT,                              -- 落盘相对路径；种子数据为 NULL
    mime         TEXT,
    deleted_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_files_cat ON files(cat, at);

CREATE TABLE IF NOT EXISTS file_tags (
    file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    tag     TEXT    NOT NULL,
    PRIMARY KEY (file_id, tag)
);

CREATE TABLE IF NOT EXISTS file_refs (
    file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    ref     TEXT    NOT NULL,
    PRIMARY KEY (file_id, ref)
);

-- 审计日志（只读接口，仅服务端写入） ----------------------------------------
CREATE TABLE IF NOT EXISTS logs (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    domain   TEXT    NOT NULL CHECK (domain IN ('auth','org','task','approval','system')),
    actor_id INTEGER,
    actor    TEXT    NOT NULL DEFAULT '系统',
    text     TEXT    NOT NULL,
    ip       TEXT,
    at       TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_domain ON logs(domain, at DESC);

-- 演示数据重置水位（P2 用；记录 seed 版本，便于 /system/reset-demo 判断） ----
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
