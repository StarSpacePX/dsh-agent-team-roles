/**
 * dsh 0.2.2 的团队接口：**唯一**认识「团队」这套 API 的文件。
 *
 * 0.2.2 起 `agentTeams` 只剩任务板与开关（isEnabled / setEnabled / *Task），
 * 「成员是谁、叫什么、怎么把话交给它」全部搬到 subagent 具名树：
 * - 成员名：`ctx.subagents.namesOf(agent).self`（根是 `lead`，后代是 `a/b` 路径）
 * - 成员表：根的 `listDescendants()`，外加树根本身
 * - 投递：`resolveName()` 把名字换成 SessionId，再 `sendMessage(sender, targetId, content, { signal })`
 *
 * 插件其余地方（名册、派发、任务板提醒、成员绑定）只调这里的函数；
 * dsh 再改 API 时只改这一份。
 *
 * @module dsh-agent-team-roles/team-api
 */

import { pluginLog } from './log.js'

/** 团队服务（任务板 + 开关）；这个部署没装团队运行时就是 null。 */
export function teamOf(ctx) {
  return ctx === null || ctx === undefined || typeof ctx.get !== 'function' ? null : (ctx.get('agentTeams') ?? null)
}

/**
 * 从一个 cordis ctx 取服务：**先走属性代理**（`ctx.subagents`），再退回 `ctx.get`。
 *
 * 官方消费方就是这么取的（`packages/subagent/tool-subagent-control/src/list-agents.ts`
 * 的 `ctx.subagents.listDescendants`、`packages/team/agent-team/src/task-board.ts` 同理）：
 * 属性访问沿作用域链解析，`ctx.get` 是严格全局查找，作用域里的服务用它查不到。
 */
function serviceOn(ctx, name) {
  if (ctx === null || ctx === undefined) return null
  try {
    const viaProxy = ctx[name]
    if (viaProxy !== undefined && viaProxy !== null) return viaProxy
  } catch {
// 代理在某些拓扑上会抛，退回 get。
  }
  try {
    return ctx.get?.(name) ?? null
  } catch {
    return null
  }
}

/** 取团队服务：插件根 ctx 优先，其次调用方 agent 自己的 ctx。 */
export function teamFor(ctx, agent) {
  return serviceOn(ctx, 'agentTeams') ?? serviceOn(agent?.ctx, 'agentTeams')
}

/** 取子代理运行时：插件根 ctx 优先，其次调用方 agent 自己的 ctx。 */
export function subagentsFor(ctx, agent) {
  return serviceOn(ctx, 'subagents') ?? serviceOn(agent?.ctx, 'subagents')
}

/** 活着的 agent 注册表。 */
export function agentsOf(ctx) {
  return ctx === null || ctx === undefined || typeof ctx.get !== 'function' ? null : (ctx.get('agents') ?? null)
}

/** 团队接口是否可用：`agentTeams` 在就行。
 * `subagents` 不算门槛——它挂在 agent 作用域，装配期拿不到是正常的（拿它当门槛会让
 * 名册、派发整块不装：真机踩过），操作时用 {@link subagentsFor} 现取。 */
export function teamReady(ctx) {
  const team = teamOf(ctx)
  return team !== null && typeof team.isEnabled === 'function'
}

/** 一个 agent 的会话 id。真实 Agent 上是 `id`；夹具/旧对象可能只有 `session.id`，
 * 统一在这里收口，别处不要各自猜字段。 */
function idOf(agent) {
  if (agent === null || agent === undefined) return ''
  const value = agent.id ?? agent.session?.id ?? agent.sessionId
  return value === undefined || value === null ? '' : String(value)
}

/** `rootOf` 只对子代理树内的 agent 有意义；不在树里会抛，这里统一吃掉。 */
function rootOf(subagents, agent) {
  try {
    return subagents.rootOf(agent) ?? null
  } catch {
    return null
  }
}

/** 成员名；拿不到返回 undefined（普通会话、过期身份都走这条）。 */
function namesOf(subagents, agent) {
  try {
    const names = subagents.namesOf(agent)
    const self = names === null || typeof names !== 'object' ? undefined : names.self
    return typeof self === 'string' && self.length > 0 ? self : undefined
  } catch {
    return undefined
  }
}

/** 成员的运行状态：名册与任务板提醒只认 `running` / `inactive` 两档（与 0.2.1 的成员视图一致）。 */
function statusOf(agent) {
  return agent !== null && typeof agent === 'object' && agent.status === 'running' ? 'running' : 'inactive'
}

/**
 * 一个 agent 在团队里的身份。
 *
 * 0.2.2 没有 `tryMembership`：树根且开了团队 = lead，树内其它成员 = teammate，
 * 不在树里 / 团队没开 = undefined（就是「别管它」）。
 *
 * @param {object} ctx 插件上下文（要 `ctx.get`）
 * @param {object} agent 一个活着的 agent
 * @returns {'lead' | 'teammate' | undefined}
 */
export function roleOf(ctx, agent) {
  const subagents = subagentsFor(ctx, agent)
  if (subagents === null || agent === null || agent === undefined) return undefined
  const root = rootOf(subagents, agent)
  if (root === null) return undefined
  const team = teamFor(ctx, agent)
// 团队模式管得到就问一句；管不到（服务不在可见作用域）就不拿它否决名册——
// 树根本身就是 Lead，这是 subagent 树的语义，不需要额外许可。
  if (team !== null && typeof team.isEnabled === 'function') {
    let enabled = false
    try {
      enabled = team.isEnabled(root) === true
    } catch {
      enabled = false
    }
    if (!enabled) return undefined
  }
  return idOf(root) === idOf(agent) ? 'lead' : 'teammate'
}
/**
 * 成员名。Lead 自己按运行时约定叫 `lead`。
 * @param {object} ctx @param {object} agent @returns {string | undefined}
 */
export function nameOf(ctx, agent) {
  const subagents = subagentsFor(ctx, agent)
  if (subagents === null || agent === null || agent === undefined) return undefined
  return namesOf(subagents, agent)
}

/**
 * 一个 Lead 现在的成员表（同步）。
 *
 * prompt 注入的 `text` 只能是同步函数，而 `listDescendants` 是异步，所以这里用
 * `agents.list()` + `namesOf()` 现场拼：**只覆盖进程里活着的成员**。冷成员（会话还在、
 * agent 已释放）不在表里——名册少一行不影响派发，投递那条路自己会唤醒冷会话。
 *
 * @param {object} ctx @param {object} agent 组长或组内成员，都行
 * @returns {object[]} `[{ id, name, role, status, model? }]`
 */
/** 成员表缓存：`agent → rows`。只由 refreshMembers / listMembers 异步写，同步消费者读这里。 */
const membersCache = new WeakMap()

/**
 * prompt 里的名册（同步）。
 *
 * `systemPrompt.context` 的 text 只能同步返回，而官方 `listDescendants` 是异步的，所以这里
 * **只读**最近一次刷新结果；刷新由 roster.js 在 `agent/created`、`agent/disposed`、会话里出现
 * `subagent/catalog` 事件时异步做（启动时不读）。
 *
 * @param {object} ctx @param {object} agent 根 agent
 * @returns {object[]} `[{ id, name, role, status }]`
 */
export function membersOf(ctx, agent) {
  if (agent === null || agent === undefined) return []
  const rows = membersCache.get(agent)
  return Array.isArray(rows) ? rows : []
}

/**
 * 官方成员表：`subagents.listDescendants(root)` —— **成员的唯一来源**
 * （`list_agents` 工具、team 任务板用的是同一 API）。异步；顺手写缓存给同步名册读。
 *
 * @param {object} ctx 插件上下文 @param {object} agent 根或成员
 * @returns {Promise<object[]>} `[{ id, name, role, status }]`
 */
export async function listMembers(ctx, agent) {
  const subagents = subagentsFor(ctx, agent)
  if (subagents === null || agent === null || agent === undefined) return []
  const rootId = rootIdOfAgent(agent)
  const entries = await subagents.listDescendants(rootId)
  const rows = [{ id: rootId, name: 'lead', role: 'lead', status: statusOf(agent) }]
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry === null || typeof entry !== 'object') continue
    // 不可读分支只有原因，没有成员信息，跳过。
    if (entry.kind === 'diagnostic') continue
    const id = entry.id === undefined || entry.id === null ? '' : String(entry.id)
    if (id === '' || id === rootId) continue
    const name = entry.path ?? entry.name ?? entry.label ?? shortId(id)
    const running = entry.activity !== undefined ? entry.activity === 'running' : entry.status === 'running'
    const model = typeof entry.model === 'string' && entry.model.length > 0 ? { model: entry.model } : {}
    rows.push({
      id,
      name: typeof name === 'string' && name.length > 0 ? name : shortId(id),
      role: 'teammate',
      status: running ? 'running' : 'inactive',
      ...model,
    })
  }
  membersCache.set(agent, rows)
  return rows
}

/** 异步刷新一个 agent 的成员表缓存；失败只记日志，不抛给调用方。 */
export async function refreshMembers(ctx, agent) {
  try {
    await listMembers(ctx, agent)
    return true
  } catch (error) {
    pluginLog.warn(`成员表刷新失败：${String((error && error.message) || error)}`)
    return false
  }
}
/** 一个 agent 所在树的根 id：有 `header.parentSession` 就往上找，找不到就是它自己。 */
function rootIdOfAgent(agent) {
  const seen = new Set()
  let current = agent
  for (let step = 0; step < 16; step += 1) {
    const parent = parentOf(current)
    if (parent === '') return idOf(current)
    if (seen.has(parent)) return parent
    seen.add(parent)
    const registry = agentsOf(current?.ctx)
    const next = typeof registry?.get === 'function' ? registry.get(parent) : undefined
    if (next === undefined || next === null) return parent
    current = next
  }
  return idOf(current)
}

/** `header.parentSession`，没有就是空串。 */
function parentOf(agent) {
  const header = agent?.session?.header
  const parent = header !== null && typeof header === 'object' ? header.parentSession : undefined
  return typeof parent === 'string' ? parent : ''
}

/** 会话 id 的短名，名字实在取不到时用。 */
function shortId(id) {
  return String(id).slice(0, 12)
}

/** 成员显示名：先看运行时给的名字，再退到 descriptor 标签，最后用短 id。 */
function nameOfAgent(agent) {
  const scoped = subagentsFor(undefined, agent)
  const runtime = scoped === null ? undefined : namesOf(scoped, agent)
  if (runtime !== undefined) return runtime
  const label = descriptorLabel(agent)
  if (label !== undefined) return label
  return undefined
}

/** 读子代理创建时的 descriptor 标签（会话自己的事件里那条 `subagent/descriptor`）。 */
function descriptorLabel(agent) {
  const session = agent?.session
  if (session === null || typeof session !== 'object' || typeof session.ownEvents !== 'function') return undefined
  let events
  try {
    events = session.ownEvents()
  } catch {
    return undefined
  }
  if (Array.isArray(events) !== true) return undefined
  for (const event of events) {
    if (event === null || typeof event !== 'object' || event.type !== 'subagent/descriptor') continue
    const label = event.data === undefined ? undefined : event.data.label
    if (typeof label === 'string' && label.trim().length > 0) return label.trim()
  }
  return undefined
}

/**
 * 某个还在创建窗口里的子代理叫什么：创建那一刻它还没进名册，只能问持久目录。
 *
 * @param {object} ctx @param {object} lead 组长 @param {string} childId 子代理的会话 id
 * @returns {Promise<string | undefined>} 名字；读不到返回 undefined
 */
export async function pendingNameOf(ctx, lead, childId) {
  const subagents = subagentsFor(ctx, lead)
  if (subagents === null || lead === null || lead === undefined) return undefined
  const root = rootOf(subagents, lead)
  if (root === null) return undefined
  const rows = await subagents.listDescendants(root.id)
  if (!Array.isArray(rows)) return undefined
  const row = rows.find((entry) => entry !== null && typeof entry === 'object' && String(entry.id) === String(childId))
  if (row === undefined) return undefined
  for (const value of [row.path, row.name, row.label]) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return undefined
}

/**
 * 把一段内容交给树里的某个成员。名字按运行时规则解析（`lead`、`a/b` 路径或完整 SessionId）。
 *
 * 抛出的错误原样交给调用方：这是「派活」的失败，不能吞。
 *
 * @param {object} ctx @param {object} caller 发起方 agent @param {{ target: string, content: object[], signal: AbortSignal }} request
 * @returns {Promise<{ messageId: string }>}
 */
export async function sendTo(ctx, caller, request) {
  const subagents = subagentsFor(ctx, caller)
  if (subagents === null) throw new Error('这个部署没有 subagent 运行时，没法把消息交给成员')
  const { target, content, signal } = request ?? {}
  const sessionId = await subagents.resolveName(caller, String(target), signal)
  const messageId = await subagents.sendMessage(caller, sessionId, content, { signal })
  return { id: messageId }
}

/**
 * 任务板：任意成员都能读，读的是树根那份账本。
 *
 * 抛出的错误交给调用方：任务板读不到要留痕，静默当成空板会让「板上有活没人接」永远不提醒。
 *
 * @param {object} ctx @param {object} agent @returns {object[]} 任务视图数组
 */
export function listTasksOf(ctx, agent) {
  const team = teamFor(ctx, agent)
  if (team === null || typeof team.listTasks !== 'function') return []
  const rows = team.listTasks(agent)
  return Array.isArray(rows) ? rows : []
}

/**
 * 开关一个会话的团队模式。0.2.2 的团队按会话开（写一条 `team/mode` 事件），不是选装组合包。
 *
 * @param {object} ctx @param {object} agent 必须是树根（Lead） @param {boolean} enabled
 * @returns {Promise<{ enabled: boolean }>}
 */
export async function setTeamEnabled(ctx, agent, enabled) {
  const team = teamFor(ctx, agent)
  if (team === null || typeof team.setEnabled !== 'function') {
    throw new Error('这个部署没有 team 运行时，开不了智能体团队（需要 dsh 0.2.2 及以上）')
  }
  await team.setEnabled(agent, enabled)
  return { enabled }
}

/**
 * 一个会话当前的团队模式。
 * @param {object} ctx @param {object} agent @returns {boolean | null} 拿不到 agent 或服务时 null（界面据此说「不知道」）
 */
export function isTeamEnabled(ctx, agent) {
  const team = teamFor(ctx, agent)
  if (team === null || typeof team.isEnabled !== 'function') return false
  if (agent === null || agent === undefined) return null
  try {
    return team.isEnabled(agent) === true
  } catch {
    return null
  }
}