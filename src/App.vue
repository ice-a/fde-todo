<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, toRaw } from 'vue'
import { Inbox, CalendarDays, CalendarRange, Layers, CheckCheck, Search, Plus, ChevronDown, ChevronLeft, ChevronRight, List, Columns3, LayoutGrid, SlidersHorizontal, ArrowUpDown, Check, X, RotateCcw, Sparkles, PanelLeftOpen, Menu } from 'lucide-vue-next'
import { listen } from '@tauri-apps/api/event'
import Sidebar from './components/Sidebar.vue'
import CommandPalette, { type Command } from './components/CommandPalette.vue'
import { useNavigation } from './navigation.ts'
import { focusableElements } from './focus.ts'
import Modal from './components/Modal.vue'
import TaskRow from './components/TaskRow.vue'
import TaskDetail from './components/TaskDetail.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import AIAssistant from './components/AIAssistant.vue'
import { setThemeTokens } from './themes.ts'
import { applyTypography } from './fonts.ts'
import { taskContext } from './ai-context.ts'
import { useTasks } from './store.ts'
import { api, native } from './api.ts'
import { dateLabel, localDate, matchesView, newTask, parseQuickDate, priorityLabel, shiftDate } from './domain.ts'
import type { Task, View, Layout, AIAction } from './types.ts'

const store = useTasks()
const loading = ref(true)
const view = ref<View>('today')
const target = ref('')
const layout = ref<Layout>('list')
const query = ref('')
const filterPriority = ref(-1)
const sort = ref('date')
const filterOpen = ref(false)
const selectedId = ref<string | null>(null)
const detailDirty = ref(false)
const selected = ref<string[]>([])
const newTitle = ref('')
const quickInput = ref<HTMLInputElement>()
const searchInput = ref<HTMLInputElement>()
const shell = ref<HTMLElement>()
const scrollArea = ref<HTMLElement>()
const detailRef = ref<InstanceType<typeof TaskDetail>>()
const navigation = useNavigation(() => store.data?.settings, patch => store.patchSettings(patch), notify, shell)
const { drawer: navDrawer, resizing, compact, sidebarWidth, detailDocked, closedGroups } = navigation
const commandOpen = ref(false)
const searchOpen = ref(false)
const dirtyPrompt = ref(false), leavingBusy = ref(false), leavingError = ref('')
let leaveResolve: ((value: boolean) => void) | undefined
let leavePromise: Promise<boolean> | undefined
let detailOrigin: HTMLElement | null = null
const viewStates = new Map<string, { query: string; priority: number; sort: string; layout: Layout; search: boolean; scroll: number }>()
const viewKey = () => `${view.value}:${target.value}`
function closeNavigation() { navDrawer.value = false }
function openSettings() { closeNavigation(); settingsSection.value = undefined; settingsOpen.value = true }
async function showSearch() { searchOpen.value = true; await nextTick(); searchInput.value?.focus() }
async function showCommands() { closeNavigation(); commandOpen.value = true }
async function newTaskCommand() { if (task.value && !await closeDetail()) return; if (!canAdd.value && !await navigate('inbox')) return; await nextTick(); quickInput.value?.focus() }
const commands = computed<Command[]>(() => [
  ...navItems.map(n => ({ id: n.id, name: n.name, hint: '打开视图', run: () => navigate(n.id) })),
  ...(['completed', 'trash', 'stats'] as const).map(id => ({ id, name: { completed: '已完成', trash: '回收站', stats: '统计与回顾' }[id], hint: '打开视图', run: () => navigate(id) })),
  ...(store.data?.lists.filter(l => l.id !== 'inbox').map(l => ({ id: 'list:' + l.id, name: l.name, hint: '清单', run: () => navigate('list', l.id) })) ?? []),
  ...(store.data?.tags.map(t => ({ id: 'tag:' + t.id, name: '# ' + t.name, hint: '标签', run: () => navigate('tag', t.id) })) ?? []),
  { id: 'new', name: '新增任务', hint: '操作 · Ctrl+N', run: newTaskCommand },
  { id: 'ai', name: 'AI 助手', hint: '操作 · Ctrl+J', run: openAI },
  { id: 'settings', name: '设置与数据', hint: '操作 · 字体 / 主题 / AI / 备份', run: openSettings },
  { id: 'sidebar', name: compact.value ? '展开侧栏' : '折叠侧栏', hint: '操作 · Ctrl+B', run: navigation.toggle },
  ...store.tasks.map(t => ({ id: 'task:' + t.id, name: t.title, hint: t.deleted_at ? '回收站中的任务' : t.completed_at ? '已完成的任务' : '任务 · ' + (store.data?.lists.find(l => l.id === t.list_id)?.name ?? '收集箱'), run: () => jumpTask(t) })),
])
async function jumpTask(value: Task) { if (!await mayLeave()) return; if (!await navigate(value.deleted_at ? 'trash' : value.completed_at ? 'completed' : 'all')) return; query.value = ''; filterPriority.value = -1; layout.value = 'list'; await openTask(value.id); await nextTick(); document.querySelector('.task-row.selected')?.scrollIntoView({ block: 'nearest' }) }

const settingsOpen = ref(false)
const settingsSection = ref<'ai' | undefined>()
const aiOpen = ref(false)
const aiContext = ref<{ taskId?: string; action?: AIAction; text?: string; label?: string }>({})
const aiTask = computed(() => store.tasks.find(t => t.id === aiContext.value.taskId && !t.deleted_at))
function launchAI(options: typeof aiContext.value = {}, allowDraft = false) {
  if (detailDirty.value && !allowDraft) { notify('请先保存任务详情，再使用 AI'); return }
  aiContext.value = options; aiOpen.value = true
}
function openAI() { launchAI({ taskId: task.value?.deleted_at ? undefined : task.value?.id }) }
function openTaskAI(id: string, action?: AIAction) { launchAI({ taskId: id, action, label: '当前任务' }) }
function openQuickAI() { launchAI({ action: 'create', text: newTitle.value, label: '快速新增中的想法' }) }
function openViewAI() { const items = view.value === 'stats' ? store.tasks.filter(t => !t.deleted_at) : filteredTasks.value; launchAI({ action: 'ask', text: taskContext(items, title.value), label: `${title.value} · 当前范围的前 ${Math.min(items.length, 20)} 项（每项备注最多 500 字）` }) }
function openSelectedAI() { const items = store.tasks.filter(t => selected.value.includes(t.id)); launchAI({ action: 'ask', text: taskContext(items, '已选任务'), label: `已选任务 · 前 ${Math.min(items.length, 20)} 项（每项备注最多 500 字）` }) }
function openTextAI(text: string) { if (text.trim()) launchAI({ action: 'ask', text: `请帮我分析或整理以下内容：\n\n${text.slice(0, 10000)}`, label: '选中的文字' }, true) }
function selectedText() { const el = document.activeElement; return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0) : window.getSelection()?.toString() ?? '' }
function configureAI() { aiOpen.value = false; settingsSection.value = 'ai'; settingsOpen.value = true }
async function aiApplied(message: string, listId: string | null) { aiOpen.value = false; if (listId) await navigate(listId === 'inbox' ? 'inbox' : 'list', listId); notify(message) }
const today = ref(localDate())
const toast = ref('')
let toastTimer: ReturnType<typeof setTimeout>
const confirmation = ref<{ title: string; text: string; resolve: (value: boolean) => void } | null>(null)
const entity = ref<{ type: 'list' | 'folder' | 'tag'; id: string; name: string; color: string; folder_id: string | null } | null>(null)
const entityBusy = ref(false)
const entityError = ref('')
const colors = ['#176957', '#527aa4', '#c08b39', '#b66659', '#7a7757', '#657c80', '#ba6e8c', '#80848c']
const navItems = [
  { id: 'inbox' as View, name: '收集箱', icon: Inbox },
  { id: 'today' as View, name: '今天', icon: CalendarDays },
  { id: 'upcoming' as View, name: '未来 7 天', icon: CalendarRange },
  { id: 'all' as View, name: '全部任务', icon: Layers },
]
const task = computed(() => store.tasks.find(t => t.id === selectedId.value))
const title = computed(() => view.value === 'list' ? store.data?.lists.find(x => x.id === target.value)?.name ?? '清单' : view.value === 'tag' ? '# ' + (store.data?.tags.find(x => x.id === target.value)?.name ?? '标签') : ({ today: '今天', inbox: '收集箱', upcoming: '未来 7 天', all: '全部任务', completed: '已完成', trash: '回收站', stats: '统计与回顾' })[view.value])
const baseTasks = computed(() => store.tasks.filter(t => matchesView(t, view.value, target.value, today.value)))
const filteredTasks = computed(() => baseTasks.value.filter(t => (filterPriority.value === -1 || t.priority === filterPriority.value) && `${t.title}\n${t.notes}`.toLocaleLowerCase().includes(query.value.toLocaleLowerCase())).sort((a, b) => sort.value === 'priority' ? b.priority - a.priority || a.position - b.position : sort.value === 'created' ? b.created_at.localeCompare(a.created_at) : sort.value === 'manual' ? a.position - b.position : (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || b.priority - a.priority || a.position - b.position))
const groups = computed(() => {
  const tasks = filteredTasks.value
  if (view.value === 'trash' || view.value === 'completed') return [{ title: view.value === 'trash' ? '已删除的任务' : '完成记录', tasks }]
  return [
    { title: '已逾期', tasks: tasks.filter(t => t.due_date && t.due_date < today.value) },
    { title: '今天', tasks: tasks.filter(t => t.due_date === today.value) },
    { title: '接下来', tasks: tasks.filter(t => t.due_date && t.due_date > today.value) },
    { title: '随时开始', tasks: tasks.filter(t => !t.due_date) },
  ].filter(g => g.tasks.length)
})
const activeCount = computed(() => store.tasks.filter(t => !t.completed_at && !t.deleted_at).length)
const todayDone = computed(() => store.tasks.filter(t => !t.deleted_at && t.completed_at && localDate(new Date(t.completed_at)) === today.value).length)
const monthLabel = computed(() => new Date(`${today.value}T12:00:00`).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }))
const dateParse = computed(() => parseQuickDate(newTitle.value, today.value))
const useParsed = ref(true)
const canAdd = computed(() => !['completed', 'trash', 'stats'].includes(view.value))
const calendarAnchor = ref(today.value.slice(0, 7) + '-01')
const calendarDays = computed(() => { const date = new Date(`${calendarAnchor.value}T12:00:00`); const offset = (date.getDay() - (store.data?.settings.week_start ?? 1) + 7) % 7; const start = shiftDate(calendarAnchor.value, -offset); return Array.from({ length: 42 }, (_, i) => shiftDate(start, i)) })
const weekdays = computed(() => store.data?.settings.week_start === 0 ? ['日', '一', '二', '三', '四', '五', '六'] : ['一', '二', '三', '四', '五', '六', '日'])
const chartDays = computed(() => Array.from({ length: 7 }, (_, i) => { const day = shiftDate(today.value, i - 6); return { day, count: store.tasks.filter(t => !t.deleted_at && t.completed_at && localDate(new Date(t.completed_at)) === day).length } }))
const chartMax = computed(() => Math.max(1, ...chartDays.value.map(d => d.count)))
const overdueCount = computed(() => store.tasks.filter(t => !t.deleted_at && !t.completed_at && t.due_date && t.due_date < today.value).length)

function notify(text: string) { toast.value = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.value = '' }, 7000) }
async function safe(fn: () => Promise<unknown>) { try { await fn() } catch (e) { notify(String(e)) } }
function confirmAction(title: string, text: string): Promise<boolean> { return new Promise(resolve => { confirmation.value = { title, text, resolve } }) }
function answer(value: boolean) { confirmation.value?.resolve(value); confirmation.value = null }
function mayLeave(): Promise<boolean> {
  if (!detailDirty.value) return Promise.resolve(true)
  if (leavePromise) return leavePromise
  leavingError.value = ''; dirtyPrompt.value = true
  leavePromise = new Promise(resolve => { leaveResolve = resolve })
  return leavePromise
}
async function resolveLeave(choice: 'cancel' | 'discard' | 'save') {
  if (leavingBusy.value) return
  if (choice === 'save') {
    const draft = detailRef.value?.getDraft()
    if (!draft?.title.trim()) { leavingError.value = '请先填写任务标题。'; return }
    leavingBusy.value = true
    try { await store.save(draft); detailDirty.value = false }
    catch (e) { leavingError.value = String(e); return }
    finally { leavingBusy.value = false }
  }
  if (choice === 'discard') { detailRef.value?.resetDraft(); detailDirty.value = false }
  dirtyPrompt.value = false
  const resolve = leaveResolve; leaveResolve = undefined; leavePromise = undefined; resolve?.(choice !== 'cancel')
}
async function navigate(nextView: View, id = ''): Promise<boolean> {
  if (view.value === nextView && target.value === id) { closeNavigation(); return true }
  if (!await mayLeave()) return false
  viewStates.set(viewKey(), { query: query.value, priority: filterPriority.value, sort: sort.value, layout: layout.value, search: searchOpen.value, scroll: scrollArea.value?.scrollTop ?? 0 })
  view.value = nextView; target.value = id; selectedId.value = null; detailDirty.value = false; selected.value = []; filterOpen.value = false
  const state = viewStates.get(viewKey())
  query.value = state?.query ?? ''; filterPriority.value = state?.priority ?? -1; sort.value = state?.sort ?? 'date'; searchOpen.value = state?.search ?? false
  layout.value = ['trash', 'completed', 'stats'].includes(nextView) ? 'list' : state?.layout ?? 'list'
  closeNavigation(); await nextTick(); if (scrollArea.value) scrollArea.value.scrollTop = state?.scroll ?? 0
  return true
}
async function openTask(id: string) {
  if (selectedId.value === id) return
  if (!await mayLeave()) return
  if (!task.value) detailOrigin = document.activeElement as HTMLElement
  detailDirty.value = false; selectedId.value = id
  await nextTick(); if (!detailDocked.value) document.querySelector<HTMLElement>('.detail-top button')?.focus()
}
async function closeDetail(): Promise<boolean> {
  if (!await mayLeave()) return false
  selectedId.value = null; detailDirty.value = false; await nextTick()
  if (detailOrigin?.isConnected) detailOrigin.focus()
  return true
}
watch(detailDocked, async docked => { if (!docked && task.value) { await nextTick(); const panel = document.querySelector<HTMLElement>('.detail-panel'); if (!panel?.contains(document.activeElement)) panel?.querySelector<HTMLElement>('button')?.focus() } })

function countFor(v: View, id = '') { return store.tasks.filter(t => matchesView(t, v, id, today.value)).length }
async function addTask() {
  if (!newTitle.value.trim() || store.busy) return
  const parsed = dateParse.value
  const value = newTask(useParsed.value ? parsed.title : newTitle.value, view.value === 'list' ? target.value : 'inbox')
  if (useParsed.value) { value.due_date = parsed.date; value.due_time = parsed.time }
  if (!value.due_date && (view.value === 'today' || view.value === 'upcoming')) value.due_date = today.value
  if (view.value === 'tag') value.tag_ids = [target.value]
  await safe(async () => { await store.save(value); newTitle.value = ''; useParsed.value = true; notify('任务已添加'); await nextTick(); quickInput.value?.focus() })
}
async function toggleTask(value: Task) {
  if (detailDirty.value && selectedId.value === value.id && !await mayLeave()) return
  value = store.tasks.find(t => t.id === value.id) ?? value
  await safe(async () => { await store.save({ ...toRaw(value), completed_at: value.completed_at ? null : new Date().toISOString() }, true); notify(value.completed_at ? '已恢复为未完成' : '任务已完成，可撤销') })
}
async function undoAction() { if (!await mayLeave()) return; await safe(async () => { await store.undo(); detailDirty.value = false }) }
function toggleSelect(id: string) { selected.value = selected.value.includes(id) ? selected.value.filter(x => x !== id) : [...selected.value, id] }
async function removeTask(value: Task) { if (selectedId.value === value.id && !await mayLeave()) return; value = store.tasks.find(t => t.id === value.id) ?? value; await safe(async () => { await store.save({ ...toRaw(value), deleted_at: new Date().toISOString() }, true); selectedId.value = null; detailDirty.value = false; notify('已移入回收站，可撤销') }) }
async function restoreTask(value: Task) { await safe(async () => { await store.save({ ...toRaw(value), deleted_at: null }, true); selectedId.value = null; notify('任务已恢复') }) }
async function purgeTask(value: Task) { if (!await confirmAction('永久删除任务？', `“${value.title}”及其检查项将被永久删除，此操作无法撤销。`)) return; await safe(async () => { await store.transact(() => api.purgeTask(value.id)); selectedId.value = null; selected.value = selected.value.filter(id => id !== value.id); store.undoStack = []; notify('任务已永久删除') }) }
async function batch(action: 'complete' | 'delete' | 'move', listId = '') {
  if (!await mayLeave()) return
  const items = store.tasks.filter(t => selected.value.includes(t.id))
  await safe(async () => { for (const value of items) await store.save({ ...toRaw(value), ...(action === 'complete' ? { completed_at: new Date().toISOString() } : action === 'delete' ? { deleted_at: new Date().toISOString() } : { list_id: listId }) }, true); selected.value = []; selectedId.value = null; detailDirty.value = false; notify(`已处理 ${items.length} 条任务`) })
}
function editEntity(type: 'list' | 'folder' | 'tag', id?: string) {
  const existing = type === 'list' ? store.data?.lists.find(x => x.id === id) : type === 'folder' ? store.data?.folders.find(x => x.id === id) : store.data?.tags.find(x => x.id === id)
  entity.value = { type, id: id ?? crypto.randomUUID(), name: existing?.name ?? '', color: existing && 'color' in existing && typeof existing.color === 'string' ? existing.color : colors[0]!, folder_id: existing && 'folder_id' in existing && typeof existing.folder_id === 'string' ? existing.folder_id : null }; entityError.value = ''
}
async function saveEntity() {
  const value = entity.value; if (!value?.name.trim()) return; entityBusy.value = true; entityError.value = ''
  try { if (value.type === 'folder') await store.saveFolder({ id: value.id, name: value.name.trim() }); else if (value.type === 'list') await store.saveList({ id: value.id, name: value.name.trim(), color: value.color, folder_id: value.folder_id }); else await store.saveTag({ id: value.id, name: value.name.trim(), color: value.color }); entity.value = null } catch (e) { entityError.value = String(e) } finally { entityBusy.value = false }
}
async function handleDrop(event: DragEvent, change: Partial<Task>) { event.preventDefault(); const value = store.tasks.find(t => t.id === event.dataTransfer?.getData('text/plain')); if (!value || value.deleted_at || value.completed_at) return; if (value.id === selectedId.value && !await mayLeave()) return; await safe(async () => { await store.save({ ...toRaw(value), ...change }, true); notify('任务已调整') }) }
function shiftMonth(delta: number) { const date = new Date(`${calendarAnchor.value}T12:00:00`); date.setMonth(date.getMonth() + delta); calendarAnchor.value = localDate(date) }
function matrixTasks(important: boolean, urgent: boolean) { return filteredTasks.value.filter(t => (t.priority >= 2) === important && (!!t.due_date && t.due_date <= shiftDate(today.value, 1)) === urgent) }
async function keyboard(event: KeyboardEvent) {
  if (document.querySelector('.dialog')) return
  if (navDrawer.value) return // The navigation drawer owns its keyboard focus.
  if (event.key === 'Escape') {
    if (task.value) { event.preventDefault(); await closeDetail() }
    else if (selected.value.length) selected.value = []
    else if (searchOpen.value) { query.value = ''; searchOpen.value = false }
    return
  }
  if (event.key === 'Tab' && task.value && !detailDocked.value) {
    const panel = document.querySelector<HTMLElement>('.detail-panel') ?? undefined
    const items = focusableElements(panel), first = items[0], last = items.at(-1)
    if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) { event.preventDefault(); first?.focus() }
  }
  if (!event.ctrlKey && !event.metaKey) return
  const key = event.key.toLowerCase()
  if (key === 'j') { event.preventDefault(); const text = selectedText(); if (text.trim()) openTextAI(text); else openAI(); return }
  if (key === 'k') { event.preventDefault(); await showCommands() }
  if (key === 'b') { event.preventDefault(); navigation.toggle() }
  if (key === 'f' && view.value !== 'stats' && !(task.value && !detailDocked.value)) { event.preventDefault(); await showSearch() }
  if (key === 'n') { event.preventDefault(); await newTaskCommand() }
  const tag = (event.target as HTMLElement)?.tagName
  if (key === 'z' && !['INPUT', 'TEXTAREA'].includes(tag)) { event.preventDefault(); await undoAction() }
}

let cleanupQuick: (() => void) | undefined
let clock: ReturnType<typeof setInterval>
let media: MediaQueryList
function applyTheme() { const theme = store.data?.settings.theme ?? 'system'; const resolved = theme === 'system' ? (media?.matches ? 'dark' : 'light') : theme; document.documentElement.dataset.theme = resolved; setThemeTokens(store.data?.settings.theme_style, resolved === 'dark'); applyTypography(store.data?.settings) }
watch(() => [store.data?.settings.theme, store.data?.settings.theme_style, store.data?.settings.font_family, store.data?.settings.font_size], applyTheme)
onMounted(async () => {
  media = window.matchMedia('(prefers-color-scheme: dark)'); media.addEventListener('change', applyTheme)
  document.addEventListener('keydown', keyboard)
  clock = setInterval(() => { today.value = localDate() }, 30000)
  try { await store.reload(); applyTheme(); if (native) cleanupQuick = await listen('quick-add', async () => { await newTaskCommand() }) } catch (e) { store.error = String(e) } finally { loading.value = false }
})
onBeforeUnmount(() => { clearInterval(clock); clearTimeout(toastTimer); document.removeEventListener('keydown', keyboard); media?.removeEventListener('change', applyTheme); cleanupQuick?.(); leaveResolve?.(false) })
</script>

<template>
  <div ref="shell" class="app-shell" :class="{ 'has-detail': task, 'detail-docked': detailDocked, 'nav-compact': compact, resizing }" :style="{ '--nav-width': sidebarWidth + 'px' }">
    <div v-if="navDrawer" class="navigation-scrim" aria-hidden="true" @click="closeNavigation"></div>
    <Sidebar :data="store.data" :view="view" :target="target" :compact="compact && !navDrawer" :drawer="navDrawer" :closed-groups="closedGroups" :count="countFor" :inert="task && !detailDocked && !navDrawer ? true : undefined" @navigate="navigate" @edit="editEntity" @group="navigation.toggleGroup" @search="showCommands" @ai="closeNavigation(); openAI()" @settings="openSettings" @browse="navDrawer = true" @close="closeNavigation" @collapse="navigation.toggle" />
    <div v-if="!compact" class="sidebar-resizer" role="separator" tabindex="0" aria-label="调整侧栏宽度" aria-orientation="vertical" aria-controls="main-navigation" :aria-valuenow="sidebarWidth" :aria-valuemin="200" :aria-valuemax="360" :aria-valuetext="`${sidebarWidth} 像素`" title="拖动调整宽度；双击恢复默认；方向键微调" :style="{ left: sidebarWidth + 'px' }" @pointerdown="navigation.startResize" @keydown="navigation.resizeKey" @dblclick="navigation.resetWidth"></div>

    <main class="workspace" :inert="navDrawer || (task && !detailDocked) ? true : undefined">
      <header class="workspace-top"><div class="workspace-navigation"><button class="icon-button" :aria-label="navigation.narrow.value ? '打开导航' : compact ? '展开侧栏' : '折叠侧栏'" :title="'切换侧栏 · Ctrl+B'" aria-controls="main-navigation" :aria-expanded="navDrawer || !compact" @click="navigation.toggle"><Menu v-if="navigation.narrow.value" :size="20" /><PanelLeftOpen v-else :size="19" /></button><div class="breadcrumb">个人空间 <ChevronRight :size="13" /><span>{{ title }}</span></div></div><div class="workspace-header-actions"><button v-if="view !== 'stats'" class="icon-button" aria-label="搜索当前视图" title="搜索当前视图 · Ctrl+F" :aria-expanded="searchOpen" @click="searchOpen ? (searchOpen = false, query = '') : showSearch()"><Search :size="18" /></button><div class="workspace-status"><span class="status-dot"></span>{{ store.busy ? '正在保存…' : native ? '本地已就绪' : '界面预览' }}</div></div></header>
      <div v-if="searchOpen && view !== 'stats'" class="workspace-search"><Search :size="17" /><input ref="searchInput" v-model="query" aria-label="搜索任务" :placeholder="`在${title}中搜索…`" /><span class="small muted">{{ filteredTasks.length }} 条</span><button class="icon-button" aria-label="关闭当前搜索" @click="query = ''; searchOpen = false"><X :size="16" /></button></div>
      <div ref="scrollArea" class="workspace-scroll">
        <div class="page-heading"><div><p v-if="view === 'today'" class="eyebrow">{{ monthLabel }}</p><h1>{{ title }}<span v-if="view !== 'stats'" class="heading-count">{{ baseTasks.length }}</span></h1></div><div class="heading-actions"><button v-if="view !== 'trash'" class="secondary-button view-ai" aria-label="AI 分析当前视图" @click="openViewAI"><Sparkles :size="16" /><span>AI 规划</span></button><button v-if="canAdd" class="secondary-button heading-add" aria-label="新增任务" @click="quickInput?.focus()"><Plus :size="17" />新增任务</button></div></div>

        <div v-if="store.error" class="error-message" role="alert">{{ store.error }}<button class="text-button" @click="safe(() => store.reload())">重试读取</button></div>
        <div v-if="loading" class="loading-state">正在读取本地任务……</div>

        <template v-else-if="view === 'stats'">
          <div class="stats-overview"><article><span>待完成</span><strong>{{ activeCount }}</strong></article><article><span>今天已完成</span><strong>{{ todayDone }}</strong></article><article><span>已逾期</span><strong>{{ overdueCount }}</strong></article></div>
          <section class="stats-chart"><h2>过去 7 天的完成记录</h2><div class="bar-chart" role="img" aria-label="过去七天每日完成任务数量"><div v-for="day in chartDays" :key="day.day" class="chart-column"><span>{{ day.count }}</span><div class="bar-track"><div class="chart-bar" :style="{ height: `${day.count / chartMax * 100}%` }"></div></div><time>{{ day.day.slice(5).replace('-', '/') }}</time></div></div></section>
          <section class="review-list"><h2>需要重新安排 <span>{{ overdueCount }}</span></h2><p v-if="!overdueCount" class="muted">没有逾期任务，按自己的节奏继续。</p><button v-for="value in store.tasks.filter(t => !t.deleted_at && !t.completed_at && t.due_date && t.due_date < today)" :key="value.id" @click="openTask(value.id)"><span>{{ value.title }}</span><time>{{ dateLabel(value.due_date) }}</time><ChevronRight :size="14" /></button></section>
        </template>

        <template v-else>
          <form v-if="canAdd" class="quick-add" @submit.prevent="addTask"><Plus :size="19" /><input ref="quickInput" v-model="newTitle" aria-label="新任务标题" maxlength="300" placeholder="添加任务，按 Enter 保存" autocomplete="off" /><button type="button" class="quick-ai text-button" aria-label="用 AI 展开这个想法" title="用 AI 展开这个想法" @click="openQuickAI"><Sparkles :size="16" /><span>AI</span></button><kbd v-if="!newTitle">↵</kbd><button v-else type="submit" class="quick-submit" :disabled="store.busy" aria-label="添加任务"><Plus :size="18" /></button></form>
          <div v-if="newTitle && (dateParse.date || dateParse.time)" class="parse-preview"><CalendarDays :size="13" /><span>识别为 {{ dateLabel(dateParse.date) }} {{ dateParse.time }} · {{ dateParse.title }}</span><label><input v-model="useParsed" type="checkbox" />应用日期识别</label></div>
          <div class="view-toolbar"><div class="view-tabs" aria-label="视图切换"><button v-for="tab in ([{ id: 'list', name: '列表', icon: List }, { id: 'board', name: '看板', icon: Columns3 }, { id: 'calendar', name: '日历', icon: CalendarDays }, { id: 'matrix', name: '四象限', icon: LayoutGrid }] as const)" :key="tab.id" :aria-label="tab.name" :class="{ active: layout === tab.id }" :disabled="!canAdd && tab.id !== 'list'" :aria-pressed="layout === tab.id" @click="layout = tab.id"><component :is="tab.icon" :size="15" /><span>{{ tab.name }}</span></button></div><div class="toolbar-actions"><button class="text-button" :class="{ 'accent-text': filterPriority !== -1 }" :aria-expanded="filterOpen" @click="filterOpen = !filterOpen"><SlidersHorizontal :size="14" /><span>筛选</span></button><label class="sort-label"><ArrowUpDown :size="14" /><select v-model="sort" aria-label="任务排序"><option value="date">日期排序</option><option value="priority">优先级</option><option value="created">最新创建</option><option value="manual">创建顺序</option></select></label></div></div>
          <div v-if="filterOpen" class="filter-bar"><span>优先级</span><select v-model="filterPriority" aria-label="筛选优先级"><option :value="-1">全部</option><option v-for="p in [0, 1, 2, 3]" :key="p" :value="p">{{ priorityLabel(p) }}</option></select><button class="text-button" @click="filterPriority = -1; query = ''">重置筛选</button><span class="muted">{{ filteredTasks.length }} 条结果</span></div>
          <div v-if="selected.length" class="batch-bar"><span>已选 {{ selected.length }} 项</span><button v-if="view !== 'trash'" class="text-button" aria-label="AI 分析已选任务" @click="openSelectedAI"><Sparkles :size="14" />AI 分析</button><template v-if="canAdd"><button class="text-button" :disabled="store.busy" @click="batch('complete')">完成</button><select aria-label="批量移动到清单" value="" :disabled="store.busy" @change="batch('move', ($event.target as HTMLSelectElement).value)"><option value="" disabled>移动到…</option><option v-for="list in store.data?.lists" :key="list.id" :value="list.id">{{ list.name }}</option></select><button class="text-button danger" :disabled="store.busy" @click="batch('delete')">删除</button></template><button class="icon-button" aria-label="取消选择" @click="selected = []"><X :size="14" /></button></div>
          <div v-if="query" class="search-summary">搜索「{{ query }}」 · {{ filteredTasks.length }} 条结果<button class="text-button" @click="query = ''">清除</button></div>

          <div v-if="layout === 'list'" class="task-groups">
            <section v-for="group in groups" :key="group.title" class="task-group"><h2 class="group-heading" :class="{ overdue: group.title === '已逾期' }"><ChevronDown :size="13" />{{ group.title }}<span>{{ group.tasks.length }}</span><span class="group-rule"></span></h2><TaskRow v-for="value in group.tasks" :key="value.id" :task="value" :list="store.data?.lists.find(l => l.id === value.list_id)" :tags="store.data?.tags ?? []" :today="today" :busy="store.busy" :selected="selectedId === value.id" :checked="selected.includes(value.id)" @ai="openTaskAI(value.id)" @open="openTask(value.id)" @toggle="toggleTask(value)" @select="toggleSelect(value.id)" /></section>
          </div>

          <div v-else-if="layout === 'board'" class="board-view"><section v-for="p in [3, 2, 1, 0]" :key="p" class="board-column" @dragover.prevent @drop="handleDrop($event, { priority: p })"><h2><span class="list-dot" :class="`priority-bg-${p}`"></span>{{ priorityLabel(p) }}<span>{{ filteredTasks.filter(t => t.priority === p).length }}</span></h2><button v-for="value in filteredTasks.filter(t => t.priority === p)" :key="value.id" class="board-card" draggable="true" @dragstart="$event.dataTransfer?.setData('text/plain', value.id)" @click="openTask(value.id)"><span>{{ value.title }}</span><time v-if="value.due_date">{{ dateLabel(value.due_date) }}</time><span v-if="value.checklist.length" class="small muted">{{ value.checklist.filter(c => c.completed).length }}/{{ value.checklist.length }} 检查项</span></button><p class="drop-hint">拖入任务调整优先级</p></section></div>

          <div v-else-if="layout === 'calendar'" class="calendar-view"><header><h2>{{ new Date(calendarAnchor + 'T12:00:00').toLocaleDateString('zh-CN', { year: 'numeric', month: 'long' }) }}</h2><div><button class="icon-button" aria-label="上个月" @click="shiftMonth(-1)"><ChevronLeft :size="17" /></button><button class="text-button" @click="calendarAnchor = today.slice(0, 7) + '-01'">本月</button><button class="icon-button" aria-label="下个月" @click="shiftMonth(1)"><ChevronRight :size="17" /></button></div></header><div class="calendar-grid"><span v-for="day in weekdays" :key="day" class="weekday">{{ day }}</span><div v-for="day in calendarDays" :key="day" class="calendar-cell" :class="{ outside: day.slice(0, 7) !== calendarAnchor.slice(0, 7), 'current-day': day === today }" @dragover.prevent @drop="handleDrop($event, { due_date: day })"><time>{{ Number(day.slice(8)) }}</time><button v-for="value in filteredTasks.filter(t => t.due_date === day)" :key="value.id" draggable="true" @dragstart="$event.dataTransfer?.setData('text/plain', value.id)" @click="openTask(value.id)"><span v-if="value.due_time">{{ value.due_time }}</span>{{ value.title }}</button></div></div><p class="small muted calendar-note">显示当前筛选范围内有日期的任务。拖动任务可改期；与开始日期冲突时保留原值并提示。</p></div>

          <div v-else class="matrix-view"><section v-for="quadrant in [{ important: true, urgent: true, title: '重要且紧急', subtitle: '优先处理' }, { important: true, urgent: false, title: '重要不紧急', subtitle: '安排时间' }, { important: false, urgent: true, title: '紧急不重要', subtitle: '尽快处理' }, { important: false, urgent: false, title: '不重要不紧急', subtitle: '适时取舍' }]" :key="quadrant.title" :class="{ important: quadrant.important, urgent: quadrant.urgent }"><h2>{{ quadrant.title }}<span>{{ matrixTasks(quadrant.important, quadrant.urgent).length }}</span></h2><p>{{ quadrant.subtitle }}</p><button v-for="value in matrixTasks(quadrant.important, quadrant.urgent)" :key="value.id" @click="openTask(value.id)"><span>{{ value.title }}</span><ChevronRight :size="13" /></button></section><p class="small muted matrix-note">当前规则：中/高优先级为重要，明天及以前到期为紧急。</p></div>

          <div v-if="!filteredTasks.length && layout === 'list'" class="empty-state"><div class="empty-art"><CheckCheck :size="32" :stroke-width="1.3" /><span></span></div><h2>{{ query || filterPriority !== -1 ? '没有找到符合条件的任务' : view === 'today' ? '今天，可以从容开始' : view === 'trash' ? '回收站是空的' : view === 'completed' ? '完成的事情，会记录在这里' : '给想做的事留个位置' }}</h2><p>{{ query || filterPriority !== -1 ? '试试其他关键词，或调整筛选条件。' : canAdd ? '记下一件想做的事，然后迈出第一步。' : '你的任务记录会显示在这里。' }}</p><button v-if="canAdd && !query" class="secondary-button" @click="quickInput?.focus()"><Plus :size="15" />添加第一个任务</button></div>
          
        </template>
      </div>
      <footer class="workspace-footer"><span><span class="tiny-dot"></span>{{ activeCount }} 条待办 · {{ native ? 'SQLite 本地存储' : '浏览器预览存储' }}</span><button class="text-button" :disabled="!store.undoStack.length || store.busy" @click="undoAction"><RotateCcw :size="12" />撤销</button></footer>
    </main>

    <div v-if="task && !detailDocked" class="detail-scrim" aria-hidden="true" @click="closeDetail"></div>
    <TaskDetail v-if="task" ref="detailRef" :inert="navDrawer ? true : undefined" :role="!detailDocked ? 'dialog' : undefined" :aria-modal="!detailDocked ? true : undefined" :key="task.id" :task="task" :lists="store.data?.lists ?? []" :tags="store.data?.tags ?? []" :busy="store.busy" @ai="action => openTaskAI(task!.id, action)" @ai-text="openTextAI" @dirty="detailDirty = $event" @close="closeDetail" @save="value => safe(async () => { await store.save(value); detailDirty = false; notify('修改已保存') })" @remove="removeTask(task!)" @restore="restoreTask(task!)" @purge="purgeTask(task!)" />

  </div>

  <CommandPalette v-if="commandOpen" :commands="commands" @close="commandOpen = false" />
  <Modal v-if="dirtyPrompt" title="保存未完成的修改？" :locked="leavingBusy" @close="resolveLeave('cancel')"><div class="confirm-body"><p>任务详情中有未保存的内容，选择处理方式后再继续。</p><p v-if="leavingError" class="error-message" role="alert">{{ leavingError }}</p><div class="action-row leave-actions"><button class="secondary-button" :disabled="leavingBusy" autofocus @click="resolveLeave('cancel')">取消</button><button class="text-button danger" :disabled="leavingBusy" @click="resolveLeave('discard')">放弃修改</button><button class="primary-button" :disabled="leavingBusy" @click="resolveLeave('save')">{{ leavingBusy ? '正在保存…' : '保存并继续' }}</button></div></div></Modal>
  <AIAssistant v-if="aiOpen" :task="aiTask" :initial-action="aiContext.action" :initial-text="aiContext.text" :context-label="aiContext.label" :default-list="view === 'list' ? target : 'inbox'" @close="aiOpen = false" @settings="configureAI" @applied="aiApplied" />
  <SettingsPanel v-if="settingsOpen" :initial-section="settingsSection" :confirm="confirmAction" @close="settingsOpen = false" @message="notify" />
  <Modal v-if="entity" :title="`${(entity.type === 'list' ? store.data?.lists : entity.type === 'folder' ? store.data?.folders : store.data?.tags)?.some(x => x.id === entity!.id) ? '编辑' : '新建'}${{ list: '清单', folder: '文件夹', tag: '标签' }[entity.type]}`" :locked="entityBusy" @close="!entityBusy && (entity = null)"><form class="entity-form" @submit.prevent="saveEntity"><label>名称<input v-model="entity.name" autofocus required maxlength="100" placeholder="输入名称" /></label><label v-if="entity.type === 'list' && entity.id !== 'inbox'">文件夹<select v-model="entity.folder_id" aria-label="文件夹"><option :value="null">不放入文件夹</option><option v-for="folder in store.data?.folders" :key="folder.id" :value="folder.id">{{ folder.name }}</option></select></label><div v-if="entity.type !== 'folder'" class="color-options"><span>颜色</span><button v-for="color in colors" :key="color" type="button" :style="{ background: color }" :class="{ chosen: entity.color === color }" :aria-label="`颜色 ${color}`" :aria-pressed="entity.color === color" @click="entity.color = color"><Check v-if="entity.color === color" :size="14" /></button></div><p v-if="entityError" class="error-message" role="alert">{{ entityError }}</p><div class="action-row"><button type="button" class="secondary-button" :disabled="entityBusy" @click="entity = null">取消</button><button type="submit" class="primary-button" :disabled="entityBusy || !entity.name.trim()">保存</button></div></form></Modal>
  <Modal v-if="confirmation" :title="confirmation.title" @close="answer(false)"><div class="confirm-body"><p>{{ confirmation.text }}</p><div class="action-row"><button class="secondary-button" autofocus @click="answer(false)">返回</button><button class="primary-button" @click="answer(true)">确认继续</button></div></div></Modal>
  <Transition name="toast"><div v-if="toast" class="toast-message" role="status"><Check :size="16" /><span>{{ toast }}</span><button class="icon-button" aria-label="关闭提示" @click="toast = ''"><X :size="14" /></button></div></Transition>
</template>
