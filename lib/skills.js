/**
 * 角色的技能禁用名单（黑名单）。
 *
 * 为什么是黑名单：dsh 的技能注册表是 host+per-scope **并集**合并，scope 层只能往候选里加。
 * 工具那边有 ToolRestriction（scope 层过滤继承量，只做减法），技能没有对应 API。
 * 所以口径和 skills-manager 一致：默认全量可见，只把名单里的技能覆盖成不可见——
 * 在成员 agent 作用域注册一个同名候选 provider，把 invocation.modelInvocable 覆盖为 false。
 *
 * 白名单（旧的 mode:pick）在 dsh 模型里做不到：它要求减掉全量里剩下的所有技能，技能注册表没有这条路。
 *
 * @module dsh-agent-team-roles/skills
 */
import { NAMES } from './names.js'
import { parseSkillHeader, scanSkills, skillRoots } from './skillScan.js'

/** 发现本地技能的那一行。 */
export const SKILL_ROW_ID = 'skill-filesystem'
/** 把技能暴露给模型的那一行；没有它，发现等于不可见。 */
export const SKILL_TOOL_ROW_ID = 'tool-skill'
/** 两行挂载的包名。 */
export const SKILL_PLUGIN_NAME = '@deepseek-ai/dsh-skill-filesystem'
export const SKILL_TOOL_PLUGIN_NAME = '@deepseek-ai/dsh-tool-skill'
/** 技能目录必须带的文件。 */
export const SKILL_FILE = NAMES.skillFile

/** 覆盖候选的 rank：低于所有原生来源（项目 100、用户 400、随包 600），
 * 同名时按「rank 小者胜」压住原生那份，把它的 modelInvocable 改成 false。 */
export const SKILL_COVER_RANK = 50

/** 覆盖候选的发现来源：它是运行时叠加出来的可见性层，不是磁盘上的技能目录。 */
export const SKILL_COVER_SOURCE = 'runtime'

/** 覆盖候选的 provider 名：SkillSummary 必填，注册表拿它把 get() 路由回来。 */
export const SKILL_COVER_PROVIDER = 'dsh-agent-team-roles-cover'

/** @returns {{ deny: string[] }} */
export function defaultSkills() {
  return { deny: [] }
}

/** 校验来自磁盘或界面的技能块：载入与写入都跑，未知键直接丢掉，否则会一直回写。
 * @param {unknown} input @returns {{ deny: string[] }} */
export function normalizeSkills(input) {
  const out = defaultSkills()
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return out
  const raw = /** @type {Record<string, unknown>} */ (input)

  if (Array.isArray(raw.deny)) {
    for (const value of raw.deny) {
      const name = String(value ?? '').trim()
      if (name.length === 0 || name.length > 80) continue
      if (!out.deny.includes(name)) out.deny.push(name)
    }
  }

  return out
}

/** 旧版本的白名单（mode:pick + ids）。无法无损转成黑名单：白名单要的是"除了这些都不要"，
 * 黑名单要的是"除了这些都要"，两者差一个全量清单。读到就明确丢弃，交给调用方记日志。
 * @param {unknown} input @returns {string[] | null} 旧白名单的名字，或 null（不是旧格式） */
export function legacyPickIds(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const raw = /** @type {Record<string, unknown>} */ (input)
  if (raw.mode !== 'pick') return null
  if (!Array.isArray(raw.ids)) return []
  return raw.ids.map((value) => String(value ?? '').trim()).filter((name) => name.length > 0)
}

/** 名单里在磁盘上找不到的名字：只上报，不改写角色——磁盘上的技能随时会装卸。
 * @param {{ deny: string[] }} skills @param {{ skills?: { name: string }[] }} scan
 * @returns {{ known: string[], missing: string[] }} */
export function resolveDeniedSkills(skills, scan) {
  const exists = new Set()
  for (const skill of scan?.skills ?? []) exists.add(String(skill.name))
  const known = []
  const missing = []
  for (const name of normalizeSkills(skills).deny) {
    if (exists.has(name)) known.push(name)
    else missing.push(name)
  }
  return { known, missing }
}

export { parseSkillHeader, scanSkills, skillRoots }
