/**
 * 第三子插件的宿主侧：给「手动新建会话时弹成员候选」提供候选与按角色整套建会话的接口。
 *
 * 只做两件事：
 * - GET  /api/dsh-agent-team-roles/new-session：角色配置里的成员候选；
 * - POST /api/dsh-agent-team-roles/new-session：按选中的角色整套建会话。
 *
 * 角色数据只读不写；会话建好之后不监听任何事件，角色模型就在这一次创建的 agentOptions 里。
 *
 * @module dsh-agent-team-roles/new-session-member
 */
import { normalizeConfig } from '../host/config.js'
import { NAMES, pathsFor } from '../names.js'
import { RoleStore } from '../store.js'
import { pluginLog } from '../log.js'
import { installNewSessionRoutes } from './routes.js'

export const name = 'dsh-agent-team-roles-new-session'
export const inject = []

/** 第三子插件配置行为空：角色目录与前缀都跟主插件走，从 loader 里读主插件行的 config。 */
function mainConfigOf(ctx) {
  const entries = typeof ctx.loader?.entries === 'function' ? [...ctx.loader.entries()] : []
  const entry = entries.find((item) => item?.options?.name === NAMES.pluginName)
  if (entry === undefined) {
    throw new Error(`dsh-agent-team-roles: 找不到主插件行（${NAMES.pluginName}），读不到角色目录配置`)
  }
  return normalizeConfig(entry.options.config ?? {})
}

/** 每次请求重新读盘：用户在角色配置页刚改的角色，下一次点新建就能用上。 */
function createRoleLoader(dir) {
  return async () => {
    const store = new RoleStore(dir)
    await store.load()
    return store.roles
  }
}

/** @param {object} ctx @param {object} [config] */
export function apply(ctx, config = {}) {
  const options = mainConfigOf(ctx)
  const paths = pathsFor({ home: options.home, dir: options.dir })
  installNewSessionRoutes({
    ctx,
    options,
    loadRoles: createRoleLoader(paths.dir),
    logger: pluginLog,
    config,
  })
}
