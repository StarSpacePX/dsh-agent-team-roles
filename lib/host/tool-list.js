/**
 * 工具清单读取：`tools.schemas()` 只存在于 0.2.x，0.3.0 换成 `tools.getAll()`。
 * 两版返回元素都带 name/description，面板与门控只读这两个字段。
 *
 * @module dsh-agent-team-roles/host/tool-list
 */

/**
 * 读当前作用域可见的工具清单。
 * @param {object} tools 宿主 tools 服务。
 * @returns {ReadonlyArray<{name?: string, description?: string}>} 工具定义列表。
 * @throws 宿主既没有 schemas() 也没有 getAll() 时。
 */
export function listTools(tools) {
  if (typeof tools.schemas === 'function') return tools.schemas()
  if (typeof tools.getAll === 'function') return tools.getAll()
  throw new Error('tools 服务既没有 schemas() 也没有 getAll()，读不到工具清单')
}
