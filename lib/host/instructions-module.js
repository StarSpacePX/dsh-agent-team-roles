/**
 * 插件页的 AGENTS.md 模块开关。
 *
 * bundle patch 里声明一条 instructions-switch 行（插件页可见、可启停）；主插件读它的启停：
 * 开 → 角色预设的 agent-instructions 行指向我们拷贝的加载器，关 → 保持官方行。
 * 开关行本身不加载任何指令，只当标志。
 */
export const INSTRUCTIONS_SWITCH_MODULE = 'dsh-agent-team-roles/instructions-switch'
export const INSTRUCTIONS_MODULE = 'dsh-agent-team-roles/agent-instructions'

/** 读开关行的启停：开关行不在或已禁用都算关。
 * @param {object | undefined} loader @returns {string | null} 角色预设该用的模块名 */
export function instructionsModuleFor(loader) {
  const entries = typeof loader?.entries === 'function' ? [...loader.entries()] : []
  const entry = entries.find((item) => item?.options?.name === INSTRUCTIONS_SWITCH_MODULE)
  if (entry === undefined) return null
  if (entry.disabled === true) return null
  return INSTRUCTIONS_MODULE
}
