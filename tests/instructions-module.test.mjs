// 行数已经审批
/** 插件页开关：主插件按 instructions-switch 行的启停决定角色预设用我们拷贝的加载器还是官方行。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INSTRUCTIONS_MODULE, INSTRUCTIONS_SWITCH_MODULE, instructionsModuleFor } from '../lib/host/instructions-module.js'

const loaderOf = (...entries) => ({ entries: () => entries })

test('instructionsModuleFor returns our module when the switch row is enabled', () => {
  const entry = { options: { name: INSTRUCTIONS_SWITCH_MODULE }, disabled: false }
  assert.equal(instructionsModuleFor(loaderOf(entry)), INSTRUCTIONS_MODULE)
})

test('instructionsModuleFor returns null when the switch row is disabled or absent', () => {
  const off = { options: { name: INSTRUCTIONS_SWITCH_MODULE }, disabled: true }
  assert.equal(instructionsModuleFor(loaderOf(off)), null)
  assert.equal(instructionsModuleFor(loaderOf()), null)
  assert.equal(instructionsModuleFor(undefined), null)
})
