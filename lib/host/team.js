/**
 * 团队开关。
 *
 * dsh 0.2.2 起团队运行时随 `dsh-base` 一起装（`agent-team` / `tool-agent-team` 两行），
 * 没有可选组合包了；开关变成**按会话**的一条 `team/mode` 事件，由 `agentTeams.isEnabled`
 * / `setEnabled` 读写。所以这里既不用 pluginManager，也不用再缓存跨 Remote 的读盘结果
 * （isEnabled 是内存投影读，同步且便宜）。
 *
 * 开关仍然联动本插件自己的绑定设置：打开团队 = 打开成员绑定，关掉 = 都关。
 *
 * @module dsh-agent-team-roles/host/team
 */
import { agentsOf, isTeamEnabled, setTeamEnabled, teamOf } from '../team-api.js'
import { pluginLog } from '../log.js'

/** @param {object} h 共享宿主状态 @returns {object} 团队 API */
export function createTeam(h) {
/** 0.2.2 没有要作废的缓存，保留这几个函数名是因为启动与重载路径还在调。 */
  const invalidateTeam = () => {}
  const warmTeamCache = () => {}
  const rememberTeamEnabled = () => {}

/** 面板所在会话的 agent；不在线就是 undefined。 */
  const agentOf = (sessionId) => {
    const agents = agentsOf(h.ctx)
    if (agents === null || typeof agents.get !== 'function') return undefined
    const id = String(sessionId ?? '').trim()
    if (id === '') return undefined
    return agents.get(id) ?? undefined
  }

/**
 * 一个会话的团队块。字段名沿用客户端已经在读的那套（`enabled` / `available` / `reason` …），
 * 只是含义从「组合包选没选」变成「这个会话的团队模式开没开」。
 *
 * @param {string} sessionId 面板所在会话
 * @returns {Promise<object>} 团队块
 */
  const readTeam = async (sessionId) => {
    if (teamOf(h.ctx) === null) {
      return {
        bundle: null,
        available: false,
        reason: '这个部署没有 team 运行时（需要 dsh 0.2.2 及以上的 agentTeams 服务）',
      }
    }
    const agent = agentOf(sessionId)
    if (agent === undefined) {
      return {
        bundle: null,
        available: false,
        reason: '这个会话现在不在线，读不到它的团队模式；给它发一条消息让它上线后再刷新',
      }
    }
    const enabled = isTeamEnabled(h.ctx, agent) === true
    return {
      bundle: null,
      available: true,
      installed: true,
      enabled,
      removable: false,
      readOnlyReason: null,
// 团队模式按会话存，换会话就是另一份开关；文案里说清楚，别让人以为它跟组合包有关。
      description: '按会话开关：打开后这个会话就是 Team Lead，可用任务板与具名成员',
      version: null,
      error: null,
    }
  }

/**
 * 打开/关闭一个会话的团队模式，并联动成员绑定设置。
 *
 * **不等落盘**：`setEnabled` 的同步段就把 `team/mode` 事件 append 进会话日志（投影随即更新），
 * 后面那句 `sessions.flush` 只是持久化检查点。等它会把这条命令摁在宿主的命令串行队列里——
 * 会话正在跑的时候 flush 迟迟不落定，队列一直被占，整个面板就卡死（用户实机踩到过）。
 * 所以这里只等同步段（事件已进日志、`isEnabled` 已是新值），flush 交给宿主自己跑完。
 *
 * @param {boolean} enabled @param {string} sessionId 面板所在会话
 * @returns {Promise<object>} 与旧实现同形状的结果（客户端读 applicationLabel / target / changed）
 */
  const setTeam = async (enabled, sessionId) => {
    pluginLog.info(`set-team 开始：session=${sessionId} enabled=${enabled}`)
// 先认服务再认会话：没有团队运行时跟「这个会话不在线」是两件要说法不同的事。
    if (teamOf(h.ctx) === null) {
      pluginLog.warn(`set-team 拒绝：session=${sessionId} 这个部署没有 team 运行时`)
      throw new Error('这个部署没有 team 运行时，开不了智能体团队（需要 dsh 0.2.2 及以上）')
    }
    const agent = agentOf(sessionId)
    if (agent === undefined) {
      pluginLog.warn(`set-team 拒绝：session=${sessionId} 这个会话不在线`)
      throw new Error('这个会话不在线，开不了智能体团队（先给它发一条消息让它上线）')
    }

// 调用返回时同步段（append）已经跑完；后面的 flush 在后台继续，失败只记日志。
    const applied = setTeamEnabled(h.ctx, agent, enabled)
    void applied.catch((error) => {
      pluginLog.error(`团队模式落盘失败（会话 ${sessionId}）：${String((error && error.message) || error)}`)
    })
    pluginLog.info(`set-team：session=${sessionId} 已写入 team/mode 事件`)

// 绑定设置是本地文档，跟团队模式一起翻；这条永远很快。
    await h.store.setSetting('bindMembers', enabled)
    pluginLog.info(`set-team：session=${sessionId} bindMembers 已翻为 ${enabled}`)

// 团队模式只改了一个标记，名册不会自己跟上来：开时就地挂、关时就地摘。
// 这个会话此刻就在手上（上面刚取过 agent），不需要监听事件去等它。
    try {
      if (enabled) h.rosterAttach?.(agent)
      else h.rosterDetach?.(agent)
      pluginLog.info(`set-team：session=${sessionId} 名册已${enabled ? '挂上' : '摘掉'}`)
    } catch (error) {
      pluginLog.error(`名册${enabled ? '挂载' : '卸载'}失败（会话 ${sessionId}）：${String((error && error.message) || error)}`)
    }

    const readBack = isTeamEnabled(h.ctx, agent)
    pluginLog.info(
      `set-team 完成：session=${sessionId} enabled=${enabled} isEnabled 读回=${String(readBack)} bindMembers=${String(h.store.settings.bindMembers)}`,
    )
    return {
      changed: true,
      application: 'applied',
      applicationLabel: '已生效',
      stage: 'immediate',
      target: String(sessionId),
      error: null,
      warnings: [],
    }
  }

/** 团队模式的轻量指纹（同步）：/state 的缓存要跟着开关变，
 * 否则在别处（模型自己开、另一个标签页）翻了开关，面板还捧着一份旧缓存。 */
  const modeStamp = (sessionId) => {
    const agent = agentOf(sessionId)
    if (agent === undefined) return 'offline'
    const enabled = isTeamEnabled(h.ctx, agent)
    return enabled === null ? 'unknown' : enabled ? 'on' : 'off'
  }

/** 0.2.2 不再需要部署的组合包 manager；这个函数保留为空壳，装配顺序不用改。 */
  const installPluginManager = () => {}

  return {
    invalidateTeam,
    warmTeamCache,
    rememberTeamEnabled,
    readTeam,
    setTeam,
    modeStamp,
    installPluginManager,
  }
}
