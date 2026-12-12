/** 成员回话在群聊里有两个来源：显式 send_message 的转达（agent/inbox/spliced），
 * 和成员跑完自动回传的结算通知（user/message + source.kind=subagent-settled）。
 * 这两个事件类型不同，在群聊里是同一个语义：都是成员说的话。用例钉住「两种都进账本、
 * 普通用户消息不进」。 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { relayWrites } from '../lib/host/relay-record.js'
import { relayRowsFromEvent, routeRowsFromEvent, settlementRowsFromEvent } from '../lib/team-messages.js'

const LEAD = { id: 'lead-1', header: {} }

/** 一次成员跑完的结算通知：抬头 + closing message 标记 + 正文。 */
function settlementEvent({ seq = 7, time = 1_700_000_000_000, senderId = 'devtest', texts } = {}) {
  return {
    type: 'user/message',
    seq,
    time,
    data: {
      content: (texts ?? ['Background subagent devtest finished.', 'Its closing message:', '做完了']).map(text => ({ type: 'text', text })),
      source: { kind: 'subagent-settled', form: 'notice', stopReason: 'completed', senderSessionId: senderId },
    },
  }
}

test('结算通知进群聊：剥掉抬头，只留成员真正说的 closing message', () => {
  const rows = settlementRowsFromEvent(settlementEvent(), 'lead-1')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].message.senderId, 'devtest')
  assert.equal(rows[0].message.targetId, 'lead-1')
  assert.equal(rows[0].message.content[0].text, '做完了')

  const writes = relayWrites(LEAD, settlementEvent())
  assert.equal(writes.length, 1)
  assert.ok(writes[0].file.endsWith('lead-1.jsonl'), writes[0].file)
  assert.equal(writes[0].rows.length, 1)
})

test('结算通知没有 closing message 时，summary 之后的正文照收', () => {
  const rows = settlementRowsFromEvent(
    settlementEvent({ texts: ['Background subagent devtest finished.', 'It left no closing message.', 'Structured result: {"ok":true}'] }),
    'lead-1',
  )
  assert.equal(rows.length, 1)
  assert.ok(rows[0].message.content[0].text.includes('Structured result'))
})

test('普通用户消息（source.kind=user）绝不进群聊', () => {
  const event = {
    type: 'user/message',
    seq: 1,
    time: 1,
    data: { content: [{ type: 'text', text: '用户自己的话' }], source: { kind: 'user' } },
  }
  assert.deepEqual(settlementRowsFromEvent(event, 'lead-1'), [])
  assert.deepEqual(relayWrites(LEAD, event), [])
})

test('显式转达消息（agent/inbox/spliced）照常进群聊', () => {
  const event = {
    type: 'agent/inbox/spliced',
    seq: 3,
    time: 2,
    data: {
      inserted: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Team message from devtest:' }, { type: 'text', text: '收到' }],
          source: { kind: 'agent-message', form: 'relay', senderSessionId: 'devtest' },
        },
      ],
    },
  }
  const rows = relayRowsFromEvent(event, 'lead-1')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].message.senderId, 'devtest')
  assert.equal(rows[0].message.content[0].text, '收到')
  assert.equal(relayWrites(LEAD, event).length, 1)
})

test('另一种运行时抬头（Agent lead sent a message:）也要剥掉', () => {
  const event = {
    type: 'agent/inbox/spliced',
    seq: 4,
    time: 3,
    data: {
      inserted: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Agent lead sent a message:' }, { type: 'text', text: '这是对账消息' }],
          source: { kind: 'agent-message', form: 'relay', senderSessionId: 'lead-1' },
        },
      ],
    },
  }
  const rows = relayRowsFromEvent(event, 'fc5a1a3e')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].message.content[0].text, '这是对账消息')
})

/** 成员会话创建时写 `subagent/descriptor`（seq 1），模型路由就在里面。
 * 这条事件和消息走同一条消费链路：落成账本 route 行，不另读会话、不存内存。 */
test('成员会话的 subagent/descriptor 落成账本 route 行', () => {
  const event = {
    type: 'subagent/descriptor',
    seq: 1,
    time: 1_700_000_000_000,
    data: {
      version: 3,
      mode: 'continuable',
      provider: 'spawn',
      label: '待命成员',
      agentProvider: 'deepseek-account',
      agentModel: 'deepseek-flash',
      agentReasoningEffort: 'high',
    },
  }
  const rows = routeRowsFromEvent(event, 'child-1')
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].route, {
    memberId: 'child-1',
    provider: 'deepseek-account',
    model: 'deepseek-flash',
    reasoningEffort: 'high',
  })

  const writes = relayWrites({ id: 'child-1', header: { parentSession: 'lead-1' } }, event)
  assert.equal(writes.length, 1)
  assert.ok(writes[0].file.endsWith('lead-1.jsonl'), writes[0].file)
  assert.equal(writes[0].rows[0].route.memberId, 'child-1')
})

test('没有模型字段的 descriptor 不写 route 行', () => {
  const rows = routeRowsFromEvent({ type: 'subagent/descriptor', seq: 1, data: { version: 3, mode: 'continuable' } }, 'child-1')
  assert.deepEqual(rows, [])
})
