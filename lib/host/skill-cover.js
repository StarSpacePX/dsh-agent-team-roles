/**
 * 成员技能覆盖：把角色黑名单里的技能，在成员自己的 agent 作用域覆盖成不可见。
 *
 * 为什么是这个做法：dsh 技能注册表按 host+per-scope 并集合并，scope 层没有「过滤继承技能」的 API。
 * 唯一能减的路径和 skills-manager 一样——注册一个同名候选，rank 比原生来源低（数字小者胜），
 * 把 invocation.modelInvocable 覆盖成 false。工具链路上的等价物是 ToolRestriction，技能没有。
 *
 * 只减不增：只对名单内、且清单里确实有的技能输出候选；其余技能一律不输出，交给原生 provider。
 * 永远不输出 modelInvocable: true，所以不会把别人停用的技能放出来。
 *
 * 清单来源是 `skills.list()`（注册我们自己的 provider 之前读一次，避免递归），
 * 不是自己扫目录——随包技能、别的插件注册的技能都只有注册表知道。
 *
 * @module dsh-agent-team-roles/host/skill-cover
 */
import { SKILL_COVER_PROVIDER, SKILL_COVER_RANK, SKILL_COVER_SOURCE, normalizeSkills } from '../skills.js'
import { pluginLog } from '../log.js'
import { readSkillCatalogMerged } from './skill-catalog.js'

/** 一条覆盖候选。必填字段照 dsh 的 SkillSummary + SkillCandidate：
 * 少了 source / provider 注册表会拒收整批，成员启动直接失败。 */
function candidateOf(name, skill) {
  return {
    name,
    description: skill.description,
    ...(skill.path === null ? {} : { path: skill.path }),
    source: SKILL_COVER_SOURCE,
    provider: SKILL_COVER_PROVIDER,
    invocation: { modelInvocable: false, userInvocable: false },
    rank: SKILL_COVER_RANK,
    locator: { name },
    ...(skill.resourceBase === null ? {} : { resourceBase: skill.resourceBase }),
  }
}

/** 从清单里挑出名单内存在的技能，构造覆盖候选；名字找不到的只上报。 */
function candidatesOf(deny, table) {
  const known = []
  const missing = []
  const out = []
  for (const name of deny) {
    const skill = table.get(name)
    if (skill === undefined) {
      missing.push(name)
      continue
    }
    known.push(name)
    out.push(candidateOf(name, skill))
  }
  return { out, known, missing }
}

/** 一个 agent 的覆盖注册：同一个 provider 名，落在该 agent 自己的 scope 层。
 * 清单与面板勾选用同一份（`readSkillCatalogMerged`），否则注册表读不到的技能
 * 勾了也隐藏不了：面板显示 33 个，覆盖只命中 5 个，成员照样看得到全部。
 * 清单在注册之前读：注册之后 `list()` 会包含我们自己的候选，递归。 */
async function registerOne(h, agent, role) {
  const agentCtx = agent.ctx
  if (agentCtx === undefined || agentCtx === null) return null
  const skills = typeof agentCtx.get === 'function' ? agentCtx.get('skills') : agentCtx.skills
  if (skills === undefined || skills === null || typeof skills.registerProvider !== 'function') {
    pluginLog.warn(`技能覆盖跳过：agent ${String(agent.id)} 的上下文没有 skills.registerProvider`)
    return null
  }

  const deny = normalizeSkills(role.skills).deny
  if (deny.length === 0) return null

  const catalog = await readSkillCatalogMerged(h)
  if (catalog.error !== null) pluginLog.warn(`技能覆盖：agent=${String(agent.id)} 读技能清单失败：${catalog.error}`)
  const table = new Map()
  for (const skill of catalog.skills) {
    if (!table.has(skill.name)) table.set(skill.name, skill)
  }
  const built = candidatesOf(deny, table)

  const dispose = skills.registerProvider(() => ({
    name: SKILL_COVER_PROVIDER,
    list: async () => built.out,
// 被覆盖的技能不该被加载：返回 undefined 是契约允许的「已不可加载」。
    get: async () => undefined,
  }))

  pluginLog.info(
    `技能覆盖已注册：agent=${String(agent.id)} 角色=${String(role.id)} 禁用 ${deny.length} 个（${deny.join('、')}）` +
      `；清单里命中 ${built.known.length} 个` +
      `${built.missing.length > 0 ? `，清单里没有 ${built.missing.length} 个（${built.missing.join('、')}）` : ''}`,
  )
  if (built.known.length > 0) {
    pluginLog.info(
      `技能覆盖：agent=${String(agent.id)} 角色=${String(role.id)} 隐藏 ${built.known.length} 个（${built.known.join('、')}）` +
        `${built.missing.length > 0 ? `；名单里 ${built.missing.length} 个不在技能清单里（${built.missing.join('、')}）` : ''}`,
    )
  }
  return dispose
}

/** 角色对成员生效的技能禁用名单；agent 的 preset id 就是角色 id。 */
function roleOfAgent(h, agent) {
  const presetId = agent?.session?.header?.agentPreset
  if (typeof presetId !== 'string' || presetId === '') return undefined
  return h.store.roles.find((role) => String(role.id) === presetId)
}

/** @param {object} h 共享宿主状态 */
export function installSkillCover(h) {
  h.ctx.inject(['skills'], (scoped) => {
    // 面板与 set-skills 校验用同一份清单：都问注册表，不自己扫目录。
    h.skills = scoped.skills ?? null
    /** @type {Map<string, () => void>} */
    const installed = new Map()

    const install = (agent) => {
      if (agent === undefined || agent === null) return
      const key = String(agent.id)
      if (installed.has(key)) return
      const role = roleOfAgent(h, agent)
      if (role === undefined) return
      registerOne(h, agent, role)
        .then((dispose) => {
          if (dispose !== null) installed.set(key, dispose)
        })
        .catch((error) => {
// 不兜底：装配失败要留痕，不让它静默变成一个没有覆盖的成员。
          pluginLog.error(`技能覆盖失败：agent=${key} 角色=${String(role.id)}：${String((error && error.message) || error)}`)
        })
    }

    const uninstall = (agent) => {
      if (agent === undefined || agent === null) return
      const key = String(agent.id)
      const dispose = installed.get(key)
      if (dispose === undefined) return
      installed.delete(key)
      dispose()
    }

    const stopCreated = scoped.on('agent/created', (payload) => install(payload?.agent))
    const stopDisposed = scoped.on('agent/disposed', (payload) => uninstall(payload?.agent))

// 插件装载前就已经存在的 agent：补装一次。
    const agents = typeof scoped.get === 'function' ? scoped.get('agents') : undefined
    if (agents !== undefined && agents !== null && typeof agents.list === 'function') {
      for (const agent of agents.list()) install(agent)
    }

    return () => {
      if (typeof stopCreated === 'function') stopCreated()
      if (typeof stopDisposed === 'function') stopDisposed()
      for (const dispose of installed.values()) dispose()
      installed.clear()
      h.skills = null
    }
  })
}
