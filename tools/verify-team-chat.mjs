/**
 * 群聊对账探针：一条命令验「Lead 页 / 成员页」的快照与推送。
 *
 * 用法：
 *   node tools/verify-team-chat.mjs --lead <leadSessionId> [--member <memberSessionId>]
 *                                   [--origin http://host:port] [--seconds 8]
 *
 * 不传 --member 时，从 Lead 页的名册里自动挑第一个成员。
 * 不传 --origin 时，从 `Start\logs\dsh.log` 里最后一条带 token 的地址取主机与端口。
 *
 * 判定：
 *   1. 两边都能拿到快照（team-log 200），teamId 一致
 *   2. Lead 页条数 >= 成员页条数
 *   3. 成员页每条的 sender/target 只能是「自己或 Lead」（不许出现别的成员之间的往返）
 *   4. 连 `events` 8 秒：必须收到一帧 snapshot；如果这期间有人发消息，还应收到 rows
 *
 * 退出码：0 全过；1 有条目不过；2 用法/连接错误。
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** 往上找仓库根（含 `Start\\logs\\dsh.log` 的那一级）：插件目录可能在 `Project/` 下面。 */
function findDshLog() {
  let dir = path.resolve(import.meta.dirname, '..')
  for (let step = 0; step < 5; step += 1) {
    const candidate = path.join(dir, 'Start', 'logs', 'dsh.log')
    if (existsSync(candidate)) return candidate
    dir = path.dirname(dir)
  }
  return path.join(path.resolve(import.meta.dirname, '..'), '..', '..', 'Start', 'logs', 'dsh.log')
}
const DEFAULT_LOG = findDshLog()

/** 解析 `--key value`。 */
function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token.startsWith('--') !== true) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--') === true) out[key] = true
    else {
      out[key] = next
      i += 1
    }
  }
  return out
}

/** 从启动日志里取 Web 地址（最后一条带 token 的），取不到就报错。 */
function originFromLog(logFile) {
  let text
  try {
    text = readFileSync(logFile, 'utf8')
  } catch (error) {
    throw new Error(`读不到启动日志 ${logFile}：${String((error && error.message) || error)}`)
  }
  const matches = [...text.matchAll(/(https?:\/\/[^\s/]+:\d+)\/\?token=/gu)]
  if (matches.length === 0) throw new Error(`启动日志里没有带 token 的地址：${logFile}`)
  return matches[matches.length - 1][1]
}

/** 拉一页群聊快照；非 2xx 直接抛。 */
async function fetchPage(origin, sessionId) {
  const url = `${origin}/api/dsh-agent-team-roles/team-log?sessionId=${encodeURIComponent(sessionId)}`
  const response = await fetch(url, { headers: { accept: 'application/json' } })
  const text = await response.text()
  if (response.ok !== true) throw new Error(`team-log ${response.status}：${text.slice(0, 300)}`)
  return JSON.parse(text)
}

/** 连 SSE 收 `seconds` 秒的帧，返回每类帧的数量与首帧内容。 */
async function collectStream(origin, sessionId, seconds) {
  const url = `${origin}/api/dsh-agent-team-roles/events?sessionId=${encodeURIComponent(sessionId)}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), seconds * 1000)
  const counts = { snapshot: 0, rows: 0, other: 0 }
  let snapshot = null
  try {
    const response = await fetch(url, { headers: { accept: 'text/event-stream' }, signal: controller.signal })
    if (response.ok !== true) throw new Error(`events ${response.status}`)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done === true) break
      buffer += decoder.decode(value, { stream: true })
      let cut = buffer.indexOf('\n\n')
      while (cut >= 0) {
        const frame = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        const eventLine = frame.split('\n').find((line) => line.startsWith('event: '))
        const dataLine = frame.split('\n').find((line) => line.startsWith('data: '))
        const name = eventLine === undefined ? '' : eventLine.slice('event: '.length).trim()
        if (name === 'snapshot' || name === 'rows') counts[name] += 1
        else counts.other += 1
        if (name === 'snapshot' && snapshot === null && dataLine !== undefined) {
          try {
            snapshot = JSON.parse(dataLine.slice('data: '.length))
          } catch {
            snapshot = null
          }
        }
        cut = buffer.indexOf('\n\n')
      }
    }
  } catch (error) {
    if (error?.name !== 'AbortError') throw error
  } finally {
    clearTimeout(timer)
    try {
      controller.abort()
    } catch {
// 已经停了。
    }
  }
  return { counts, snapshot }
}

const label = (row) => `${row?.message?.senderName ?? '?'}→${row?.message?.targetName ?? '?'}`

const args = parseArgs(process.argv.slice(2))
const leadId = typeof args.lead === 'string' ? args.lead.trim() : ''
if (leadId === '') {
  console.error('用法: node tools/verify-team-chat.mjs --lead <leadSessionId> [--member <memberSessionId>] [--origin http://host:port] [--seconds 8]')
  process.exit(2)
}
const seconds = Number.parseInt(String(args.seconds ?? '8'), 10)

let origin
try {
  origin = typeof args.origin === 'string' && args.origin !== '' ? args.origin.replace(/\/+$/u, '') : originFromLog(typeof args.log === 'string' ? args.log : DEFAULT_LOG)
} catch (error) {
  console.error(`连不上：${String((error && error.message) || error)}`)
  process.exit(2)
}

const results = []
const check = (name, ok, detail) => {
  results.push({ name, ok: ok === true, detail })
  console.log(`${ok === true ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `：${detail}`}`)
}

let leadPage
try {
  leadPage = await fetchPage(origin, leadId)
} catch (error) {
  console.error(`拉 Lead 页失败：${String((error && error.message) || error)}`)
  process.exit(2)
}

const leadMessages = Array.isArray(leadPage.messages) ? leadPage.messages : []
const members = Array.isArray(leadPage.members) ? leadPage.members : []
// 自动挑成员时优先挑「账本里真跟 Lead 有往来」的那个：没有消息的成员在磁盘上无从推断团队归属。
const talked = new Set()
for (const row of leadMessages) {
  if (row?.message?.targetId !== undefined) talked.add(String(row.message.targetId))
  if (row?.message?.senderId !== undefined) talked.add(String(row.message.senderId))
}
const memberId =
  typeof args.member === 'string' && args.member !== ''
    ? args.member
    : (members.find((row) => talked.has(String(row?.id)))?.id ?? members[0]?.id ?? '')

console.log(`origin=${origin}`)
console.log(`Lead 页：team=${leadPage.teamId} 成员=${members.length} 消息=${leadMessages.length}`)
if (leadMessages.length > 0) for (const row of leadMessages.slice(0, 10)) console.log(`  ${label(row)}  ${String(row?.message?.content?.[0]?.text ?? '').slice(0, 40)}`)

check('Lead 页拿到快照', true, `team=${leadPage.teamId} 消息=${leadMessages.length}`)
check('Lead 页有成员名册', members.length > 0, members.map((row) => row?.name ?? '?').join(','))

if (memberId === '') {
  check('成员会话定位', false, '名册里没有成员，也没传 --member')
} else {
  let memberPage
  try {
    memberPage = await fetchPage(origin, memberId)
  } catch (error) {
    check('成员页拿到快照', false, String((error && error.message) || error))
    memberPage = null
  }
  if (memberPage !== null) {
    const memberMessages = Array.isArray(memberPage.messages) ? memberPage.messages : []
    console.log(`成员页：team=${memberPage.teamId} 消息=${memberMessages.length}`)
    for (const row of memberMessages.slice(0, 10)) console.log(`  ${label(row)}  ${String(row?.message?.content?.[0]?.text ?? '').slice(0, 40)}`)

    check('两边 teamId 一致', String(memberPage.teamId) === String(leadPage.teamId), `${memberPage.teamId} vs ${leadPage.teamId}`)
    check('Lead 页条数 >= 成员页', leadMessages.length >= memberMessages.length, `${leadMessages.length} >= ${memberMessages.length}`)

    const allow = new Set([String(leadPage.teamId), String(memberId)])
    const leaked = memberMessages.filter(
      (row) => allow.has(String(row?.message?.senderId)) !== true || allow.has(String(row?.message?.targetId)) !== true,
    )
    check('成员页没有别人的往返', leaked.length === 0, leaked.map(label).join(',') || '干净')

    if (memberMessages.length > 0) {
      const stream = await collectStream(origin, memberId, seconds)
      check('成员页 SSE 收到 snapshot', stream.counts.snapshot > 0, `snapshot=${stream.counts.snapshot} rows=${stream.counts.rows}`)
    }
  }
}

const failed = results.filter((row) => row.ok !== true).length
console.log('')
console.log(failed === 0 ? `全部通过（${results.length} 项）` : `${failed} 项不过（共 ${results.length} 项）`)
// 不硬退：fetch/AbortController 收尾没走完就 process.exit，Windows 上会踩 libuv 断言。
process.exitCode = failed === 0 ? 0 : 1
