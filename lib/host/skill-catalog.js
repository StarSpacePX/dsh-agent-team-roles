/**
 * 技能清单：问 skills 服务，不自己扫目录。
 *
 * 谁注册了技能只有注册表知道——随包 bundled、其它插件（skills-manager 也在注册）、
 * 以后新增的来源，自己扫固定几个根永远会漏（实测漏了随包的 office 系列：
 * 面板上勾不到、也隐藏不了，成员却一直看得到）。
 *
 * 这里只做一件事：把 `skills.list()` 归一成面板、校验、覆盖三处共用的形状。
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
