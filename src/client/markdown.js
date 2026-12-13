// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 宿主自带的 markdown 渲染器：官方聊天正文用的就是 MarkdownText（@deepseek-ai/dsh-client-ui-primitives 导出，含样式表）。
// 不自己写解析器，也不抄它的样式。构建器只允许相对 import，平台模块必须用 require 原样透传。
// 老版本 dsh 没导出时保持 null，调用方退回纯文本，不白屏。

import { h } from './react.js';

// dsh 0.3.0 把客户端入口挪到 `./client`（包根是宿主侧），0.2.2 只有包根；
// 按新入口优先探测，两个版本都能拿到客户端那份。
let primitives = null;
for (const id of [
  '@deepseek-ai/dsh-client-ui-primitives/client',
  '@deepseek-ai/dsh-client-ui-primitives',
]) {
  try {
    const loaded = require(id);
    if (loaded !== null && loaded !== undefined && loaded.MarkdownText !== undefined) {
      primitives = loaded;
      break;
    }
  } catch {
    // 这个版本没有该入口：继续试下一个。
  }
}
// 它是 memo(...) 的产物：typeof 是 object 不是 function，别用 typeof 判断，
// 否则整段静默退回纯文本。
const MarkdownText = primitives === null ? null : primitives.MarkdownText;

// 宿主渲染器从 context.labels.code.copyLabel 读代码围栏复制按钮的文案；
// 只传 text / variant 时 labels 是 undefined，渲染任意带代码围栏的正文即抛 TypeError，
// 整个 conversation.view 插槽被错误边界摘掉（现象是群聊页签整片空白）。这里由插件自己补齐契约。
const MARKDOWN_LABELS = {
  code: {
    copyLabel: '复制',
    copiedLabel: '已复制',
    // 代码卡片的标题栏：语言缺失时的标题 + 换行/不换行两个动作（`CodeToolbarLabels`）。
    toolbarLabels: { codeLabel: '代码', wrapLabel: '换行', unwrapLabel: '不换行' },
  },
  footnotes: '脚注',
};

// 统一入口：永远补上 labels，调用方不必知道宿主这份契约。
const Markdown =
  MarkdownText === null
    ? null
    : function Markdown(props) {
        const labels = props.labels === undefined || props.labels === null ? MARKDOWN_LABELS : props.labels;
        return h(MarkdownText, { ...props, labels });
      };

export { Markdown, MarkdownText, MARKDOWN_LABELS };
