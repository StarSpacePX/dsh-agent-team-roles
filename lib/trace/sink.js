/**
 * 唯一的写入口：把一笔事实补好字段、写进审计账本，再按级别同步一条进程日志。
 *
 * 两条护栏：
 * - 未登记的 op、字段越界 → 抛错（配置错误必须在启动期/首次调用暴露）；
 * - 写盘失败只告警，绝不让业务动作失败（日志自身故障不得改变业务结果）。
 *
 * @module dsh-agent-team-roles/trace/sink
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { COMMON_FIELDS, EVENTS } from './events.js'

/** @param {object} options @param {string} options.actionsFile 动作账本路径
 * @param {string} options.errorsFile 拒绝/失败账本路径
 * @param {(level: string, line: string) => void} options.log 进程日志出口
 * @returns {(op: string, fields: object) => void} */
export function createSink(options) {
  const fileOf = (sink) => (sink === 'errors' ? options.errorsFile : options.actionsFile)

  /** 一行审计：字段顺序固定，at 由这里补。 */
  const write = (op, fields) => {
    const definition = EVENTS[op]
    const line = JSON.stringify({ op, at: new Date().toISOString(), ...fields })
    try {
      const file = fileOf(definition.sink)
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${line}\n`, 'utf8')
    } catch (error) {
      options.log('warn', `审计写入失败：${String((error && error.message) || error)}`)
    }
  }

  /** 进程日志那一份：读起来要像一条事实，不是一堆字段。 */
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
    write(op, fields)
    narrate(definition, fields)
  }
}
