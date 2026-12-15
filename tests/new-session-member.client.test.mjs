/** 第三子插件客户端：接管官方「新建会话」动作 → 弹成员候选 → 选角色整套建 / 默认原样 / 取消不建。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { installNewSessionPicker } from '../src/client/new-session/index.js'
import { recentWorkspaceId, waitForSession } from '../src/client/new-session/flow.js'
import { T } from '../src/client/tokens.js'
import { byAction, byRole, createFakeDocument, textOf } from './support/fake-dom.mjs'

const NEW_SESSION_URL = '/api/dsh-agent-team-roles/new-session'
const CANDIDATES = [
  { presetId: 'team-select', memberName: 'select', name: '探查员', color: '#1D4ED8' },
  { presetId: 'team-devtest', memberName: 'devtest', name: '开发测试', color: '#0F766E' },
]

const sleep = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

const memberButtons = (document) => byRole(document.body, 'member-candidate')
const memberButton = (document, presetId) =>
  memberButtons(document).find((node) => node.attributes.get('data-preset-id') === presetId)

// ---- 假客户端环境 ----

function createSessionsStore(initial = {}) {
  let snapshot = { phase: 'ready', byId: { ...initial }, ids: Object.keys(initial) }
  const listeners = new Set()
  return {
    list: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    addSession(sessionId, fields = {}) {
      snapshot = {
        ...snapshot,
        byId: { ...snapshot.byId, [sessionId]: { sessionId, updatedAt: Date.now(), ...fields } },
        ids: [...snapshot.ids, sessionId],
      }
      for (const listener of [...listeners]) listener()
    },
    subscriberCount: () => listeners.size,
  }
}

const jsonReply = (status, payload) => ({
  ok: status >= 200 && status < 300,
  status,
  async json() { return payload },
})

async function createEnv(options = {}) {
  const document = createFakeDocument()
  const sessions = createSessionsStore(options.sessions ?? {})
  const workspaceItems = options.workspaces ?? [
    { workspaceId: 'ws-1', path: 'C:/p1', sessionIds: [], createdAt: '2026-01-01T00:00:00Z' },
  ]
  const workspaces = {
    list: { getSnapshot: () => ({ phase: 'ready', items: workspaceItems, archivedSessionIds: [] }) },
  }
  const opened = []
  const originals = []
  const uiWorkspace = {
    startSession(...args) { originals.push(args) },
    openSession(sessionId) { opened.push(sessionId) },
  }
  const originalStartSession = uiWorkspace.startSession
  const services = { workspaces }
  if (options.currentSessionId !== undefined) {
    services.uiSession = { adapter: { current: { getSnapshot: () => ({ key: options.currentSessionId }) } } }
  }
  const disposers = []
  const ctx = {
    sessions,
    get(name) { return services[name] },
    inject(dependencies, callback) {
      const scoped = {}
      for (const dependency of dependencies) {
        if (dependency === 'uiWorkspace') scoped.uiWorkspace = uiWorkspace
        else scoped[dependency] = services[dependency]
      }
      if (dependencies.some((dependency) => scoped[dependency] === undefined)) return undefined
      scoped.effect = (setup) => {
        const dispose = setup()
        if (typeof dispose === 'function') disposers.push(dispose)
        return dispose
      }
      return callback(scoped)
    },
  }
  installNewSessionPicker(ctx)

  const handlers = {
    candidates: options.candidates ?? { candidates: CANDIDATES },
    create: options.create ?? ((body) => ({ sessionId: 'session-new', agentPreset: body.roleId, roleId: body.roleId })),
  }
  const requests = []
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method ?? 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    requests.push({ url: String(url), method, body })
    if (String(url) !== NEW_SESSION_URL) throw new Error(`unexpected fetch ${method} ${url}`)
    if (method === 'GET') {
      const reply = handlers.candidates
      return reply && reply.__status !== undefined ? jsonReply(reply.__status, reply.payload) : jsonReply(200, reply)
    }
    const reply = await handlers.create(body)
    return reply && reply.__status !== undefined ? jsonReply(reply.__status, reply.payload) : jsonReply(200, reply)
  }
  return {
    document,
    sessions,
    uiWorkspace,
    originalStartSession,
    originals,
    opened,
    disposers,
    requests,
    handlers,
    setHandlers(next) { Object.assign(handlers, next) },
    fetch: fetchImpl,
  }
}

/** 在假 document + 假 fetch 下跑一段用例，结束后还原全局。 */
async function withEnv(options, run) {
  const env = await createEnv(options)
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  globalThis.document = env.document
  globalThis.fetch = env.fetch
  try {
    await run(env)
  } finally {
    for (const dispose of env.disposers) dispose()
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
    if (previousFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = previousFetch
  }
}

// ---- 用例 ----

test('点新建弹成员列表；选角色 → 这一次按角色建会话，等会话出现后切过去', async () => {
  await withEnv({ currentSessionId: 's-cur', workspaces: [
    { workspaceId: 'ws-1', path: 'C:/p1', sessionIds: ['s-cur'], createdAt: '2026-01-01T00:00:00Z' },
    { workspaceId: 'ws-2', path: 'C:/p2', sessionIds: [], createdAt: '2026-02-01T00:00:00Z' },
  ] }, async (env) => {
    env.sessions.addSession('s-cur')
    env.uiWorkspace.startSession()
    await sleep()

// 点新建先弹候选：还没有创建请求，官方原函数也没被调。
    assert.equal(env.requests.length, 1)
    assert.equal(env.requests[0].method, 'GET')
    assert.equal(memberButtons(env.document).length, 2)
    assert.deepEqual(memberButtons(env.document).map((node) => node.attributes.get('data-preset-id')), ['team-select', 'team-devtest'])
    assert.equal(byAction(env.document, 'default').length, 1)
    assert.equal(byAction(env.document, 'cancel').length, 1)
    assert.equal(env.originals.length, 0)

// 选第一个成员：POST 带上当前会话所在工作区与该角色的 preset id。
    memberButton(env.document, 'team-select').click()
    await sleep()
    assert.equal(env.requests.length, 2)
    assert.deepEqual(env.requests[1], {
      url: NEW_SESSION_URL,
      method: 'POST',
      body: { workspaceId: 'ws-1', roleId: 'team-select' },
    })

// 宿主还没把新会话发到客户端列表：在等，不切过去，弹窗也不关。
    assert.deepEqual(env.opened, [])
    assert.ok(byRole(env.document, 'new-session-dialog').length === 1, '等待会话出现期间弹窗应保持打开')
    assert.match(byRole(env.document, 'status')[0].textContent, /正在创建会话/)

// 会话出现在列表里 → 切到它，弹窗关闭，官方原函数一次都没调。
    env.sessions.addSession('session-new')
    await sleep()
    assert.deepEqual(env.opened, ['session-new'])
    assert.equal(env.document.body.children.length, 0)
    assert.equal(env.originals.length, 0)
    assert.equal(env.sessions.subscriberCount(), 0)
  })
})

test('工作区行 + 自带工作区：POST 用给定的工作区，不按当前会话算', async () => {
  await withEnv({ currentSessionId: 's-cur', workspaces: [
    { workspaceId: 'ws-1', path: 'C:/p1', sessionIds: ['s-cur'], createdAt: '2026-01-01T00:00:00Z' },
    { workspaceId: 'ws-2', path: 'C:/p2', sessionIds: [], createdAt: '2026-02-01T00:00:00Z' },
  ] }, async (env) => {
    env.sessions.addSession('s-cur')
    env.uiWorkspace.startSession('ws-2')
    await sleep()
    memberButton(env.document, 'team-devtest').click()
    await sleep()
    assert.deepEqual(env.requests[1].body, { workspaceId: 'ws-2', roleId: 'team-devtest' })
    env.sessions.addSession('session-new')
    await sleep()
    assert.deepEqual(env.opened, ['session-new'])
  })
})

test('没有当前会话时，角色会话落到最近工作区', async () => {
  await withEnv({ workspaces: [
    { workspaceId: 'ws-old', path: 'C:/old', sessionIds: ['s-old'], createdAt: '2025-01-01T00:00:00Z' },
    { workspaceId: 'ws-recent', path: 'C:/recent', sessionIds: ['s-recent'], createdAt: '2025-01-01T00:00:00Z' },
    { workspaceId: 'ws-empty', path: 'C:/empty', sessionIds: [], createdAt: '2025-06-01T00:00:00Z' },
  ] }, async (env) => {
    env.sessions.addSession('s-old', { updatedAt: Date.parse('2026-01-01T00:00:00Z') })
    env.sessions.addSession('s-recent', { updatedAt: Date.parse('2026-02-01T00:00:00Z') })
    env.uiWorkspace.startSession()
    await sleep()
    memberButton(env.document, 'team-select').click()
    await sleep()
    assert.deepEqual(env.requests[1].body, { workspaceId: 'ws-recent', roleId: 'team-select' })
    env.sessions.addSession('session-new')
    await sleep()
  })
})

test('选默认：关窗后原样调回官方 startSession（带原参数），不发创建请求', async () => {
  await withEnv({}, async (env) => {
    env.uiWorkspace.startSession('ws-1', { clearPreviousDraft: false })
    await sleep()
    byAction(env.document, 'default')[0].click()
    await sleep()
    assert.equal(env.document.body.children.length, 0)
    assert.equal(env.requests.filter((item) => item.method === 'POST').length, 0)
    assert.deepEqual(env.originals, [['ws-1', { clearPreviousDraft: false }]])
    assert.deepEqual(env.opened, [])
  })
})

test('取消 / Esc：什么都不建，官方原函数不调用', async () => {
  await withEnv({}, async (env) => {
    env.uiWorkspace.startSession()
    await sleep()
    byAction(env.document, 'cancel')[0].click()
    await sleep()
    assert.equal(env.document.body.children.length, 0)
    assert.equal(env.originals.length, 0)
    assert.equal(env.requests.filter((item) => item.method === 'POST').length, 0)

// Esc 同样取消；关掉之后再次点新建还能再弹。
    env.uiWorkspace.startSession()
    await sleep()
    assert.equal(memberButtons(env.document).length, 2)
    env.document.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} })
    await sleep()
    assert.equal(env.document.body.children.length, 0)
    assert.equal(env.originals.length, 0)

    env.uiWorkspace.startSession()
    await sleep()
    assert.equal(memberButtons(env.document).length, 2)
    byAction(env.document, 'cancel')[0].click()
  })
})

test('第三子插件被关（路由 404）：点新建原样走官方，不弹窗', async () => {
  await withEnv({ candidates: { __status: 404, payload: {} } }, async (env) => {
    env.uiWorkspace.startSession('ws-1')
    await sleep()
    assert.equal(env.requests.length, 1)
    assert.equal(env.document.body.children.length, 0)
    assert.deepEqual(env.originals, [['ws-1', undefined]])
  })
})

test('带 prompt 或已指定预设的调用不拦：直接原样转发官方', async () => {
  await withEnv({}, async (env) => {
    env.uiWorkspace.startSession('ws-1', { prompt: '帮我看看' })
    env.uiWorkspace.startSession('ws-1', { agentPreset: 'standard' })
    await sleep()
    assert.equal(env.requests.length, 0)
    assert.equal(env.document.body.children.length, 0)
    assert.deepEqual(env.originals, [
      ['ws-1', { prompt: '帮我看看' }],
      ['ws-1', { agentPreset: 'standard' }],
    ])
  })
})

test('弹窗打开期间再点新建：不叠第二个弹窗、不重复发候选请求', async () => {
  await withEnv({}, async (env) => {
    env.uiWorkspace.startSession()
    env.uiWorkspace.startSession()
    await sleep()
    assert.equal(env.requests.length, 1)
    assert.equal(byRole(env.document, 'new-session-dialog').length, 1)
    byAction(env.document, 'cancel')[0].click()
  })
})

test('创建失败：错误留在弹窗里可重试，不切会话；换一个成员重试成功', async () => {
  await withEnv({ create: (body) => (body.roleId === 'team-select'
    ? { __status: 400, payload: { error: '工作区不存在：ws-1' } }
    : { sessionId: 'session-retry', agentPreset: body.roleId, roleId: body.roleId }) }, async (env) => {
    env.uiWorkspace.startSession('ws-1')
    await sleep(20)
    memberButton(env.document, 'team-select').click()
    await sleep(20)

    assert.deepEqual(env.opened, [])
    assert.equal(byRole(env.document, 'new-session-dialog').length, 1)
    const status = byRole(env.document, 'status')[0]
    assert.match(status.textContent, /工作区不存在：ws-1/)
    assert.equal(status.style.color, T.error)

// 出错后按钮恢复可点：换第二个成员重试。
    memberButton(env.document, 'team-devtest').click()
    await sleep()
    env.sessions.addSession('session-retry')
    await sleep()
    assert.deepEqual(env.opened, ['session-retry'])
    assert.equal(env.document.body.children.length, 0)
  })
})

test('读候选失败：弹出错误提示窗，不调官方原函数', async () => {
  await withEnv({ candidates: { __status: 400, payload: { error: '角色索引坏了' } } }, async (env) => {
    env.uiWorkspace.startSession('ws-1')
    await sleep()
    assert.equal(env.originals.length, 0)
    assert.match(textOf(env.document.body), /读取成员候选失败：角色索引坏了/)
    byAction(env.document, 'close')[0].click()
    await sleep()
    assert.equal(env.document.body.children.length, 0)
  })
})

test('卸载后把 uiWorkspace.startSession 原样还回去', async () => {
  await withEnv({}, async (env) => {
    for (const dispose of env.disposers) dispose()
    assert.equal(env.uiWorkspace.startSession, env.originalStartSession)
  })
})

test('waitForSession：超时明确报错，不无限等', async () => {
  const sessions = createSessionsStore()
  await assert.rejects(
    waitForSession(sessions, 'session-missing', 20),
    /会话 session-missing 创建后没有出现在会话列表里/,
  )
  assert.equal(sessions.subscriberCount(), 0)
})

test('recentWorkspaceId：取最新会话所在工作区；没会话用工作区 createdAt', () => {
  const workspaces = [
    { workspaceId: 'ws-a', sessionIds: ['s1'], createdAt: '2026-01-01T00:00:00Z' },
    { workspaceId: 'ws-b', sessionIds: ['s2'], createdAt: '2026-01-01T00:00:00Z' },
    { workspaceId: 'ws-c', sessionIds: [], createdAt: '2027-01-01T00:00:00Z' },
  ]
  const sessions = {
    s1: { updatedAt: 500 },
    s2: { updatedAt: 400 },
  }
  assert.equal(recentWorkspaceId(workspaces, sessions), 'ws-c')
  assert.equal(recentWorkspaceId(workspaces.slice(0, 2), sessions), 'ws-a')
})
