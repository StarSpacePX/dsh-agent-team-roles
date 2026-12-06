/**
 * 项目里唯一的路径与文件名定义点。
 *
 * 别处只许 `import { NAMES }` 取名字、`import { pathsFor }` 取绝对路径，
 * 不许自己拼：改一个键全项目跟着变。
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
  /** 插件日志目录。 */
  logDir: 'logs',
  /** 插件日志文件。 */
  logFile: 'agent-team-roles.log',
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

/** 全项目唯一的绝对路径表。
 * @param {{ home?: string, dir?: string }} [options]
 *   `home` 换 dsh 根（测试用临时目录），`dir` 直接换数据目录（角色目录可配）。
 * @returns {{ home: string, dir: string, rolesFile: string, notesFile: string, logFile: string, mcpStorage: string }} */
export function pathsFor(options = {}) {
  const home = options.home ?? dshHome()
  const dir = options.dir ?? path.join(home, NAMES.dataDir)
  return {
    home,
    dir,
    rolesFile: path.join(dir, NAMES.rolesFile),
    notesFile: path.join(dir, NAMES.notesFile),
    logFile: path.join(home, NAMES.logDir, NAMES.logFile),
    mcpStorage: path.join(home, NAMES.mcpStorageDir, NAMES.mcpStorageFile),
  }
}
