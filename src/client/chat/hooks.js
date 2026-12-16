// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 群聊 tab：投影与事件窗口 hook。

import { TEAM_EVENTS_URL, TEAM_LOG_URL } from './../constants.js';
import { React } from './../react.js';
import { blockText } from './fold.js';


/** 依赖时间线用的消息正文单行预览。 */
function shortText(content, max) {
  const flat = blockText(content).replace(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** 把消息列表折成每个「参与者对」一行，按每对第一次出现的顺序。
 * 一对拥有两个方向（left ⇄ right），用各自的 @ 次数标注，时间线按 seq 合并两个方向的行。
 * 所以再招一个开发者只多一行，不是两行；单向的对只有一行。 */
function foldPairs(messages, nameById) {
  const pairs = new Map();
  for (const row of messages) {
    const message = row.message;
    const fromId = String(message.senderId);
    const toId = String(message.targetId);
    const key = fromId < toId ? `${fromId}~${toId}` : `${toId}~${fromId}`;
    let pair = pairs.get(key);
    if (pair === undefined) {
      pair = {
        key,
        leftId: fromId,
        leftName: typeof message.senderName === 'string' ? message.senderName : fromId,
        rightId: toId,
        rightName: nameById.get(toId) ?? toId,
        out: 0,
        back: 0,
        rows: [],
      };
      pairs.set(key, pair);
    }
    if (pair.leftId === fromId && pair.rightId === toId) pair.out += 1;
    else pair.back += 1;
    pair.rows.push(row);
  }
  return [...pairs.values()];
}
//--- foldPairs:end ---

/** 群聊页只消费宿主推送：连上先收一帧快照，之后收追加的行，按 `message.id` 去重合并。
 * 页面自己不再订阅任何会话的 eventSource。
 *
 * @param {string} sessionId 本会话 id
 * @param {string} [teamId] 本会话所属团队的 Lead id（页面已经知道，宿主不用再扫账本反推）
 * @returns {object | null} `{ teamId, members, tasks, messages }`；还没连上时 null
 */
function useTeamStream(sessionId, teamId) {
  const [page, setPage] = React.useState(null);
  React.useEffect(() => {
    setPage(null);
    if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined;
    const query = `sessionId=${encodeURIComponent(sessionId)}${typeof teamId === 'string' && teamId.length > 0 ? `&teamId=${encodeURIComponent(teamId)}` : ''}`;
    if (typeof EventSource !== 'function') {
// 没有 SSE 的宿主（老浏览器、测试环境）退回读一次账本：至少历史还在，只是没有实时增量。
      let alive = true;
      fetch(`${TEAM_LOG_URL}?${query}`, { headers: { accept: 'application/json' } })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => {
          if (!alive || payload === null || typeof payload !== 'object' || !Array.isArray(payload.messages)) return;
// 账本可能因为重放出现重复行（宿主读的时候也按 id 去重过，这里再兜一次）。
          const byId = new Map();
          for (const row of payload.messages) if (row?.message?.id !== undefined) byId.set(row.message.id, row);
          const messages = [...byId.values()].sort((left, right) => (left.time ?? 0) - (right.time ?? 0));
          setPage({ ...payload, messages });
        })
        .catch(() => {
// 读不到就当没有记录，页面显示空态。
        });
      return () => {
        alive = false;
      };
    }
    const source = new EventSource(`${TEAM_EVENTS_URL}?${query}`);
    const onSnapshot = (event) => {
      let next;
      try {
        next = JSON.parse(event.data);
      } catch {
// 坏帧丢掉，等宿主重发快照（重连时会再发一次）。
        return;
      }
      if (next !== null && typeof next === 'object') setPage(next);
    };
    const onRows = (event) => {
      let rows;
      try {
        rows = JSON.parse(event.data);
      } catch {
        return;
      }
      if (Array.isArray(rows) !== true) return;
      setPage((current) => {
        if (current === null) return current;
        const byId = new Map();
        for (const row of Array.isArray(current.messages) ? current.messages : []) byId.set(row.message.id, row);
        for (const row of rows) if (row?.message?.id !== undefined) byId.set(row.message.id, row);
        const messages = [...byId.values()].sort((left, right) => (left.time ?? 0) - (right.time ?? 0));
        return { ...current, messages };
      });
    };
// 首帧名册来自缓存时，宿主会在现读完成后补一帧名册/任务板；只替换这几项，不动消息。
    const onRoster = (event) => {
      let next;
      try {
        next = JSON.parse(event.data);
      } catch {
        return;
      }
      if (next === null || typeof next !== 'object') return;
      setPage((current) => {
        if (current === null) return current;
        return {
          ...current,
          ...(Array.isArray(next.members) ? { members: next.members } : null),
          ...(Array.isArray(next.tasks) ? { tasks: next.tasks } : null),
          ...(Array.isArray(next.routes) ? { routes: next.routes } : null),
        };
      });
    };
    source.addEventListener('snapshot', onSnapshot);
    source.addEventListener('rows', onRows);
    source.addEventListener('roster', onRoster);
    return () => {
      try {
        source.close();
      } catch {
// 已经关掉了。
      }
    };
  }, [sessionId, teamId]);
  return page;
}

export { shortText, foldPairs, useTeamStream };
