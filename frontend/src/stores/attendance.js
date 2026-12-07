import { defineStore } from 'pinia';
import * as api from '../api/endpoints';
import { scopeOf } from '../lib/permissions';
import { toDateInput, toTime, isWeekend, monthDates, addDays } from '../lib/format';
import { useToastStore } from './toast';
import { scheduleDemoReset } from '../api/resetDemo';

const dayState = (date, time, today) =>
  date > today ? 'future' : time ? 'ok' : isWeekend(date) ? 'rest' : 'miss';

/** 未拿到数据前的占位月份：结构必须覆盖整月，日历格才不跳位 */
function placeholderMonth(ym) {
  const today = toDateInput();
  return monthDates(ym).map((date) => ({
    date,
    day: Number(date.slice(8)),
    time: null,
    future: date > today,
    state: date > today ? 'future' : 'rest',
  }));
}

const ZERO_SUMMARY = { workdays: 0, signed: 0, missed: 0, late: 0, rate: 0 };

/**
 * 请求去重标记放在 store 外：getter 会在渲染期间调 ensureXxx，
 * 若用 state 记录「正在加载」会在计算过程中同步改状态，触发无谓的重算。
 */
const loadingMonths = new Set();
const loadedMonths = new Set();
const loadingDays = new Set();
const loadedDays = new Set();

/**
 * 考勤签到（PRD §4.7）：个人签到记录 + 范围内名册。
 * - 个人日历来自 GET /attendance/mine?month=YYYY-MM（服务端已铺满整月）
 * - 名册来自 GET /attendance/overview?date=YYYY-MM-DD（按 attendance.overview 的 scope 裁剪）
 * 页面在渲染时逐日调用 timeOf / rosterOn，这里按「日期 → 员工 → 签到时间」缓存，
 * 未命中的日期在后台补拉一次，拿到后由响应式更新自动重绘。
 */
export const useAttendanceStore = defineStore('attendance', {
  state: () => ({
    months: {}, // { 'YYYY-MM': { month, summary, days } }
    dayTimes: {}, // { 'YYYY-MM-DD': { [empId]: 'HH:mm' } }
    meId: null,
    canOverview: false,
    loaded: false,
  }),
  getters: {
    /** 某人某天的签到时间（'HH:mm'）；无记录返回 null */
    timeOf() {
      return (emp, date) => {
        if (!emp || !date) return null;
        const month = this.months[date.slice(0, 7)];
        if (month && emp.id === this.meId) {
          return month.days.find((d) => d.date === date)?.time ?? null;
        }
        return this.dayTimes[date]?.[emp.id] ?? null;
      };
    },
    /** 某人某月逐日记录：{ date, day, time, future, state }，state = ok 已签 / miss 缺卡 / rest 休息日 / future 未到 */
    monthOf() {
      return (emp, ym) => {
        if (!emp) return [];
        if (emp.id === this.meId) {
          const month = this.months[ym];
          if (month) return month.days;
          this.ensureMonth(ym);
          return placeholderMonth(ym);
        }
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
        if (!emp) return { ...ZERO_SUMMARY };
        if (emp.id === this.meId) {
          const month = this.months[ym];
          if (month) return month.summary;
          this.ensureMonth(ym);
          return { ...ZERO_SUMMARY };
        }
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
      return (date, employees) => {
        if (!date || !employees) return [];
        if (this.canOverview) this.ensureDay(date);
        return employees
          .filter((e) => e.state !== '离职' && (!e.hired || e.hired <= date))
          .map((emp) => ({ emp, time: this.timeOf(emp, date) }));
      };
    },
  },
  actions: {
    async load() {
      const [{ useAppStore }, { useOrgStore }] = await Promise.all([import('./app'), import('./org')]);
      const user = useAppStore().user;
      if (!user) return;
      // 换号登录（同一标签页内未刷新）：上一任账号的日历 / 名册缓存必须丢弃，
      // 否则 meId 换成新账号后 timeOf() 仍会命中旧账号的月份数据（表现为「新账号已签到」）。
      if (this.meId !== null && this.meId !== user.id) this.clear();
      this.meId = user.id;
      this.canOverview = !!scopeOf(user.role, 'attendance.overview');
      this.loaded = true;
      const me = useOrgStore().employees.find((e) => e.id === user.id);
      if (me) this.meId = me.id;
      await this.ensureMonth(toDateInput().slice(0, 7));
      if (this.canOverview) this.prefetchRecent(35);
    },
    /** 拉取个人某月日历；同一个月只请求一次 */
    async ensureMonth(ym) {
      if (!ym || loadedMonths.has(ym) || loadingMonths.has(ym)) return this.months[ym];
      loadingMonths.add(ym);
      try {
        const res = await api.attendance.mine(ym);
        this.months = { ...this.months, [ym]: { month: res.month, summary: res.summary, days: res.days } };
        res.days.forEach((d) => {
          if (d.time) this.setDayTime(d.date, this.meId, d.time);
        });
        loadedMonths.add(ym);
        return this.months[ym];
      } catch {
        return null;
      } finally {
        loadingMonths.delete(ym);
      }
    },
    /** 拉取某日的全员名册（含签到时间）；无 attendance.overview 权限时跳过 */
    async ensureDay(date) {
      if (!date || !this.canOverview || loadedDays.has(date) || loadingDays.has(date)) return;
      loadingDays.add(date);
      try {
        const res = await api.attendance.overview({ date, view: 'all', page_size: 100 });
        const times = {};
        (res?.items || []).forEach(({ emp, time }) => {
          if (time) times[emp.id] = time;
        });
        this.dayTimes = { ...this.dayTimes, [date]: times };
        loadedDays.add(date);
      } catch {
        // 失败的日期留待下次渲染时重试
      } finally {
        loadingDays.delete(date);
      }
    },
    setDayTime(date, empId, time) {
      const day = { ...(this.dayTimes[date] || {}) };
      if (time) day[empId] = time;
      else delete day[empId];
      this.dayTimes = { ...this.dayTimes, [date]: day };
    },
    /** 预热最近的工作日名册：统计页 / 考勤趋势图会一次读多天，避免逐格触发请求 */
    async prefetchRecent(days) {
      const today = toDateInput();
      for (let i = 0; i < days; i += 1) {
        const date = addDays(today, -i);
        if (isWeekend(date)) continue;
        await this.ensureDay(date);
      }
    },
    /** 当日签到（POST /attendance/check-in，emp_id + date 唯一由服务端兜底） */
    checkIn(actor) {
      const toast = useToastStore();
      const date = toDateInput();
      if (this.timeOf({ id: actor.id }, date)) return { error: '今天已经签到过了' };
      const time = toTime();
      const record = { id: -Date.now(), empId: actor.id, date, time };
      this.setDayTime(date, actor.id, time);
      api.attendance.checkIn().then((res) => {
        const actual = res?.time || time;
        record.time = actual;
        this.setDayTime(date, actor.id, actual);
        this.refreshMonth(date.slice(0, 7));
      }).catch((err) => {
        this.setDayTime(date, actor.id, null);
        toast.error(err?.message || '签到失败');
      });
      return { record, persisted: true };
    },
    /** 重新拉取某月（签到后让日历 / 汇总立即反映） */
    refreshMonth(ym) {
      loadedMonths.delete(ym);
      this.ensureMonth(ym);
      loadedDays.delete(toDateInput());
      this.ensureDay(toDateInput());
    },
    /**
     * 清空当前账号的考勤缓存（登出 / 换号 / 会话失效时调用）。
     * 请求去重标记在模块作用域，必须一并清掉，否则新账号的 ensureMonth 会直接命中旧缓存提前返回。
     */
    clear() {
      this.months = {};
      this.dayTimes = {};
      this.meId = null;
      this.canOverview = false;
      this.loaded = false;
      loadingMonths.clear();
      loadedMonths.clear();
      loadingDays.clear();
      loadedDays.clear();
    },
    /** 恢复示例数据：由服务端统一重置 */
    reset() {
      scheduleDemoReset();
    },
  },
});
