// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 第三子插件的客户端入口：把官方「新建会话」这一个动作换成「先弹成员候选」。

import { openNoticeDialog, openPickerDialog } from './dialog.js';
import { createMemberSession, fetchNewSessionCandidates } from './net.js';
import { resolveTargetWorkspaceId, waitForSession } from './flow.js';

/** 我们自己打的标记：同一个 startSession 只包一层。 */
const PICKER_MARK = '@dsh-agent-team-roles/new-session-picker';

/** 带 prompt（草稿初始化）或已明确指定预设的调用不拦：那是有具体意图的入口，原样交给官方。 */
function bypassesPicker(options) {
  if (options === null || typeof options !== 'object') return false;
  return options.prompt !== undefined || options.agentPreset !== undefined;
}

/** 装上「新建会话先选成员」的接管。
 * @param {object} ctx 客户端根上下文 */
function installNewSessionPicker(ctx) {
  ctx.inject(['uiWorkspace'], (scoped) => {
    const uiWorkspace = scoped.uiWorkspace;
    if (uiWorkspace === undefined || uiWorkspace === null || typeof uiWorkspace.startSession !== 'function') return;
    const original = uiWorkspace.startSession;
    if (original[PICKER_MARK] === true) return;
    let open = false;

    /** 选角色那条路：这一次直接按角色整套建，建完切到新会话。 */
    const createWithRole = async (workspaceId, roleId) => {
      const targetWorkspaceId = resolveTargetWorkspaceId(ctx, workspaceId);
      const result = await createMemberSession({ workspaceId: targetWorkspaceId, roleId });
      await waitForSession(ctx.sessions, result.sessionId);
      uiWorkspace.openSession(result.sessionId);
    };

    const showPicker = async (workspaceId, options) => {
      open = true;
      try {
        const state = await fetchNewSessionCandidates();
        if (!state.enabled) {
// 第三子插件被关：路由不存在，这次点击按官方原样走。
          open = false;
          original.call(uiWorkspace, workspaceId, options);
          return;
        }
        openPickerDialog({
          candidates: state.candidates,
          onPick: (candidate) => createWithRole(workspaceId, candidate.presetId),
          onDefault: () => { original.call(uiWorkspace, workspaceId, options); },
          onClose: () => { open = false; },
        });
      } catch (error) {
        open = false;
        openNoticeDialog({
          title: '新建会话失败',
          message: `读取成员候选失败：${String((error && error.message) || error)}`,
        });
      }
    };

    const picker = function startSessionWithMemberPicker(workspaceId, options) {
      if (bypassesPicker(options)) {
        original.call(uiWorkspace, workspaceId, options);
        return;
      }
      if (open) return;
      void showPicker(workspaceId, options);
    };
    picker[PICKER_MARK] = true;
    uiWorkspace.startSession = picker;

    scoped.effect(() => () => {
      if (uiWorkspace.startSession === picker) uiWorkspace.startSession = original;
    }, 'dsh-agent-team-roles: new session picker');
  });
}

export { installNewSessionPicker, bypassesPicker };
