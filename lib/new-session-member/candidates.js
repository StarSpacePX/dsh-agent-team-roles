/**
 * 成员候选：角色配置页里能当成员的候选，就是存储里的每个有效角色。
 *
 * 字段口径与 /state 的 roles[] 对齐：presetId、成员名、角色名、角色颜色；
 * 缺颜色的角色按 id 散列出稳定颜色，与角色面板里看到的一致。
 *
 * @module dsh-agent-team-roles/new-session-member/candidates
 */
import { colorForRoleId, normalizeColor } from '../roleColor.js'
import { memberNameForRole } from '../roles.js'

/** @param {object[]} roles @param {{ prefix: string }} options
 * @returns {{ presetId: string, memberName: string, name: string, color: string }[]} */
export function candidatesFromRoles(roles, options) {
  const list = Array.isArray(roles) ? roles : []
  return list
    .filter((role) => role !== null && typeof role === 'object' && role.invalid !== true)
    .map((role) => ({
      presetId: role.id,
      memberName: memberNameForRole(role, options.prefix),
      name: role.name,
      color: normalizeColor(role.color) || colorForRoleId(role.id),
    }))
}
