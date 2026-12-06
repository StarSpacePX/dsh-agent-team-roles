/**
 * 唯一的事件登记处：动作 id、中文名、落哪个文件、级别、允许的字段。
 *
 * 规则（见 Docs/SPEC/日志追踪规范.md）：
 * - 新增动作 = 改这张表 + 调用点，别处不许自己拼文案；
 * - 表里没有的 op 直接抛错，未登记是配置错误，不该静默放过；
 * - 字段是契约，多写即违约（sink 会拦）。
 *
 * @module dsh-agent-team-roles/trace/events
 */

/** 动作 id。全大写下划线，写进审计账本就是它。 */
export const OP = {
  PLUGIN_LOAD: 'plugin.load',
  SET_TEAM: 'team.set',
}

/** @typedef {{ name: string, sink: 'actions'|'errors', level: 'info'|'warn'|'error', fields: string[], desc: string }} EventDef */

/** 登记表：一个动作一行。`fields` 除公共字段（op/at/ok/ms/error）外的白名单。 */
export const EVENTS = {
  [OP.PLUGIN_LOAD]: {
    name: '插件加载',
    sink: 'actions',
    level: 'info',
    fields: ['dir', 'prefix', 'bindMembers'],
    desc: '装配完成、共享状态已建好',
  },
  [OP.SET_TEAM]: {
    name: '切换团队模式',
    sink: 'actions',
    level: 'info',
    fields: ['sessionId', 'enabled', 'isEnabled', 'bindMembers', 'stage'],
    desc: '面板点团队开关，一次请求一笔；拒绝与失败也记这一笔（ok=false + error）',
  },
}

/** 公共字段：由 sink 补，调用方写了也以 sink 为准。`truncated` 在字段被截断时自动加。 */
export const COMMON_FIELDS = ['op', 'at', 'ok', 'ms', 'error', 'truncated']
