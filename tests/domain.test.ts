import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localDate, shiftDate, newTask, matchesView, parseQuickDate } from '../src/domain.ts'

test('local dates cross month/year/leap boundaries without UTC drift', () => {
  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01')
  assert.equal(shiftDate('2028-02-28', 1), '2028-02-29')
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28')
  assert.equal(localDate(new Date(2026, 11, 1, 0, 1)), '2026-12-01')
})
test('today includes overdue, excludes completed and deleted; upcoming is seven dates', () => {
  const task = newTask('测试任务'); task.due_date = '2026-11-30'
  assert.equal(matchesView(task, 'today', '', '2026-12-01'), true)
  assert.equal(matchesView(task, 'upcoming', '', '2026-12-01'), false)
  task.due_date = '2026-12-07'
  assert.equal(matchesView(task, 'upcoming', '', '2026-12-01'), true)
  task.due_date = '2026-12-08'
  assert.equal(matchesView(task, 'upcoming', '', '2026-12-01'), false)
  task.completed_at = new Date().toISOString()
  assert.equal(matchesView(task, 'all', '', '2026-12-01'), false)
  assert.equal(matchesView(task, 'completed', '', '2026-12-01'), true)
  task.deleted_at = new Date().toISOString()
  assert.equal(matchesView(task, 'completed', '', '2026-12-01'), false)
  assert.equal(matchesView(task, 'trash', '', '2026-12-01'), true)
})
test('quick parsing proposes explicit valid date/time, preserves invalid clocks', () => {
  assert.deepEqual(parseQuickDate('明天下午3点交报告', '2026-12-31'), { title: '交报告', date: '2027-01-01', time: '15:00' })
  assert.deepEqual(parseQuickDate('今天上午12点整理资料', '2026-12-01'), { title: '整理资料', date: '2026-12-01', time: '00:00' })
  assert.equal(parseQuickDate('99点开会', '2026-12-01').time, null)
  assert.equal(parseQuickDate('下午3:99开会', '2026-12-01').title, '下午3:99开会')
  assert.equal(parseQuickDate('写 Rust 计划', '2026-12-01').date, null)
})

import { taskContext } from '../src/ai-context.ts'

test('AI context includes only explicitly supplied non-deleted tasks and bounds the payload', () => {
  const sample = newTask('明确选择的任务', 'inbox')
  sample.notes = '背景'.repeat(20000)
  const deleted = { ...sample, id: 'deleted', title: '不应发送的回收站任务', deleted_at: new Date().toISOString() }
  const text = taskContext([sample, deleted], '当前视图')
  assert.ok(text.includes('明确选择的任务'))
  assert.ok(!text.includes('不应发送的回收站任务'))
  assert.ok(text.length < 12000)
  const many = Array.from({length: 60}, (_, i) => ({ ...sample, id: String(i), title: `任务编号-${i}` }))
  assert.ok(!taskContext(many, '已选任务').includes('任务编号-20'))
})
