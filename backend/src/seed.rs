//! 演示数据种子。
//!
//! 只有在 `employees` 为空时执行一次，保证前端一接上就有内容可看。
//! 口令统一 `admin123`（与前端 `mock/data.js` 的 DEMO_PASSWORD 一致，方便联调）；
//! admin 带 `must_change_pwd = 1`，用来验证"首次登录强制改密"这条链路。

use crate::{auth, db, perm, util};

struct Emp {
    name: &'static str,
    role: &'static str,
    dept: &'static str,
    position: &'static str,
    state: &'static str,
    hired: &'static str,
    username: &'static str,
    phone: &'static str,
    email: &'static str,
    must_change: bool,
}

const EMPLOYEES: [Emp; 13] = [
    Emp { name: "于航", role: "admin", dept: "管理部", position: "系统管理员", state: "在职", hired: "2024-03-11", username: "admin", phone: "13800136621", email: "yu.hang@hiu-eims.cn", must_change: true },
    Emp { name: "林岸", role: "manager", dept: "技术部", position: "研发经理", state: "在职", hired: "2023-06-05", username: "manager", phone: "13902108834", email: "lin.an@hiu-eims.cn", must_change: false },
    Emp { name: "陈拓", role: "manager", dept: "市场部", position: "市场经理", state: "在职", hired: "2023-08-14", username: "chentuo", phone: "13701559027", email: "chen.tuo@hiu-eims.cn", must_change: false },
    Emp { name: "苏禾", role: "hr", dept: "人力资源", position: "HRBP", state: "在职", hired: "2024-01-08", username: "hr", phone: "13601883210", email: "su.he@hiu-eims.cn", must_change: false },
    Emp { name: "顾晚", role: "finance", dept: "财务部", position: "财务主管", state: "在职", hired: "2023-11-20", username: "finance", phone: "13502776458", email: "gu.wan@hiu-eims.cn", must_change: false },
    Emp { name: "沈舟", role: "gm", dept: "管理部", position: "总经理", state: "在职", hired: "2022-04-01", username: "gm", phone: "13811390006", email: "shen.zhou@hiu-eims.cn", must_change: false },
    Emp { name: "陆遥", role: "dev", dept: "技术部", position: "前端工程师", state: "在职", hired: "2024-05-27", username: "dev", phone: "15003387912", email: "lu.yao@hiu-eims.cn", must_change: false },
    Emp { name: "江离", role: "dev", dept: "技术部", position: "后端工程师", state: "在职", hired: "2024-07-15", username: "jiangli", phone: "15108803346", email: "jiang.li@hiu-eims.cn", must_change: false },
    Emp { name: "白棠", role: "teacher", dept: "市场部", position: "讲师", state: "在职", hired: "2024-09-02", username: "teacher", phone: "15700992815", email: "bai.tang@hiu-eims.cn", must_change: false },
    Emp { name: "秦纾", role: "hr", dept: "人力资源", position: "招聘专员", state: "离职", hired: "2023-03-13", username: "qinshu", phone: "15802214709", email: "qin.shu@hiu-eims.cn", must_change: false },
    Emp { name: "裴照", role: "dev", dept: "技术部", position: "测试工程师", state: "在职", hired: "2025-02-17", username: "peizhao", phone: "18600442731", email: "pei.zhao@hiu-eims.cn", must_change: false },
    Emp { name: "云岫", role: "finance", dept: "财务部", position: "会计", state: "在职", hired: "2025-03-03", username: "yunxiu", phone: "18705550183", email: "yun.xiu@hiu-eims.cn", must_change: false },
    Emp { name: "闻笛", role: "dev", dept: "技术部", position: "前端工程师", state: "试用期", hired: "2026-11-02", username: "wendi", phone: "18911736240", email: "wen.di@hiu-eims.cn", must_change: false },
];

const DEPARTMENTS: [(&str, &str, &str, &str, bool, i64); 5] = [
    ("管理部", "A 座 12F", "战略规划、经营决策与行政统筹", "沈舟", false, 0),
    ("技术部", "B 座 5F", "产品研发、系统运维与技术支持", "林岸", true, 12),
    ("市场部", "B 座 3F", "品牌宣传、课程运营与客户拓展", "陈拓", true, 8),
    ("人力资源", "A 座 9F", "招聘、培训、绩效与员工关系", "苏禾", false, 0),
    ("财务部", "A 座 10F", "预算、核算、报销与资金管理", "顾晚", false, 0),
];

pub fn ensure(conn: &mut crate::db::Conn) -> rusqlite::Result<()> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM employees", [], |r| r.get(0))?;
    if count > 0 {
        return Ok(());
    }

    tracing::info!("数据库为空，写入演示数据…");
    let now = util::now_ts();
    let demo_hash = auth::hash_password("admin123").expect("演示口令摘要失败");
    let tx = conn.transaction()?;

    // ---- 部门 ----
    for (name, location, duty, leader, planned, planned_count) in DEPARTMENTS {
        tx.execute(
            "INSERT INTO departments (name, location, duty, leader, planned, planned_count, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            rusqlite::params![name, location, duty, leader, planned as i64, planned_count, now],
        )?;
    }

    // ---- 员工 ----
    for e in EMPLOYEES.iter() {
        let dept_id: i64 = tx.query_row(
            "SELECT id FROM departments WHERE name = ?1",
            [e.dept],
            |r| r.get(0),
        )?;
        tx.execute(
            "INSERT INTO employees
               (name, role, role_label, dept_id, position, state, hired, username, phone, email,
                account_state, must_change_pwd, password_hash, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)",
            rusqlite::params![
                e.name,
                e.role,
                perm::role_label(e.role),
                dept_id,
                e.position,
                e.state,
                e.hired,
                e.username,
                e.phone,
                e.email,
                if e.state == "离职" { "disabled" } else { "enabled" },
                e.must_change as i64,
                // 离职账号保留口令但也处于停用态，避免出现"能登录的离职员工"
                demo_hash,
                now
            ],
        )?;
        let id = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO employee_history (employee_id, at, text) VALUES (?1, ?2, ?3)",
            rusqlite::params![id, format!("{} 09:00", e.hired), format!("入职 {} · {}", e.dept, e.position)],
        )?;
    }

    // ---- 近 10 天考勤 ----
    for day in 0..10i64 {
        let date = util::days_ago(day);
        if let Some(d) = util::parse_date(&date) {
            if util::is_weekend(d) {
                continue;
            }
        }
        let ids: Vec<i64> = {
            let mut stmt = tx.prepare("SELECT id FROM employees WHERE state IN ('在职','试用期')")?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        for (idx, emp_id) in ids.iter().enumerate() {
            // 每天留 2 个人没签到，前端才有"未签到"可看；时间错开，个别人晚于 09:00
            if (idx + day as usize) % 6 == 0 {
                continue;
            }
            let minute = 35 + ((idx as i64 * 7 + day * 3) % 40); // 08:35 ~ 09:14
            let time = if minute < 60 {
                format!("08:{minute:02}")
            } else {
                format!("09:{:02}", minute - 60)
            };
            tx.execute(
                "INSERT OR IGNORE INTO attendance (employee_id, date, time) VALUES (?1, ?2, ?3)",
                rusqlite::params![emp_id, date, time],
            )?;
        }
    }

    // ---- 任务 ----
    let tasks: [(&str, &str, &str, i64, i64); 6] = [
        ("完成 Q4 前端性能优化", "dev", "manager", -6, 75),
        ("梳理考勤异常判定规则", "dev", "manager", -3, 40),
        ("新版首页视觉稿评审", "teacher", "manager", 1, 100),
        ("整理年度培训计划", "hr", "gm", 4, 20),
        ("核对 11 月报销凭证", "yunxiu", "finance", -2, 55),
        ("移动端适配回归测试", "peizhao", "manager", 2, 0),
    ];
    for (title, assignee, publisher, due_offset, progress) in tasks {
        let assignee_id: i64 = tx.query_row(
            "SELECT id FROM employees WHERE username = ?1",
            [assignee],
            |r| r.get(0),
        )?;
        let publisher_id: i64 = tx.query_row(
            "SELECT id FROM employees WHERE username = ?1",
            [publisher],
            |r| r.get(0),
        )?;
        // due_offset >= 0 时是未来日期，否则按天数回推
        let due = if due_offset >= 0 {
            (util::now() + chrono::Duration::days(due_offset)).format("%Y-%m-%d").to_string()
        } else {
            util::days_ago(-due_offset)
        };
        tx.execute(
            "INSERT INTO tasks (title, content, assignee_id, publisher_id, start_date, due, progress, created_at, last_report_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            rusqlite::params![
                title,
                "由演示数据生成，用于联调任务列表与进度上报。",
                assignee_id,
                publisher_id,
                util::days_ago(8),
                due,
                progress,
                now,
                if progress > 0 { Some(now.clone()) } else { None }
            ],
        )?;
        let task_id = tx.last_insert_rowid();
        if progress > 0 {
            tx.execute(
                "INSERT INTO task_reports (task_id, at, progress, note) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![task_id, now, progress, "阶段性进展同步"],
            )?;
        }
    }

    // ---- 审批单 ----
    // 类型取值必须落在契约 LeaveType 枚举内（年假/事假/病假/串休/婚假/其他）
    let apps: [(&str, &str, &str, i64, &str, &str); 6] = [
        ("dev", "年假", "春节前调休", 1, "已通过", "manager"),
        ("teacher", "病假", "感冒发热，医嘱休息", 2, "待审批", "manager"),
        ("dev", "事假", "家中有事需处理", 3, "待审批", "manager"),
        ("yunxiu", "其他", "差旅报销凭证补交", 1, "已通过", "finance"),
        ("jiangli", "串休", "版本发布值守调休", 1, "已驳回", "manager"),
        ("wendi", "婚假", "婚假行程安排", 1, "草稿", "manager"),
    ];
    for (i, (applicant, kind, reason, days, status, approver)) in apps.iter().enumerate() {
        let applicant_id: i64 = tx.query_row(
            "SELECT id FROM employees WHERE username = ?1",
            [applicant],
            |r| r.get(0),
        )?;
        let approver_id: i64 = tx.query_row(
            "SELECT id FROM employees WHERE username = ?1",
            [approver],
            |r| r.get(0),
        )?;
        let start = util::days_ago(2 + i as i64);
        let end = util::days_ago(2 + i as i64 - (days - 1));
        let seq = tx.query_row("SELECT COUNT(*) FROM applications", [], |r| r.get::<_, i64>(0))? + 1;
        // 草稿不占编号，提交时才生成（契约明确为 null）
        let code: Option<String> = if *status == "草稿" {
            None
        } else {
            Some(format!("LV{}{:03}", util::today().replace('-', ""), seq))
        };
        let submitted = if *status == "草稿" { None } else { Some(now.clone()) };
        tx.execute(
            "INSERT INTO applications
               (code, applicant_id, type, start_date, end_date, days, reason, status,
                approver_id, comment, created_at, submitted_at, decided_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            rusqlite::params![
                code,
                applicant_id,
                kind,
                start,
                end,
                days,
                reason,
                status,
                approver_id,
                if *status == "已驳回" { Some("业务冲突，建议改期") } else { None },
                now,
                submitted,
                if *status == "待审批" || *status == "草稿" { None } else { Some(now.clone()) }
            ],
        )?;
        let app_id = tx.last_insert_rowid();
        if submitted.is_some() {
            tx.execute(
                "INSERT INTO application_timeline (application_id, at, actor, action, comment)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![app_id, now, applicant, "提交申请", Option::<String>::None],
            )?;
        }
        if *status == "已通过" || *status == "已驳回" {
            tx.execute(
                "INSERT INTO application_timeline (application_id, at, actor, action, comment)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![app_id, now, approver, status, Option::<String>::None],
            )?;
        }
    }

    // ---- 公告 ----
    let notices: [(&str, &str, &str, bool, i64); 4] = [
        ("2026 年度体检安排", "体检时间为 12 月 15 日至 20 日，请各部门在本周内确认名单。", "公告", true, 0),
        ("考勤打卡规则调整说明", "自 12 月 1 日起，补卡需在 3 个工作日内提交说明。", "制度", true, 0),
        ("系统维护通知", "本周六 22:00 - 24:00 进行数据库升级，期间系统不可用。", "通知", false, 1),
        ("新年联欢会报名", "联欢会节目征集开始，欢迎各部门踊跃报名。", "公告", false, 0),
    ];
    for (title, content, kind, pinned, day) in notices {
        tx.execute(
            "INSERT INTO notices (title, content, type, pinned, publisher_id, at, created_at)
             VALUES (?1, ?2, ?3, ?4, (SELECT id FROM employees WHERE username = 'admin'), ?5, ?6)",
            rusqlite::params![title, content, kind, pinned as i64, format!("{} 09:30", util::days_ago(day)), now],
        )?;
    }

    // ---- 资料库 ----
    // 演示文件也真实落盘（内容是一段说明文字），否则前端点"下载"会 404。
    let files: [(&str, &str, i64, &str); 5] = [
        ("员工手册（2026 版）.pdf", "制度文档", 3_145_728, "admin"),
        ("技术部架构评审.pptx", "项目资料", 8_912_896, "dev"),
        ("11 月报销明细.xlsx", "财务", 512_000, "yunxiu"),
        ("年度培训计划.docx", "人力", 1_048_576, "hr"),
        ("产品宣传视频.mp4", "品牌素材", 42_000_000, "teacher"),
    ];
    db::ensure_dirs();
    for (name, cat, bytes, owner) in files {
        let stored = format!("{}.demo", uuid::Uuid::new_v4());
        let path = db::upload_dir().join(&stored);
        let body = format!(
            "Hiu EIMS 演示文件\n文件名：{name}\n分类：{cat}\n说明：本文件为演示数据，内容为占位文本，不代表真实业务材料。\n"
        );
        if let Err(e) = std::fs::write(&path, body.as_bytes()) {
            tracing::warn!(error = %e, "演示文件落盘失败");
        }
        tx.execute(
            "INSERT INTO files (name, cat, bytes, owner_id, at, storage_path, mime)
             VALUES (?1, ?2, ?3, (SELECT id FROM employees WHERE username = ?4), ?5, ?6, ?7)",
            rusqlite::params![
                name,
                cat,
                bytes,
                owner,
                format!("{} 10:00", util::days_ago(3)),
                stored,
                "application/octet-stream"
            ],
        )?;
    }

    // ---- 审计日志（历史留痕，前端 /logs 直接可读）----
    let logs: [(&str, &str, &str); 7] = [
        ("auth", "admin", "登录成功"),
        ("org", "admin", "新增部门「培训中心」"),
        ("task", "manager", "指派任务「完成 Q4 前端性能优化」"),
        ("approval", "manager", "审批通过「林岸」的请假申请"),
        ("system", "admin", "停用账号 qinshu"),
        ("auth", "dev", "登录失败：口令错误"),
        ("org", "hr", "更新员工档案「闻笛」"),
    ];
    for (i, (domain, actor, text)) in logs.iter().enumerate() {
        tx.execute(
            "INSERT INTO logs (domain, actor_id, actor, text, ip, at)
             VALUES (?1, (SELECT id FROM employees WHERE username = ?2), ?2, ?3, ?4, ?5)",
            rusqlite::params![
                domain,
                actor,
                text,
                "127.0.0.1",
                format!("{} 1{}:20", util::days_ago(1), i % 6)
            ],
        )?;
    }

    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('seed_version', '1') ON CONFLICT(key) DO UPDATE SET value = '1'",
        [],
    )?;

    tx.commit()?;
    tracing::info!("演示数据写入完成（13 名员工 / 5 个部门 / 6 条任务 / 6 张审批单）");
    Ok(())
}

/// 恢复初始示例数据（仅 admin 可触发）。
///
/// 清空业务表后重新灌种子；调用方负责在此之前保存"当前账号的口令 / 偏好 / 会话"，
/// 灌完种后再按用户名回填（见 `routes::system::reset_demo`）。
pub fn reset(conn: &mut crate::db::Conn) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA foreign_keys = OFF;
         DELETE FROM notice_reads;
         DELETE FROM notifications;
         DELETE FROM notices;
         DELETE FROM task_reports;
         DELETE FROM tasks;
         DELETE FROM application_timeline;
         DELETE FROM applications;
         DELETE FROM attendance;
         DELETE FROM file_refs;
         DELETE FROM file_tags;
         DELETE FROM files;
         DELETE FROM folders;
         DELETE FROM logs;
         DELETE FROM employee_history;
         DELETE FROM preferences;
         DELETE FROM sessions;
         DELETE FROM login_attempts;
         DELETE FROM employees;
         DELETE FROM departments;
         DELETE FROM sqlite_sequence;
         PRAGMA foreign_keys = ON;",
    )?;

    // 磁盘上的上传件一并清掉，避免"库里没了、盘上还在"的孤儿文件
    if let Ok(entries) = std::fs::read_dir(crate::db::upload_dir()) {
        for e in entries.flatten() {
            let _ = std::fs::remove_file(e.path());
        }
    }
    Ok(())
}
