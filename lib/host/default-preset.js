/**
 * 当前 profile 的默认预设。
 *
 * 角色引用的预设被删掉时要回落到“现在默认的那个”，而不是写死某个模式名。
 * 名字从 profile 的 patch 文件读：`agent-preset-registry` 那一行的
 * `selectedDefault` 优先，没有就用同行的 `default`。
 *
 * 路径由 launcher 提供（`profileContext.patchPath`），web 与桌面版各自指向
 * 自己的文件，插件不拼路径，也不判断平台。
 *
 * @module dsh-agent-team-roles/host/default-preset
 */
import { readFileSync } from 'node:fs'

/** registry 那一行的 id，与 dsh 的部署声明一致。 */
const REGISTRY_ROW_ID = 'agent-preset-registry'

/** 从一行 YAML 里取 `key: value` 的值；值可能带引号。 */
function valueOf(line, key) {
  const match = new RegExp(`^\\s+${key}:\\s*['"]?([^'"\\s#]+)`).exec(line)
  return match === null ? null : match[1]
}

/**
 * 读 profile patch 里的默认预设 id。
 * 文件读不到、没有这一行、两个键都没有，都返回 null，由调用方决定下一步。
 * @param {string | undefined | null} patchPath profile 的 patch 文件路径
 * @returns {string | null}
 */
export function defaultPresetOf(patchPath) {
  if (typeof patchPath !== 'string' || patchPath === '') return null
  let text
  try {
    text = readFileSync(patchPath, 'utf8')
  } catch {
    return null
  }
  let inRow = false
  let selected = null
  let fallback = null
  for (const line of text.split('\n')) {
    // 顶格的 `- ` 开始新的一行 entry，只有目标那一行里面的键才算数
    if (/^- /.test(line)) {
      inRow = new RegExp(`^- id:\\s*['"]?${REGISTRY_ROW_ID}['"]?\\s*$`).test(line)
      continue
    }
    if (!inRow) continue
    const selectedValue = valueOf(line, 'selectedDefault')
    if (selectedValue !== null) {
      selected = selectedValue
      continue
    }
    const fallbackValue = valueOf(line, 'default')
    if (fallbackValue !== null) fallback = fallbackValue
  }
  return selected ?? fallback
}
