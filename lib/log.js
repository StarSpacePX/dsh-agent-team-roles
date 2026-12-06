/**
 * 插件自有日志：写自己的文件，全插件唯一的日志出口。
 *
 * `ctx.logger` 靠不住：Cordis 的 LoggerService 默认只把消息塞进内存环形缓冲（1000 条），
 * dsh 只给 dsh-app-boot 注册过一个 exporter，只收 warn/error 且只进启动诊断数组，不落文件。
 * 落到 `Start\logs\dsh.log` 的只有各包直接 console 的那几行。
 * 所以本插件不再用 ctx.logger：加载、团队接口检查、账本写入、成员绑定、开关操作
 * 全部写这里，出问题时能直接看。
 *
 * 位置：`<dsh home>/logs/agent-team-roles.log`，单文件超过 5 MB 轮转一份 `.1`。
 * 写失败静默——日志坏了不能拖垮功能。
 *
 * @module dsh-agent-team-roles/log
 */
import fs from 'node:fs'
import path from 'node:path'

import { dshHome } from './deployment.js'

/** 单个日志文件的大小上限；超过就轮转一份 `.1`。 */
const MAX_BYTES = 5 * 1024 * 1024

/** 一份写文件的日志：`时间 级别 内容`，每行一条。
 * 路径用函数传入：每次写入时现取 `DSH_HOME`，这样测试把 home 指到临时目录就能读到同一份事实。
 * @param {() => string} fileOf @returns {{ file: string, info: Function, warn: Function, error: Function }} */
function createFileLog(fileOf) {
  const readyDirs = new Set()
  const write = (level, message) => {
    const file = fileOf()
    try {
      const dir = path.dirname(file)
      if (readyDirs.has(dir) !== true) {
        fs.mkdirSync(dir, { recursive: true })
        readyDirs.add(dir)
      }
      const info = fs.statSync(file, { throwIfNoEntry: false })
      if (info !== undefined && info.size > MAX_BYTES) fs.renameSync(file, `${file}.1`)
      fs.appendFileSync(file, `${new Date().toISOString()} ${level} ${message}\n`, 'utf8')
    } catch {
// 日志写不了不影响功能。
    }
  }
  return {
    get file() {
      return fileOf()
    },
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
  }
}

/** 全插件共用的那一份；路径每次写入时由 `DSH_HOME` 决定。 */
export const pluginLog = createFileLog(() => path.join(dshHome(), 'logs', 'agent-team-roles.log'))
