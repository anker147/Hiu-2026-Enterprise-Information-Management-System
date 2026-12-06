import { defineStore } from 'pinia';
import { toDateInput, toTime, isWeekend, monthDates } from '../lib/format';

const STORAGE_KEY = 'eims.attendance.v1';

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v)) return v;
  } catch {
    // 存储不可用时仅保留内存记录
  }
  return [];
}

/** 稳定散列：同一（员工, 日期）结果恒定，用于派生示例签到 */
function hash(empId, date) {
  let h = (Math.imul(empId, 2654435761) + [...date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

/**
 * 示例签到（接 API 后由 attendance 表返回）：工作日 88% 出勤、其中 14% 迟到，时间 08:38–09:21。
 * 入职前的日期与周末没有记录；未来日期不派生；「今天」只派生已过签到时间的同事（本人签到以真实记录为准）。
 */
export function seededTime(emp, date) {
  const today = toDateInput();
  if (!emp || isWeekend(date) || date > today || !emp.hired || date < emp.hired) return null;
  const h = hash(emp.id, date);
  if (h % 100 < 12) return null;
  const late = (h >>> 8) % 100 < 14;
  const mins = late ? 9 * 60 + ((h >>> 3) % 22) : 8 * 60 + 20 + ((h >>> 3) % 38); // 准时 08:20–08:57，迟到 09:00–09:21
  if (date === today && mins > new Date().getHours() * 60 + new Date().getMinutes()) return null;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

const dayState = (date, time, today) =>
  date > today ? 'future' : time ? 'ok' : isWeekend(date) ? 'rest' : 'miss';

/**
 * 考勤签到（PRD §4.7）：个人签到记录 + 范围内名册。示例数据按稳定散列派生，真实签到保存在当前浏览器。
 * 接 API 后替换为 GET/POST /api/v1/attendance 系列；概览范围由服务端按 attendance.overview 的 scope 过滤。
 */
export const useAttendanceStore = defineStore('attendance', {
  state: () => ({ records: read() }),
  getters: {
    /** 某人某天的签到时间（'HH:mm'）；无记录返回 null */
    timeOf: (s) => (emp, date) => {
      if (!emp) return null;
      const local = s.records.find((r) => r.empId === emp.id && r.date === date);
      return local?.time ?? seededTime(emp, date);
    },
    /** 某人某月逐日记录：{ date, day, time, future, state }，state = ok 已签 / miss 缺卡 / rest 休息日 / future 未到 */
    monthOf() {
      return (emp, ym) => {
        const today = toDateInput();
        return monthDates(ym).map((date) => {
          const time = this.timeOf(emp, date);
          return { date, day: Number(date.slice(8)), time, future: date > today, state: dayState(date, time, today) };
        });
      };
    },
    /** 某人某月汇总（只统计已过去的工作日）：签到 / 缺卡 / 迟到 / 签到率 */
    summaryOf() {
      return (emp, ym) => {
        const rows = this.monthOf(emp, ym).filter((d) => !d.future && d.state !== 'rest');
        const signed = rows.filter((d) => d.state === 'ok');
        return {
          workdays: rows.length,
          signed: signed.length,
          missed: rows.length - signed.length,
          late: signed.filter((d) => d.time > '09:00').length,
          rate: rows.length ? Math.round((signed.length / rows.length) * 100) : 0,
        };
      };
    },
    /** 某天的签到名册：{ emp, time }，仅含当日已入职且未离职的员工 */
    rosterOn() {
      return (date, employees) =>
        employees
          .filter((e) => e.state !== '离职' && e.hired <= date)
          .map((emp) => ({ emp, time: this.timeOf(emp, date) }));
    },
  },
  actions: {
    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
        return true;
      } catch {
        return false;
      }
    },
    /** 当日签到（emp_id + date 唯一，重复签到由服务端兜底拒绝） */
    checkIn(actor) {
      const date = toDateInput();
      if (this.records.some((r) => r.empId === actor.id && r.date === date)) return { error: '今天已经签到过了' };
      const record = { id: Math.max(0, ...this.records.map((r) => r.id)) + 1, empId: actor.id, date, time: toTime() };
      this.records.push(record);
      return { record, persisted: this.persist() };
    },
    /** 恢复示例数据：清除本地的真实签到记录（系统管理页调用） */
    reset() {
      this.records = [];
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    },
  },
});
