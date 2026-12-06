/**
 * 成员创建时的角色注入：在官方 `subagents.startActivation` 上包一层。
 *
 * 为什么必须在这一层：成员名（`spec.name`）只有这里现成带着。
 * 再早（创建窗口）名字还没登记，再晚（`agent/created` 之后）会话已启动、
 * 预设选择被 `agent-preset/locked` 拒绝。所以按名字查角色、补 `agentPreset`
 * 只能发生在这一刻。
 *
 * 不新增工具、不改 profile 白名单：`allowedAgentPresets` 只是工具层的校验，
 * 直接调 manager 不受它限制。
 *
 * @module dsh-agent-team-roles/host/spawn-preset
 */
import { roleForMemberName } from '../roles.js'
import { pluginLog } from '../log.js'

/** 成员名 → 角色：先按原名匹配，再按去掉 `-数字` 后缀的名字匹配，
 * 这样一个角色可以用 `devtest`、`devtest-2` 建多个成员。
 * @param {object[]} roles @param {string} name @param {string} prefix @returns {object | undefined} */
export function roleForSpawnName(roles, name, prefix) {
  const wanted = String(name ?? '').trim()
  if (wanted.length === 0) return undefined
  const direct = roleForMemberName(roles, wanted, prefix)
  if (direct !== undefined) return direct
  const stripped = wanted.replace(/-\d+$/, '')
  if (stripped === wanted || stripped.length === 0) return undefined
  return roleForMemberName(roles, stripped, prefix)
}

/** 给一次创建请求补上角色预设；没有匹配到角色时原样返回。
 * @param {object} h @param {unknown} spec @returns {unknown} */
function withRolePreset(h, spec) {
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return spec
  // 调用方自己指定了预设就不抢：那是明确意图。
  if (spec.agentPreset !== undefined) return spec
  const name = typeof spec.name === 'string' ? spec.name : ''
  if (name.length === 0) return spec
  const role = roleForSpawnName(h.store.roles, name, h.options?.prefix ?? 'team-')
  if (role === undefined || role.invalid === true) return spec
  pluginLog.info(`成员创建：${name} → 角色「${role.name}」（${role.id}），已补 agentPreset`)
  return { ...spec, agentPreset: role.id }
}

/** 已经包过的 subagents 实例。模块级而不是每次安装新建：成员作用域会把插件再 apply 一次，
 * 每次新建就挡不住同一个服务被多层包装（创建一次成员多一层，日志叠加）。
 * @type {WeakSet<object>} */
const wrapped = new WeakSet()

/** 把包装装到 subagents 服务上；同一个实例只包一次。
 * @param {object} h @param {object} subagents @param {WeakSet<object>} wrapped */
function attachOnce(h, subagents, wrapped) {
  if (subagents === null || subagents === undefined) return
  if (typeof subagents.startActivation !== 'function') return
  if (wrapped.has(subagents)) return
  wrapped.add(subagents)
  const original = subagents.startActivation
  subagents.startActivation = async function startActivationWithRole(spec, ...rest) {
    // 不兜底：查角色或改参数出错就抛，让这次创建明确失败并留下调用栈。
    const patched = withRolePreset(h, spec)
    const activation = await original.call(this, patched, ...rest)
    // 结果必须留痕：childId 是后面核对「预设到底应用没有」的唯一钥匙。
    pluginLog.info(
      `成员创建完成：name=${String(activation?.name ?? '无')} childId=${String(activation?.childId ?? '无')} agentPreset=${String(patched.agentPreset ?? '无')}`,
    )
    return activation
  }
  pluginLog.info('成员创建入口已接管：subagents.startActivation')
}

/** 安装：subagents 服务挂在 agent 作用域，所以既扫存量 agent 的 ctx，也跟随 agent/created。
 * @param {object} h 共享宿主状态 */
export function installSpawnPreset(h) {
  const agents = typeof h.ctx.get === 'function' ? h.ctx.get('agents') : null

  const fromAgent = (agent) => {
    if (agent === null || agent === undefined) return
    // 同样只用 ctx.get：agent.ctx.subagents 的属性代理取法在真机上会抛。
    attachOnce(h, agent.ctx?.get?.('subagents'), wrapped)
  }

// 根 ctx 上有的部署（不是本机这套）包一次；本机 subagents 挂在 agent 作用域，这里本来就没有。
// 用 ctx.get 而不是 ctx.subagents：属性代理在某些拓扑上会抛，抛进 apply 会把后面的装配全打断。
  attachOnce(h, typeof h.ctx.get === 'function' ? h.ctx.get('subagents') : null, wrapped)

  h.ctx.effect(
    () => {
      if (agents !== null && agents !== undefined && typeof agents.list === 'function') {
        for (const agent of agents.list()) fromAgent(agent)
      }
      const off = h.ctx.on('agent/created', ({ agent } = {}) => fromAgent(agent))
// dsh 应用预设时会往子会话写这条事件：记下来就能证明「参数收到了」和「预设真挂上了」是两件事。
      const offPreset = h.ctx.on('session/event', (session, event) => {
        if (String(event?.type ?? '') !== 'agent-preset/selected') return
        pluginLog.info(
          `预设已落地：session=${String(session?.id ?? '')} preset=${String(event?.data?.agentPreset ?? '无')}`,
        )
      })
      return () => {
        if (typeof off === 'function') off()
        if (typeof offPreset === 'function') offPreset()
      }
    },
    'agent-team-roles: spawn preset',
  )
}
