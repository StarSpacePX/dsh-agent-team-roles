/**
 * 第三子插件的 HTTP 面：同一个路径上 GET 读候选、POST 按角色建会话。
 *
 * 第三子插件被插件页关掉时整个模块不会加载，路由不存在 → 客户端拿到 404 就当功能关，
 * 原样走官方新建。开关对下一次点击立即生效，不需要刷新页面。
 *
 * @module dsh-agent-team-roles/new-session-member/routes
 */
import { commandStatus, readJson, send } from '../host/http.js'
import { candidatesFromRoles } from './candidates.js'
import { createRoleSession } from './create.js'

/** 与主插件同一个路由前缀。 */
const ROUTE_PREFIX = '/api/dsh-agent-team-roles'
const NEW_SESSION_PATH = `${ROUTE_PREFIX}/new-session`

/** @param {{ ctx: object, options: object, loadRoles: () => Promise<object[]>, logger: object }} deps */
export function installNewSessionRoutes({ ctx, options, loadRoles, logger }) {
  ctx.inject(['webServer'], (scoped) => {
    const server = scoped.webServer
    scoped.effect(
      () =>
        server.register({
          kind: 'exact',
          path: NEW_SESSION_PATH,
          handler: async (request, response) => {
            const method = String(request.method ?? 'GET').toUpperCase()
            if (method !== 'GET' && method !== 'POST') {
              send(response, 405, { error: '请用 GET 或 POST' })
              return
            }
            try {
              const roles = await loadRoles()
              if (method === 'GET') {
                send(response, 200, { candidates: candidatesFromRoles(roles, options) })
                return
              }
              const body = await readJson(request)
              const payload = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
              const result = await createRoleSession({
                ctx,
                roles,
                workspaceId: payload.workspaceId,
                roleId: payload.roleId,
              })
              send(response, 200, result)
            } catch (error) {
              const status = commandStatus(error)
              const message = String((error && error.message) || error)
              if (status >= 500) logger.error(`新建会话接口失败：${message}`)
              else logger.warn(`新建会话接口被拒：${message}`)
              send(response, status, { error: message })
            }
          },
        }),
      'dsh-agent-team-roles: new session routes',
    )
  })
}

export { NEW_SESSION_PATH }
