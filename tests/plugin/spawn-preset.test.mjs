/** 成员创建时的角色注入：名字 → 角色的匹配规则。
 * 端到端包装（subagents.startActivation）依赖真机服务，这里只锁纯函数部分。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roleForSpawnName } from '../../lib/host/spawn-preset.js'

const ROLES = [
  { id: 'team-devtest', name: '开发测试', order: 2, overrides: {} },
  { id: 'team-select', name: '探查员', order: 1, overrides: {} },
]

test('成员名直接匹配角色', () => {
  assert.equal(roleForSpawnName(ROLES, 'devtest', 'team-').id, 'team-devtest')
  assert.equal(roleForSpawnName(ROLES, 'select', 'team-').id, 'team-select')
})

test('带序号的名字归到同一个角色：一个角色建多个成员', () => {
  assert.equal(roleForSpawnName(ROLES, 'devtest-2', 'team-').id, 'team-devtest')
  assert.equal(roleForSpawnName(ROLES, 'devtest-17', 'team-').id, 'team-devtest')
  assert.equal(roleForSpawnName(ROLES, 'select-3', 'team-').id, 'team-select')
})

test('不认识的名字不硬套角色', () => {
  assert.equal(roleForSpawnName(ROLES, 'nobody', 'team-'), undefined)
  assert.equal(roleForSpawnName(ROLES, '', 'team-'), undefined)
  assert.equal(roleForSpawnName(ROLES, '-2', 'team-'), undefined)
})
