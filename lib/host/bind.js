/**
 * 角色预设与成员绑定的装配入口：把角色挂到 agentPresets 服务上，并记录成员绑定开关。
 *
 * 角色模型不在这里装：成员创建入口（spawn-preset）已经把它写进这次创建的 `agentOptions`，
 * 官方按它解析子路由，第一轮请求就是角色模型。
 *
 * @module dsh-agent-team-roles/host/bind
 */
import { bindingEnabled } from './config.js'
import { adoptMigratedRoles } from './adopt.js'
import { pluginLog } from '../log.js'

/** @param {object} h 共享宿主状态 @param {object} c `{ lifecycle, team }` */
export function installBind(h, c) {
  const { lifecycle, team } = c

  h.ctx.inject(['agentPresets'], (scoped) => {
    h.presets = scoped.agentPresets
    const service = h.presets

    scoped.effect(
      () => {
        let stopped = false

        void (async () => {
          try {
            await h.store.load()
            if (stopped) return
            await adoptMigratedRoles(h.store, h.options)
            if (stopped) return
            await lifecycle.sync(service)
            pluginLog.info(
              `agent team 角色已就绪：${h.registered.size} 个，数据目录 ${h.store.dir}，成员绑定${
                bindingEnabled(h.options, h.store.settings) ? '开' : '关'
              }`,
            )
// 趁没人等，先把要跨 Remote 读的部署组合清单读掉。
            team.warmTeamCache()
          } catch (error) {
            pluginLog.error(`agent team 角色初始化失败：${String((error && error.message) || error)}`)
          }
        })()

        return async () => {
          stopped = true
// 必须在 registered.clear() 之前置位：还在飞行中的注册会在回来时检查它。
          h.disposed = true
          lifecycle.cancelRebuild()
          team.invalidateTeam()
          h.presets = null
          const disposers = [...h.registered.values()]
          h.registered.clear()
          await Promise.allSettled(disposers.map((dispose) => dispose()))
        }
      },
      'agent-team-roles: presets',
    )
  })
}
