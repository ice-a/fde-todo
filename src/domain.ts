import type { Task, View } from './types.ts'

export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function shiftDate(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00`)
  date.setDate(date.getDate() + days)
  return localDate(date)
}
export function matchesView(task: Task, view: View, target: string, today: string): boolean {
  if (view === 'trash') return task.deleted_at !== null
  if (task.deleted_at) return false
  if (view === 'completed') return task.completed_at !== null
  if (task.completed_at) return false
  if (view === 'today') return task.due_date !== null && task.due_date <= today
  if (view === 'upcoming') return task.due_date !== null && task.due_date >= today && task.due_date <= shiftDate(today, 6)
  if (view === 'inbox') return task.list_id === 'inbox'
  if (view === 'list') return task.list_id === target
  if (view === 'tag') return task.tag_ids.includes(target)
  return true
}
export function priorityLabel(priority: number): string { return ['无优先级', '低优先级', '中优先级', '高优先级'][priority] ?? '无优先级' }
export function dateLabel(value: string | null, today = localDate()): string {
  if (!value) return '无日期'
  if (value === today) return '今天'
  if (value === shiftDate(today, 1)) return '明天'
  if (value === shiftDate(today, -1)) return '昨天'
  const [year, month, day] = value.split('-')
  return `${year === today.slice(0, 4) ? '' : year + ' 年 '}${Number(month)} 月 ${Number(day)} 日`
}
export function newTask(title: string, listId = 'inbox'): Task {
  const now = new Date().toISOString()
  return { id: crypto.randomUUID(), title: title.trim(), notes: '', list_id: listId, priority: 0, due_date: null, due_time: null, start_date: null, completed_at: null, deleted_at: null, created_at: now, updated_at: now, position: Date.now(), tag_ids: [], checklist: [] }
}
// A deliberately small grammar. The input is not changed until the user applies the preview.
export function parseQuickDate(input: string, today = localDate()): { title: string; date: string | null; time: string | null } {
  let date: string | null = null
  let time: string | null = null
  let title = input
  const day = /今天|明天|后天/.exec(input)
  if (day) { date = shiftDate(today, { 今天: 0, 明天: 1, 后天: 2 }[day[0]]!); title = title.replace(day[0], '') }
  const clock = /(上午|下午|晚上)?\s*(\d{1,2})(?:[:：](\d{2})|点(半|\d{1,2}分?)?)/.exec(input)
  if (clock) {
    let hour = Number(clock[2]); const minute = clock[3] ? Number(clock[3]) : clock[4] === '半' ? 30 : Number(clock[4]?.replace('分', '') || 0)
    if ((clock[1] === '下午' || clock[1] === '晚上') && hour < 12) hour += 12
    if (clock[1] === '上午' && hour === 12) hour = 0
    if (hour <= 23 && minute <= 59) { time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`; title = title.replace(clock[0], ''); date ??= today }
  }
  return { title: title.trim() || input, date, time }
}
