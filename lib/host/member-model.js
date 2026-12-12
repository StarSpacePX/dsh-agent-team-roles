/** 把角色的模型/推理强度装到刚建出来的成员 agent 上。
 *
 * 落点是 `agent.model.select()`（`@deepseek-ai/dsh-agent` 的 `AgentModel.select`）：
 * 它往**这一条会话**的日志写一条 `model/selection`，下一次请求就用它，全局默认不动。
 *
 * 不能靠预设里加行：`@deepseek-ai/dsh-agent-default-model` 注册的是单例服务
 * `agentDefaultModel`，部署顶层已有一行，预设里再加一行会互抢服务、整个预设挂载失败。
 *
 * 时机：必须在成员第一轮请求之前。`agent/created` 钩子早于任何请求，够用。
 *
 * @module dsh-agent-team-roles/host/member-model
 */
import { normalizeModel } from '../storeRole.js'

/** 这条 role 是否要动成员的模型。空 = 跟随部署默认。 */
export function hasModel(role) {
  const model = normalizeModel(role?.model)
  return model.provider.length > 0 && model.model.length > 0
}

/** 校验并安装一次 agent 作用域的模型选择。
 * 失败直接抛：角色指定了模型却装不上，成员就不该按默认模型跑下去。
 * @param {object} h @param {object} agent @param {object} role @returns {Promise<boolean>} */
export async function applyMemberModel(h, agent, role) {
  if (!hasModel(role)) return false
  const model = normalizeModel(role.model)

  const target = agent?.model
  if (target === undefined || target === null || typeof target.select !== 'function') {
    throw new Error('这个成员的 agent 没有 model.select，角色的模型设置无法安装')
  }
  const resolve = h.llm?.resolveCallConfig
  if (typeof resolve !== 'function') {
    throw new Error('这个部署的 llm 服务没有 resolveCallConfig，无法校验角色的模型路由')
  }

// 先让 llm 校验这组 provider/model/effort：不支持的档位在这里就拒，别等到请求时。
  const resolved = await resolve.call(h.llm, {
    provider: model.provider,
    model: model.model,
    ...(model.reasoningEffort.length === 0 ? {} : { reasoningEffort: model.reasoningEffort }),
  })
// resolveCallConfig 返回的就是这次请求要用的完整配置：路由字段必有，缺了就是部署坏了，直接抛。
  if (typeof resolved?.provider !== 'string' || typeof resolved?.model !== 'string') {
    throw new Error('llm.resolveCallConfig 没返回 provider/model，无法安装角色模型')
  }
  const selection = {
    provider: resolved.provider,
    model: resolved.model,
    ...(resolved.reasoningEffort === undefined ? {} : { reasoningEffort: resolved.reasoningEffort }),
  }
  target.select(selection)
  h.logger.info(`成员 ${String(agent?.session?.id ?? '')} 的模型按角色设为 ${selection.provider}/${selection.model}`)
  return true
}
