/**
 * 组装：全项目只创建一个 trace 实例，在装配点建好，往下一路注入。
 *
 * 业务模块只拿到 `note` / `traced`，看不到「写到哪个文件」——落点由登记表决定。
 *
 * @module dsh-agent-team-roles/trace
 */
import { createSink } from './sink.js'
import { EVENTS, OP } from './events.js'

/** @param {{ actionsFile: string, errorsFile: string, log: (level: string, line: string) => void }} options
 * @returns {{ note: Function, traced: Function, events: object, OP: object }} */
export function createTrace(options) {
  const note = createSink(options)

  /** 包一段边界动作：成功/失败各补一次 ok、ms、error；失败原样抛出。
   * run 可以返回 `{ value, traceFields }`：traceFields 里的白名单字段并进同一条记录，
   * value 原样还给调用方（不把日志字段漏进业务返回）。 */
  const traced = async (op, fieldsFn, run) => {
    const started = Date.now()
    const base = () => (typeof fieldsFn === 'function' ? fieldsFn() : fieldsFn) || {}
    try {
      const outcome = await run()
      const wrapped = outcome !== null && typeof outcome === 'object' && 'value' in outcome && 'traceFields' in outcome
      const traceFields = wrapped ? outcome.traceFields : {}
      note(op, { ...base(), ...traceFields, ok: true, ms: Date.now() - started })
      return wrapped ? outcome.value : outcome
    } catch (error) {
      note(op, { ...base(), ok: false, ms: Date.now() - started, error: String((error && error.message) || error) })
      throw error
    }
  }

  return { note, traced, events: EVENTS, OP }
}
