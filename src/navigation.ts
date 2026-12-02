import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import type { Settings } from './types.ts'
export const clampSidebarWidth = (value: number) => Math.max(200, Math.min(360, Math.round(value)))
export function useNavigation(settings: () => Settings | undefined, patch: (value: Partial<Settings>) => Promise<unknown>, notify: (message: string) => void, shell: Ref<HTMLElement | undefined>) {
  const width = ref(window.innerWidth), drawer = ref(false), resizing = ref(false)
  const pending = ref<Partial<Settings>>({})
  const versions = new Map<string, number>()
  const get = <K extends keyof Settings>(key: K): Settings[K] | undefined => pending.value[key] ?? settings()?.[key]
  async function persist(value: Partial<Settings>) {
    const tokens = Object.keys(value).map(key => { const n = (versions.get(key) ?? 0) + 1; versions.set(key, n); return [key, n] as const })
    pending.value = { ...pending.value, ...value }
    try { await patch(value) } catch (e) { notify(`导航设置保存失败：${String(e)}`) }
    finally { const copy = { ...pending.value }; for (const [key, n] of tokens) if (versions.get(key) === n) delete copy[key]; pending.value = copy }
  }
  const narrow = computed(() => width.value <= 960)
  const compact = computed(() => narrow.value || !!get('sidebar_collapsed'))
  const savedWidth = computed(() => clampSidebarWidth(Number(get('sidebar_width')) || 240))
  const dragWidth = ref<number>()
  const sidebarWidth = computed(() => compact.value ? 64 : dragWidth.value ?? savedWidth.value)
  const detailDocked = computed(() => width.value - sidebarWidth.value >= 1100)
  const closedGroups = computed(() => get('sidebar_closed_groups') ?? [])
  function toggle() { if (narrow.value) drawer.value = !drawer.value; else void persist({ sidebar_collapsed: !compact.value }) }
  function toggleGroup(id: string) { const groups = closedGroups.value; void persist({ sidebar_closed_groups: groups.includes(id) ? groups.filter(g => g !== id) : [...groups, id].slice(-500) }) }
  let pointer: { element: HTMLElement; id: number; start: number; x: number } | undefined
  function startResize(event: PointerEvent) {
    if (compact.value || event.button !== 0) return
    event.preventDefault(); const element = event.currentTarget as HTMLElement
    pointer = { element, id: event.pointerId, start: savedWidth.value, x: event.clientX }
    element.setPointerCapture(event.pointerId); resizing.value = true
    element.addEventListener('pointermove', move); element.addEventListener('pointerup', finish); element.addEventListener('pointercancel', cancel); element.addEventListener('lostpointercapture', cancel)
  }
  function move(event: PointerEvent) { if (pointer && event.pointerId === pointer.id) dragWidth.value = clampSidebarWidth(pointer.start + event.clientX - pointer.x) }
  function clean() { if (!pointer) return; const { element, id } = pointer; pointer = undefined; element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', finish); element.removeEventListener('pointercancel', cancel); element.removeEventListener('lostpointercapture', cancel); if (element.hasPointerCapture(id)) element.releasePointerCapture(id); resizing.value = false; dragWidth.value = undefined }
  function finish(event: PointerEvent) { if (!pointer || event.pointerId !== pointer.id) return; const value = dragWidth.value ?? pointer.start; void persist({ sidebar_width: value }); clean() }
  function cancel() { clean() }
  function resizeKey(event: KeyboardEvent) {
    let value = savedWidth.value
    if (event.key === 'ArrowLeft') value -= event.shiftKey ? 24 : 12
    else if (event.key === 'ArrowRight') value += event.shiftKey ? 24 : 12
    else if (event.key === 'Home') value = 200
    else if (event.key === 'End') value = 360
    else if (event.key === 'Enter') value = 240
    else return
    event.preventDefault(); void persist({ sidebar_width: clampSidebarWidth(value) })
  }
  let observer: ResizeObserver | undefined
  onMounted(() => { observer = new ResizeObserver(entries => { width.value = entries[0]?.contentRect.width ?? window.innerWidth; if (compact.value) cancel() }); if (shell.value) observer.observe(shell.value) })
  onBeforeUnmount(() => { observer?.disconnect(); clean() })
  return { drawer, resizing, narrow, compact, sidebarWidth, detailDocked, closedGroups, toggle, toggleGroup, startResize, resizeKey, resetWidth: () => persist({ sidebar_width: 240 }) }
}
