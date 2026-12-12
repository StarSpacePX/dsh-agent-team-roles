/** 成员模型：角色指定的模型在成员宣告期（agent/created）装到它自己的会话上。
 *
 * 角色由成员创建入口按入参 `name` 算一次，并以这次创建的 childId 记下；
 * 宣告期钩子按 childId 取角色安装，不按名字、描述或名册重新匹配。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPluginLog, withPlugin } from '../support/harness.mjs'
import { fakeChild, LEAD_AGENT } from '../support/plugin-fixtures.mjs'

/** 一个带模型的角色：id 是 team-<成员名>。 */
const REVIEWER_WITH_MODEL = {
  version: 1,
  roles: [
    {
      id: 'team-reviewer',
      name: 'reviewer',
      description: '',
      order: 10,
      overrides: {},
      model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' },
    },
  ],
}

/** 最小部署：llm 放行任意路由；安装落点由成员的 agent.model.select 记录。 */
function fakeModelServices() {
  return {
    llm: {
      async resolveCallConfig(config) {
        return { ...config }
      },
    },
  }
}

/** 从成员创建入口走一遍：这是插件唯一按 name 算角色的地方。 */
async function spawnMember(harness, name, extra = {}) {
  const child = extra.child ?? fakeChild(name)
  return harness.subagents.startActivation({
    name,
    parent: LEAD_AGENT,
    provider: 'spawn',
    child,
    childCtx: extra.childCtx ?? {},
  })
}

test('a role model is installed on the member at its creation', async () => {
  const services = fakeModelServices()
  await withPlugin(
    async (harness) => {
      const child = fakeChild('reviewer')
      await spawnMember(harness, 'reviewer', { child })

      assert.equal(child.selected.length, 1, '模型装到成员自己身上')
      assert.deepEqual(child.selected[0], {
        provider: 'deepseek-official',
        model: 'deepseek-flash',
        reasoningEffort: 'high',
      })
      const log = await readPluginLog(harness.home)
      assert.ok(log.some((entry) => entry.message.includes('预留 childId')))
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true, services },
  )
})

test('a member whose name names no role installs nothing', async () => {
  const services = fakeModelServices()
  await withPlugin(
    async (harness) => {
      const child = fakeChild('outsider')
      await spawnMember(harness, 'outsider', { child })
      assert.deepEqual(child.selected, [])
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true, services },
  )
})

test('a role without a model installs nothing', async () => {
  const services = fakeModelServices()
  await withPlugin(
    async (harness) => {
      const child = fakeChild('reviewer')
      await spawnMember(harness, 'reviewer', { child })
      assert.deepEqual(child.selected, [])
    },
    { version: 1, roles: [{ id: 'team-reviewer', name: 'reviewer', description: '', order: 10, overrides: {} }] },
    { bindMembers: true },
    { agents: true, services },
  )
})

test('a request that already carries a childId is rejected instead of overridden', async () => {
  const services = fakeModelServices()
  await withPlugin(
    async (harness) => {
      const child = fakeChild('reviewer')
      await assert.rejects(
        harness.subagents.startActivation({
          name: 'reviewer',
          parent: LEAD_AGENT,
          provider: 'spawn',
          child,
          childId: 'reserved-elsewhere',
          childCtx: {},
        }),
        /已带 childId=reserved-elsewhere/,
      )
      assert.deepEqual(child.selected, [])
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true, services },
  )
})

test('a missing llm route validator fails the creation instead of silently skipping', async () => {
  const services = {}
  await withPlugin(
    async (harness) => {
      const child = fakeChild('reviewer')
      await assert.rejects(spawnMember(harness, 'reviewer', { child }), /resolveCallConfig/)
      assert.deepEqual(child.selected, [])
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true, services },
  )
})
