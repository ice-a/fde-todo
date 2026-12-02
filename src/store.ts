import { defineStore } from 'pinia'
import { ref, computed, toRaw } from 'vue'
import { api } from './api.ts'
import type { Snapshot, Task, Settings, TaskList, Folder, Tag } from './types.ts'

export const useTasks = defineStore('tasks', () => {
  const data = ref<Snapshot | null>(null)
  const dataDir = ref('')
  const error = ref('')
  const busy = ref(false)
  const undoStack = ref<Task[]>([])
  const tasks = computed(() => data.value?.tasks ?? [])
  // Serialize mutations so that a slow save cannot overwrite a newer edit.
  let queue: Promise<unknown> = Promise.resolve()
  async function reload() { const result = await api.bootstrap(); data.value = result.data; dataDir.value = result.data_dir }
  function transact<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(async () => { busy.value = true; error.value = ''; try { const value = await operation(); await reload(); return value } catch (e) { error.value = String(e); throw e } finally { busy.value = false } })
    queue = result.catch(() => undefined)
    return result
  }
  function save(task: Task, remember = false) {
    const copy = structuredClone(toRaw(task))
    return transact(async () => {
      const before = data.value?.tasks.find(t => t.id === copy.id)
      await api.saveTask(copy)
      if (remember && before) { undoStack.value.push(structuredClone(toRaw(before))); if (undoStack.value.length > 30) undoStack.value.shift() }
    })
  }
  async function undo() { const previous = undoStack.value.at(-1); if (!previous) return; await save(previous); undoStack.value.pop() }
  function saveSettings(value: Settings) { return transact(() => api.saveSettings(structuredClone(toRaw(value)))) }
  function patchSettings(patch: Partial<Settings>) { return transact(() => api.saveSettings(JSON.parse(JSON.stringify({ ...data.value!.settings, ...patch })))) }
  function saveMany(values: Task[]) { const copies=structuredClone(toRaw(values)); return transact(() => api.saveTasks(copies)) }
  function saveList(value: TaskList) { return transact(() => api.saveList(structuredClone(toRaw(value)))) }
  function saveFolder(value: Folder) { return transact(() => api.saveFolder(structuredClone(toRaw(value)))) }
  function saveTag(value: Tag) { return transact(() => api.saveTag(structuredClone(toRaw(value)))) }
  return { data, dataDir, tasks, error, busy, undoStack, reload, transact, save, saveMany, undo, saveSettings, patchSettings, saveList, saveFolder, saveTag }
})
