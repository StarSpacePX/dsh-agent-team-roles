/** 团队开关：dsh 0.2.2 里团队运行时随 dsh-base 自带，开关是**按会话**的一条 team/mode 事件，
 * 所以面板必须把 sessionId 交给宿主；角色 JSON 的延迟挂载照旧。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { call, withPlugin } from '../support/harness.mjs'
import { fakeChild, REVIEWER, createMember, withHome, STATE_URL, COMMAND_URL, REBUILD_WAIT_MS, sleep } from '../support/plugin-fixtures.mjs'

/** 面板所在会话（Lead）的 id：/state 与 set-team 都要带它。 */
const LEAD = { sessionId: 'session-lead' }
const STATE_OF_LEAD = `${STATE_URL}?sessionId=session-lead`

test('the panel reads the team mode of its own session', async () => {
  await withPlugin(
    async ({ routes, liveAgents, teamState }) => {
      teamState.roles.set(LEAD, { role: 'lead', name: 'lead' })
// 会话不在线：说出来，别画成一个「关」。
      const offline = await call(routes, STATE_URL, 'GET', undefined, STATE_OF_LEAD)
      assert.equal(offline.json.team.available, false)
      assert.match(offline.json.team.reason, /不在线/)

      liveAgents.push(LEAD)
      const state = await call(routes, STATE_URL, 'GET', undefined, STATE_OF_LEAD)
      assert.equal(state.status, 200)
      assert.equal(state.json.team.available, true)
      assert.equal(state.json.team.installed, true)
      assert.equal(state.json.team.removable, false)
      // 这个会话已经开了团队模式 —— 开关按会话读，不是按部署读。
      assert.equal(state.json.team.enabled, true)
    },
    { version: 1, roles: [] },
    undefined,
    { agentTeams: true },
  )
})

test('set-team flips the Session team mode and keeps member binding in step', async () => {
  await withPlugin(
    async ({ routes, liveAgents, teamState }, dir) => {
      liveAgents.push(LEAD)
      const on = await call(routes, COMMAND_URL, 'POST', { action: 'set-team', enabled: true, sessionId: 'session-lead' })
      assert.equal(on.status, 200)
      assert.equal(on.json.result.changed, true)
      assert.equal(on.json.result.application, 'applied')
      assert.equal(on.json.result.applicationLabel, '已生效')
      assert.equal(on.json.state.team.enabled, true)
      assert.equal(on.json.state.bindMembers, true)
      assert.deepEqual(teamState.calls, [{ id: 'session-lead', enabled: true }])

// 成员绑定开关是文档设置，刷新后仍在——运行时就位后正是它让角色可达。
      const document = JSON.parse(await readFile(path.join(dir, 'roles.json'), 'utf8'))
      assert.equal(document.settings.bindMembers, true)

      const off = await call(routes, COMMAND_URL, 'POST', { action: 'set-team', enabled: false, sessionId: 'session-lead' })
      assert.equal(off.status, 200)
      assert.equal(off.json.state.team.enabled, false)
      assert.equal(off.json.state.bindMembers, false)
      assert.deepEqual(teamState.calls, [
        { id: 'session-lead', enabled: true },
        { id: 'session-lead', enabled: false },
      ])

      const bad = await call(routes, COMMAND_URL, 'POST', { action: 'set-team', enabled: 'yes', sessionId: 'session-lead' })
      assert.equal(bad.status, 400)
      assert.match(bad.json.error, /set-team 需要 enabled 布尔值/)
    },
    { version: 1, roles: [] },
    undefined,
    { agentTeams: true },
  )
})

test('a toggle without a session id says which field is missing', async () => {
  await withPlugin(
    async ({ routes, liveAgents }) => {
      liveAgents.push(LEAD)
      const refused = await call(routes, COMMAND_URL, 'POST', { action: 'set-team', enabled: true })
      assert.equal(refused.status, 400)
      assert.match(refused.json.error, /sessionId/)
    },
    { version: 1, roles: [] },
    undefined,
    { agentTeams: true },
  )
})

test('an offline session cannot be toggled and the panel says why', async () => {
  await withPlugin(
    async ({ routes }) => {
      const state = await call(routes, STATE_URL, 'GET', undefined, STATE_OF_LEAD)
      assert.equal(state.json.team.available, false)
      assert.match(state.json.team.reason, /不在线/)

      const refused = await call(routes, COMMAND_URL, 'POST', { action: 'set-team', enabled: true, sessionId: 'session-lead' })
      assert.equal(refused.status, 400)
      assert.match(refused.json.error, /不在线/)
    },
    { version: 1, roles: [] },
    undefined,
    { agentTeams: true },
  )
})

test('without a team runtime the switch explains itself and refuses the click', async () => {
  await withPlugin(
    async ({ routes, liveAgents }) => {
      liveAgents.push(LEAD)
      const state = await call(routes, STATE_URL, 'GET', undefined, STATE_OF_LEAD)
      assert.equal(state.json.team.available, false)
      assert.match(state.json.team.reason, /team 运行时/)

      const refused = await call(routes, COMMAND_URL, 'POST', { action: 'set-team', enabled: true, sessionId: 'session-lead' })
      assert.equal(refused.status, 400)
      assert.match(refused.json.error, /team 运行时/)
    },
    { version: 1, roles: [] },
    undefined,
    { agents: true },
  )
})

//#region 角色 JSON 是元数据：写配置只落盘，角色 preset 用到才构建

/** 写配置不 await sync(presets)：那会拆掉并重挂每个角色，而 /state 的 presets.list() 在有 pending 行时
 * 要等整个 Host Loader，实测一次勾选 10778 ms。现在写路径只落盘 + 标「待挂载」，构建留给后台重建或真正用到的时刻。 */

test('a config write answers before anything is registered or diagnosed', async () => {
  await withHome(async (home) => {
    await withPlugin(
      async ({ routes, registryState }) => {
// 先热一次名册缓存：真实使用里 /state 会被反复轮询，模式清单是缓存的元数据；一次勾选不该为此再读一次注册表。
        await call(routes, STATE_URL)
        const lists = registryState.listCalls
        const registers = registryState.registerCalls

        const write = await call(
          routes,
          COMMAND_URL,
          'POST',
          { action: 'set-skills', id: 'team-architect', mode: 'pick', ids: [] },
          undefined,
          { nowait: true },
        )

        assert.equal(write.status, 200)
        assert.deepEqual(write.json.result.applied, [])
        assert.deepEqual(write.json.result.deferred, ['team-architect'])
        assert.match(write.json.result.deferredReason, /改完即存/)
// 注册表这一轮既没被读、也没被写：毫秒回包的全部秘密就在这里。
        assert.equal(registryState.listCalls, lists)
        assert.equal(registryState.registerCalls, registers)
// 旧挂载还在服务（mounted），新定义排队等重建（deferred）。
        assert.deepEqual(write.json.state.mounted, ['team-architect'])
        assert.deepEqual(write.json.state.deferred, ['team-architect'])

// 回包之后后台重建只把改过的那个角色挂上，并补一次健康诊断。
        await sleep(REBUILD_WAIT_MS)
        assert.equal(registryState.registerCalls, registers + 1)
        assert.ok(registryState.listCalls > lists, '重建之后要重新诊断挂载健康')
        const state = await call(routes, STATE_URL)
        assert.deepEqual(state.json.deferred, [])
        assert.deepEqual(state.json.registry, [{ id: 'team-architect' }])
      },
      {
        version: 1,
        roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }],
      },
      { home },
    )
  })
})

test('re-syncing unchanged roles does not re-mount them', async () => {
  await withHome(async (home) => {
    await withPlugin(
      async ({ routes, registryState }) => {
        const registers = registryState.registerCalls
        const again = await call(routes, COMMAND_URL, 'POST', { action: 'sync' })
        assert.equal(again.status, 200)
        assert.deepEqual(again.json.result.applied, [])
        assert.deepEqual(again.json.state.deferred, [])
        assert.equal(registryState.registerCalls, registers, '指纹没变就不该重挂')
      },
      {
        version: 1,
        roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }],
      },
      { home },
    )
  })
})

test('a member creation mounts the deferred role before selecting it', async () => {
// 自给自足：set-skills 只接受本部署真的扫得到的技能名，所以用例自带一份技能夹具（曾写死 xlsx，别人的机器上扫不到就挂）。
  await withHome(async (home) => {
    await mkdir(path.join(home, 'skills', 'xlsx'), { recursive: true })
    await writeFile(
      path.join(home, 'skills', 'xlsx', 'SKILL.md'),
      '---\nname: xlsx\ndescription: 用例夹具\n---\n\n# xlsx\n',
      'utf8',
    )

    await withPlugin(
      async (harness) => {
        const { routes, registryState, selected } = harness
        // 改一次配置但不等待重建，让这个角色的挂载落后于 JSON。
        const write = await call(
          routes,
          COMMAND_URL,
          'POST',
          { action: 'set-skills', id: 'team-reviewer', mode: 'pick', ids: ['xlsx'] },
          undefined,
          { nowait: true },
        )
        assert.deepEqual(write.json.result.deferred, ['team-reviewer'])
        const registers = registryState.registerCalls

// 创建窗口里必须先把它挂上：注册表的 retain() 对未登记的 id 抛 agent-preset/not-found，整条成员创建都会回滚。
        await createMember(harness, { child: fakeChild('reviewer') })
        assert.ok(registryState.registerCalls > registers, '创建窗口按需挂载了这个角色')
        assert.deepEqual(selected.map((entry) => entry.preset), ['team-reviewer'])

        const state = await call(routes, STATE_URL)
        assert.deepEqual(state.json.deferred, [], '按需挂载之后就不再是待挂载状态')
      },
      REVIEWER,
      { bindMembers: true, home },
      { agents: true },
    )
  })
})

//#endregion
