/** 上限与平台门：工具网关、平台门期望值、1 MB 请求体上限。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import { apply } from '../../lib/index.js'
import { NAMES } from '../../lib/names.js'
import { DEFAULT_MODE, resolveGate } from '../../lib/template.js'
import { createHarness, call, withPlugin } from '../support/harness.mjs'
import path from 'node:path'
import { withHome, fakeTools, COMMAND_URL, BASH_DISABLED_ON, expectedBashDisabled } from '../support/plugin-fixtures.mjs'

test('the tool gateway hands its deny list to tools.restrict()', () => {
  const restrictCalls = []
  const harness = createHarness({ tools: fakeTools(['list_agents', 'pwsh', 'run_code'], restrictCalls) })

// 直接走 apply() 的网关分支：gateConfig() 一见到 toolGate 就只装这个网关并 return，所以不需要角色目录、也不落任何文件。
  apply(harness.ctx, { toolGate: { deny: ['list_agents', 'ghost-tool', 'run_code'] } })

// ghost-tool 没注册、run_code 是 registry 拒绝隐藏的那一个——两个都不该出现在 deny 里。
  assert.deepEqual(restrictCalls.map((call) => call.deny), [['list_agents']])
  assert.equal(restrictCalls[0].disposed, false)

// 卸载时要把 registry 还给我们的 disposer 真的调一次。
  assert.equal(harness.effects.length, 1)
  harness.effects[0].dispose()
  assert.equal(restrictCalls[0].disposed, true)
})

test('the MCP gateway expands a server name into tool names for restrict()', () => {
  const restrictCalls = []
  const harness = createHarness({
    tools: fakeTools(
      ['mcp__github__create_issue', 'mcp__github__list_issues', 'mcp__context7__query-docs', 'list_agents'],
      restrictCalls,
    ),
  })

// 用户填的是服务名（github），进 registry 的必须是 mcp__github__ 前缀下的确切工具名。
  apply(harness.ctx, { mcpGate: { deny: ['github', 'ghost-server'] } })

  assert.deepEqual(restrictCalls.map((call) => call.deny), [
    ['mcp__github__create_issue', 'mcp__github__list_issues'],
  ])
})
//#endregion

//#region 平台门的期望值写死，并且逐平台钉住

test('the platform gate resolves per platform, not per host', async () => {
  const snapshot = JSON.parse(
    await readFile(new URL(`../fixtures/presets/${DEFAULT_MODE}.plugins.json`, import.meta.url), 'utf8'),
  )
  const bash = snapshot.plugins.find((row) => row.id === 'tool-bash')
  const pwsh = snapshot.plugins.find((row) => row.id === 'tool-pwsh')

// 直接读 shipped 快照里的门、在多平台上各钉一次：只在本机平台比较，门写反或写成 !== '/linux' 这类「本机仍然对」的错就看不见。
  assert.equal(resolveGate(bash.disabled, 'win32'), true)
  assert.equal(resolveGate(bash.disabled, 'linux'), false)
  assert.equal(resolveGate(bash.disabled, 'darwin'), false)
  assert.equal(resolveGate(pwsh.disabled, 'win32'), false)
  assert.equal(resolveGate(pwsh.disabled, 'linux'), true)

// 快照必须和 BASH_DISABLED_ON 这张「部署事实」表一致，否则两处会各说各话。
  assert.equal(resolveGate(bash.disabled, 'win32'), BASH_DISABLED_ON.win32)
  assert.equal(resolveGate(bash.disabled, 'linux'), BASH_DISABLED_ON.linux)
  assert.equal(resolveGate(bash.disabled, 'darwin'), BASH_DISABLED_ON.darwin)

// 本机渲染出来的值也走同一张表。
  assert.equal(expectedBashDisabled(), BASH_DISABLED_ON[process.platform])
})
//#endregion

//#region 1 MB 请求体上限（BODY_LIMIT）

test('a request body over the 1 MB cap is refused with 413 and changes nothing', async () => {
  await withHome(async (home) => {
    await withPlugin(
      async ({ routes }, dir) => {
        const created = await call(routes, COMMAND_URL, 'POST', { action: 'create-role', name: 'Big' })
        assert.equal(created.status, 200)

// 整个数据目录的字节快照：不假设索引文件叫什么，也不假设一次 create-role 写出哪几个文件（store.upsert() 只写 <dir>/<id>/role.json，索引 roles.json 走另一条路径）。
// 日志目录不算数据：413 被拒时插件必须留痕，日志文件本来就会变；断言的是角色数据一个字节都不动。
        const snapshot = async () => {
          const files = {}
          for (const name of (await readdir(dir, { recursive: true })).sort()) {
            // 日志目录可能落在数据目录里的任意层级，按段判断而不是只看开头。
            if (String(name).split(path.sep).includes(NAMES.logDir)) continue
            const full = path.join(dir, name)
            if ((await stat(full)).isDirectory()) continue
            files[name] = (await readFile(full)).toString('base64')
          }
          return files
        }

        const before = await snapshot()
        assert.ok(Object.keys(before).length > 0, '先确认真的落了盘，否则「没改盘」是空断言')

// 超过 BODY_LIMIT（1_000_000 字节）一个字节：readJson() 在拼 body 时就拒绝，走不到 JSON.parse，更走不到 mutate()——所以盘上一个字节都不该动。
        const response = await call(routes, COMMAND_URL, 'POST', {
          action: 'set-switches',
          id: 'team-big',
          rows: { persona: false },
          filler: 'x'.repeat(1_000_001),
        })

        assert.equal(response.json.error, '请求体过大')
        assert.equal(response.status, 413)
        assert.deepEqual(await snapshot(), before)
      },
      undefined,
      { home },
    )
  })
})
//#endregion
