/** 第三子插件（新建会话先选成员）宿主侧：候选映射、按角色整套建会话、路由错误与开关语义。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { apply } from '../lib/new-session-member/index.js'
import { candidatesFromRoles } from '../lib/new-session-member/candidates.js'
import { call } from './support/harness.mjs'

const ROUTE = '/api/dsh-agent-team-roles/new-session'

/** 一台最小假宿主：只提供第三子插件会碰到的服务，记录它被怎么调用。 */
function createThirdHarness({ rolesDir, workspacePath, resolveError = null, attachError = null, omit = [] }) {
  const routes = new Map()
  const effects = []
  const calls = { resolve: [], mount: [], create: [], attach: [], on: [] }
  const webServer = {
    register(route) {
      const key = `${route.kind} ${route.path}`
      if (routes.has(key)) throw new Error(`Duplicate route: ${key}`)
      routes.set(key, route)
      return () => routes.delete(key)
    },
  }
  const workspace = {
    id: 'ws-1',
    path: workspacePath,
    sessionIds: [],
    attachSession: async (sessionId) => {
      calls.attach.push(sessionId)
      if (attachError !== null) throw new Error(attachError)
    },
  }
  const state = {
    selection: { provider: 'deepseek', model: 'default-model', reasoningEffort: 'medium' },
  }
  const services = {
    webServer,
    workspaceRegistry: { get: (id) => (id === 'ws-1' ? workspace : undefined) },
    agentPresets: {
      async resolve(id) {
        calls.resolve.push(id)
        if (resolveError !== null) throw new Error(resolveError)
        return { id }
      },
      async mount(agentCtx, id) {
        calls.mount.push(id)
      },
    },
    agents: {
      async create(request) {
        calls.create.push(request)
        return { agent: { id: request.sessionId } }
      },
    },
    agentDefaultModel: {
      currentSelection: () => state.selection,
    },
  }
  for (const name of omit) delete services[name]

  const loader = {
    entries: () => [{ options: { name: 'dsh-agent-team-roles', config: { dir: rolesDir, prefix: 'team-' } } }],
  }
  const ctx = {
    loader,
    get: (name) => services[name],
    inject(dependencies, callback) {
      if (dependencies.some((dependency) => services[dependency] === undefined)) return undefined
      const child = { ...services, effect: (setup) => { const dispose = setup(); effects.push(dispose); return dispose } }
      return callback(child)
    },
  }
  apply(ctx, {})
  return { routes, calls, state, workspace, effects }
}

/** 临时角色目录：两个正常角色（一个配模型、一个没配）+ 一个坏角色。 */
async function withRoles(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'team-new-session-'))
  const rolesDir = path.join(root, 'roles')
  const workspacePath = path.join(root, 'project')
  await mkdir(path.join(rolesDir, 'team-select'), { recursive: true })
  await mkdir(path.join(rolesDir, 'team-devtest'), { recursive: true })
  await mkdir(path.join(rolesDir, 'team-broken'), { recursive: true })
  await writeFile(path.join(rolesDir, 'roles.json'), JSON.stringify({ version: 2, settings: {} }), 'utf8')
  await writeFile(
    path.join(rolesDir, 'team-select', 'role.json'),
    JSON.stringify({
      id: 'team-select',
      name: '探查员',
      description: '',
      order: 10,
      mode: 'standard',
      overrides: {},
      model: { provider: 'deepseek', model: 'deepseek-v3', reasoningEffort: 'high' },
      color: '#1D4ED8',
    }),
    'utf8',
  )
  await writeFile(
    path.join(rolesDir, 'team-devtest', 'role.json'),
    JSON.stringify({ id: 'team-devtest', name: '开发测试', order: 20, mode: 'standard', color: '#0F766E' }),
    'utf8',
  )
  await writeFile(path.join(rolesDir, 'team-broken', 'role.json'), '{not json', 'utf8')
  try {
    await run({ rolesDir, workspacePath })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('candidatesFromRoles maps valid roles only, with member name and stable color', () => {
  const roles = [
    { id: 'team-select', name: '探查员', color: '#1D4ED8' },
    { id: 'team-broken', name: '', invalid: true },
    { id: 'team-devtest', name: '开发测试' },
  ]
  const list = candidatesFromRoles(roles, { prefix: 'team-' })
  assert.deepEqual(list.map((item) => item.presetId), ['team-select', 'team-devtest'])
  assert.deepEqual(list[0], { presetId: 'team-select', memberName: 'select', name: '探查员', color: '#1D4ED8' })
  assert.equal(list[1].memberName, 'devtest')
  assert.match(list[1].color, /^#[0-9A-F]{6}$/)
})

test('GET new-session returns role candidates from the role store', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes } = createThirdHarness({ rolesDir, workspacePath })
    const response = await call(routes, ROUTE, 'GET')
    assert.equal(response.status, 200)
    assert.deepEqual(response.json.candidates, [
      { presetId: 'team-select', memberName: 'select', name: '探查员', color: '#1D4ED8' },
      { presetId: 'team-devtest', memberName: 'devtest', name: '开发测试', color: '#0F766E' },
    ])
  })
})

test('POST new-session creates the session with role preset and role model in one creation', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes, calls, workspace } = createThirdHarness({ rolesDir, workspacePath })
    const response = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1', roleId: 'team-select' })
    assert.equal(response.status, 200)
    assert.match(response.json.sessionId, /^session-/)
    assert.equal(response.json.agentPreset, 'team-select')
    assert.equal(response.json.roleId, 'team-select')

    assert.deepEqual(calls.resolve, ['team-select'])
    assert.equal(calls.create.length, 1)
    const request = calls.create[0]
    assert.equal(request.sessionId, response.json.sessionId)
    assert.deepEqual(request.meta, { cwd: workspacePath, agentPreset: 'team-select' })
    assert.deepEqual(request.agentOptions, {
      provider: 'deepseek',
      model: 'deepseek-v3',
      reasoningEffort: 'high',
    })
    assert.equal(typeof request.setup, 'function')
    assert.deepEqual(calls.attach, [response.json.sessionId])
    assert.deepEqual(workspace.sessionIds, [])

// setup 的顺序与官方 composeAgent 一致：先装模型选择，再挂角色预设。
    const events = []
    const agentCtx = {
      on: (type) => {
        events.push(`on:${type}`)
        calls.on.push(type)
        return () => {}
      },
    }
    const originalMount = calls.mount.length
    await request.setup(agentCtx)
    assert.deepEqual(events, ['on:agent/pre-step'])
    assert.equal(calls.mount.length, originalMount + 1)
    assert.equal(calls.mount[originalMount], 'team-select')
  })
})

test('POST new-session follows the deployment default model when the role sets none', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes, calls, state } = createThirdHarness({ rolesDir, workspacePath })
    const response = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1', roleId: 'team-devtest' })
    assert.equal(response.status, 200)
    const options = calls.create[0].agentOptions
// 官方同款 getter：读取时才取默认模型，默认切换后跟着走。
    assert.equal(options.provider, 'deepseek')
    assert.equal(options.model, 'default-model')
    assert.equal(options.reasoningEffort, 'medium')
    state.selection = { provider: 'openai', model: 'next-default', reasoningEffort: undefined }
    assert.equal(options.provider, 'openai')
    assert.equal(options.model, 'next-default')
    assert.equal(options.reasoningEffort, undefined)
  })
})

test('POST new-session rejects unknown role, unknown workspace and missing fields explicitly', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes, calls } = createThirdHarness({ rolesDir, workspacePath })
    const unknownRole = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1', roleId: 'team-nope' })
    assert.equal(unknownRole.status, 400)
    assert.match(unknownRole.json.error, /角色不存在/)

    const unknownWorkspace = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-nope', roleId: 'team-select' })
    assert.equal(unknownWorkspace.status, 400)
    assert.match(unknownWorkspace.json.error, /工作区不存在/)

    const missing = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1' })
    assert.equal(missing.status, 400)
    assert.match(missing.json.error, /缺少 roleId/)

    const wrongMethod = await call(routes, ROUTE, 'PUT')
    assert.equal(wrongMethod.status, 405)

    assert.equal(calls.create.length, 0)
  })
})

test('POST new-session reports a role preset that is not currently available', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes, calls } = createThirdHarness({
      rolesDir,
      workspacePath,
      resolveError: 'Unknown agent preset: team-select',
    })
    const response = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1', roleId: 'team-select' })
    assert.equal(response.status, 400)
    assert.match(response.json.error, /角色「探查员」的预设 team-select 当前不可用/)
    assert.equal(calls.create.length, 0)
  })
})

test('POST new-session reports an attach failure instead of claiming success', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes } = createThirdHarness({ rolesDir, workspacePath, attachError: 'boom' })
    const response = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1', roleId: 'team-select' })
    assert.equal(response.status, 400)
    assert.match(response.json.error, /已创建，但挂到工作区 ws-1 失败：boom/)
  })
})

test('a deployment without the default model service refuses a role that follows defaults', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes } = createThirdHarness({ rolesDir, workspacePath, omit: ['agentDefaultModel'] })
    const response = await call(routes, ROUTE, 'POST', { workspaceId: 'ws-1', roleId: 'team-devtest' })
    assert.equal(response.status, 503)
    assert.match(response.json.error, /默认模型服务/)
  })
})

test('the third plugin refuses to load without the main plugin row', async () => {
  const ctx = {
    loader: { entries: () => [] },
    get: () => undefined,
    inject() {},
  }
  assert.throws(() => apply(ctx, {}), /找不到主插件行/)
})

test('role store is re-read on every request so a just-edited role is reflected', async () => {
  await withRoles(async ({ rolesDir, workspacePath }) => {
    const { routes } = createThirdHarness({ rolesDir, workspacePath })
    const first = await call(routes, ROUTE, 'GET')
    assert.equal(first.json.candidates.length, 2)
    await mkdir(path.join(rolesDir, 'team-fresh'), { recursive: true })
    await writeFile(
      path.join(rolesDir, 'team-fresh', 'role.json'),
      JSON.stringify({ id: 'team-fresh', name: '新角色', order: 30, mode: 'standard', color: '#B91C1C' }),
      'utf8',
    )
    const second = await call(routes, ROUTE, 'GET')
    assert.deepEqual(second.json.candidates.map((item) => item.presetId), ['team-select', 'team-devtest', 'team-fresh'])
  })
})
