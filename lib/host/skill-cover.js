/**
 * 成员技能覆盖：把角色黑名单里的技能，在成员自己的 agent 作用域覆盖成不可见。
 *
 * 为什么是这个做法：dsh 技能注册表按 host+per-scope 并集合并，scope 层没有「过滤继承技能」的 API。
 * 唯一能减的路径和 skills-manager 一样——注册一个同名候选，rank 比原生来源低（数字小者胜），
 * 把 invocation.modelInvocable 覆盖成 false。工具链路上的等价物是 ToolRestriction，技能没有。
 *
 * 只减不增：只对名单内、且磁盘上确实存在的技能输出候选；其余技能一律不输出，交给原生 provider。
 * 永远不输出 modelInvocable: true，所以不会把别人停用的技能放出来。
 *
 * @module dsh-agent-team-roles/host/skill-cover
 */
import { readFile } from 'node:fs/promises'

import {
  SKILL_COVER_PROVIDER,
  SKILL_COVER_RANK,
  SKILL_COVER_SOURCE,
  normalizeSkills,
  scanSkills,
} from '../skills.js'
import { pluginLog } from '../log.js'

/** 一次扫描的结果：名字 → 构造候选要的东西。 */
async function scanSkillTable() {
  const scan = await scanSkills()
  const table = new Map()
  for (const skill of scan.skills) {
    if (!table.has(skill.name)) table.set(skill.name, skill)
  }
  return { table, error: scan.error }
}

/** 从扫描结果里挑出名单内存在的技能，构造覆盖候选。 */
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
    out.push({
      name,
      description: skill.description,
      path: skill.file,
// source 与 provider 是 SkillSummary 的必填字段：少了它们注册表会拒收整批候选，
// 成员启动直接失败（skill provider returned ... with a non-string source）。
      source: SKILL_COVER_SOURCE,
      provider: SKILL_COVER_PROVIDER,
      invocation: { modelInvocable: false, userInvocable: false },
      rank: SKILL_COVER_RANK,
      locator: { name, file: skill.file, dir: skill.dir },
      resourceBase: { kind: 'directory', path: skill.dir },
    })
  }
  return { out, known, missing }
}

/** 一个 agent 的覆盖注册：同一个 provider 名，落在该 agent 自己的 scope 层。 */
function registerOne(agent, role) {
  const agentCtx = agent.ctx
  if (agentCtx === undefined || agentCtx === null) return null
  const skills = typeof agentCtx.get === 'function' ? agentCtx.get('skills') : agentCtx.skills
  if (skills === undefined || skills === null || typeof skills.registerProvider !== 'function') {
    pluginLog.warn(`技能覆盖跳过：agent ${String(agent.id)} 的上下文没有 skills.registerProvider`)
    return null
  }

  const deny = normalizeSkills(role.skills).deny
  if (deny.length === 0) return null

  let table = null
  let announced = false

  const dispose = skills.registerProvider(() => {
    return {
      name: SKILL_COVER_PROVIDER,
      list: async () => {
// 第一次 list 现扫一次；之后同一作用域复用，技能增删由下一次 agent 创建重扫。
        if (table === null) {
          const scanned = await scanSkillTable()
          table = scanned.table
          if (scanned.error !== null) pluginLog.warn(`技能覆盖扫描有问题：${scanned.error}`)
        }
        const built = candidatesOf(deny, table)
        if (!announced) {
          announced = true
          pluginLog.info(
            `技能覆盖：agent=${String(agent.id)} 角色=${String(role.id)} 隐藏 ${built.known.length} 个` +
              `${built.known.length > 0 ? `（${built.known.join('、')}）` : ''}` +
              `${built.missing.length > 0 ? `；名单里 ${built.missing.length} 个在磁盘上找不到（${built.missing.join('、')}）` : ''}`,
          )
        }
        return built.out
      },
// 被覆盖的技能不该被加载：返回 undefined 是契约允许的「已不可加载」。
      get: async () => undefined,
    }
  })

  pluginLog.info(`技能覆盖已注册：agent=${String(agent.id)} 角色=${String(role.id)} 禁用 ${deny.length} 个（${deny.join('、')}）`)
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
    /** @type {Map<string, () => void>} */
    const installed = new Map()

    const install = (agent) => {
      if (agent === undefined || agent === null) return
      const key = String(agent.id)
      if (installed.has(key)) return
      const role = roleOfAgent(h, agent)
      if (role === undefined) return
      const dispose = registerOne(agent, role)
      if (dispose !== null) installed.set(key, dispose)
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
    }
  })
}
