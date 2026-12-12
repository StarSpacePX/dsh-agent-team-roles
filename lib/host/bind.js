/**
 * 成员模型：在成员宣告期把角色指定的模型装到它自己的会话上。
 *
 * 角色由 spawn-preset 在成员创建入口按入参 name 算一次，并以**这次创建的 childId** 为键记下；
 * 这里在串行的 `agent/created` 钩子里按 childId 取角色，第一轮请求之前完成安装。
 * 不按名字、会话描述或名册猜角色，也不用单变量传值——并发创建各认各的 id。
 *
 * @module dsh-agent-team-roles/host/bind
 */
import { bindingEnabled } from './config.js'
import { adoptMigratedRoles } from './adopt.js'
import { applyMemberModel } from './member-model.js'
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

// 模型在宣告期装：这是成员第一轮请求之前最后一个足够早的点，且钩子串行执行。
  h.ctx.effect(
    () => {
      const off = h.ctx.on('agent/created', async ({ agent } = {}) => {
        if (agent === undefined || agent === null) return
        const childId = String(agent.session?.id ?? agent.id ?? '')
        const role = h.roleByChild.get(childId)
// 没有预留记号的成员不是角色成员（普通委派、调用方自带预设），不动它的模型。
        if (role === undefined) return
// 认领即消费：绑定开关关掉时同样认领，只是不装模型。
        h.roleByChild.delete(childId)
        if (!bindingEnabled(h.options, h.store.settings)) return
        await applyMemberModel(h, agent, role)
      })
      return () => {
        if (typeof off === 'function') off()
      }
    },
    'agent-team-roles: member model',
  )
}
