// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 新建会话选成员的接口层：GET 读候选、POST 按角色建会话。

import { NEW_SESSION_URL } from '../constants.js';
import { requestWithRetry } from '../net.js';

/** 读成员候选。第三子插件被关时路由是 404，返回 enabled:false，调用方原样走官方新建。
 * @returns {Promise<{ enabled: boolean, candidates: object[] }>} */
async function fetchNewSessionCandidates() {
  const response = await requestWithRetry(NEW_SESSION_URL, { headers: { accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (response.status === 404) return { enabled: false, candidates: [] };
  if (!response.ok) throw new Error((payload && payload.error) || `HTTP ${response.status}`);
  const candidates = payload && Array.isArray(payload.candidates) ? payload.candidates : [];
  return { enabled: true, candidates };
}

/** 请宿主按角色整套建一个会话。
 * @param {{ workspaceId: string, roleId: string }} payload
 * @returns {Promise<{ sessionId: string, agentPreset: string, roleId: string }>} */
async function createMemberSession(payload) {
  const response = await requestWithRetry(NEW_SESSION_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error((data && data.error) || `HTTP ${response.status}`);
  if (data === null || typeof data.sessionId !== 'string' || data.sessionId.length === 0) {
    throw new Error('宿主没有返回新会话的 sessionId');
  }
  return data;
}

export { fetchNewSessionCandidates, createMemberSession };
