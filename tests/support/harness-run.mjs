/** 在假 Cordis 上下文上跑用例的工具：起插件、调路由、等启动、读日志。
 * 测试只 import 汇聚文件 harness.mjs，不要直接引用这里。 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { apply } from '../../lib/index.js'
import { pathsFor } from '../../lib/names.js'
import { createHarness } from './harness-core.mjs'
/** 读插件自己的日志（`<DSH_HOME>/agent-team-roles/log/agent-team-roles.log`）。
 * 插件日志只写文件，所以断言日志的测试统一从这里读，形状与旧的 `harness.log` 一致。
 * @param {string} home @returns {Promise<{ level: string, message: string }[]>} */
async function readPluginLog(home) {
  try {
    const text = await readFile(pathsFor({ home }).logFile, 'utf8')
    return text
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => {
        const matched = /^\S+ (\w+) (.*)$/.exec(line)
        if (matched === null) return { level: '', message: line }
        return { level: matched[1].toLowerCase(), message: matched[2] }
      })
  } catch {
    return []
  }
}

/** 让插件启动时的 fire-and-forget promise 跑完：它最后一行会记「角色已就绪」或「初始化失败」。
 * 插件日志只写自己的文件（`<DSH_HOME>/agent-team-roles/log/agent-team-roles.log`），所以这里读文件，不看宿主通道。
 * 等固定轮数不可靠——收养迁移角色会在首次注册前做真文件 I/O。
 * @param {string} home 本次测试的 DSH_HOME @returns {Promise<void>} */
async function settle(home) {
  const file = pathsFor({ home }).logFile
  const finished = async () => {
    try {
      return /角色已就绪|初始化失败/.test(await readFile(file, 'utf8'))
    } catch {
      return false
    }
  }
  for (let turn = 0; turn < 1000; turn += 1) {
    if (await finished()) {
      // One more turn, so anything queued behind the log line can drain.
      await new Promise((resolve) => setTimeout(resolve, 0))
      return
    }
    await new Promise((resolve) => setTimeout(resolve, turn < 20 ? 0 : 2))
  }
  throw new Error(`the plugin never finished starting up: ${file}`)
}

function fakeRequest(method, body, url) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  return {
    method,
// team-log 路由从 query string 读 sessionId，所以测试要能给它递 URL（别的路由不读）。
    url,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

async function call(routes, url, method = 'GET', body, requestUrl, options) {
  const route = routes.get(`exact ${url}`)
  assert.ok(route, `route not registered: ${url}`)
  /** @type {any} */
  const response = {
    status: 0,
    headers: null,
    payload: '',
    writeHead(status, headers) {
      response.status = status
      response.headers = headers
    },
    end(payload) {
      response.payload = payload ?? ''
    },
  }
  await route.handler(fakeRequest(method, body, requestUrl), response)
  const json = response.payload ? JSON.parse(response.payload) : null

// 写路径把「挂起改过的角色」放到回包之后的后台定时器里；大多数断言关心重建之后的注册表，所以默认等它落定，要断言「回包那一刻」的传 { nowait: true }。
  const pending =
    (json?.result?.deferred?.length ?? 0) > 0 || (json?.state?.deferred?.length ?? 0) > 0
  if (options?.nowait !== true && method === 'POST' && pending) {
    await new Promise((resolve) => setTimeout(resolve, 400))
  }

  return { status: response.status, json }
}

async function withPlugin(run, initialRoles, config, harnessOptions) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'team-roles-plugin-'))
  if (initialRoles !== undefined) {
    await writeFile(path.join(dir, 'roles.json'), JSON.stringify(initialRoles), 'utf8')
  }
  const harness = createHarness(harnessOptions)
// 插件日志跟着 DSH_HOME 走：指到临时目录，既能读到「初始化完成」那条，又不往真实 home 里灌测试日志。
  const beforeHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
// 技能夹具挂在 <home>/skills 下；插件的 home 来自 config，没传时才是角色目录。
  harness.skills.__setHome((config && config.home) || dir)
  try {
    apply(harness.ctx, { dir, ...(config ?? {}) })
    await settle(dir)
    harness.home = dir
    await run(harness, dir)
  } finally {
    if (beforeHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = beforeHome
    await rm(dir, { recursive: true, force: true })
  }
}


export { settle, fakeRequest, call, withPlugin, readPluginLog }
