/**
 * dsh-agent-team-roles 宿主侧。
 *
 * 给用户一个描述「角色」（一个成员一个角色）的地方，并把每个角色变成一个可单独选择的
 * agent preset：通过公开的 agentPresets 服务在运行时注册，数据只写在自己的目录里。
 *
 * 两条约束贯穿全文
 * - 只引用，不新增：角色的行来自部署自己的 mode preset，只叠加覆盖；唯一允许新增的是 MCP
 *   网关行，自己的 AGENTS.md 也是靠覆盖已有行的 config.dshHome 接上去的。
 * - 不碰现有文件：只写自己的目录（索引 + 每个角色的 role.json 与 AGENTS.md），不写 profile 补丁。
 *
 * 本文件是薄装配层：只判定平台门、建立共享状态 h、按固定顺序调用各模块的安装函数。
 *
 * @module dsh-agent-team-roles
 */
import { RoleStore } from './store.js'
import { pathsFor } from './names.js'
import { createTrace } from './trace/index.js'
import { OP as TRACE_OP } from './trace/events.js'
import { applyMcpGate, applyToolGate } from './host/gate.js'
import { pluginLog } from './log.js'
import { gateConfig, normalizeConfig } from './host/config.js'
import { createHost } from './host/context.js'
import { createModes } from './host/modes.js'
import { createTeam } from './host/team.js'
import { createLifecycle } from './host/lifecycle.js'
import { createState } from './host/state.js'
import { createCommands } from './host/commands.js'
import { installBind } from './host/bind.js'
import { installTeamRoster } from './host/roster.js'
import { installSpawnPreset } from './host/spawn-preset.js'
import { installSkillCover } from './host/skill-cover.js'
import { installRoutes } from './host/routes.js'
import * as patches from './host/patches.js'

export const name = 'dsh-agent-team-roles'
export const inject = []

export { commandStatus, notReady, stateAfterWrite } from './host/http.js'
export { adoptMigratedRoles } from './host/adopt.js'

/** @param {object} ctx @param {object} config */
export function apply(ctx, config = {}) {
  const gate = gateConfig(config)
  if (gate !== null) {
    if (gate.mcp !== null) applyMcpGate(ctx, { deny: gate.mcp })
    if (gate.toolGate !== null) applyToolGate(ctx, { deny: gate.toolGate })
    return
  }

  const options = normalizeConfig(config)
  const logger = pluginLog
// 路径只在这里算一次：下层模块从 h.paths 取，不再各自求默认值、各自拼。
  const paths = pathsFor({ home: options.home, dir: options.dir })
// 审计只在这里建一个实例：落点由 events.js 的登记表决定，业务模块看不到文件路径。
  const trace = createTrace({
    actionsFile: paths.auditFile('actions'),
    errorsFile: paths.auditFile('errors'),
    log: (level, line) => {
      if (level === 'error') pluginLog.error(line)
      else if (level === 'warn') pluginLog.warn(line)
      else pluginLog.info(line)
    },
  })
  const store = new RoleStore(paths.dir)
  const h = createHost({ ctx, config, options, logger, store, paths, trace })
  trace.note(TRACE_OP.PLUGIN_LOAD, { dir: paths.dir, prefix: options.prefix, bindMembers: options.bindMembers })

// 根作用域的全局工具注册表：不带作用域的 tools.schemas() 是全局视图，既是「插件」面板的清单，
// 也是角色级网关解析 deny 名的依据。保留活引用而非快照——插件边加载边注册，快照会悄悄过期。
  ctx.inject(['tools'], (scoped) => {
    h.rootTools = scoped.tools ?? null
  })

// 角色配了模型时要拿 llm 校验 provider/model/effort 组合；拿不到也不影响成员创建。
  ctx.inject(['llm'], (scoped) => {
    h.llm = scoped.llm ?? null
  })

  const modes = createModes(h)
  const team = createTeam(h)
  const lifecycle = createLifecycle(h, modes)
  const state = createState(h, { modes, team, lifecycle })
  const commands = createCommands({ h, modes, lifecycle, patches, state, team })

// 安装顺序与拆分前一致：tools → agentPresets（含创建窗口）→ agents/agentTeams → pluginManager → webServer。
  installBind(h, { lifecycle, team })
  installTeamRoster(h)
// 新建会话默认开团队：走面板那个开关同一条路径（写 team/mode、开成员绑定、挂名册）。
  ctx.effect(() => ctx.on('agent/created', ({ agent, source }) => {
    if (source !== 'startup') return
    void team.setTeam(true, agent.id).catch((error) => {
      h.logger.warn(`新建会话默认开团队失败：${String((error && error.message) || error)}`)
    })
  }), 'agent-team-roles: team-default')
  installSpawnPreset(h)
// 技能的「减」没有工具那样的 ToolRestriction，只能在成员作用域注册同名覆盖 provider。
  installSkillCover(h)
  team.installPluginManager(ctx)
  installRoutes(h, state, commands)
}
