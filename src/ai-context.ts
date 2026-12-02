import type { Task } from './types.ts'
// Only explicit context actions call this function. The resulting text remains editable before sending.
export function taskContext(tasks: Task[], label: string): string {
  const items = tasks.filter(t => !t.deleted_at).slice(0, 20)
  const blocks = items.map((t, i) => `${i + 1}. ${t.title}\n状态：${t.completed_at ? '已完成' : '待办'}；优先级：${t.priority}；截止：${t.due_date ?? '未设置'}${t.due_time ? ' ' + t.due_time : ''}\n${t.notes.slice(0, 500)}${t.checklist.length ? '\n检查项：' + t.checklist.slice(0, 8).map(c => `[${c.completed ? 'x' : ' '}] ${c.title.slice(0, 100)}`).join('；') : ''}`)
  const text = `请根据以下「${label}」任务，梳理重点、建议处理顺序，并指出需要补充的信息。不要编造日期或已完成事项。\n\n${blocks.join('\n\n')}`
  return text.length > 10000 ? text.slice(0, 9900) + '\n\n（内容已截断，请检查后再发送。）' : text
}
