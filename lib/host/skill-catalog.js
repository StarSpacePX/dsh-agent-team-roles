import { dshSkillRoot, scanSkills } from '../skillScan.js'

/**
 * 技能清单：问 skills 服务，不自己扫目录。
 *
 * 谁注册了技能只有注册表知道——随包 bundled、其它插件（skills-manager 也在注册）、
 * 以后新增的来源，自己扫固定几个根永远会漏（实测漏了随包的 office 系列：
 * 面板上勾不到、也隐藏不了，成员却一直看得到）。
 *
 * 这里只做一件事：把 `skills.list()` 归一成面板、校验、覆盖三处共用的形状。
 *
 * 注册表本身会漏：实测 `<dshHome>/skills` 下 32 个技能，root 的 `list()` 只回 28 个
 * （dsh-open-ego-gui、dsh-path-scan、dsh-session-repair、token-count 四个缺席）。
 * 所以清单 = 注册表 + 按 skills-manager 的 dsh 根口径再扫一遍，缺的名字用扫描补上。
 *
 * @module dsh-agent-team-roles/host/skill-catalog
 */

/** 一条技能：名字、简介、来源、以及构造覆盖候选要的路径信息。
 * @typedef {object} CatalogSkill
 * @property {string} name
 * @property {string} description
 * @property {string | null} path 指令文件绝对路径（虚拟技能可能没有）
 * @property {string} source 发现来源（`skills.list()` 给的 SkillSource）
 * @property {string} provider 提供者名
 * @property {object | null} resourceBase 相对资源基准
 */

/** 扫一遍 dsh 自己的技能根，把注册表漏掉的技能补出来。
 * 口径照 skills-manager：根是真目录、目录型要 `<name>/SKILL.md`、单文件是 `.md`。
 * @param {object} [options] @returns {Promise<CatalogSkill[]>} */
async function scanDshRootSkills(options = {}) {
  const scan = await scanSkills({ ...options, roots: [dshSkillRoot(options)] })
  return scan.skills.map((skill) => ({
    name: skill.name,
    description: skill.description,
    path: skill.file,
    source: 'user-dsh',
    provider: 'skill-filesystem',
    resourceBase: { kind: 'directory', path: skill.dir },
  }))
}

/** 读一次技能清单。
 * @param {object | null | undefined} skills `ctx.skills` 服务
 * @param {object} [options] 传给 `skills.list()` 的查询选项（如 `{ cwd }`）
 * @returns {Promise<{ skills: CatalogSkill[], error: string | null }>} */
export async function readSkillCatalog(skills, options = {}) {
  if (skills === null || skills === undefined || typeof skills.list !== 'function') {
    return { skills: [], error: 'read-skills-failed: 拿不到 skills 服务' }
  }
  try {
    const listed = await skills.list(options)
    const rows = Array.isArray(listed) ? listed : []
    const out = []
    const seen = new Set()
    for (const item of rows) {
      if (item === null || typeof item !== 'object') continue
      const name = String(item.name ?? '')
      if (name.length === 0 || seen.has(name)) continue
      seen.add(name)
      out.push({
        name,
        description: typeof item.description === 'string' ? item.description : '',
        path: typeof item.path === 'string' ? item.path : null,
        source: typeof item.source === 'string' ? item.source : 'unknown',
        provider: typeof item.provider === 'string' ? item.provider : 'unknown',
        resourceBase: item.resourceBase !== null && typeof item.resourceBase === 'object' ? item.resourceBase : null,
      })
    }
    return { skills: out, error: null }
  } catch (error) {
    return { skills: [], error: `read-skills-failed: ${String((error && error.message) || error)}` }
  }
}

/** 面板与勾选校验要的完整清单：root 作用域 + 每个成员作用域的并集。
 *
 * 只在成员作用域注册的技能（preset 组合行、别的插件的 agent provider）在 root 的
 * `list()` 里根本看不到，只读 root 会让这些技能在面板上勾不到、也隐藏不了。
 * 同名以 root 那份为准：成员作用域可能已经被我们自己的覆盖 provider 改过状态。
 *
 * @param {object} h 共享宿主状态
 * @returns {Promise<{ skills: CatalogSkill[], error: string | null }>} */
export async function readSkillCatalogMerged(h) {
  const rootService = h.skills ?? (typeof h.ctx?.get === 'function' ? h.ctx.get('skills') : null)
  const root = await readSkillCatalog(rootService)
  const skills = [...root.skills]
  const seen = new Set(skills.map((skill) => skill.name))
  const errors = root.error === null ? [] : [root.error]

  const agents = typeof h.ctx?.get === 'function' ? h.ctx.get('agents') : null
  if (agents !== null && agents !== undefined && typeof agents.list === 'function') {
    for (const agent of agents.list()) {
      const service = typeof agent?.ctx?.get === 'function' ? agent.ctx.get('skills') : undefined
      if (service === undefined || service === null || typeof service.list !== 'function') continue
      const scoped = await readSkillCatalog(service)
      if (scoped.error !== null) {
        errors.push(`agent ${String(agent.id ?? '?')}: ${scoped.error}`)
        continue
      }
      for (const skill of scoped.skills) {
        if (seen.has(skill.name)) continue
        seen.add(skill.name)
        skills.push(skill)
      }
    }
  }
// 注册表漏掉的技能：用 dsh 根的目录扫描补上，名字已存在的不覆盖（注册表那份带来源信息）。
  const scanned = await scanDshRootSkills({ home: h.options?.home })
  for (const skill of scanned) {
    if (seen.has(skill.name)) continue
    seen.add(skill.name)
    skills.push(skill)
  }

  skills.sort((left, right) => left.name.localeCompare(right.name))
  return { skills, error: errors.length === 0 ? null : errors.join('; ') }
}
