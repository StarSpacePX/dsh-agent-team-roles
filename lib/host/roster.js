/**
 * 名册、任务板与群聊日志。
 *
 * 名册注册在 Lead 自己的 agent 作用域上，所以成员天然拿不到：roleOf 不是 lead 就在那里
 * 停住，不需要自己做过滤，成员之间也看不见彼此。任务板监听器挂在同一个作用域、同一个窗口，
 * 因为 Team 事件只发给从追加该事件的 Session 上下文里收集到的观察者。
 *
 * 团队接口全部经 `../team-api.js`：dsh 0.2.2 把成员与投递搬到了 subagent 具名树。
 *
 * @module dsh-agent-team-roles/host/roster
 */
import { SKELETON_READ_ERROR, installRoster, installTeammateStyle, isLead, isTeammate } from '../team-roster.js'
import { listMembers, listTasksOf, refreshMembers, sendTo } from '../team-api.js'
import { serializeMessages } from '../team-messages.js'
import { installWatcher } from '../team-watch.js'
import { createArbiterWorkspace, workspaceDirOf } from './arbiter-workspace.js'
import { relayWrites } from './relay-record.js'
import { appendRows, leadIdOf, leadJournal, readRows } from './relay-store.js'
import { pluginLog } from '../log.js'

/** @param {object} h 共享宿主状态 */
export function installTeamRoster(h) {
  /** 已连上的群聊页：`leadId → Set<listener>`。SSE 路由连上时登记，页面断开时注销。 */
  const streams = new Map()

  /**
   * 给某份账本登记一个推送目标。
   * @param {string} leadId 账本文件名里的 Lead 会话 id
   * @param {(rows: object[]) => void} listener 收到新追加的行
   * @returns {() => void} 注销
   */
  h.teamListen = (leadId, listener) => {
    const key = String(leadId)
    const set = streams.get(key) ?? new Set()
    set.add(listener)
    streams.set(key, set)
    return () => {
      set.delete(listener)
      if (set.size === 0) streams.delete(key)
    }
  }

  /** 一条账本写入后，把新行推给关心这份账本的页面。 */
  function broadcast(write) {
    const leadId = String(write.file).replace(/^.*[\\/]/, '').replace(/\.jsonl$/, '')
    const set = streams.get(leadId)
    if (set === undefined || set.size === 0) return
    for (const listener of set) {
      try {
        listener(write.rows)
      } catch (error) {
        h.logger.warn(`群聊推送失败：${String((error && error.message) || error)}`)
      }
    }
  }

  h.ctx.inject(['agentPresets'], () => {
    // 0.2.2：agents 在本插件 ctx 上等 inject 等不到（实测 /team-log 恒 503），改用全局读。
    const agents = h.ctx.get?.('agents') ?? null
    if (agents === undefined || agents === null || typeof agents.list !== 'function') {
      h.logger.warn('读不到 agents 服务，名册、派发与群聊账本都不装')
      return
    }
    // 团队服务齐不齐只决定「名册/派发/任务板提醒」装不装；**账本跟它无关**：
    // 写账本只依赖 session/event，读账本只依赖磁盘。以前把三件事捆在一个 return 上，
    // 团队接口一不齐连账本都不写、/team-log 恒 503（用户实机踩到）。
    // 服务都在 agent 作用域，装配期判不出齐不齐：全部装上，操作时用 teamFor/subagentsFor 现取，
    // 取不到就按「没有团队」退化（名册返回空、派发报明确错误）。
    pluginLog.info('团队块装配：名册/派发/任务板提醒一律挂上，服务按 agent 现取')

// 群聊消息本体：一条转达消息只落在**收件人**的会话日志里，改成投递时的一条通用
// `agent/inbox/spliced`。监听只装一次，装在插件根作用域上，覆盖所有会话（和
// dsh-session-pg、dsh-arbiter 同一条路），不像早先那样逐个 agent 装。
//
// 写完立刻广播给已连上的群聊页（SSE），页面不需要自己订阅会话 eventSource。
    h.ctx.effect(
      () => {
        const off = h.ctx.on('session/event', (session, event) => {
          try {
            for (const write of relayWrites(session, event, h.paths.dir)) {
              appendRows(write.file, write.rows, (line) => h.logger.warn(line))
              pluginLog.info(`账本追加 ${write.rows.length} 行 → ${write.file}`)
              broadcast(write)
            }
          } catch (error) {
            h.logger.warn(`群聊消息记录失败：${String((error && error.message) || error)}`)
          }
        })
        return () => {
          if (typeof off === 'function') off()
        }
      },
      'agent-team-roles: relay messages',
    )

// 成员表缓存：官方 `listDescendants` 是异步的，而 prompt 里的名册必须同步返回，
// 所以只在**成员变化时**异步刷一次（启动时不读）：成员增删、会话里出现 catalog/team 事件。
    h.ctx.effect(
      () => {
        const isRoot = (agent) =>
          agent !== null &&
          agent !== undefined &&
          (agent.session?.header?.parentSession === undefined || agent.session?.header?.parentSession === null)
        /** 刷新失败要留痕：pluginLog 进文件，h.logger 进 dsh 的日志通道，两条都写。 */
        const refresh = async (agent) => {
          const ok = await refreshMembers(h.ctx, agent)
          if (ok !== true) h.logger.warn(`成员名册读取失败：${String(agent?.id ?? 'unknown')}`)
        }
        const offCreated = h.ctx.on('agent/created', async ({ agent } = {}) => {
          if (isRoot(agent)) await refresh(agent)
        })
        const offDisposed = h.ctx.on('agent/disposed', async ({ agent } = {}) => {
          if (isRoot(agent)) await refresh(agent)
        })
        const offEvent = h.ctx.on('session/event', async (session, event) => {
          const type = String(event?.type ?? '')
          if (type !== 'subagent/catalog' && type.startsWith('team/') !== true) return
          const root = typeof agents.get === 'function' ? agents.get(String(session?.id ?? '')) : undefined
          if (root !== undefined && root !== null) await refresh(root)
        })
        return () => {
          for (const off of [offCreated, offDisposed, offEvent]) if (typeof off === 'function') off()
        }
      },
      'agent-team-roles: member cache',
    )

// 派发：客户端已经消费掉草稿（@名字 正文），这里只把正文交给成员。
// queued 是正常答复，不是错误：成员可能正忙，运行时会在它的下一个 step 边界投递。
    h.ctx.effect(
      () => {
        h.teamSend = async ({ sessionId, target, body }) => {
          const lead = typeof agents.get === 'function' ? agents.get(sessionId) : undefined
          if (lead === undefined || lead === null) throw new Error('这个会话不在线，没法把消息交给成员')
// 运行时的拒绝原话保留：成员名是操作者无法从消息里还原的部分，所以放前面，原因逐字保留。
          try {
            return await sendTo(h.ctx, lead, {
              target,
              content: [{ type: 'text', text: body }],
              signal: AbortSignal.timeout(15000),
            })
          } catch (error) {
            throw new Error(`没能把消息交给「${target}」：${String((error && error.message) || error)}`)
          }
        }
        return () => {
          h.teamSend = null
        }
      },
      'agent-team-roles: team send',
    )

// 群聊页的读入口（两层）：
//   · 会话级：一个群聊页 = 一个会话，只读这个会话所属团队的那份账本
//   · 成员级：Lead 页看全队，成员页只看自己与 Lead 的往返
//
// 团队归属只认磁盘：拿自己的会话 id 去账本里逐行匹配，哪份账本的行里出现过这个 id，
// 那份文件的文件名就是 Lead 的 id。不走 sessions.get()——成员跑完下线，运行时里没有它。
// 名册与任务板问 Lead 的 membersOf/listTasksOf；消息读同一份账本，谁在不在线都不影响。
    h.ctx.effect(
      () => {
// 名册与任务板的缓存：首帧先用上次结果秒开，随后 fresh 读一次刷新（SSE 再补一帧名册）。
        const rosterCache = new Map()
// Lead 归属由页面算好传进来（会话快照里的 subagent.address.parentSessionId），宿主不再扫账本反推；
// 没传时才退回 leadIdOf（老页面/测试调用方）。
        h.teamLogReader = async ({ sessionId, teamId: givenTeamId, fresh }) => {
          const self = String(sessionId)
          const teamId = typeof givenTeamId === 'string' && givenTeamId !== '' ? givenTeamId : leadIdOf(self, h.paths.dir)
          const isLeadPage = teamId === self

// 1) 运行时：Lead 直接查。拿不到就只是少了名字和状态，读盘照常。
          const leadAgent = typeof agents.get === 'function' ? agents.get(teamId) : undefined
// 成员表唯一来源：官方 `subagents.listDescendants`（冷成员要逐个读会话日志，较慢）。
// 缓存命中时先返回上次名册，fresh 时再现读并写回缓存。
          const cached = fresh === true ? undefined : rosterCache.get(teamId)
          let liveMembers
          let tasks
          if (cached !== undefined) {
            liveMembers = cached.liveMembers
            tasks = cached.tasks
          } else {
            liveMembers = leadAgent === undefined || leadAgent === null ? [] : await listMembers(h.ctx, leadAgent)
// 任务板读失败不该让群聊页签整页崩掉：退化成空板并留痕。
            tasks = []
            if (leadAgent !== undefined && leadAgent !== null) {
              try {
                tasks = listTasksOf(h.ctx, leadAgent)
              } catch (error) {
                h.logger.warn(`群聊页读任务板失败：${String((error && error.message) || error)}`)
              }
            }
            rosterCache.set(teamId, { liveMembers, tasks })
          }
          const roster = Array.isArray(liveMembers) ? liveMembers : []
          const nameById = new Map([[teamId, 'lead']])
          const phaseById = new Map()
          for (const row of roster) {
            if (row === null || typeof row !== 'object' || row.id === undefined) continue
            const id = String(row.id)
            if (typeof row.name === 'string' && row.name !== '') nameById.set(id, row.name)
            if (typeof row.status === 'string') phaseById.set(id, row.status)
          }

// 2) 消息：一个团队一个文件；成员页只留收发方里有自己的。
          const allRows = readRows(leadJournal(teamId, h.paths.dir), { keepAll: true })
          const visibleRows =
            isLeadPage === true
              ? allRows
              : allRows.filter((row) => {
                  const message = row.message
                  if (message === null || typeof message !== 'object') return false
                  return String(message.senderId) === self || String(message.targetId) === self
                })
// 去重放在过滤之后：只在本页可见的行里按「id + 收件人 + 时间」去重（防重放写两遍）。
// 先全局去重会把「同一次投递发给多个成员」的同 id 行先删掉，成员页就分不到自己的消息。
          const seenRows = new Set()
          const pageRows = visibleRows.filter((row) => {
            const message = row.message
            if (message === null || typeof message !== 'object') return false
            const key = `${String(message.id)}|${String(message.targetId)}|${String(row.time)}`
            if (seenRows.has(key)) return false
            seenRows.add(key)
            return true
          })

// 3) 这一页允许出现的人：Lead 页看全队，成员页只看自己与 Lead。
// Lead 页的参与者要从**账本行本身**收：成员跑完就是冷会话、不在 live 名册里，
// 拿名册当白名单会把「Lead ↔ 冷成员」的历史整段滤掉（账本有、页面没有）。
          const allowed = new Set([teamId])
          if (isLeadPage === true) {
            for (const row of allRows) {
              const message = row === null || typeof row !== 'object' ? null : row.message
              if (message === null || typeof message !== 'object') continue
              allowed.add(String(message.senderId))
              allowed.add(String(message.targetId))
            }
            for (const row of roster) {
              if (row !== null && typeof row === 'object' && row.id !== undefined) allowed.add(String(row.id))
            }
          } else {
            allowed.add(self)
          }

// 成员模型路由：消费 descriptor 时落下的 route 行，每个成员取最新的一条。
// 与消息同源、同一条消费链路，不额外读会话。
          const routeById = new Map()
          for (const row of allRows) {
            const route = row !== null && typeof row === 'object' ? row.route : undefined
            if (route === null || typeof route !== 'object') continue
            const memberId = String(route.memberId ?? '')
            if (memberId === '' || allowed.has(memberId) !== true) continue
            const time = Number(row.time)
            const previous = routeById.get(memberId)
            if (previous === undefined || (Number.isFinite(time) ? time : 0) >= previous.time) {
              routeById.set(memberId, {
                memberId,
                provider: String(route.provider ?? ''),
                model: String(route.model ?? ''),
                ...(typeof route.reasoningEffort === 'string' && route.reasoningEffort.length > 0
                  ? { reasoningEffort: route.reasoningEffort }
                  : {}),
                time: Number.isFinite(time) ? time : 0,
              })
            }
          }

          const nameOf = (id) => {
            const key = String(id)
            const name = nameById.get(key)
            return typeof name === 'string' && name !== '' ? name : key
          }
          return {
            teamId,
// 宿主内部标记：首帧用了缓存名册，SSE 会再补一帧 fresh 名册（不发给客户端也无妨）。
            rosterCached: cached !== undefined,
// 名册只列成员，Lead 自己不上榜（它在这个页面上就叫 lead）；成员页只留「Lead + 自己」。
            members: [...nameById]
              .filter(([id]) => id !== teamId && (isLeadPage === true || id === self))
              .map(([id, name]) => ({
                id,
                name,
                role: 'teammate',
                phase: phaseById.get(id) ?? 'idle',
              })),
            tasks: Array.isArray(tasks) ? tasks : [],
            routes: [...routeById.values()].map(({ time: _time, ...route }) => route),
            messages: serializeMessages(pageRows, { allowed, nameOf }),
          }
        }
        return () => {
          rosterCache.clear()
          h.teamLogReader = null
        }
      },
      'agent-team-roles: team log',
    )

    h.ctx.effect(() => {
// 骨架是 md 资产：读不到只记一条 warning，装配照常，不让 Lead 的 turn 炸掉。
      if (SKELETON_READ_ERROR !== null) h.logger.warn(String(SKELETON_READ_ERROR))

      const installed = new Map()

/** 会话落在监察员工作区时，名册归副本插件 dsh-arbiter-roles 管，这里一个字都不装，
 * 否则同一条会话会被塞两套成员。判据是会话 cwd 比对工作区目录（不看 preset），
 * 判断不了（没有 cwd）时照旧装。 */
      const workspace = createArbiterWorkspace({ dirOf: () => workspaceDirOf(h.ctx) })

      const maybeInstall = (agent) => {
        if (agent === undefined || agent === null || installed.has(agent)) return
        if (workspace.isArbiterSession(agent)) return
        if (!isLead(h.ctx, agent)) {
// 成员侧只挂那份回报骨架。
          if (!isTeammate(h.ctx, agent)) return
          try {
            const dispose = installTeammateStyle(agent)
            if (typeof dispose === 'function') installed.set(agent, [dispose])
          } catch (error) {
            h.logger.warn(`输出格式说明注册失败：${String((error && error.message) || error)}`)
          }
          return
        }
        const disposers = []
        try {
          const dispose = installRoster(
            agent,
            h.ctx,
            (error) => h.logger.warn(`成员名册读取失败：${String((error && error.message) || error)}`),
// 角色与名册在同一份贡献里：Lead 必须知道每个角色对应的精确 subagent 名。
// 用 getter，会话中途新增或改名的角色不用重装。
            { roles: () => h.store.roles, prefix: h.options.prefix },
          )
          if (typeof dispose === 'function') disposers.push(dispose)
          const stopWatching = installWatcher(
            h.ctx,
            agent,
            (error) => h.logger.warn(`任务板监听失败：${String((error && error.message) || error)}`),
// 成员的「空闲」不是团队事件，只能从 agent 事件里看。
            { statusScope: h.ctx },
          )
          if (typeof stopWatching === 'function') disposers.push(stopWatching)
          if (disposers.length > 0) installed.set(agent, disposers)
        } catch (error) {
          for (const dispose of disposers) dispose()
          h.logger.warn(`成员名册注册失败：${String((error && error.message) || error)}`)
        }
      }

// 判定是同步的（服务就在本进程里）：先装存量 agent，之后只跟随 agent 事件。
      for (const agent of agents.list()) maybeInstall(agent)

/** 团队开关按会话存、默认关。会话先建好再打开团队模式时不会有 agent/created，
 * 只靠上面那一次 isLead 判定的话名册永远进不了提示词。
 * 补装入口直接给 set-team 调：开关动作自己知道刚开了哪个会话，不需要再监听事件。 */
      h.rosterAttach = (agent) => maybeInstall(agent)
      h.rosterDetach = (agent) => {
        for (const dispose of installed.get(agent) ?? []) dispose()
        installed.delete(agent)
      }

      const offs = [
        h.ctx.on('agent/created', ({ agent }) => maybeInstall(agent)),
        h.ctx.on('agent/disposed', ({ agent }) => {
          h.rosterDetach(agent)
        }),
      ]

      return () => {
        for (const off of offs) if (typeof off === 'function') off()
        for (const disposers of installed.values()) for (const dispose of disposers) dispose()
        installed.clear()
        h.rosterAttach = null
        h.rosterDetach = null
      }
    }, 'agent-team-roles: roster')
  })
}
