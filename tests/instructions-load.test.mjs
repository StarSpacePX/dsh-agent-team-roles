// 行数已经审批
/** 拷贝的加载器：dshHome 指角色目录 → 读角色 AGENTS.md，不读 ~/.dsh 那份；项目链照旧。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadBaselineInstructions } from '../agent-instructions/lib/index.js'

test('loadBaselineInstructions loads the role home and the project chain', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-role-instr-'))
  try {
    const roleDir = path.join(root, 'role')
    const projectDir = path.join(root, 'project')
    await mkdir(path.join(projectDir, '.git'), { recursive: true })
    await mkdir(roleDir, { recursive: true })
    await writeFile(path.join(roleDir, 'AGENTS.md'), '# 角色规则\nROLE-ONLY-MARKER\n', 'utf8')
    await writeFile(path.join(projectDir, 'AGENTS.md'), '# 项目规则\nPROJECT-ONLY-MARKER\n', 'utf8')

    const rendered = await loadBaselineInstructions({
      cwd: projectDir,
      dshHome: roleDir,
      agentsHome: path.join(root, 'agents-home-missing'),
      maxBytes: 65536,
    })
    const text = rendered?.text ?? ''
    assert.match(text, /ROLE-ONLY-MARKER/)
    assert.match(text, /PROJECT-ONLY-MARKER/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
