/**
 * 项目里唯一的路径与文件名定义点。
 *
 * 别处只许 `import { NAMES }` 取名字、`import { pathsFor }` 取路径，
 * 不许自己拼：改一个键全项目跟着变。
 * 顶层（`lib/index.js`）算一次挂到 `h.paths`，下层模块只用那份，不再自己求默认值。
 * `dsh-path-scan` 的白名单就从这里读（`--def lib/names.js`）。
 *
 * @module dsh-agent-team-roles/names
 */
import os from 'node:os'
import path from 'node:path'

export const NAMES = {
  /** 插件在 dsh home 下的数据目录。 */
  dataDir: 'agent-team-roles',
  /** 角色索引文件，落在数据目录里。 */
  rolesFile: 'roles.json',
  /** 角色自己的配置，落在角色自己的目录里。 */
  roleFile: 'role.json',
  /** dsh 默认查找的指令文件名。 */
  agentsMdFile: 'AGENTS.md',
  /** 技能目录必须带的文件。 */
  skillFile: 'SKILL.md',
  /** 面板说明书，与角色索引同目录。 */
  notesFile: 'notes.json',
  /** 坏文件备份的后缀：`<原文件><后缀><时间戳>`。 */
  corruptSuffix: '.corrupt-',
  /** 插件日志目录，落在插件数据目录里。 */
  logDir: 'log',
  /** 插件日志文件。 */
  logFile: 'agent-team-roles.log',
  /** 审计账本：动作事实（追加写，不轮转）。 */
  actionsFile: 'agent-team-roles.actions.jsonl',
  /** 审计账本：拒绝与失败。 */
  errorsFile: 'agent-team-roles.errors.jsonl',
  /** 群聊中继落盘目录，落在数据目录里。 */
  messagesDir: 'messages',
  /** 中继日志后缀。 */
  journalSuffix: '.jsonl',
  /** MCP 连接器存储目录，相对 dsh home。 */
  mcpStorageDir: 'storages',
  /** MCP 连接器存储文件名。 */
  mcpStorageFile: 'mcp_connector.json',
  /** 生成的 loop 快照文件名，落在 template/ 下。 */
  deploymentFile: 'deployment.json',
  /** 本插件包名：网关行会把插件再挂一次。 */
  pluginName: 'dsh-agent-team-roles',
}

/** @param {Record<string, string | undefined>} [env] @returns {string} dsh 配置根目录。 */
export function dshHome(env = process.env) {
  return env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

/** 全项目唯一的路径表：名字拼装、角色目录、中继日志、全局指令文件都在这里出。
 * @param {{ home?: string, dir?: string }} [options]
 *   `home` 换 dsh 根（测试用临时目录），`dir` 直接换数据目录（角色目录可配）。
 * @returns {object} 绝对路径与拼装方法 */
export function pathsFor(options = {}) {
  const home = options.home || dshHome()
  const dir = options.dir || path.join(home, NAMES.dataDir)
/** 角色目录只做拼装，id 合法性由 roleFiles.assertRoleId 守（它知道哪些 id 不能当路径）。 */
  const roleDir = (id) => path.join(dir, String(id))
  return {
    home,
    dir,
    rolesFile: path.join(dir, NAMES.rolesFile),
    notesFile: path.join(dir, NAMES.notesFile),
    logDir: path.join(dir, NAMES.logDir),
    logFile: path.join(dir, NAMES.logDir, NAMES.logFile),
    /** @param {'actions'|'errors'} sink @returns {string} 审计账本路径 */
    auditFile: (sink) => path.join(dir, NAMES.logDir, sink === 'errors' ? NAMES.errorsFile : NAMES.actionsFile),
    mcpStorage: path.join(home, NAMES.mcpStorageDir, NAMES.mcpStorageFile),
    messagesDir: path.join(dir, NAMES.messagesDir),
    journalFile: (leadId) => path.join(dir, NAMES.messagesDir, `${String(leadId)}${NAMES.journalSuffix}`),
    roleDir,
    roleFile: (id) => path.join(roleDir(id), NAMES.roleFile),
    roleAgentsMd: (id) => path.join(roleDir(id), NAMES.agentsMdFile),
    homeAgentsMd: path.join(home, NAMES.agentsMdFile),
  }
}
