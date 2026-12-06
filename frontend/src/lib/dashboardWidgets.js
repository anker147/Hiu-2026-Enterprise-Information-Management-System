/**
 * 工作台小组件注册表（组件模式）
 * 每张卡声明所在区域、可选尺寸档与可见条件；布局由「注册表 + 个人偏好（stores/prefs.js）」数据驱动。
 * 预留 order 字段：以后要做拖拽换位，只需把顺序写进偏好并在渲染时按 order 排序。
 *
 * 区域（zone）：
 *   strip  上条带——欢迎卡 / 统计卡 / 签到 / 快捷入口
 *   main   下方左侧——全息文件夹环（视觉核心件，固定不可隐藏）
 *   agenda 下方右侧待办列——待我审批 / 我的任务 / 公告（至少保留一张）
 */
export const WIDGETS = [
  // 欢迎卡常驻：工作台「调整布局」的入口在卡上
  {
    id: 'welcome',
    title: '欢迎卡',
    zone: 'strip',
    locked: true,
    size: { key: 'width', label: '宽度', options: [['wide', '舒展'], ['narrow', '紧凑']] },
  },
  {
    id: 'stats',
    title: '统计卡',
    zone: 'strip',
    size: { key: 'density', label: '密度', options: [['compact', '紧凑'], ['roomy', '舒展']] },
  },
  { id: 'checkin', title: '签到', zone: 'strip', locked: true },
  { id: 'tiles', title: '快捷入口', zone: 'strip' },
  { id: 'holo', title: '全息文件夹环', zone: 'main', locked: true },
  { id: 'inbox', title: '待我审批', zone: 'agenda', perm: 'approval.review' },
  { id: 'tasks', title: '我的任务', zone: 'agenda' },
  { id: 'notices', title: '公告', zone: 'agenda' },
];

export const ZONE_LABELS = { strip: '上条带', main: '核心区', agenda: '待办列' };

/** 布局预设：全息环与待办列的宽度比。下限保证环的舞台 ≥ 660px（1280 宽下文件夹不重叠） */
export const PRESETS = {
  balanced: { label: '均衡', ratio: 'minmax(0, 2.4fr) minmax(320px, 1fr)' },
  library: { label: '突出资料库', ratio: 'minmax(0, 3fr) minmax(300px, 1fr)' },
  agenda: { label: '突出待办', ratio: 'minmax(0, 1.9fr) minmax(340px, 1fr)' },
};

export const widgetById = (id) => WIDGETS.find((w) => w.id === id);
