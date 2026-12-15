// 客户端真源码（lib/client.js 是构建产物，勿手改）。
// 新建会话选成员弹窗：自绘浮层（不用 React），颜色/圆角/字号/间距全部来自 tokens.js。

import { T } from '../tokens.js';

const F = T.font;
const L = T.layout;

/** 浮层 + 卡片共用的定位/配色。 */
function overlayStyle() {
  return {
    position: 'fixed',
    inset: '0',
    zIndex: '1000',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    boxSizing: 'border-box',
    background: T.dialog.overlay,
  };
}

function cardStyle() {
  return {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: `${L.gapBlock}px`,
    width: `min(${T.dialog.width}px, 100%)`,
    boxSizing: 'border-box',
    padding: `${L.gapSection}px`,
    borderRadius: T.dialog.radius,
    background: T.dialog.surface,
    color: T.labelPrimary,
    border: `1px solid ${T.border}`,
    boxShadow: T.dialog.shadow,
    fontFamily: T.fontFamily,
    fontSize: `${F.md}px`,
  };
}

function buttonStyle(primary = false) {
  return {
    padding: `${L.item.padY}px ${L.item.padX}px`,
    borderRadius: T.radiusSm,
    border: primary ? `1px solid ${T.focusBorder}` : T.button.border,
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    fontSize: `${F.sm}px`,
    cursor: 'pointer',
  };
}

function disabledStyle(disabled) {
  return { opacity: disabled ? '0.55' : '1', cursor: disabled ? 'default' : 'pointer' };
}

/** 菜单卡片骨架：标题 + 说明 + 内容 + 状态行 + 底部按钮。 */
function createCard(title) {
  const overlay = document.createElement('div');
  overlay.setAttribute('data-role', 'new-session-overlay');
  for (const [key, value] of Object.entries(overlayStyle())) overlay.style[key] = value;

  const card = document.createElement('div');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', title);
  card.setAttribute('data-role', 'new-session-dialog');
  for (const [key, value] of Object.entries(cardStyle())) card.style[key] = value;

  const heading = document.createElement('h2');
  heading.textContent = title;
  heading.style.margin = '0';
  heading.style.fontSize = `${F.lg}px`;
  heading.style.fontWeight = '600';
  heading.style.lineHeight = '1.4';
  heading.style.color = T.labelPrimary;

  const hint = document.createElement('p');
  hint.style.margin = '0';
  hint.style.fontSize = `${F.sm}px`;
  hint.style.lineHeight = '1.6';
  hint.style.color = T.labelSecondary;

  const status = document.createElement('p');
  status.setAttribute('data-role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.style.margin = '0';
  status.style.fontSize = `${F.sm}px`;
  status.style.lineHeight = '1.5';
  status.style.color = T.labelSecondary;
  status.style.display = 'none';

  card.appendChild(heading);
  card.appendChild(hint);
  overlay.appendChild(card);
  return { overlay, card, heading, hint, status };
}

/** 一张成员候选按钮：色点 + 成员名 + 角色名。 */
function createCandidateButton(candidate) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('data-role', 'member-candidate');
  button.setAttribute('data-preset-id', String(candidate.presetId));
  button.style.display = 'flex';
  button.style.alignItems = 'center';
  button.style.gap = `${L.gapLine}px`;
  button.style.width = '100%';
  button.style.boxSizing = 'border-box';
  button.style.padding = `${L.item.padY}px ${L.item.padX}px`;
  button.style.border = `1px solid ${T.borderSoft}`;
  button.style.borderRadius = T.radiusMd;
  button.style.background = T.fieldBg;
  button.style.color = T.labelPrimary;
  button.style.font = 'inherit';
  button.style.fontSize = `${F.md}px`;
  button.style.textAlign = 'left';
  button.style.cursor = 'pointer';

  const dot = document.createElement('span');
  dot.style.width = '10px';
  dot.style.height = '10px';
  dot.style.borderRadius = '50%';
  dot.style.flex = '0 0 auto';
  dot.style.background = candidate.color;
  button.appendChild(dot);

  const text = document.createElement('span');
  text.style.display = 'flex';
  text.style.flexDirection = 'column';

  const memberName = document.createElement('span');
  memberName.textContent = String(candidate.memberName ?? candidate.presetId ?? '');
  memberName.style.fontSize = `${F.md}px`;
  memberName.style.lineHeight = '1.4';
  text.appendChild(memberName);

  const roleName = document.createElement('span');
  roleName.textContent = String(candidate.name ?? '');
  roleName.style.fontSize = `${F.sm}px`;
  roleName.style.lineHeight = '1.4';
  roleName.style.color = T.labelSecondary;
  text.appendChild(roleName);

  button.appendChild(text);

  button.addEventListener('mouseenter', () => { button.style.background = T.hoverBg; });
  button.addEventListener('mouseleave', () => { button.style.background = T.fieldBg; });
  return button;
}

/** 弹窗公共外壳：挂到 body、Esc/遮罩取消、焦点归还、关闭只执行一次。 */
function mountOverlay(overlay, { onEscape, onBackdrop, canClose }) {
  const doc = document;
  const previous = doc.activeElement;
  const keydown = (event) => {
    if (event === null || typeof event !== 'object' || event.key !== 'Escape') return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    if (canClose()) onEscape();
  };
  const click = (event) => {
    if (event === null || typeof event !== 'object' || event.target !== overlay) return;
    if (canClose()) onBackdrop();
  };
  doc.addEventListener('keydown', keydown);
  overlay.addEventListener('click', click);
  doc.body.appendChild(overlay);
  let closed = false;
  return {
    close() {
      if (closed) return;
      closed = true;
      doc.removeEventListener('keydown', keydown);
      overlay.removeEventListener('click', click);
      overlay.remove();
      if (previous !== null && previous !== undefined && typeof previous.focus === 'function') previous.focus();
    },
  };
}

/** 新建会话选成员弹窗。
 * - 点某个成员：调 onPick(candidate)，返回 Promise；成功后关窗，失败把错误留在窗里可重试。
 * - 点「使用默认」：关窗后调 onDefault()。
 * - 取消/Esc/点遮罩：关窗，不建会话。
 * @param {{ candidates: object[], onPick: (candidate: object) => Promise<void>, onDefault: () => void, onClose?: (reason: string) => void }} options */
function openPickerDialog({ candidates, onPick, onDefault, onClose }) {
  const { overlay, card, hint, status } = createCard('新建会话');
  hint.textContent = candidates.length > 0
    ? '选择这个会话使用的成员（角色），整套按该角色配置来；或者用默认。'
    : '还没有可用成员（角色），可以直接用默认新建会话。';

  const list = document.createElement('div');
  list.setAttribute('data-role', 'member-list');
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = `${L.gapLine}px`;
  list.style.maxHeight = '50vh';
  list.style.overflowY = 'auto';
  card.appendChild(list);

  const buttons = [];
  const candidateButtons = [];
  let busy = false;
  let session = null;

  const setBusy = (value) => {
    busy = value;
    for (const button of buttons) {
      button.disabled = value;
      Object.assign(button.style, disabledStyle(value));
    }
  };
  const setStatus = (text, isError = false) => {
    status.textContent = text;
    status.style.display = text.length === 0 ? 'none' : 'block';
    status.style.color = isError ? T.error : T.labelSecondary;
  };
  const close = (reason) => {
    session?.close();
    onClose?.(reason);
  };
  const cancel = () => {
    if (busy) return;
    close('cancel');
  };
  const pickDefault = () => {
    if (busy) return;
    close('default');
    onDefault();
  };
  const pickCandidate = (candidate) => {
    if (busy) return;
    setBusy(true);
    setStatus('正在创建会话…');
    Promise.resolve()
      .then(() => onPick(candidate))
      .then(
        () => { close('picked'); },
        (error) => {
          setBusy(false);
          setStatus(String((error && error.message) || error), true);
        },
      );
  };

  for (const candidate of candidates) {
    const button = createCandidateButton(candidate);
    candidateButtons.push(button);
    buttons.push(button);
    button.addEventListener('click', () => pickCandidate(candidate));
    list.appendChild(button);
  }

  card.appendChild(status);

  const footer = document.createElement('div');
  footer.style.display = 'flex';
  footer.style.justifyContent = 'flex-end';
  footer.style.gap = `${L.gapLine}px`;

  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.textContent = '取消';
  cancelButton.setAttribute('data-action', 'cancel');
  Object.assign(cancelButton.style, buttonStyle(false));
  cancelButton.addEventListener('click', cancel);
  buttons.push(cancelButton);

  const defaultButton = document.createElement('button');
  defaultButton.type = 'button';
  defaultButton.textContent = '使用默认';
  defaultButton.setAttribute('data-action', 'default');
  Object.assign(defaultButton.style, buttonStyle(true));
  defaultButton.addEventListener('click', pickDefault);
  buttons.push(defaultButton);

  footer.appendChild(cancelButton);
  footer.appendChild(defaultButton);
  card.appendChild(footer);

  session = mountOverlay(overlay, { onEscape: cancel, onBackdrop: cancel, canClose: () => !busy });
  const initial = candidateButtons.length > 0 ? candidateButtons[0] : defaultButton;
  if (typeof initial.focus === 'function') initial.focus();
}

/** 读候选失败等场景的提示窗：只有标题 + 一句错误 + 关闭。 */
function openNoticeDialog({ title, message, onClose }) {
  const { overlay, card, hint, status } = createCard(title);
  hint.textContent = message;
  hint.style.color = T.error;
  const footer = document.createElement('div');
  footer.style.display = 'flex';
  footer.style.justifyContent = 'flex-end';
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.textContent = '关闭';
  closeButton.setAttribute('data-action', 'close');
  Object.assign(closeButton.style, buttonStyle(false));
  footer.appendChild(closeButton);
  card.appendChild(footer);
  status.style.display = 'none';
  const session = mountOverlay(overlay, {
    onEscape: () => { session.close(); onClose?.(); },
    onBackdrop: () => { session.close(); onClose?.(); },
    canClose: () => true,
  });
  closeButton.addEventListener('click', () => { session.close(); onClose?.(); });
  if (typeof closeButton.focus === 'function') closeButton.focus();
}

export { openPickerDialog, openNoticeDialog };
