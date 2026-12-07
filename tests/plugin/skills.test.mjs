/** 技能：黑名单语义的存取、校验与还原。
 * 假 Cordis 上下文见 tests/support/harness.mjs，技能目录夹具 skillHome() 见 tests/support/plugin-fixtures.mjs。
 *
 * 口径：技能只能并集合并（scope 层没有「过滤继承技能」的 API），所以角色存的是**隐藏名单**；
 * 面板仍发 mode+ids（勾选 = 要对成员可见），后端换算成 deny = 全集 − ids。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { call, withPlugin } from '../support/harness.mjs'
import path from 'node:path'
import { roleFile } from '../../lib/roleFiles.js'
import { skillHome, STATE_URL, COMMAND_URL } from '../support/plugin-fixtures.mjs'

/** 角色初始状态：什么都没隐藏，所以勾选集就是部署里全部技能。 */
const ALL_VISIBLE = {
  mode: 'pick',
  ids: ['pptx', 'push', 'solo'],
  deny: [],
  missing: [],
  legacy: null,
  hasFilesystemRow: true,
  hasToolRow: true,
}

test('/state lists what the skill registry holds', async () => {
  const { home, push } = await skillHome()
  try {
    await withPlugin(
      async ({ routes }) => {
        const state = await call(routes, STATE_URL)
        assert.equal(state.status, 200)
        assert.equal(state.json.skills.error, null)
        assert.deepEqual(state.json.skills.row, {
          filesystem: 'skill-filesystem',
          tool: 'tool-skill',
          plugin: '@deepseek-ai/dsh-skill-filesystem',
          toolPlugin: '@deepseek-ai/dsh-tool-skill',
        })

// 清单只问注册表：宿主扫固定几个根，随包/别家插件注册的技能它扫不到（实测漏过 office 系列）。
        const listed = state.json.skills.available
        assert.deepEqual(
          listed.map((skill) => skill.name).sort(),
          ['pptx', 'push', 'solo'],
        )
        assert.equal(listed.find((skill) => skill.name === 'push').path, path.join(push, 'SKILL.md'))
        assert.equal(listed.find((skill) => skill.name === 'pptx').description, '做 PPT')
        assert.equal(listed.find((skill) => skill.name === 'push').source, 'user-dsh')
// 不再自报技能根目录清单：面板只该看到注册表给的技能。
        assert.equal(state.json.skills.roots, undefined)

// 默认什么都不隐藏：前端拿到的勾选集就是全部可见技能。
        assert.deepEqual(state.json.roles[0].skills, ALL_VISIBLE)
      },
      { version: 1, roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }] },
      { home },
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('picking skills stores the hidden set, not the visible one', async () => {
  const { home } = await skillHome()
  try {
    await withPlugin(
      async ({ registered, routes }, dir) => {
        const picked = await call(routes, COMMAND_URL, 'POST', {
          action: 'set-skills',
          id: 'team-architect',
          mode: 'pick',
          ids: ['push'],
        })
        assert.equal(picked.status, 200)
// 存下来的是补集：勾了 push，隐藏的就必须是另外两个。
        assert.deepEqual(picked.json.skills, { deny: ['pptx', 'solo'] })
        assert.deepEqual(picked.json.state.roles[0].skills, {
          ...ALL_VISIBLE,
          ids: ['push'],
          deny: ['pptx', 'solo'],
        })

// 组合行一个字节都不改：技能可见性由成员作用域的覆盖 provider 负责，不再重写 skill-filesystem。
        const latest = registered.filter((record) => record.id === 'team-architect').at(-1)
        const row = latest.definition.plugins.find((entry) => entry.id === 'skill-filesystem')
        assert.equal(row.config, undefined)
        assert.equal(latest.definition.plugins.filter((entry) => entry.id === 'skill-filesystem').length, 1)

// 这是存下来的决定，不是界面状态。
        const onDisk = JSON.parse(await readFile(roleFile(dir, 'team-architect'), 'utf8'))
        assert.deepEqual(onDisk.skills, { deny: ['pptx', 'solo'] })

// 回到 inherit：名单清空，全部技能重新可见。
        const restored = await call(routes, COMMAND_URL, 'POST', {
          action: 'set-skills',
          id: 'team-architect',
          mode: 'inherit',
          ids: ['push'],
        })
        assert.equal(restored.status, 200)
        assert.deepEqual(restored.json.state.roles[0].skills, ALL_VISIBLE)
      },
      { version: 1, roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }] },
      { home },
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('a skill this deployment does not hold is refused, not stored', async () => {
  const { home } = await skillHome()
  try {
    await withPlugin(
      async ({ routes }, dir) => {
        const refused = await call(routes, COMMAND_URL, 'POST', {
          action: 'set-skills',
          id: 'team-architect',
          mode: 'pick',
          ids: ['push', 'ghost-skill'],
        })
        assert.equal(refused.status, 400)
        assert.match(refused.json.error, /这个部署里没有技能：ghost-skill/)
// 文件与名单都没动。
        const onDisk = JSON.parse(await readFile(roleFile(dir, 'team-architect'), 'utf8'))
        assert.deepEqual(onDisk.skills ?? { deny: [] }, { deny: [] })

        const badMode = await call(routes, COMMAND_URL, 'POST', {
          action: 'set-skills',
          id: 'team-architect',
          mode: 'everything',
          ids: [],
        })
        assert.equal(badMode.status, 400)
        assert.match(badMode.json.error, /技能模式必须是 inherit 或 pick/)

        const noRole = await call(routes, COMMAND_URL, 'POST', { action: 'set-skills', id: 'team-nobody', mode: 'pick', ids: [] })
        assert.equal(noRole.status, 400)
        assert.match(noRole.json.error, /角色不存在/)
      },
      { version: 1, roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }] },
      { home },
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('极简模式 keeps its rows untouched — skills are never added to the composition', async () => {
  const { home } = await skillHome()
  try {
    await withPlugin(
      async ({ registered, routes }) => {
        const picked = await call(routes, COMMAND_URL, 'POST', {
          action: 'set-skills',
          id: 'team-architect',
          mode: 'pick',
          ids: ['push'],
        })
        assert.equal(picked.status, 200)
// 面板仍被告知这个模式本来就没有技能行，好让它照实说。
        assert.equal(picked.json.state.roles[0].skills.hasFilesystemRow, false)
        assert.equal(picked.json.state.roles[0].skills.hasToolRow, false)

// 黑名单不需要组合行：极简模式不该因为「隐藏了技能」而被塞进 skill-filesystem / tool-skill。
        const latest = registered.filter((record) => record.id === 'team-architect').at(-1)
        const ids = latest.definition.plugins.map((entry) => entry.id)
        assert.equal(ids.includes('skill-filesystem'), false)
        assert.equal(ids.includes('tool-skill'), false)
      },
      {
        version: 1,
        roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, mode: 'minimal', overrides: {} }],
      },
      { home },
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('resets clear the hidden set, and a hand-written row config stays untouched', async () => {
  const { home } = await skillHome()
  try {
    await withPlugin(
      async ({ registered, routes }) => {
        await call(routes, COMMAND_URL, 'POST', { action: 'set-skills', id: 'team-architect', mode: 'pick', ids: ['push', 'pptx'] })

// 手写的 customSkillDirs 是用户的，等同指令行：组合不得覆盖。
        await call(routes, COMMAND_URL, 'POST', {
          action: 'set-override',
          id: 'team-architect',
          row: 'skill-filesystem',
          config: { includeDefaultRoots: true, customSkillDirs: ['D:\\mine'] },
        })
        const handWritten = registered.filter((record) => record.id === 'team-architect').at(-1)
        assert.deepEqual(handWritten.definition.plugins.find((entry) => entry.id === 'skill-filesystem').config, {
          includeDefaultRoots: true,
          customSkillDirs: ['D:\\mine'],
        })

// 清掉覆盖，行还给模板（黑名单从不改这一行）。
        await call(routes, COMMAND_URL, 'POST', { action: 'clear-override', id: 'team-architect', row: 'skill-filesystem' })
        const cleared = registered.filter((record) => record.id === 'team-architect').at(-1)
        assert.equal(cleared.definition.plugins.find((entry) => entry.id === 'skill-filesystem').config, undefined)

// 「还原技能」= 清空隐藏名单，所有技能重新可见。
        const reset = await call(routes, COMMAND_URL, 'POST', { action: 'reset-item', id: 'team-architect', item: 'skills' })
        assert.equal(reset.status, 200)
        assert.deepEqual(reset.json.state.roles[0].skills, ALL_VISIBLE)

        const unknown = await call(routes, COMMAND_URL, 'POST', { action: 'reset-item', id: 'team-architect', item: 'nope' })
        assert.equal(unknown.status, 400)
        assert.match(unknown.json.error, /未知的还原项/)

// reset-role 恢复出厂态，隐藏名单也一起回空。
        const role = await call(routes, COMMAND_URL, 'POST', { action: 'reset-role', id: 'team-architect' })
        assert.equal(role.status, 200)
        assert.deepEqual(role.json.state.roles[0].skills, ALL_VISIBLE)
      },
      { version: 1, roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }] },
      { home },
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('只在成员作用域注册的技能也出现在面板清单里', async () => {
  const { home } = await skillHome()
  try {
    await withPlugin(
      async (harness) => {
// 真机上有些技能只在成员作用域里注册（preset 组合行、别的插件的 agent provider），
// 只读 root 的 list() 看不到它们，面板就会漏、也隐藏不了。
        harness.liveAgents.push({
          id: 'agent-only',
          ctx: {
            get: (name) =>
              name === 'skills'
                ? {
                    async list() {
                      return [
                        {
                          name: 'agent-only-skill',
                          description: '只在成员作用域注册',
                          path: null,
                          source: 'runtime',
                          provider: 'other-plugin',
                        },
                      ]
                    },
                  }
                : undefined,
          },
        })

        const state = await call(harness.routes, STATE_URL)
        const names = (state.json.skills.available || []).map((skill) => skill.name)
        assert.ok(names.includes('agent-only-skill'), `并集里应有成员作用域技能，实际：${names.join('、')}`)
        assert.ok(names.includes('push'), 'root 作用域的技能也还在')
      },
      { version: 1, roles: [{ id: 'team-architect', name: '架构师', description: '', order: 10, overrides: {} }] },
      { home },
      { agents: true },
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('the browser half offers the per-role skill list', async () => {
  const source = await readFile(new URL('../../lib/client.js', import.meta.url), 'utf8')
// 一块面板、一个动作、一个状态字段。
  assert.match(source, /function SkillsPanel\(/)
  assert.match(source, /h\(SkillsPanel,\s*\{/)
  assert.match(source, /skills:\s*state\.skills/)
  assert.match(source, /action:\s*'set-skills'/)
// 前端协议不变：勾选仍是 mode+ids，黑名单换算留在宿主侧。
  assert.match(source, /onSet\(\{\s*mode:\s*'pick'/)
// 标题右边那格是全选（半选 = 只勾了一部分），不是模式开关。
  assert.match(source, /const onBulk = \(on\) =>/)
  assert.match(source, /node\.indeterminate = pick && chosen\.size > 0 && !allChosen/)
// 它挂在能力行里、紧跟 MCP 那一块后面（同一层）。
  assert.ok(source.indexOf('h(McpPanel, {') < source.indexOf('h(SkillsPanel, {'))
// 两种诚实的边界都写明，不藏。
  assert.match(source, /hasFilesystemRow === false/)
  assert.match(source, /skillsGlobal/)
  assert.match(source, /这个角色跟随模式默认（不筛选）/)
})
