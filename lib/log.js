/**
 * 插件自有日志：写自己的文件，不走 dsh 的日志通道。
 *
 * 为什么单独一份：`ctx.logger` 的输出在 `Start\logs\dsh.log` 里拿不到（实测只有启动四行），
 * 出问题时只能临时加探针。插件自己的关键动作（加载、团队接口检查、账本写入、SSE 连接、
 * 开关操作）必须落在能直接看的文件里。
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

/** 一份写文件的日志：`时间 级别 内容`，每行一条。 */
function createFileLog(file) {
  let dirReady = false
  const write = (level, message) => {
    try {
      if (dirReady !== true) {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        dirReady = true
      }
      const info = fs.statSync(file, { throwIfNoEntry: false })
      if (info !== undefined && info.size > MAX_BYTES) fs.renameSync(file, `${file}.1`)
      fs.appendFileSync(file, `${new Date().toISOString()} ${level} ${message}\n`, 'utf8')
    } catch {
// 日志写不了不影响功能。
    }
  }
  return {
    file,
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
  }
}

/** 全插件共用的那一份；路径在首次写入时由 `DSH_HOME` 决定。 */
export const pluginLog = createFileLog(path.join(dshHome(), 'logs', 'agent-team-roles.log'))
