/** 技能覆盖 provider：角色隐藏名单在成员作用域里被翻译成 modelInvocable:false 的同名候选。
 *
 * 这是技能唯一能「减」的路径：dsh 技能注册表是并集合并，scope 层没有过滤继承技能的 API。
 * 所以这里验证三件事：只对名单内技能出候选、候选一律 false、名单之外一个都不出。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { call, readPluginLog, withPlugin } from '../support/harness.mjs'
import { STATE_URL } from '../support/plugin-fixtures.mjs'
import { scanSkills } from '../../lib/skills.js'

/** 在 DSH_HOME 下造两个技能夹具：名字与 frontmatter 都合法，扫描器会认。 */
async function seedSkills(home, names) {
  for (const name of names) {
    await mkdir(path.join(home, 'skills', name), { recursive: true })
    await writeFile(
      path.join(home, 'skills', name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: 用例夹具 ${name}\n---\n\n# ${name}\n`,
      'utf8',
    )
  }
}

/** 假的 skills 服务：list() 报 <DSH_HOME>/skills 下的夹具（模拟真注册表），
 *  registerProvider 收工厂，把产出的 provider 留给我们直接调 list。 */
function fakeSkills() {
  const providers = []
  return {
    providers,
    async list() {
      const scan = await scanSkills()
      return scan.skills.map((skill) => ({
        name: skill.name,
        description: skill.description,
        path: skill.file,
        source: 'user-dsh',
        provider: 'skill-filesystem',
        resourceBase: { kind: 'directory', path: skill.dir },
      }))
    },
    registerProvider(factory) {
      const control = { signal: new AbortController().signal, invalidate() {} }
      const provider = factory(control)
      providers.push({ provider })
      return () => {
        const index = providers.findIndex((entry) => entry.provider === provider)
        if (index >= 0) providers.splice(index, 1)
      }
    },
  }
}

/** 覆盖 provider 的注册是异步的（要先读一次技能清单），等它出现再断言。 */
async function waitProviders(skills, count) {
  for (let turn = 0; turn < 200; turn += 1) {
    if (skills.providers.length >= count) return
    await new Promise((resolve) => setTimeout(resolve, turn < 20 ? 0 : 2))
  }
  throw new Error(`覆盖 provider 数量始终不足：期望 ${count}，实际 ${skills.providers.length}`)
}

/** 一个成员 agent：scope 里能拿到假的 skills 服务，会话头带着角色 preset id。 */
function fakeMember(id, presetId, skills) {
  return {
    id,
    session: { header: { agentPreset: presetId } },
    ctx: { get: (name) => (name === 'skills' ? skills : undefined) },
  }
}

const ROLE = (deny) => ({
  version: 1,
  roles: [{ id: 'team-devtest', name: '开发测试', description: '', order: 10, overrides: {}, skills: { deny } }],
})

test('名单里的技能被覆盖成不可见，名单外一个都不出', async () => {
  const skills = fakeSkills()
  await withPlugin(
    async (harness) => {
      await seedSkills(harness.home, ['push', 'pptx'])
      const agent = fakeMember('agent-1', 'team-devtest', skills)

      await harness.emit('agent/created', { agent })
      await waitProviders(skills, 1)
      assert.equal(skills.providers.length, 1, '成员创建后应注册一个覆盖 provider')

      const candidates = await skills.providers[0].provider.list({})
      assert.deepEqual(
        candidates.map((candidate) => candidate.name),
        ['push'],
      )
      assert.deepEqual(candidates[0].invocation, { modelInvocable: false, userInvocable: false })
      assert.equal(candidates[0].rank, 50)
// source / provider 是 SkillSummary 的必填字段：缺任何一个，注册表会拒收整批候选，
// 成员启动直接失败（skill provider returned ... with a non-string source）。
      assert.equal(candidates[0].source, 'runtime')
      assert.equal(candidates[0].provider, 'dsh-agent-team-roles-cover')
      assert.equal(typeof candidates[0].name, 'string')
      assert.equal(typeof candidates[0].description, 'string')
      assert.equal(candidates[0].description, '用例夹具 push')
// 被覆盖的技能不提供正文：get 返回 undefined 是契约允许的「已不可加载」。
      assert.equal(await skills.providers[0].provider.get(candidates[0], {}), undefined)

      const log = await readPluginLog(harness.home)
      const messages = log.map((entry) => entry.message)
      assert.ok(
        messages.some((text) => /技能覆盖已注册：agent=agent-1 角色=team-devtest 禁用 1 个/.test(text)),
        '注册要留痕',
      )
      assert.ok(
        messages.some((text) => /技能覆盖：agent=agent-1 角色=team-devtest 隐藏 1 个（push）/.test(text)),
        '第一次 list 要报命中的名字',
      )
    },
    ROLE(['push']),
    undefined,
    { services: { skills } },
  )
})

test('名单为空时一个 provider 都不注册', async () => {
  const skills = fakeSkills()
  await withPlugin(
    async (harness) => {
      await seedSkills(harness.home, ['push'])
      await harness.emit('agent/created', { agent: fakeMember('agent-1', 'team-devtest', skills) })
      assert.equal(skills.providers.length, 0)
    },
    ROLE([]),
    undefined,
    { services: { skills } },
  )
})

test('名单里磁盘上不存在的名字只上报、不出候选', async () => {
  const skills = fakeSkills()
  await withPlugin(
    async (harness) => {
      await seedSkills(harness.home, ['push'])
      await harness.emit('agent/created', { agent: fakeMember('agent-1', 'team-devtest', skills) })
      await waitProviders(skills, 1)
      const candidates = await skills.providers[0].provider.list({})
      assert.deepEqual(
        candidates.map((candidate) => candidate.name),
        ['push'],
      )
      const log = await readPluginLog(harness.home)
      assert.ok(
        log.some((entry) => /名单里 1 个不在技能清单里（ghost-skill）/.test(entry.message)),
        '找不到的名字要上报',
      )
    },
    ROLE(['push', 'ghost-skill']),
    undefined,
    { services: { skills } },
  )
})

test('不是角色 preset 的 agent 不装覆盖，成员销毁时装好的会被卸掉', async () => {
  const skills = fakeSkills()
  await withPlugin(
    async (harness) => {
      await seedSkills(harness.home, ['push'])

// 根会话（没有 preset id）不归这里管。
      await harness.emit('agent/created', { agent: { id: 'root', session: { header: {} }, ctx: { get: () => skills } } })
      assert.equal(skills.providers.length, 0)

      const agent = fakeMember('agent-1', 'team-devtest', skills)
      await harness.emit('agent/created', { agent })
      await waitProviders(skills, 1)
      assert.equal(skills.providers.length, 1)

// 同一个 agent 重复宣告不重复注册。
      await harness.emit('agent/created', { agent })
      await new Promise((resolve) => setTimeout(resolve, 0))
      assert.equal(skills.providers.length, 1)

      await harness.emit('agent/disposed', { agent })
      assert.equal(skills.providers.length, 0)
    },
    ROLE(['push']),
    undefined,
    { services: { skills } },
  )
})

test('/state 把隐藏名单投影回勾选集，前端协议不变', async () => {
  await withPlugin(
    async ({ routes }) => {
      const state = await call(routes, STATE_URL)
      const skills = state.json.roles[0].skills
// 部署里只有 push，被隐藏后勾选集为空；deny 本身也如实返回。
      assert.deepEqual(skills.ids, [])
      assert.deepEqual(skills.deny, ['push'])
      assert.equal(skills.mode, 'pick')
    },
    ROLE(['push']),
  )
})
