/** 极简假 DOM：只实现弹窗用到的节点能力，给客户端弹窗用例直接驱动。 */

function createElement(tag, document) {
  return {
    tagName: String(tag).toUpperCase(),
    style: {},
    attributes: new Map(),
    children: [],
    parent: null,
    listeners: new Map(),
    textContent: '',
    disabled: false,
    setAttribute(key, value) { this.attributes.set(key, String(value)) },
    getAttribute(key) { return this.attributes.get(key) ?? null },
    appendChild(child) { child.parent = this; this.children.push(child); return child },
    remove() {
      if (this.parent === null) return
      const index = this.parent.children.indexOf(this)
      if (index >= 0) this.parent.children.splice(index, 1)
      this.parent = null
    },
    addEventListener(type, handler) {
      const list = this.listeners.get(type) ?? []
      list.push(handler)
      this.listeners.set(type, list)
    },
    removeEventListener(type, handler) {
      const list = this.listeners.get(type) ?? []
      const index = list.indexOf(handler)
      if (index >= 0) list.splice(index, 1)
    },
    focus() { document.activeElement = this },
    click() {
      for (const handler of [...(this.listeners.get('click') ?? [])]) {
        handler({ target: this, preventDefault() {}, stopPropagation() {} })
      }
    },
  }
}

function createFakeDocument() {
  const document = {
    activeElement: null,
    listeners: new Map(),
    addEventListener(type, handler) {
      const list = document.listeners.get(type) ?? []
      list.push(handler)
      document.listeners.set(type, list)
    },
    removeEventListener(type, handler) {
      const list = document.listeners.get(type) ?? []
      const index = list.indexOf(handler)
      if (index >= 0) list.splice(index, 1)
    },
    dispatch(type, event) {
      for (const handler of [...(document.listeners.get(type) ?? [])]) handler(event)
    },
    createElement(tag) { return createElement(tag, document) },
    body: null,
  }
  document.body = createElement('body', document)
  return document
}

function walk(node, visit) {
  visit(node)
  for (const child of node.children) walk(child, visit)
}

function findAll(root, predicate) {
  const out = []
  walk(root, (node) => { if (predicate(node) === true) out.push(node) })
  return out
}

/** 传 document 或节点都行：document 取 body 当根。 */
const rootOf = (input) => (input !== null && typeof input === 'object' && input.body !== undefined ? input.body : input)
const byRole = (root, role) => findAll(rootOf(root), (node) => node.attributes?.get('data-role') === role)
const byAction = (root, action) => findAll(rootOf(root), (node) => node.attributes?.get('data-action') === action)

function textOf(root) {
  let out = ''
  walk(rootOf(root), (node) => { if (typeof node.textContent === 'string') out += `${node.textContent}\n` })
  return out
}

export { createFakeDocument, walk, findAll, byRole, byAction, textOf }
