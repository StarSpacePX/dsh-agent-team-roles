// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 上下文继承面板。

import { describe, note, section } from './../notes.js';
import { h } from './../react.js';
import { styles } from './../styles.js';

function ContextPanel({ role }) {
  const row = role.rows.find((item) => item.id === 'tool-subagent');
  if (row === undefined) {
    return h(
      'div',
      { style: styles.field },
      section(
        '上下文继承主会话',
        'contextNoRow',
        `这个模式（${role.modeLabel || role.mode || 'standard'}）里没有 delegation/tool-subagent 这一行，这个角色没有可切换的委派工具。`,
      ),
    );
  }

  const templateProvider = String((row.templateConfig && row.templateConfig.provider) ?? 'spawn');
  const provider = String((row.config && row.config.provider) ?? templateProvider);
  const inherit = provider === 'fork';

  return h(
    'div',
    { style: styles.field },
    section(
      '上下文继承主会话',
      'contextPending',
      note(
        describe('contextPending', '待升级自定义 fork：成员暂时不能继承主会话上下文，这个开关不可用。'),
        describe(
          'contextReason',
          '官方 fork 复制的是父会话已完成的轮次历史，并且不允许成员使用自己的 Agent 预设（角色会失效），所以先关掉。',
        ),
        inherit
          ? describe(
              'contextLegacyFork',
              '这个角色当前仍配着 fork（历史配置）：新建它的成员会被宿主拒绝，把 provider 改回 spawn 才能用。',
            )
          : describe('contextSpawn', '当前是 spawn：成员是全新 Agent，零继承。'),
      ),
    ),
    h(
      'div',
      { style: styles.row },
      h('input', {
        type: 'checkbox',
        disabled: true,
        checked: inherit,
        title: '待升级自定义 fork，暂不可用',
      }),
      h('span', null, '成员继承主会话上下文'),
    ),
  );
}

/** 「技能也要能单独配置」。前提不成立：预设是内存里的声明，每个角色本来就是它模式的派生副本
 * （buildDefinition），所以什么都不用从安装目录拷出来 —— 预设文件、技能目录都不拷。
 * skill-filesystem 那一行本来就带两个旋钮。 */

export { ContextPanel };
