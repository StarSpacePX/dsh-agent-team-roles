/** 成员创建入口：按成员名算出角色，把角色预设与角色模型写进**这一次创建**的参数。
 *
 * 模型之所以写在这里：`agentOptions` 是官方的创建入参，官方按它解析子路由，
 * `subagent/descriptor` 记录的就是它，第一轮请求直接使用——不需要创建后再补。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withPlugin } from '../support/harness.mjs'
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

/** 从成员创建入口走一遍：这是插件唯一按 name 算角色的地方。 */
async function spawnMember(harness, name, extra = {}) {
  return harness.subagents.startActivation({
    name,
    parent: LEAD_AGENT,
    provider: 'spawn',
    child: fakeChild(name),
    ...(extra.agentOptions === undefined ? {} : { agentOptions: extra.agentOptions }),
    childCtx: {},
  })
}

test('the role model is written into the creation spec so the descriptor matches', async () => {
  await withPlugin(
    async (harness) => {
      await spawnMember(harness, 'reviewer')
      assert.equal(harness.subagents.lastActivationSpec.agentPreset, 'team-reviewer')
      assert.deepEqual(harness.subagents.lastActivationSpec.agentOptions, {
        provider: 'deepseek-official',
        model: 'deepseek-flash',
        reasoningEffort: 'high',
      })
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true },
  )
})

test('an explicit caller model wins over the role model', async () => {
  await withPlugin(
    async (harness) => {
      await spawnMember(harness, 'reviewer', { agentOptions: { provider: 'caller-provider', model: 'caller-model' } })
      assert.deepEqual(harness.subagents.lastActivationSpec.agentOptions, {
        provider: 'caller-provider',
        model: 'caller-model',
      })
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true },
  )
})

test('a role without a model leaves the creation spec without agentOptions', async () => {
  await withPlugin(
    async (harness) => {
      await spawnMember(harness, 'reviewer')
      assert.equal(harness.subagents.lastActivationSpec.agentPreset, 'team-reviewer')
      assert.equal('agentOptions' in harness.subagents.lastActivationSpec, false)
    },
    { version: 1, roles: [{ id: 'team-reviewer', name: 'reviewer', description: '', order: 10, overrides: {} }] },
    { bindMembers: true },
    { agents: true },
  )
})

test('a member whose name names no role gets neither preset nor model', async () => {
  await withPlugin(
    async (harness) => {
      await spawnMember(harness, 'outsider')
      assert.equal('agentPreset' in harness.subagents.lastActivationSpec, false)
      assert.equal('agentOptions' in harness.subagents.lastActivationSpec, false)
    },
    REVIEWER_WITH_MODEL,
    { bindMembers: true },
    { agents: true },
  )
})

test('the binding switch off keeps the preset but leaves the model to the caller', async () => {
  await withPlugin(
    async (harness) => {
      await spawnMember(harness, 'reviewer')
      assert.equal(harness.subagents.lastActivationSpec.agentPreset, 'team-reviewer')
      assert.equal('agentOptions' in harness.subagents.lastActivationSpec, false)
    },
    REVIEWER_WITH_MODEL,
    undefined,
    { agents: true },
  )
})
