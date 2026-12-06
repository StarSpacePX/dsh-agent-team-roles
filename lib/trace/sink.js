/**
 * 唯一的写入口：把一笔事实补好字段、写进审计账本，再按级别同步一条运行日志。
 *
 * 护栏：
 * - 未登记的 op、字段越界 → 抛错（配置错误必须在启动期/首次调用暴露）；
 * - 大对象按字段截断并标 `truncated`，单条再截到 8KB，防一次写把账本吃光；
 * - 账本到 5MB 轮转一份 `.1`，只留一份旧账；
 * - 写盘失败只告警，绝不让业务动作失败（日志自身故障不得改变业务结果）。
 *
 * @module dsh-agent-team-roles/trace/sink
 */
import { appendLine } from '../log.js'
import { COMMON_FIELDS, EVENTS } from './events.js'

/** 单个字段值的字符上限：大对象（报文、名单）截断，别整段进账。 */
const MAX_FIELD_CHARS = 500

/** 截断一个字段值；返回 [值, 是否截断]。 */
function cutField(value) {
  if (typeof value === 'string' && value.length > MAX_FIELD_CHARS) {
    return [`${value.slice(0, MAX_FIELD_CHARS)}…(截断)`, true]
  }
  if (Array.isArray(value) && value.length > 50) {
    return [[...value.slice(0, 50), `…(截断 ${value.length - 50} 项)`], true]
  }
  return [value, false]
}

/** @param {object} options @param {string} options.actionsFile 动作账本路径
 * @param {string} options.errorsFile 拒绝/失败账本路径
 * @param {(level: string, line: string) => void} options.log 运行日志出口
 * @returns {(op: string, fields: object) => void} */
export function createSink(options) {
  const fileOf = (sink) => (sink === 'errors' ? options.errorsFile : options.actionsFile)

  /** 一行审计：字段按截断规则收窄，at 由这里补。 */
  const write = (definition, op, fields) => {
    let truncated = false
    const safe = {}
    for (const [key, value] of Object.entries(fields)) {
      const [cut, didCut] = cutField(value)
      safe[key] = cut
      if (didCut) truncated = true
    }
    const record = { op, at: new Date().toISOString(), ...safe, ...(truncated ? { truncated: true } : {}) }
    if (appendLine(fileOf(definition.sink), JSON.stringify(record)) !== true) {
      options.log('warn', `审计写入失败：${definition.name}`)
    }
  }

  /** 运行日志那一份：读起来要像一条事实，不是一堆字段。 */
  const narrate = (definition, fields) => {
    const tail = Object.entries(fields)
      .filter(([key]) => key !== 'op' && key !== 'at')
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(' ')
    const result = fields.ok === false ? `失败 ${String(fields.error ?? '')}` : '成功'
    options.log(definition.level, `${definition.name}：${result}${tail === '' ? '' : ` ${tail}`}`)
  }

  return (op, fields) => {
    const definition = EVENTS[op]
    if (definition === undefined) {
      throw new Error(`未登记的审计动作：${op}（先写进 trace/events.js）`)
    }
    const allowed = new Set([...definition.fields, ...COMMON_FIELDS])
    for (const key of Object.keys(fields)) {
      if (!allowed.has(key)) {
        throw new Error(`审计动作 ${op} 没有字段 ${key}（白名单：${definition.fields.join(', ')}）`)
      }
    }
    write(definition, op, fields)
    narrate(definition, fields)
  }
}
