/** 成员创建时的角色注入：名字 → 角色的匹配规则，以及包装只装一层。
 * 端到端包装（subagents.startActivation）依赖真机服务，这里锁纯函数与去重规则。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachOnce, roleForSpawnName } from '../../lib/host/spawn-preset.js'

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

// Cordis 会把同一个服务以不同代理对象暴露给父子作用域：按对象身份去重挡不住，
// 同一个 startActivation 被包两层后，一次成员创建会走两遍包装、打两条完成日志。
test('同一个 startActivation 被两个作用域各拿到一次，也只包一层', () => {
  const calls = []
  const original = async (spec) => {
    calls.push(spec)
    return { name: 'devtest-9', childId: 'child-x' }
  }
  const serviceA = { startActivation: original }
  const serviceB = { startActivation: original }
  const h = { store: { roles: ROLES }, options: { prefix: 'team-' } }

  attachOnce(h, serviceA)
  attachOnce(h, serviceB)

  assert.notEqual(serviceA.startActivation, original, '第一个代理由我们包装')
  assert.equal(serviceB.startActivation, original, '第二个代理保持原函数，不再多包一层')
})

test('已经包过的函数不会因为再次安装而叠加', () => {
  const original = async () => ({ name: 'x', childId: 'y' })
  const service = { startActivation: original }
  const h = { store: { roles: ROLES }, options: { prefix: 'team-' } }

  attachOnce(h, service)
  const once = service.startActivation
  attachOnce(h, service)
  assert.equal(service.startActivation, once, '同一对象装两次仍是同一个包装')
})
