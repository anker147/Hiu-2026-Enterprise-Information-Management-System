/**
 * DTO 适配层：后端 snake_case 响应 → 页面已经在用的 camelCase 结构。
 *
 * 存在的理由（很重要）：`.vue` 页面与组件不允许改动，它们直接读 `task.dueFull`、
 * `employee.roleLabel`、`notice.time`、`file.at`（时间戳）等字段。接口的字段名与
 * 时间格式和这些既有结构不同，因此在边界统一转换，页面与 store 的对外形状保持不变。
 */
import { relativeStamp } from '../lib/format';

/** 'YYYY-MM-DD HH:mm' / 'YYYY-MM-DD' → 毫秒时间戳（页面里 `at` 一律是数字） */
export function toMs(stamp) {
  if (!stamp) return 0;
  const d = new Date(String(stamp).replace(' ', 'T'));
  const t = d.getTime();
  return Number.isFinite(t) ? t : 0;
}

/** 'YYYY-MM-DD' → 'MM-DD'（列表短日期） */
export const toShort = (date) => (date ? String(date).slice(5) : '');

function history(list) {
  return Array.isArray(list) ? list.map((h) => ({ at: h.at, text: h.text })) : [];
}

export function mapEmployee(dto) {
  if (!dto) return null;
  return {
    id: dto.id,
    name: dto.name,
    role: dto.role,
    roleLabel: dto.role_label,
    deptId: dto.dept_id ?? null,
    dept: dto.dept || '',
    position: dto.position || '',
    state: dto.state,
    hired: dto.hired || '',
    username: dto.username || '',
    phone: dto.phone || '',
    email: dto.email || '',
    avatar: dto.avatar || '',
    accountState: dto.account_state || 'enabled',
    mustChangePwd: !!dto.must_change_pwd,
    history: history(dto.history),
  };
}

export function mapDepartment(dto) {
  return {
    id: dto.id,
    name: dto.name,
    count: dto.count ?? 0,
    planned: !!dto.planned,
    location: dto.location || '',
    duty: dto.duty || '',
    leader: dto.leader || '',
  };
}

function mapAttachment(a) {
  if (!a) return null;
  return { fileId: a.file_id ?? null, name: a.name, size: a.bytes ?? 0, bytes: a.bytes ?? 0 };
}

export function mapTask(dto) {
  if (!dto) return null;
  return {
    id: dto.id,
    title: dto.title,
    content: dto.content || '',
    assignee: dto.assignee,
    assigneeId: dto.assignee_id,
    dept: dto.dept || '',
    publisher: dto.publisher,
    publisherId: dto.publisher_id,
    start: toShort(dto.start),
    due: toShort(dto.due),
    startFull: dto.start,
    dueFull: dto.due,
    progress: dto.progress ?? 0,
    status: dto.status,
    note: dto.note || '',
    attachments: Array.isArray(dto.attachments) ? dto.attachments.map(mapAttachment).filter(Boolean) : [],
    reports: Array.isArray(dto.reports)
      ? dto.reports.map((r) => ({ at: r.at, progress: r.progress, note: r.note || '' }))
      : [],
    lastReportAt: dto.last_report_at ? toMs(dto.last_report_at) : 0,
    createdAt: toMs(dto.created_at),
  };
}

export function mapApplication(dto) {
  if (!dto) return null;
  return {
    id: dto.id,
    code: dto.code ?? '',
    applicantId: dto.applicant_id,
    applicant: dto.applicant,
    dept: dto.dept || '',
    type: dto.type,
    start: dto.start || '',
    end: dto.end || '',
    days: dto.days ?? 0,
    reason: dto.reason || '',
    attachment: mapAttachment(dto.attachment),
    status: dto.status,
    createdAt: dto.created_at || '',
    submittedAt: dto.submitted_at || '',
    approver: dto.approver || '',
    comment: dto.comment || '',
    decidedAt: dto.decided_at || '',
    timeline: Array.isArray(dto.timeline)
      ? dto.timeline.map((t) => ({ at: t.at, actor: t.actor, action: t.action, comment: t.comment || '' }))
      : [],
  };
}

export function mapNotice(dto) {
  if (!dto) return null;
  const at = toMs(dto.at);
  return {
    id: dto.id,
    title: dto.title,
    content: dto.content,
    type: dto.type,
    dept: dto.dept || '',
    pinned: !!dto.pinned,
    publisher: dto.publisher,
    at,
    time: relativeStamp(at),
    unread: !!dto.unread,
  };
}

export function mapFile(dto) {
  if (!dto) return null;
  const at = toMs(dto.at);
  return {
    id: dto.id,
    name: dto.name,
    cat: dto.cat,
    bytes: dto.bytes ?? 0,
    ownerId: dto.owner_id,
    owner: dto.owner,
    at,
    tags: Array.isArray(dto.tags) ? dto.tags : [],
    refs: Array.isArray(dto.refs) ? dto.refs : [],
  };
}

export function mapFolder(dto) {
  return {
    id: dto.id,
    name: dto.name,
    count: dto.count ?? 0,
    updated: dto.updated || '',
  };
}

export function mapLog(dto) {
  const at = toMs(dto.at);
  return {
    id: dto.id,
    domain: dto.domain,
    actor: dto.actor,
    text: dto.text,
    ip: dto.ip,
    at,
    time: '',
  };
}

/** 后端 User / LoginResponse → 会话对象（与页面既有字段同名） */
export function mapSession(user, mustChangePwd) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    roleLabel: user.role_label,
    deptName: user.dept_name,
    position: user.position,
    username: user.username,
    avatar: user.avatar || '',
    mustChangePwd: !!mustChangePwd,
  };
}
