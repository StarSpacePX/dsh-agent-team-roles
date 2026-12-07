/** 测试夹具的唯一入口：假 Cordis 上下文在 harness-core，跑用例的工具在 harness-run。
 * 测试统一 import 这个文件，拆成几个文件对调用方不可见。 */
export { createHarness } from './harness-core.mjs'
export { settle, fakeRequest, call, withPlugin, readPluginLog } from './harness-run.mjs'
