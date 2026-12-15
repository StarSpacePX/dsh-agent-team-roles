// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 新建会话的流程计算：目标工作区（照官方 startSession 的选择顺序）与等待新会话进入列表。

import { SESSION_APPEAR_TIMEOUT_MS } from '../constants.js';

/** 最近工作区：各工作区里最新会话的 updatedAt 最大者；没有会话用工作区 createdAt。
 * 与官方 navigation.ts 的 recentWorkspace 同一条规则。 */
function recentWorkspaceId(workspaces, sessions) {
  let selected;
  let selectedTime = Number.NEGATIVE_INFINITY;
  for (const workspace of workspaces) {
    let latest = Number.NEGATIVE_INFINITY;
    for (const sessionId of workspace.sessionIds) {
      const session = sessions[sessionId];
      if (session !== undefined) latest = Math.max(latest, session.updatedAt);
    }
    if (latest === Number.NEGATIVE_INFINITY) latest = Date.parse(workspace.createdAt);
    if (selected === undefined || latest > selectedTime) {
      selected = workspace.workspaceId;
      selectedTime = latest;
    }
  }
  return selected;
}

/** 这次新建要落到哪个工作区：调用方给了就用（工作区行 +）；没给就按官方规则算
 * （当前会话所在工作区 → 最近工作区）。算不出来直接抛，不猜。
 * @param {object} ctx @param {string | undefined} workspaceId
 * @returns {string} */
function resolveTargetWorkspaceId(ctx, workspaceId) {
  if (typeof workspaceId === 'string' && workspaceId.length > 0) return workspaceId;
  const get = typeof ctx.get === 'function' ? ctx.get.bind(ctx) : () => undefined;
  const workspaces = get('workspaces');
  if (workspaces === undefined || workspaces === null) {
    throw new Error('工作区服务尚未就绪，无法确定在哪个工作区新建会话');
  }
  const workspaceList = workspaces.list.getSnapshot();
  const sessionList = ctx.sessions.list.getSnapshot();
  if (workspaceList.phase !== 'ready' || sessionList.phase !== 'ready') {
    throw new Error('工作区或会话列表还没就绪，请稍后重试');
  }
  const currentId = get('uiSession')?.adapter?.current?.getSnapshot?.()?.key;
  const current = typeof currentId === 'string' && currentId.length > 0
    ? workspaceList.items.find((item) => Array.isArray(item.sessionIds) && item.sessionIds.includes(currentId))
    : undefined;
  if (current !== undefined) return current.workspaceId;
  const recent = recentWorkspaceId(workspaceList.items, sessionList.byId);
  if (recent === undefined) throw new Error('没有可用的工作区，请先添加或选择一个工作区');
  return recent;
}

/** 等宿主新建的会话出现在客户端的会话列表里（openSession 只认已列出的会话）。
 * @param {object} sessionsService @param {string} sessionId @param {number} [timeoutMs]
 * @returns {Promise<void>} */
function waitForSession(sessionsService, sessionId, timeoutMs = SESSION_APPEAR_TIMEOUT_MS) {
  const list = sessionsService.list;
  const present = () => list.getSnapshot().byId[sessionId] !== undefined;
  if (present()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer = null;
    let off = null;
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (typeof off === 'function') {
        try {
          off();
        } catch {
// 退订失败不影响结果。
        }
      }
      if (error === undefined) resolve();
      else reject(error);
    };
    timer = setTimeout(
      () => finish(new Error(`会话 ${sessionId} 创建后没有出现在会话列表里`)),
      timeoutMs,
    );
    off = list.subscribe(() => {
      if (present()) finish();
    });
    if (present()) finish();
  });
}

export { recentWorkspaceId, resolveTargetWorkspaceId, waitForSession };
