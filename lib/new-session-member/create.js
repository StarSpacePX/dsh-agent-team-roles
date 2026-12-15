/**
 * 按选中的角色整套建一个会话：这一次创建就把角色预设与角色模型全部带上。
 *
 * 形状照官方 session-controller 的新会话创建：
 * `presets.resolve(role.id)` → `setup` 里 `installModelSelection` + `presets.mount` →
 * `agents.create({ sessionId, agentOptions, meta: { cwd, agentPreset }, setup })` →
 * `workspace.attachSession(sessionId)`。
 *
 * 角色配了模型就用 `role.model` 写进这次创建的 agentOptions；没配就跟随部署默认模型。
 * 创建完成后不监听任何事件、不事后补模型：建出来就是一个普通会话。
 *
 * @module dsh-agent-team-roles/new-session-member/create
 */
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'

import { installModelSelection } from '@deepseek-ai/dsh-agent'

import { notReady } from '../host/http.js'
import { pluginLog } from '../log.js'
import { normalizeModel } from '../storeRole.js'

/** 取本部署提供的服务；缺了直接按「部署未就绪」报，不做兜底创建。 */
function serviceOf(ctx, name, label) {
  const service = typeof ctx.get === 'function' ? ctx.get(name) : undefined
  if (service === undefined || service === null) throw notReady(`${label}（${name} 服务）尚未就绪`)
  return service
}

/** 角色配了模型 → 用角色模型；没配 → 跟官方一样跟随部署默认模型（读取时才算，跟着默认切换走）。 */
function modelOptionsOf(ctx, role) {
  const model = normalizeModel(role.model)
  if (model.provider.length > 0 && model.model.length > 0) {
    return {
      provider: model.provider,
      model: model.model,
      ...(model.reasoningEffort.length === 0 ? {} : { reasoningEffort: model.reasoningEffort }),
    }
  }
  const defaults = serviceOf(ctx, 'agentDefaultModel', '默认模型服务')
  if (typeof defaults.currentSelection !== 'function') {
    throw new Error('dsh-agent-team-roles: 默认模型服务没有 currentSelection()，读不到部署默认模型')
  }
  return {
    get provider() { return defaults.currentSelection().provider },
    get model() { return defaults.currentSelection().model },
    get reasoningEffort() { return defaults.currentSelection().reasoningEffort },
  }
}

/** 建模用的 setup：先装模型选择，再挂角色预设；行、技能、MCP/工具门禁、角色 AGENTS.md 都在预设里。 */
function setupOf(presets, agentPreset) {
  return async (agentCtx) => {
    installModelSelection(agentCtx)
    await presets.mount(agentCtx, agentPreset)
  }
}

/** 在指定工作区里按角色整套建一个会话。
 * @param {{ ctx: object, roles: object[], workspaceId: unknown, roleId: unknown }} input
 * @returns {Promise<{ sessionId: string, agentPreset: string, roleId: string }>} */
export async function createRoleSession({ ctx, roles, workspaceId, roleId }) {
  const wantedWorkspace = String(workspaceId ?? '').trim()
  if (wantedWorkspace === '') throw new Error('缺少 workspaceId')
  const wantedRole = String(roleId ?? '').trim()
  if (wantedRole === '') throw new Error('缺少 roleId')

  const role = (Array.isArray(roles) ? roles : []).find(
    (item) => item !== null && typeof item === 'object' && item.id === wantedRole && item.invalid !== true,
  )
  if (role === undefined) throw new Error(`角色不存在：${wantedRole}`)

  const registry = serviceOf(ctx, 'workspaceRegistry', '工作区服务')
  const workspace = typeof registry.get === 'function' ? registry.get(wantedWorkspace) : undefined
  if (workspace === undefined || workspace === null) throw new Error(`工作区不存在：${wantedWorkspace}`)
  if (typeof workspace.path !== 'string' || workspace.path.length === 0) {
    throw new Error(`工作区 ${wantedWorkspace} 没有可用的目录`)
  }

  const presets = serviceOf(ctx, 'agentPresets', '预设服务')
  let resolved
  try {
    resolved = await presets.resolve(role.id)
  } catch (error) {
    throw new Error(`角色「${role.name}」的预设 ${role.id} 当前不可用：${String((error && error.message) || error)}`)
  }
  const agentPreset = resolved.id
  const agents = serviceOf(ctx, 'agents', 'Agent 服务')
  const agentOptions = modelOptionsOf(ctx, role)
  const sessionId = `session-${randomUUID()}`

  await mkdir(workspace.path, { recursive: true })
  await agents.create({
    sessionId,
    agentOptions,
    meta: { cwd: workspace.path, agentPreset },
    setup: setupOf(presets, agentPreset),
  })

  try {
    await workspace.attachSession(sessionId)
  } catch (error) {
    throw new Error(
      `会话 ${sessionId} 已创建，但挂到工作区 ${wantedWorkspace} 失败：${String((error && error.message) || error)}`,
    )
  }

  const model = normalizeModel(role.model)
  pluginLog.info(
    `新建会话（成员候选）：session=${sessionId} 角色=${role.name}（${role.id}） 工作区=${workspace.path} 模型=${
      model.provider.length > 0 && model.model.length > 0 ? `${model.provider}/${model.model}` : '跟随默认'
    }`,
  )
  return { sessionId, agentPreset, roleId: role.id }
}
