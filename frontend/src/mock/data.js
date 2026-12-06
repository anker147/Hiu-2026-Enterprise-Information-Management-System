/**
 * ⚠ 全站示例数据（mock）——接 API 后整文件删除，页面改为调接口。
 * 数据口径与工作台 Dashboard 对齐：员工 32 / 我的任务 5 / 待审批 3 / 今日签到 28 / 部门 4。
 * 角色编码见 PRD §3.1（admin/gm/manager/dev/teacher/hr/finance）。
 */

export const departments = [
  { id: 1, name: '市场部', count: 9, location: 'A 座 3F', duty: '品牌推广、渠道拓展与市场活动', leader: '陈拓' },
  { id: 2, name: '技术部', count: 14, location: 'B 座 5F', duty: '产品研发、系统运维与技术支持', leader: '林岸' },
  { id: 3, name: '人力资源', count: 5, location: 'A 座 2F', duty: '招聘、培训、绩效与员工关系', leader: '苏禾' },
  { id: 4, name: '财务部', count: 4, location: 'A 座 6F', duty: '预算核算、薪酬发放与审计对接', leader: '顾晚' },
];

/** 演示账号统一密码（PRD §4.1 默认内置 admin / admin123；其余账号为演示各角色权限差异） */
export const DEMO_PASSWORD = 'admin123';

/** state：在职 / 试用期 / 离职（离职为软删除，账号随之停用）；列表永不展示密码字段（PRD 禁令） */
export const employees = [
  { id: 1, name: '于航', role: 'admin', roleLabel: '管理员', dept: '管理部', position: '系统管理员', state: '在职', hired: '2024-03-11', username: 'admin', phone: '13800136621', email: 'yu.hang@hiu-eims.cn', mustChangePwd: true }, // mustChangePwd：内置账号首次登录强制改密（PRD §4.1）
  { id: 2, name: '林岸', role: 'manager', roleLabel: '部门经理', dept: '技术部', position: '研发经理', state: '在职', hired: '2023-06-05', username: 'manager', phone: '13902108834', email: 'lin.an@hiu-eims.cn' },
  { id: 3, name: '陈拓', role: 'manager', roleLabel: '部门经理', dept: '市场部', position: '市场经理', state: '在职', hired: '2023-08-14', username: 'chentuo', phone: '13701559027', email: 'chen.tuo@hiu-eims.cn' },
  { id: 4, name: '苏禾', role: 'hr', roleLabel: '人力', dept: '人力资源', position: 'HRBP', state: '在职', hired: '2024-01-08', username: 'hr', phone: '13601883210', email: 'su.he@hiu-eims.cn' },
  { id: 5, name: '顾晚', role: 'finance', roleLabel: '财务', dept: '财务部', position: '财务主管', state: '在职', hired: '2023-11-20', username: 'finance', phone: '13502776458', email: 'gu.wan@hiu-eims.cn' },
  { id: 6, name: '沈舟', role: 'gm', roleLabel: '总经理', dept: '管理部', position: '总经理', state: '在职', hired: '2022-04-01', username: 'gm', phone: '13811390006', email: 'shen.zhou@hiu-eims.cn' },
  { id: 7, name: '陆遥', role: 'dev', roleLabel: '程序员', dept: '技术部', position: '前端工程师', state: '在职', hired: '2024-05-27', username: 'dev', phone: '15003387912', email: 'lu.yao@hiu-eims.cn' },
  { id: 8, name: '江离', role: 'dev', roleLabel: '程序员', dept: '技术部', position: '后端工程师', state: '在职', hired: '2024-07-15', username: 'jiangli', phone: '15108803346', email: 'jiang.li@hiu-eims.cn' },
  { id: 9, name: '白棠', role: 'teacher', roleLabel: '教师', dept: '市场部', position: '讲师', state: '在职', hired: '2024-09-02', username: 'teacher', phone: '15700992815', email: 'bai.tang@hiu-eims.cn' },
  { id: 10, name: '秦纾', role: 'hr', roleLabel: '人力', dept: '人力资源', position: '招聘专员', state: '离职', hired: '2023-03-13', username: 'qinshu', phone: '15802214709' },
  { id: 11, name: '裴照', role: 'dev', roleLabel: '程序员', dept: '技术部', position: '测试工程师', state: '在职', hired: '2025-02-17', username: 'peizhao', phone: '18600442731', email: 'pei.zhao@hiu-eims.cn' },
  { id: 12, name: '云岫', role: 'finance', roleLabel: '财务', dept: '财务部', position: '会计', state: '在职', hired: '2025-03-03', username: 'yunxiu', phone: '18705550183', email: 'yun.xiu@hiu-eims.cn' },
  { id: 13, name: '闻笛', role: 'dev', roleLabel: '程序员', dept: '技术部', position: '前端工程师', state: '试用期', hired: '2026-11-02', username: 'wendi', phone: '18911736240', email: 'wen.di@hiu-eims.cn' },
];

export const tasks = [
  { id: 1, title: '完成人员模块接口联调', assignee: '于航', dept: '管理部', publisher: '林岸', start: '11-24', due: '11-30', content: '对接员工列表、详情与增改接口，联调通过后在测试报告登记。', progress: 80, status: '进行中' },
  { id: 2, title: '资料库上传安全评审', assignee: '于航', dept: '管理部', publisher: '林岸', start: '11-26', due: '12-02', content: '核对类型白名单、魔数嗅探与下载鉴权端点，输出评审意见。', progress: 45, status: '进行中' },
  { id: 3, title: '玻璃组件库走查（对照 PRD tokens）', assignee: '于航', dept: '管理部', publisher: '于航', start: '11-25', due: '12-03', content: '逐项核对 tokens 取值与玻璃配方，登记偏差项。', progress: 60, status: '进行中' },
  { id: 4, title: '审批流状态机测试用例', assignee: '于航', dept: '管理部', publisher: '苏禾', start: '11-20', due: '11-28', content: '覆盖提交、撤回、通过、驳回与自审 403 五类用例。', progress: 100, status: '已完成' },
  { id: 5, title: '粒子场性能基线测试', assignee: '于航', dept: '管理部', publisher: '林岸', start: '11-28', due: '12-05', content: '核显环境下测量仪表盘滚动帧率，低于 55fps 需给出降级建议。', progress: 20, status: '进行中' },
  { id: 6, title: '11 月市场活动复盘报告', assignee: '白棠', dept: '市场部', publisher: '陈拓', start: '11-22', due: '11-29', content: '汇总各渠道转化数据，输出复盘结论与下月计划。', progress: 70, status: '进行中' },
  { id: 7, title: '考勤模块数据库设计终稿', assignee: '江离', dept: '技术部', publisher: '林岸', start: '11-18', due: '11-26', content: '确定 attendance 表字段与唯一约束，提交评审。', progress: 100, status: '已完成' },
  { id: 8, title: '年底预算表初稿汇总', assignee: '云岫', dept: '财务部', publisher: '顾晚', start: '11-15', due: '11-25', content: '按部门汇总 2027 年预算初稿，标注异常项。', progress: 55, status: '已逾期' },
  { id: 9, title: '春季校招宣讲排期', assignee: '裴照', dept: '技术部', publisher: '苏禾', start: '11-27', due: '12-08', content: '确认 8 所目标院校的宣讲时间与场地。', progress: 10, status: '进行中' },
  { id: 10, title: '签到日历组件开发', assignee: '陆遥', dept: '技术部', publisher: '林岸', start: '11-20', due: '12-03', content: '实现个人签到日历：按月切换、当日状态与迟到标记。', progress: 65, status: '进行中' },
  { id: 11, title: '登录限速与锁定联调', assignee: '陆遥', dept: '技术部', publisher: '于航', start: '11-12', due: '11-24', content: '联调 429 限速与连续失败锁定 15 分钟的提示文案。', progress: 100, status: '已完成' },
  { id: 12, title: '12 月直播课程排期', assignee: '白棠', dept: '市场部', publisher: '陈拓', start: '11-25', due: '12-04', content: '确认 4 场直播的讲师、主题与投放渠道。', progress: 40, status: '进行中' },
  { id: 13, title: '新人试讲课件定稿', assignee: '白棠', dept: '市场部', publisher: '陈拓', start: '11-18', due: '11-26', content: '按课程模板完成 30 分钟试讲课件并内审。', progress: 100, status: '已完成' },
  { id: 14, title: '熟悉代码规范与提交流程', assignee: '闻笛', dept: '技术部', publisher: '林岸', start: '11-23', due: '11-30', content: '阅读贡献指南，完成首次分支提交并由导师评审。', progress: 30, status: '进行中' },
  { id: 15, title: '年度培训计划初稿', assignee: '苏禾', dept: '人力资源', publisher: '沈舟', start: '11-16', due: '11-27', content: '梳理各部门培训需求，形成明年培训计划初稿。', progress: 55, status: '已逾期' },
  { id: 16, title: '12 月预算执行分析', assignee: '云岫', dept: '财务部', publisher: '顾晚', start: '11-24', due: '12-01', content: '对比预算与实际支出，标记偏差超过 10% 的科目。', progress: 20, status: '进行中' },
];

export const approvals = {
  // 待我审批（admin 视角：全部，3 条与工作台口径一致）
  pending: [
    { id: 101, name: '白棠', type: '年假', start: '12-07', end: '12-09', days: 3, reason: '年末调休，回乡探亲', state: '审批中' },
    { id: 102, name: '陆遥', type: '事假', start: '12-01', end: '12-01', days: 1, reason: '办理房产过户手续', state: '审批中' },
    { id: 103, name: '裴照', type: '病假', start: '11-30', end: '12-01', days: 2, reason: '感冒发热，附医院证明', state: '审批中' },
  ],
  mine: [
    { id: 201, name: '于航', type: '串休', start: '12-13', end: '12-14', days: 2, reason: '项目上线调休', state: '已通过', comment: '注意上线后补休排期' },
    { id: 202, name: '于航', type: '年假', start: '10-19', end: '10-23', days: 5, reason: '国庆拼假', state: '已通过', comment: '' },
    { id: 203, name: '于航', type: '事假', start: '11-06', end: '11-06', days: 1, reason: '驾驶证考试', state: '已驳回', comment: '当日有版本发布，请改期' },
    { id: 204, name: '于航', type: '病假', start: '11-12', end: '11-13', days: 2, reason: '牙齿治疗', state: '已通过', comment: '' },
  ],
};

/** type：通知 / 公告 / 制度 / 活动；pinned：置顶（排序时排在最前） */
export const NOTICE_TYPES = ['通知', '公告', '制度', '活动'];

export const notices = [
  { id: 1, title: '关于 12 月团队建设活动报名的通知', content: '12 月团队建设定于 12 月 19 日（周五）下午举行，地点：园区北馆。请各部门于 12 月 5 日前完成报名接龙，交通由公司统一安排。', time: '今天 10:20', publisher: '沈舟', dept: '人力资源', type: '通知', pinned: false, unread: true },
  { id: 2, title: '系统 v1.2 功能更新说明：资料库上线', content: '本次更新上线资料库模块（含头像上传），单文件上限 20MB，支持 pdf/office/图片/压缩包等 15 类格式。上传与下载全程鉴权，请勿上传涉密文件。', time: '昨天 18:02', publisher: '于航', dept: '管理部', type: '公告', pinned: true, unread: true },
  { id: 3, title: '本月考勤异常核对截止本周五', content: '请存在漏签的同事于本周五前在考勤模块核对并确认本月签到记录，逾期将计入月度考勤汇总。', time: '11-25 09:30', publisher: '苏禾', dept: '人力资源', type: '通知', pinned: false, unread: false },
  { id: 4, title: '关于 2026 年度员工体检安排的通知', content: '本年度员工体检定于 12 月 15 日至 12 月 18 日在园区体检中心进行，各部门按批次前往，体检当日无需空腹的项目以现场指引为准。', time: '11-22 11:40', publisher: '苏禾', dept: '人力资源', type: '通知', pinned: false, unread: false },
  { id: 5, title: '考勤与请假管理制度（2026 修订）', content: '工作日签到时段为 09:00–18:00；请假须提前在审批中心提交，病假需附医院证明；审批通过后由系统自动记入考勤汇总。', time: '11-18 15:00', publisher: '苏禾', dept: '人力资源', type: '制度', pinned: false, unread: false },
];

export const attendance = {
  // 2026-11 个人打卡记录（工作日；25、26 出差未打）
  mine: [2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 27],
  todayChecked: 28,
  total: 32,
};

export const files = [
  { id: 1, name: 'EIMS-需求规格说明书-v1.2.pdf', cat: '项目文档', size: '2.4 MB', owner: '于航', time: '今天 09:41', tags: ['需求', 'EIMS', '接口'], refs: [2, 3] },
  { id: 2, name: '接口契约-API-v1.docx', cat: '项目文档', size: '318 KB', owner: '林岸', time: '昨天 16:20', tags: ['接口', 'API', '需求'], refs: [1] },
  { id: 3, name: 'UI-玻璃拟态设计规范.md', cat: '项目文档', size: '46 KB', owner: '于航', time: '昨天 11:05', tags: ['设计', 'UI', '规范'] },
  { id: 4, name: '测试用例-审批流.xlsx', cat: '项目文档', size: '96 KB', owner: '裴照', time: '11-27 15:12', tags: ['测试', '审批', '需求'], refs: [1] },
  { id: 5, name: '2026 劳动合同模板-新版.pdf', cat: '合同档案', size: '1.1 MB', owner: '苏禾', time: '11-25 10:02', tags: ['合同', '人事', '模板'] },
  { id: 6, name: '市场部渠道合作协议.docx', cat: '合同档案', size: '204 KB', owner: '陈拓', time: '11-21 14:37', tags: ['合同', '市场', '渠道'] },
  { id: 7, name: '11月费用明细表.xlsx', cat: '财务报表', size: '155 KB', owner: '云岫', time: '今天 08:55', tags: ['财务', '费用', '报表'] },
  { id: 8, name: 'Q4 预算执行分析.pptx', cat: '财务报表', size: '5.8 MB', owner: '顾晚', time: '11-27 09:18', tags: ['财务', '预算', '报表'], refs: [7] },
  { id: 9, name: '员工花名册-11月.xlsx', cat: '人事档案', size: '88 KB', owner: '苏禾', time: '11-26 17:44', tags: ['人事', '员工', '制度'] },
  { id: 10, name: '入职指引-2026修订版.pdf', cat: '人事档案', size: '980 KB', owner: '苏禾', time: '11-19 11:26', tags: ['人事', '入职', '培训'] },
  { id: 11, name: '1118 需求评审会纪要.docx', cat: '会议纪要', size: '76 KB', owner: '林岸', time: '11-18 14:02', tags: ['会议', '需求', '纪要'], refs: [1, 12] },
  { id: 12, name: '1125 周会纪要.docx', cat: '会议纪要', size: '64 KB', owner: '于航', time: '今天 09:12', tags: ['会议', '纪要', '周会'], refs: [11] },
  { id: 13, name: '考勤管理制度-2026修订.pdf', cat: '规章制度', size: '412 KB', owner: '苏禾', time: '11-20 10:40', tags: ['制度', '考勤', '人事'] },
  { id: 14, name: '新员工入职培训-day1.pptx', cat: '培训资料', size: '6.2 MB', owner: '白棠', time: '11-18 09:30', tags: ['培训', '入职', '人事'], refs: [10] },
  { id: 15, name: '团队建设活动照片包.zip', cat: '图片素材', size: '18.4 MB', owner: '陈拓', time: '11-15 18:22', tags: ['活动', '图片', '团队'], refs: [99] },
];

export const logs = [
  { id: 1, domain: 'auth', actor: '管理员', text: '管理员 登录成功', ip: '192.168.1.12', time: '今天 18:16' },
  { id: 2, domain: 'org', actor: '管理员', text: '管理员 新建部门「财务部」', ip: '192.168.1.12', time: '今天 17:52' },
  { id: 3, domain: 'task', actor: '林岸', text: '林岸 发布任务「粒子场性能基线测试」', ip: '192.168.1.31', time: '今天 16:08' },
  { id: 4, domain: 'approval', actor: '林岸', text: '林岸 通过 白棠 的年假申请', ip: '192.168.1.31', time: '今天 15:34' },
  { id: 5, domain: 'auth', actor: '陆遥', text: '陆遥 登录失败（密码错误 ×3）', ip: '192.168.1.45', time: '今天 14:02' },
  { id: 6, domain: 'system', actor: '于航', text: '于航 上传文件「EIMS-需求规格说明书-v1.2.pdf」', ip: '192.168.1.12', time: '今天 09:41' },
  { id: 7, domain: 'org', actor: '管理员', text: '管理员 将 裴照 调整至技术部', ip: '192.168.1.12', time: '昨天 17:26' },
  { id: 8, domain: 'auth', actor: '苏禾', text: '苏禾 登录成功', ip: '192.168.1.22', time: '昨天 09:05' },
  { id: 9, domain: 'task', actor: '陈拓', text: '陈拓 催办任务「11 月市场活动复盘报告」', ip: '192.168.1.28', time: '11-27 10:11' },
];

/** 全息文件夹环（工作台 + 资料库共用） */
export const folders = [
  { id: 1, name: '项目文档', count: 42, icon: 'folder', updated: '今天', colorA: '#5B8CFF', colorB: '#38BDF8', colorC: '#172554' },
  { id: 2, name: '合同档案', count: 18, icon: 'approvals', updated: '昨天', colorA: '#38BDF8', colorB: '#67E8F9', colorC: '#164E63' },
  { id: 3, name: '财务报表', count: 27, icon: 'stats', updated: '11-27', colorA: '#2DD4BF', colorB: '#38BDF8', colorC: '#134E4A' },
  { id: 4, name: '人事档案', count: 32, icon: 'users', updated: '11-26', colorA: '#818CF8', colorB: '#5B8CFF', colorC: '#1E1B4B' },
  { id: 5, name: '会议纪要', count: 56, icon: 'logs', updated: '今天', colorA: '#60A5FA', colorB: '#93C5FD', colorC: '#1E3A8A' },
  { id: 6, name: '规章制度', count: 12, icon: 'tasks', updated: '11-20', colorA: '#7DD3FC', colorB: '#A5B4FC', colorC: '#0C4A6E' },
  { id: 7, name: '培训资料', count: 21, icon: 'notice', updated: '11-18', colorA: '#22D3EE', colorB: '#5EEAD4', colorC: '#155E75' },
  { id: 8, name: '图片素材', count: 64, icon: 'sparkles', updated: '11-15', colorA: '#A78BFA', colorB: '#818CF8', colorC: '#2E1065' },
];

/** 示例分类关联，待接资料库接口后替换。 */
export const fileLinks = [
  { a: '项目文档', b: '会议纪要', w: 0.58, label: '纪要关联项目' },
  { a: '项目文档', b: '合同档案', w: 0.62, label: '合同绑定项目' },
  { a: '合同档案', b: '财务报表', w: 0.55, label: '合同驱动结算' },
  { a: '项目文档', b: '人事档案', w: 0.38, label: '项目人力投入' },
  { a: '财务报表', b: '人事档案', w: 0.31, label: '薪酬核算关联' },
  { a: '培训资料', b: '规章制度', w: 0.47, label: '制度培训材料' },
  { a: '培训资料', b: '图片素材', w: 0.29, label: '课件配图引用' },
];

/** 统计页图表数据 */
export const statsCharts = {
  dept: [{ name: '技术部', v: 14 }, { name: '市场部', v: 9 }, { name: '人力资源', v: 5 }, { name: '财务部', v: 4 }],
  checkin14: [31, 30, 32, 29, 28, 0, 0, 30, 31, 32, 28, 27, 0, 0], // 近两周（周末 0）
  approvalTypes: [{ name: '年假', v: 12 }, { name: '事假', v: 9 }, { name: '病假', v: 7 }, { name: '串休', v: 5 }, { name: '婚假', v: 2 }],
  taskRate: [{ name: '技术部', v: 86 }, { name: '市场部', v: 72 }, { name: '人力资源', v: 90 }, { name: '财务部', v: 64 }],
};
