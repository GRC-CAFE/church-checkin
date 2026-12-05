import { appendCookie, parseCookies } from './http.js';

export const SUPPORTED_LANGS = ['zh', 'en'];
export const DEFAULT_LANG = 'zh';
export const LANG_COOKIE_NAME = 'ck_lang';

const MESSAGES = {
  zh: {
    // 导航与通用
    navHome: '首页',
    navMembers: '会员',
    navSessions: '聚会',
    navStats: '统计',
    navDevices: '装置',
    logout: '登出',
    login: '登入',
    back: '返回',
    save: '保存',
    submit: '提交',
    cancel: '取消',
    search: '搜索',
    exportCsv: '导出 CSV',
    status: '状态',
    actions: '操作',
    date: '日期',
    type: '类型',
    title: '标题',
    name: '姓名',
    notFound: '找不到',
    memberNotFound: '找不到会员',
    internalError: '系统发生错误，请稍后再试',

    // 登录页
    loginTitle: '管理员登入',
    username: '账号',
    password: '密码',
    invalidCredentials: '账号或密码不正确',

    // 聚会类型
    sessionTypeWorship: '主日崇拜',
    sessionTypePrayer: '祈祷会',
    sessionTypeBibleStudy: '查经班',
    sessionTypeOther: '其他',

    // 统计与历史
    statsTitle: '统计',
    activeMembersCount: '在籍会员：{count} 人',
    byMonth: '按月',
    noCompletedSessions: '暂无已完成的聚会。',
    month: '月份',
    sessionsCount: '场次',
    checkinsCount: '点名次数',
    attendeesCount: '出席人数',
    attendanceRate: '出席率',
    bySessionType: '按聚会类型',
    noData: '暂无数据。',
    avgPerSession: '平均每场',
    exportStatsCsv: '导出统计 CSV',
    memberHistoryTitle: '{name} 的出席记录',
    attendedSummary: '出席 <strong>{attended}</strong> / {total} 场 | 出席率 <strong>{rate}%</strong>',
    noAttendedSessions: '暂无已完成的聚会。',
    sessionCol: '聚会',
    attended: '出席',
    absent: '缺席',
    backToMembers: '返回会员',

    // 装置管理
    devicesTitle: '已绑定装置',
    devicesDesc: '装置是会众首次验证后绑定的手机。遗失手机可以在这里撤销。',
    noBoundDevices: '暂无已绑定装置。',
    deviceId: '#',
    memberCol: '会员',
    createdAt: '创建时间',
    lastSeenAt: '最后使用',
    unboundMember: '（未绑定会员）',
    revoked: '已撤销',
    active: '有效',
    revoke: '撤销',
  },
  en: {
    // Nav & common
    navHome: 'Home',
    navMembers: 'Members',
    navSessions: 'Sessions',
    navStats: 'Stats',
    navDevices: 'Devices',
    logout: 'Log out',
    login: 'Log in',
    back: 'Back',
    save: 'Save',
    submit: 'Submit',
    cancel: 'Cancel',
    search: 'Search',
    exportCsv: 'Export CSV',
    status: 'Status',
    actions: 'Actions',
    date: 'Date',
    type: 'Type',
    title: 'Title',
    name: 'Name',
    notFound: 'Not Found',
    memberNotFound: 'Member not found',
    internalError: 'Internal server error',

    // Login
    loginTitle: 'Admin Sign In',
    username: 'Username',
    password: 'Password',
    invalidCredentials: 'Invalid username or password',

    // Session types
    sessionTypeWorship: 'Sunday Worship',
    sessionTypePrayer: 'Prayer Meeting',
    sessionTypeBibleStudy: 'Bible Study',
    sessionTypeOther: 'Other',

    // Stats & history
    statsTitle: 'Statistics',
    activeMembersCount: 'Active members: {count}',
    byMonth: 'By Month',
    noCompletedSessions: 'No completed sessions yet.',
    month: 'Month',
    sessionsCount: 'Sessions',
    checkinsCount: 'Check-ins',
    attendeesCount: 'Attendees',
    attendanceRate: 'Attendance Rate',
    bySessionType: 'By Session Type',
    noData: 'No data available.',
    avgPerSession: 'Avg / Session',
    exportStatsCsv: 'Export Stats CSV',
    memberHistoryTitle: 'Attendance History — {name}',
    attendedSummary: 'Attended <strong>{attended}</strong> / {total} sessions | Rate <strong>{rate}%</strong>',
    noAttendedSessions: 'No completed sessions yet.',
    sessionCol: 'Session',
    attended: 'Attended',
    absent: 'Absent',
    backToMembers: 'Back to Members',

    // Devices
    devicesTitle: 'Bound Devices',
    devicesDesc: 'Devices bound after member verification. Lost phones can be revoked here.',
    noBoundDevices: 'No bound devices yet.',
    deviceId: '#',
    memberCol: 'Member',
    createdAt: 'Created',
    lastSeenAt: 'Last Seen',
    unboundMember: '(Unbound)',
    revoked: 'Revoked',
    active: 'Active',
    revoke: 'Revoke',
  },
};

export function normalizeLang(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'en' || v.startsWith('en-')) return 'en';
  if (v === 'zh' || v === 'zh-cn' || v === 'zh-sg' || v === 'zh-hans' || v.startsWith('zh-')) {
    return 'zh';
  }
  return null;
}

export function resolveLang(req, res, url, secure = false) {
  const queryLang = normalizeLang(url?.searchParams?.get('lang'));
  if (queryLang) {
    if (res && !res.headersSent) {
      appendCookie(res, LANG_COOKIE_NAME, queryLang, {
        maxAge: 365 * 24 * 60 * 60,
        path: '/',
        sameSite: 'Lax',
        secure: Boolean(secure),
      });
    }
    return queryLang;
  }

  const cookieLang = normalizeLang(parseCookies(req)[LANG_COOKIE_NAME]);
  if (cookieLang) return cookieLang;

  return DEFAULT_LANG;
}

export function t(lang, key, vars = {}) {
  const safeLang = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG;
  const template = MESSAGES[safeLang]?.[key] ?? MESSAGES[DEFAULT_LANG]?.[key] ?? key;
  return String(template).replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`,
  );
}