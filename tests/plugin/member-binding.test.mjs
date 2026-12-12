/** 角色名与名册：成员名 = preset id 去掉前缀；名册按 Team 名而不是角色中文名。
 * 成员创建与模型安装的契约在 member-binding.window.test.mjs。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memberNameForRole, roleForMemberName } from '../../lib/roles.js'
import { ROSTER_ROLE_LINE, rosterText } from '../../lib/team-roster.js'

test('the member name is the preset id without its prefix, hashed for a Chinese role name', () => {
// id 已经带 slug，中文名也不需要拼音：slugify 的哈希兜底正是让 key 能表达的原因。
  assert.equal(memberNameForRole({ id: 'team-r1abc' }, 'team-'), 'r1abc')
  assert.equal(memberNameForRole({ id: 'team-reviewer' }, 'team-'), 'reviewer')
// id 里没有前缀，或者没要求前缀：原样不动。
  assert.equal(memberNameForRole({ id: 'r1abc' }, 'team-'), 'r1abc')
  assert.equal(memberNameForRole({ id: 'team-r1abc' }, ''), 'team-r1abc')
  assert.equal(memberNameForRole(null, 'team-'), '')
  assert.equal(memberNameForRole({}, 'team-'), '')
})

test('a role is found by Team name, never by its human name', () => {
  const roles = [
    { id: 'team-reviewer', name: 'reviewer', overrides: {} },
    { id: 'team-r1abc', name: '架构师', overrides: {} },
    { id: 'team-broken', name: '坏的', invalid: true, overrides: {} },
  ]
  assert.equal(roleForMemberName(roles, 'reviewer', 'team-').id, 'team-reviewer')
  assert.equal(roleForMemberName(roles, 'R1ABC', 'team-').id, 'team-r1abc', 'case-insensitive')
  assert.equal(roleForMemberName(roles, 'team-r1abc', 'team-').id, 'team-r1abc', 'the full id works too')
  assert.equal(roleForMemberName(roles, '架构师', 'team-'), undefined, 'a Chinese name is not a member name')
  assert.equal(roleForMemberName(roles, 'nobody', 'team-'), undefined)
  assert.equal(roleForMemberName(roles, '   ', 'team-'), undefined)
  assert.equal(roleForMemberName(roles, 'broken', 'team-'), undefined, 'a damaged role is never bound')
  assert.equal(roleForMemberName(undefined, 'reviewer', 'team-'), undefined)
})

test('the roster hands the Lead the exact spawn name of every role', () => {
  const text = rosterText(
    [],
    [
      { id: 'team-r1abc', name: '架构师', overrides: {} },
      { id: 'team-reviewer', name: 'reviewer', overrides: {} },
      { id: 'team-broken', name: '坏的', invalid: true, overrides: {} },
    ],
    'team-',
  )
  assert.match(text, /<team-roster>/)
// 每个角色一行，建没建都有这一行（没建的只是状态 vacant）；标签里只放行，叙述句在标签外。
  assert.match(text, /<team-roster>\n- r1abc（vacant）\n- reviewer（vacant）\n<\/team-roster>/)
  assert.match(text, /<team-roles>/)
  assert.match(text, /- 「架构师」 → name 用 "r1abc"/)
  assert.match(text, /- 「reviewer」 → name 用 "reviewer"/)
  assert.ok(text.includes(ROSTER_ROLE_LINE))
  assert.ok(!text.includes('坏的'), 'a damaged role is not advertised as spawnable')

// 支持 getter，所以会话中途新增的角色下一轮就能看到。
  assert.match(rosterText([], () => [{ id: 'team-reviewer', name: 'reviewer', overrides: {} }], 'team-'), /reviewer/)

// 什么都说不出：没有成员也没有角色就什么都不贡献。
  assert.equal(rosterText([], [], 'team-'), '')
  assert.equal(rosterText(undefined, undefined, 'team-'), '')
})
