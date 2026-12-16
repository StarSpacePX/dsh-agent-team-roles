// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 群聊 tab 视图：只负责取数、算派生值与装配，四段渲染在 chat/ 下的兄弟模块。

import { React, h } from './../react.js';
import { chatStyles } from './../styles.js';
import { chat, T, withAlpha } from './../tokens.js';
import { useRoleColors } from './colors.js';
import { foldPairs, useTeamStream } from './hooks.js';
import { useOrder } from './order.js';
import { MARKDOWN_CSS, resetHostScroll } from './markdown-style.js';
import { TeamChatEmpty } from './empty-view.js';
import { TeamChatStats } from './stats-row.js';
import { TeamChatGraph } from './graph-view.js';
import { TeamChatMessages } from './message-list.js';
function TeamChatView(props) {
// 群聊页只消费宿主推送：首帧快照 + 后续增量，页面不再自己订阅会话事件。
  const page = useTeamStream(props.sessionId, props.teamId);
  const folded = page === null ? { teamId: props.sessionId, members: [], tasks: [], messages: [], hasMore: false } : { ...page, hasMore: false };
  const [busy, setBusy] = React.useState(false);
  const [expanded, setExpanded] = React.useState(() => new Set());
  const [range, setRange] = React.useState(null);
// 角色筛选：'' = 全部角色；否则只看这个成员参与的往来（它发出的、发给它的）。
  const [memberFilter, setMemberFilter] = React.useState('');
  const [order, pickOrder] = useOrder();
// 角色颜色来自 /state 的角色表（角色自己 role.json 里那个 color）。
  const roleColors = useRoleColors();

// 外壳给的只是会话日志的**有界尾巴**，不是整段对话；
// 早前干过活的团队可能整个落在窗口之外，所以要靠宿主投影补回来。
  const loadOlderRef = React.useRef(props.loadOlder);
  loadOlderRef.current = props.loadOlder;
  const canPage = typeof props.loadOlder === 'function';
  const [scan, setScan] = React.useState({ running: false, rounds: 0, error: false });
  const runScan = (rounds) => {
    const load = loadOlderRef.current;
    if (typeof load !== 'function') return;
    setScan((current) => (current.running ? current : { running: true, rounds: current.rounds, error: false }));
// 记账口径 = 实际往前翻成功的段数：load() 返回 false 表示到顶，抛错表示这次读失败，
// 两种都不能按满 rounds 累加，否则「已经往前翻了 N 段」是假的。失败必须留下可见提示（scan.error）。
    let done = 0;
    const step = async (left) => {
      if (left <= 0) return 0;
      const changed = await load();
      if (changed === false) return 0;
      done += 1;
      return 1 + (await step(left - 1));
    };
    step(rounds).then(
      () => setScan((current) => ({ running: false, rounds: current.rounds + done, error: false })),
      () => setScan((current) => ({ running: false, rounds: current.rounds + done, error: true })),
    );
  };

// team/member 记录是 TeamMemberSnapshot，不带 role 和 status：Lead 是 Team 根，TeamId 就是那个会话的 id。
  const leadId = folded.teamId === null ? props.sessionId : folded.teamId;
  const leadIds = new Set(leadId === null || leadId === undefined ? [] : [String(leadId)]);
  const nameById = new Map(folded.members.map((member) => [String(member.id), member.name]));
  for (const id of leadIds) if (nameById.has(id) !== true) nameById.set(id, 'lead');
// Lead 是 Team 根会话，日志里永远没有它的 team/member 记录，缺的时候合出一行。
  const roster =
    leadId === null || leadId === undefined || folded.members.some((m) => String(m.id) === String(leadId))
      ? folded.members
      : [{ id: leadId, name: 'lead', phase: 'active' }, ...folded.members];

// 颜色按「这个人是谁」取：Lead 固定深紫，其他角色用自己 role.json 里的颜色。
// 角色色只做标识：名字前一颗 6px 色点 + 消息左侧 2px 色轨，不再拿它铺大块实底。
// 发送者、收件人、依赖图两端都用同一种 chip：只有色点颜色不同，不分主次。
  const colorOfRow = (id, name) =>
    leadIds.has(String(id)) ? roleColors.lead : roleColors.colorFor(id, name);
  const chipStyle = () => ({ ...chatStyles.nameChip, color: T.labelPrimary });
  const dotStyle = (color) => ({ ...chatStyles.nameDot, border: `1px solid ${color}` });
// 顶部成员名单：同一个「色点 + 名字」，外面套一圈浅底细边做成胶囊。
  const rosterChipStyle = () => ({
    ...chatStyles.nameChip,
    color: T.labelPrimary,
    padding: '2px 9px',
    borderRadius: 999,
    border: `1px solid ${T.borderSoft}`,
    background: T.fieldBg,
  });
// 消息卡整圈边框平时只到发送者色的 40%（线太密不精致），鼠标移到这一条上才转实色；
// 依赖图行同理，平时无底色、悬停给极浅底色。调淡（含颜色字符串拼接）关在 tokens.js 里。
  const fade = withAlpha;
  const [hoverKey, setHoverKey] = React.useState(null);
// 下拉框自绘（appearance:none）之后没有原生焦点外观了，焦点自己用边框深浅表示（0.28 → 0.6）。
  const [focusKey, setFocusKey] = React.useState(null);
  const selectStyle = (key) =>
    focusKey === key ? { ...chatStyles.select, borderColor: chat.focusRing } : chatStyles.select;

// 本地窗口折出来的转达消息没有名字（宿主那边才查名册），进渲染前按 nameById 补上，
// 否则消息卡片的发送者胶囊是空的。
  const messages = React.useMemo(
    () =>
      folded.messages.map((row) => {
        if (typeof row.message.senderName === 'string') return row;
        const senderId = String(row.message.senderId);
        return {
          ...row,
          message: { ...row.message, senderName: nameById.get(senderId) ?? senderId },
        };
      }),
    [folded, nameById],
  );

// 默认周期 = 第一条消息 → 最新一条消息，这样页面上看到的是完整历史。
// 周期筛选的锚点是**所有消息**，不是只 Lead 的 @：Lead 一次没发过（没有任务投递记录）
// 时也要能按时间收窄消息流，不能因为「Lead 没说过话」就整条筛选条消失。
  const anchorRows = messages;
  const latest = messages[messages.length - 1];
  const boundRow = (messageId, fallback) =>
    messageId === undefined || messageId === null || messageId === ''
      ? fallback
      : anchorRows.find((row) => row.message.id === messageId) ?? fallback;
  const cycleStart = boundRow(range === null ? undefined : range.startId, messages[0]);
  const cycleEnd = boundRow(range === null ? undefined : range.endId, latest);
// 范围用 time 不用 seq：转达消息来自不同会话，seq 是各自会话的计数器，不可比。
  const startAt = cycleStart === undefined ? Number.NEGATIVE_INFINITY : cycleStart.time;
  const endAt = cycleEnd === undefined ? Number.POSITIVE_INFINITY : cycleEnd.time;
// 两个 @ 选择器互相独立，「起点晚于终点」可达；那一段确实为空，要明说，
// 而不是渲染成看起来整个会话都没消息的空白页签。
  const inverted = Number.isFinite(startAt) && Number.isFinite(endAt) && startAt > endAt;
  const timeShown = inverted ? [] : messages.filter((row) => row.time >= startAt && row.time <= endAt);
// 角色筛选和时间区间共同生效：先按时间收窄，再只看这个成员参与的往来。
  const shown =
    memberFilter === ''
      ? timeShown
      : timeShown.filter(
          (row) =>
            String(row.message.senderId) === memberFilter || String(row.message.targetId) === memberFilter,
        );
// 角色下拉的候选：消息里出现过的成员（Lead 除外），按名字排。
  const memberOptions = React.useMemo(() => {
    const byId = new Map();
    for (const row of messages) {
      for (const raw of [row.message.senderId, row.message.targetId]) {
        const id = String(raw);
        if (leadIds.has(id) || byId.has(id)) continue;
        byId.set(id, nameById.get(id) ?? id);
      }
    }
    return [...byId].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name));
  }, [messages, nameById, leadIds]);
// 只改渲染顺序：统计、@ 配对、翻页仍按时间正序处理 shown。
  const newestFirst = order !== 'asc';
  const ordered = newestFirst ? [...shown].reverse() : shown;
  const pairs = foldPairs(shown, nameById);
// 按这一屏出现过的角色名估一个统一宽度（中日韩按 13px、其他按 7.5px，再加左右内边距），
// 短的留白、长的不换行。只在依赖图里用，顶部成员胶囊保持自然宽度。
  const estimateChipWidth = (name) => {
    let width = 0;
    for (const ch of String(name)) width += ch.codePointAt(0) > 0x2e80 ? 13 : 7.5;
    return width + 20;
  };
  const graphChipNames = new Set(['Lead']);
  for (const pair of pairs) {
    graphChipNames.add(pair.leftName);
    graphChipNames.add(pair.rightName);
  }
  const graphChipWidth = Math.ceil(Math.max(56, ...[...graphChipNames].map(estimateChipWidth)));
  const graphChipStyle = () => ({
    ...chipStyle(),
    width: graphChipWidth,
    boxSizing: 'border-box',
  });
  const pending = shown.filter((row) => row.delivered !== true).length;

  const togglePair = (key) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const onLoadOlder = () => {
    if (typeof props.loadOlder !== 'function' || busy) return;
    setBusy(true);
    Promise.resolve(props.loadOlder()).then(
      () => setBusy(false),
      () => setBusy(false),
    );
  };

// 初次挂载什么都没看到时自动往前翻一次；宿主投影已经答过就不必翻
// （它从第一条事件折起，hasMore 是 false）。
  const teamSeen = folded.messages.length > 0 || folded.members.length > 0;
  const autoScan = React.useRef(false);
  const runScanRef = React.useRef(runScan);
  runScanRef.current = runScan;
  React.useEffect(() => {
    if (autoScan.current || teamSeen || canPage !== true || folded.hasMore !== true) return;
    autoScan.current = true;
    runScanRef.current(8);
  }, [canPage, folded.hasMore, teamSeen]);

// 群聊页签「打开就在最上面」：宿主所有页签共用同一根滚动条（scrollBody），切页签不重置它，
// 群聊于是停在上次读到的位置。本视图每次显示都重新挂载，所以在 layout effect 里、首帧绘制之前
// 把最近的可滚动祖先拉回顶部：没有可见跳动，也不跟正在阅读的人抢（挂载只发生一次）。
  const rootRef = React.useRef(null);
  React.useLayoutEffect(() => {
    const node = rootRef.current;
    if (node === null || node === undefined) return;
    resetHostScroll(node);
  }, []);
// 首帧快照还没到（SSE 首帧 / 账本异步读）：先显示加载中，不能误报「还没有群聊记录」。
// 根节点同样带 ref，「打开就在最上面」的 layout effect 只跑一次。
  if (page === null) {
    return h(
      'div',
      { ref: rootRef, style: chatStyles.root },
      h('style', { key: 'atr-md-css' }, MARKDOWN_CSS),
      h('div', { style: chatStyles.card }, h('div', { style: chatStyles.hint }, '正在加载群聊记录…')),
    );
  }

// 首帧数据已到且确实没有任何成员与消息时才算空态。
// 窗口被截断时的空页签不能声称这个会话从没有过团队：要说清记录在哪，并提供往前翻。
  if (folded.messages.length === 0 && folded.members.length === 0) {
    const truncated = canPage === true && folded.hasMore === true;
    return h('div', { ref: rootRef, style: chatStyles.root }, h(TeamChatEmpty, { p: { truncated, scan, runScan } }));
  }

// 算出来的值打包成 p 交给四段渲染模块，各模块内部再解构回原名；搬过去的渲染代码不改。
  const p = {
    roster, shown, pending, folded, leadIds, colorOfRow, rosterChipStyle, onLoadOlder, busy,
    anchorRows, cycleStart, cycleEnd, range, setRange, selectStyle, setFocusKey,
    memberFilter, setMemberFilter, memberOptions,
    pairs, inverted, expanded, togglePair, graphChipStyle, nameById, chipStyle, dotStyle,
    routes: Array.isArray(folded.routes) ? folded.routes : [],
    ordered, order, pickOrder, hoverKey, setHoverKey, fade,
  };

  return h(
    'div',
    { ref: rootRef, style: chatStyles.root },
// 群聊 Markdown 的作用域样式：把宿主 markdown 根节点拉回正文字号、块间距归零、块间换行折叠。
// 详见 markdown-style.js 的 MARKDOWN_CSS。
    h('style', { key: 'atr-md-css' }, MARKDOWN_CSS),
// 三段各成一张卡：统计+成员 / 角色依赖图 / 消息流（最后一张吃掉剩余高度）。
    h('div', { style: chatStyles.card }, h(TeamChatStats, { p })),
    h('div', { style: chatStyles.card }, h(TeamChatGraph, { p })),
    h('div', { style: { ...chatStyles.card, ...chatStyles.cardGrow } }, h(TeamChatMessages, { p })),
  );
}
//#endregion

export { TeamChatView };
