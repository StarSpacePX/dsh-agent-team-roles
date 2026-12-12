/** 成员模型在宣告期安装：这些用例钉住它认的是这次创建的 childId，而不是名字或共享变量。 */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'

import { INSTRUCTION_ROW_ID } from '../lib/deployment.js'
import { withInstructionHome } from '../lib/roles.js'
import { rosterText } from '../lib/team-roster.js'
import { call, withPlugin } from './support/harness.mjs'

const STATE_URL = '/api/dsh-agent-team-roles/state'
const COMMAND_URL = '/api/dsh-agent-team-roles/command'

/** withPlugin 的 call() 设不了请求头，而 D2 整件事就是一个请求头，所以这里直接打注册的路由。 */
async function hitState(harness, headers = {}) {
  const route = harness.routes.get(`exact ${STATE_URL}`)
  assert.ok(route, '/state 路由没注册')
  const request = {
    method: 'GET',
    url: STATE_URL,
    headers,
    async *[Symbol.asyncIterator]() {},
  }
  /** @type {any} */
  const response = {
    status: 0,
    headers: null,
    payload: '',
    writeHead(status, head) {
      response.status = status
      response.headers = head
    },
    end(payload) {
      response.payload = payload ?? ''
    },
  }
  await route.handler(request, response)
  return { status: response.status, headers: response.headers, body: response.payload }
}

test('D2: GET /state 带 ETag，两次调用正文逐字相同', async () => {
  await withPlugin(async (harness) => {
    const first = await hitState(harness)
    assert.equal(first.status, 200)
    assert.match(String(first.headers.etag ?? ''), /^W\/"[0-9a-f]{40}"$/)
    assert.equal(first.headers['cache-control'], 'no-cache')
    assert.ok(JSON.parse(first.body).dir, '正文仍然是一份完整状态')

    const second = await hitState(harness)
    assert.equal(second.status, 200)
    assert.equal(second.headers.etag, first.headers.etag)
    assert.equal(second.body, first.body)
  })
})

test('D2: If-None-Match 命中回 304 且不带正文，不匹配仍回 200', async () => {
  await withPlugin(async (harness) => {
    const first = await hitState(harness)

    const cached = await hitState(harness, { 'if-none-match': first.headers.etag })
    assert.equal(cached.status, 304)
    assert.equal(cached.body, '', '304 不能带正文')
    assert.equal(cached.headers.etag, first.headers.etag)

    const stale = await hitState(harness, { 'if-none-match': 'W/"0000000000000000000000000000000000000000"' })
    assert.equal(stale.status, 200)
    assert.equal(stale.body, first.body)
  })
})

test('D2: 走一次 /command 之后缓存作废，ETag 跟着变', async () => {
  await withPlugin(async (harness) => {
    const first = await hitState(harness)
    const before = JSON.parse(first.body).hideChatTab

    const posted = await call(harness.routes, COMMAND_URL, 'POST', {
      action: 'set-hide-chat-tab',
      enabled: !before,
    })
    assert.equal(posted.status, 200)

    const after = await hitState(harness)
    assert.equal(after.status, 200)
    assert.equal(JSON.parse(after.body).hideChatTab, !before)
    assert.notEqual(after.headers.etag, first.headers.etag, '写过的命令必须让 ETag 变')
  })
})

test('D2: 有人直接改 notes.json，缓存也要作废', async () => {
  await withPlugin(async (harness, dir) => {
    const first = await hitState(harness)
    const notes = JSON.parse(first.body).notes
    const key = Object.keys(notes.values)[0]
    assert.ok(key, '状态里应该至少有一条说明书')

    await writeFile(path.join(dir, 'notes.json'), JSON.stringify({ [key]: 'D2-外部改的' }), 'utf8')

    const after = await hitState(harness)
    assert.notEqual(after.headers.etag, first.headers.etag, '磁盘改过的文件必须让 ETag 变')
    assert.equal(JSON.parse(after.body).notes.values[key], 'D2-外部改的')
  })
})

/** 「两份 AGENTS.md」只在 override 失效时出现：角色目录就住在 ~/.dsh 里，同目录候选与 user-global 候选
 * 指向同一位置，上游跨目录不去重，一旦让位就是同一份内容注入两遍。
 * 这里锁住让位的条件：只有**指向别处**的 dshHome 才让位。 */
test('D4: dshHome 只在指向别处时让位，null / 空串仍然走角色目录 override', () => {
  const roleHome = path.join('C:', 'data', 'team-a')

  // 用户明确指到别处 → 一个字都不改（连对象身份都不变）
  const pinned = { [INSTRUCTION_ROW_ID]: { config: { dshHome: 'D:/other-home' } } }
  assert.equal(withInstructionHome(pinned, roleHome), pinned)

  // null / 空串是 applyConfig 的「删掉这个键」，不是「别再写这个键」
  // 放它赢就等于把同一份 AGENTS.md 交给上游注入两遍。
  for (const value of [null, undefined, '', '   ']) {
    const overrides = { [INSTRUCTION_ROW_ID]: { config: { dshHome: value } } }
    const next = withInstructionHome(overrides, roleHome)
    assert.equal(
      next[INSTRUCTION_ROW_ID].config.dshHome,
      roleHome,
      `dshHome=${JSON.stringify(value)} 不该挡住 override`,
    )
  }

  // 行不存在也要能造出来，且行的其它 config 键一个不丢
  const kept = withInstructionHome({ [INSTRUCTION_ROW_ID]: { config: { maxBytes: 4096 } } }, roleHome)
  assert.equal(kept[INSTRUCTION_ROW_ID].config.maxBytes, 4096)
  assert.equal(kept[INSTRUCTION_ROW_ID].config.dshHome, roleHome)

  // home 为空 = 「按原样别动」，这是调用方的意思，不是我们的
  assert.equal(withInstructionHome(pinned, ''), pinned)
  assert.equal(withInstructionHome(pinned, '   '), pinned)
})
