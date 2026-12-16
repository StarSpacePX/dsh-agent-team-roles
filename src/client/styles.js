// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 设置区样式 + 群聊 tab 样式（chatStyles）。
// 颜色 / 圆角 / 字体不写字面量：全部来自 tokens.js（官方 --dsw-* 令牌或群聊冻结值），由测试钉住。

import { T, chat, caretImage } from './tokens.js';

// 字号与几何只从 tokens.js 取：F = 字号五档（15/13/12/11/10），L = 三档间距 + 行几何。
const F = T.font;
const L = T.layout;

/** 「行」的范式：[内容 | 开关列] 两列网格。
 * level = 缩进级数（1 = 二级行，缩进一个 ▸ 宽，与标题文字对齐）。
 * 要调整行高 / 缩进 / 开关列宽，只改 T.layout。 */
const rowStyle = (level = 0, extra = {}) => {
// padY 是唯一允许在范式默认值上覆盖的数字（带底色的标题行要 headPadY），
// 其余一律从 L.row 取，测试才能直接断言整条 padding 简写。
  const { padY = L.row.padY, ...rest } = extra;
  return {
    display: 'grid',
    gridTemplateColumns: `1fr ${L.row.toggle}px`,
    gap: L.row.gap,
    alignItems: 'center',
    padding: `${padY}px ${L.row.padX}px ${padY}px ${L.row.padX + level * L.row.indent}px`,
    borderRadius: T.radiusSm,
    ...rest,
  };
};

// 面板的壳：root 管纵向排布，page 再加页签页的宽度与位置。
// 宽度照抄官方输入框卡片那对变量（clearance 16px / 卡片上限 712px），两块盒子逐像素相同。
// 不许自己算 64%：参照系会变成 viewArea 而不是会话列，面板会宽出 89px、上下对不齐。
const rootBox = { display: 'flex', flexDirection: 'column', gap: L.gapSection, fontSize: F.md, color: 'inherit' };
const pageBox = {
  width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))',
  maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
  margin: '0 auto',
  padding: '16px 0 24px',
  boxSizing: 'border-box',
};

const styles = {
  root: { ...rootBox },
  page: { ...rootBox, ...pageBox },
  hint: { opacity: 0.7, fontSize: F.sm, lineHeight: 1.6 },
  row: { display: 'flex', gap: L.gapLine, alignItems: 'center', flexWrap: 'wrap' },
  button: {
    padding: '4px 10px',
    borderRadius: T.radiusSm,
    border: T.button.border,
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    fontSize: F.sm,
  },
  danger: { color: T.error },
// 输入框统一走官方那一套（T.field：0.5px 细边 + radius-md + font: inherit）。
  input: { ...T.field, minWidth: 180 },
// 横排里的输入框：flex 吃掉剩余宽度，否则只剩 180px。
  inputGrow: { ...T.field, minWidth: 180, flex: '1 1 180px' },
// 下拉框：官方输入框的壳 + 自绘箭头（appearance:none 之后原生箭头会消失）。
  select: {
    ...T.field,
    appearance: 'none',
    WebkitAppearance: 'none',
    outline: 'none',
    paddingRight: 22,
    backgroundImage: caretImage,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'right 8px center',
    backgroundSize: '10px 10px',
    minWidth: 180,
  },
// 「角色列表」一整块（一个角色一行）与「这个角色的全部设置」都撑满上限宽度。
// 不做左右两列：窗口一拉宽就并排、左列几个角色就结束、下面留一大块空白。
  columns: { display: 'flex', flexDirection: 'column', gap: L.gapSection },
  roles: { display: 'flex', flexDirection: 'column', gap: L.gapLine },
  roleItem: {
    textAlign: 'left',
    padding: `${L.item.padY}px ${L.item.padX}px`,
    borderRadius: T.radiusSm,
// 必须与 roleItemActive 同用长写属性：简写 + 只覆盖 borderColor 会让失去选中的那行留下黑框。
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'transparent',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    fontSize: F.sm,
  },
  roleItemActive: { borderColor: T.border, background: T.chipBg },
// 这一整块纵向排、整宽。没有 flex: 1 1 420px：外壳纵向之后它变成「高度至少 420」。
  detail: { display: 'flex', flexDirection: 'column', gap: L.gapBlock },
  field: { display: 'flex', flexDirection: 'column', gap: L.gapLine },
// 字段标题统一一份，对齐官方 fields.module.css 的 .label（13px / 500 / 1.5 / label-primary）。
  label: { fontSize: F.md, fontWeight: 500, lineHeight: 1.5, color: T.labelPrimary },
// 标题 + ⓘ 同一行：挂在标签 span 自己身上，不包一层 div（夹具按 div > span + input 找输入框）。
  labelInline: { display: 'inline-flex', alignItems: 'center', gap: 4 },
// 层级标题：加粗 + 稍放大 + 一条分隔线，跟下面的字段拉开距离。
  sectionHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '2px 0 5px',
    marginTop: 2,
    borderBottom: `1px solid ${T.borderSoft}`,
  },
  sectionTitle: { fontSize: F.md, fontWeight: 700, letterSpacing: '0.02em' },
// 配置说明收进这个圆点：鼠标放上去（title）才展开。
  info: {
    flex: '0 0 auto',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 14,
    height: 14,
    borderRadius: '50%',
    border: `1px solid ${T.border}`,
    opacity: 0.55,
    fontSize: F.xxs,
    lineHeight: 1,
    fontStyle: 'italic',
    cursor: 'help',
    userSelect: 'none',
  },
// 列表 gap = gapLine - 2×padY：行与行文字的间距就是范式里的 gapLine。
  table: { display: 'flex', flexDirection: 'column', gap: L.gapLine - 2 * L.row.padY },
// 普通行 / 二级行（level:1）：二级行缩进一级，跟标题文字对齐。
  line: rowStyle(0),
  child: rowStyle(1),
// 分组行：普通行的底 + 灰底 + 加粗（能力行里「ego（33 个）」那些）。
  lineStrong: rowStyle(0, { fontWeight: 600 }),
// 带底色的标题行：跟分组行同宽同列，这样「整类 / 全部开关」的复选框正好在同一列。
  lineGroup: rowStyle(0, {
    padY: L.row.headPadY,
    background: T.chipBg,
    fontWeight: 600,
  }),
// MCP 那一行（McpPanel 的标题）与上面的分组行同一层，长得一样。
  panelHeader: rowStyle(0, {
    padY: L.row.headPadY,
    background: T.chipBg,
    fontWeight: 600,
  }),
  groupToggle: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    textAlign: 'left',
    padding: 0,
    border: 'none',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    font: 'inherit',
    fontWeight: 600,
  },
// 未勾选标记画真正的左边框，不用 boxShadow inset：行有 5px 圆角，内阴影会顺着圆角绕成「{」形。
// 左侧两个圆角压平，笔画才是直的。
  lineOverride: {
    borderLeft: `2px solid ${T.divider}`,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
  },
// 二级行的名字：字号 = 正文基准、不加粗、不用等宽字体
// （等宽在 Windows 会落到 Courier New，同 13px 也显得又小又细）。
  id: { fontSize: F.md },
  badge: { fontSize: F.xxs, opacity: 0.6, textAlign: 'right' },
  pre: {
    margin: 0,
    padding: 8,
    borderRadius: T.radiusSm,
    background: T.chipBg,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: F.xs,
    whiteSpace: 'pre-wrap',
    overflowX: 'auto',
  },
  textarea: {
    width: '100%',
    minHeight: 90,
    padding: 8,
    borderRadius: T.radiusMd,
    border: `0.5px solid ${T.border}`,
    background: T.fieldBg,
    color: 'inherit',
    font: 'inherit',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: F.sm,
  },
  error: { color: T.error, fontSize: F.sm, whiteSpace: 'pre-wrap' },
};

const chatStyles = {
// 间距只用三档：8（组内）/ 10（卡片之间）/ 12（卡内）；圆角 8/10；线只用于分隔性质不同的东西。
// 宽度照抄官方输入框卡片那对变量（两侧 clearance / 卡片上限 712px），不再铺满整个面板：
// 与设置区、裁决列表同一条竖线，左右各留一段白。
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    fontSize: F.md,
    minHeight: 0,
    flex: 1,
    width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))',
    maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
    margin: '0 auto',
    padding: '10px 0',
    boxSizing: 'border-box',
  },
// 三张卡片：统计+成员 / 角色依赖图 / 消息流。卡面用主题的二级底色，浅色主题下近白、深色主题下自然抬升。
  card: {
    background: T.chipBg,
    border: `1px solid ${T.borderSoft}`,
    borderRadius: 10,
    overflow: 'hidden',
  },
// 消息流那张卡吃掉剩余高度，列表在卡内滚动。
  cardGrow: { flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0 },
// 顶部统计卡：一行里放「数字 + 竖分隔 + 成员胶囊」。
  cardTop: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', flexWrap: 'wrap' },
// 顶部统计行：行本身没有框，数字与标签并排；统计与成员之间一条竖分隔。
  header: {
    display: 'flex',
    gap: 12,
    flexWrap: 'wrap',
    alignItems: 'center',
    color: 'inherit',
  },
// 单个统计项：不再各自套小框，只留「数字 + 标签」，靠留白分档。
  stat: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 5,
  },
  statValue: { fontSize: F.lg, fontWeight: 600, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em' },
  statLabel: { fontSize: F.xs, opacity: 0.6 },
// 统计区与成员区之间的竖分隔（1px 竖线，高度跟文字走）。
  headerDivider: { width: 1, height: 18, background: T.borderSoft, flex: '0 0 auto' },
// 零散小注解（「历史未载完」「整份日志」）：最轻的一级，不抢眼。
  note: { fontSize: F.xs, opacity: 0.55 },
  roster: { display: 'flex', gap: 6, flexWrap: 'wrap' },
// 成员名单（形状见 chat/view.js 的 rosterChipStyle）：色点 + 名字 + 阶段，不再是实底大色块。
  list: { display: 'flex', flexDirection: 'column', gap: 0, overflowY: 'auto', minHeight: 0 },
// 消息行：左侧 2px 发送者色轨 + 细下分隔线；右侧单独一列放时间与送达状态。
// 颜色不写在这里：它在角色的 role.json 里，由 chat/colors.js 从 /state 取、渲染时 inline 上色。
  message: {
    display: 'flex',
    alignItems: 'stretch',
    gap: 12,
    borderLeft: '2px solid transparent',
    borderBottom: `1px solid ${T.borderSoft}`,
    padding: '8px 12px 9px',
    transition: 'background 0.12s ease',
  },
// 消息主体：谁 → 谁 + 正文，占满除右侧 meta 列以外的宽度。
  msgMain: { flex: '1 1 auto', minWidth: 0 },
// 「谁 → 谁」这一行：两边都一样重，只有色点颜色不同。
  meta: {
    display: 'flex',
    gap: 6,
    alignItems: 'center',
    fontSize: F.xs,
    opacity: 1,
    marginBottom: 3,
    flexWrap: 'wrap',
  },
// 名字 chip：不再用实底，只留「色点 + 名字」。
  nameChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    fontWeight: 600,
    fontSize: F.sm,
    letterSpacing: '0.01em',
  },
// 角色圆圈：空心环（本色描边、透明底）。8px + 1px 细边，圆度才够，7px 那档在小字号里会看着发方。
  nameDot: { width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto', boxSizing: 'border-box', background: 'transparent' },
// 右侧 meta 列：时间在上、送达状态在下，统一右对齐。
  metaCol: {
    flex: '0 0 auto',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 2,
    fontSize: F.xs,
  },
// 悬停时的极浅底色：只提亮一点，不盖住角色色轨。
  rowHover: { background: T.hoverBg },
// 时间用最轻的一级文字色，不跟状态色走；送达状态保持自己的绿 / 橙 / 红（ok / pending / failed）。
  time: { color: T.labelTertiary, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  body: { margin: 0, fontFamily: 'inherit', fontSize: F.sm, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
// 消息正文的「展开 / 收起」：无边框小字按钮，跟正文同侧对齐。
  foldButton: {
    alignSelf: 'flex-start',
    marginTop: 2,
    padding: '2px 0',
    border: 'none',
    background: 'transparent',
    color: T.labelSecondary,
    fontSize: F.xs,
    cursor: 'pointer',
  },
  ok: { color: chat.ok },
// 每一条的发送结果保持独立的绿 / 红，不受发送者颜色影响。
  pending: { color: chat.pending },
  failed: { color: chat.failed, fontWeight: 600 },
// 分区标题（「角色依赖图」/「消息流」）：中性深灰小标 + 一条延伸到右端的细线，不再用主题紫。
  sectionTitle: { fontSize: F.sm, fontWeight: 600, letterSpacing: '0.08em', color: T.labelSecondary, flex: '0 0 auto' },
// 标题右侧的细线：把标题与控件隔开，同时给分区一个明确的起点。
  sectionRule: { flex: '1 1 auto', height: 0, borderTop: `1px solid ${T.borderSoft}`, minWidth: 12 },
// 标题行：卡内顶部一条，标题在左、右侧控件，底边一条细分隔线。
  sectionBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 12px',
    borderBottom: `1px solid ${T.borderSoft}`,
    flex: '0 0 auto',
  },
  orderGroup: { display: 'flex', gap: 4, marginLeft: 'auto' },
  orderBtn: {
    padding: '2px 8px',
    borderRadius: 6,
    border: `1px solid ${T.borderSoft}`,
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    fontSize: F.xs,
    opacity: 0.7,
  },
  // 当前生效的那一侧（默认倒序）实心高亮：深底白字，一眼看出现在按哪种顺序读。
  orderOn: { opacity: 1, fontWeight: 600, background: T.labelPrimary, borderColor: T.labelPrimary, color: chat.chipText },
  // 用户 2026-10-13：「@统计周期 去掉 @，把整行搞好看一点、大一点点」——整行当一条工具条
  // 13px、控件加高加圆角；后来（同日）「去掉灰底，加个亮灰色框框」——填充改成描边。
  controls: {
    display: 'flex',
    gap: 10,
    alignItems: 'center',
    flexWrap: 'wrap',
    fontSize: F.md,
    fontWeight: 400,
    color: 'inherit',
    // 用户 2026-10-13：「第二行我框起来的去掉灰底，加个亮灰色框框」→ 再去掉外框，
    // 现在这一条只剩白底与两个下拉框，灰色全部下放到控件自身。
    background: 'transparent',
    border: 'none',
    borderRadius: 8,
    padding: '10px 12px 2px',
  },
  // 短横线分隔符（<起始> - <结束>），用最轻的一级灰。
  controlLabel: { fontSize: F.sm, opacity: 0.6 },
  select: {
    font: 'inherit',
    fontSize: F.md,
    // 用户 2026-10-13：「点击再取消后框框不见了」→ 跟着宿主的做法走：关掉原生外观
    // （`appearance:none`）自己画箭头，边框永远由我们控制，浏览器那圈焦点外观不再插手。
    appearance: 'none',
    WebkitAppearance: 'none',
    outline: 'none',
    padding: '3px 22px 3px 8px',
    borderRadius: 6,
// 白底 + 亮灰细边。长写三件套（不是 border 简写）：聚焦态只覆盖 borderColor，
// 若这里是简写，失焦那一刻 React 会删掉 borderColor → 边框落回 currentColor（黑）。
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: chat.hairline,
    background: 'transparent',
    backgroundImage: chat.caretImage,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'right 6px center',
    backgroundSize: '10px 10px',
    color: 'inherit',
    maxWidth: 260,
  },
  graph: { display: 'flex', flexDirection: 'column', gap: 0, padding: '2px 12px 8px' },
// 依赖图行：对齐的两列 + 等宽数字，行间一条细线；悬停给极浅底色。
  graphRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    border: 'none',
    borderBottom: `1px solid ${T.borderSoft}`,
    borderRadius: 0,
    padding: '7px 4px',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    lineHeight: '20px',
    textAlign: 'left',
    cursor: 'pointer',
  },
  arrow: { opacity: 0.45, fontSize: F.sm },
// 展开行里的正文摘要：整行单行、行尾省略，全文挂在 title 上悬停可看。
  tlText: {
    flex: '1 1 auto',
    minWidth: 0,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
// 消息数去掉 marginLeft: auto 的右靠，落在两个胶囊之间（跟着 graphRow 的 8px 间距走）。
  count: { fontSize: F.sm, opacity: 0.6, fontVariantNumeric: 'tabular-nums' },
// 行尾的成员模型：靠右对齐，等宽字体，不抢胶囊的视觉重量。
  graphRoute: {
    marginLeft: 'auto',
    flex: '0 0 auto',
    fontSize: F.xs,
    opacity: 0.55,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    whiteSpace: 'nowrap',
  },
  timeline: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    margin: '2px 0 6px 14px',
    paddingLeft: 10,
    borderLeft: chat.separatorLine,
  },
  tlRow: { display: 'flex', gap: 8, fontSize: F.xs, opacity: 0.9 },
  tlTime: { fontVariantNumeric: 'tabular-nums', opacity: 0.75, flex: '0 0 auto' },
  empty: { border: chat.dashedBorder, borderRadius: 8, padding: '14px', opacity: 0.85, lineHeight: 1.7 },
};

export { styles, chatStyles };
