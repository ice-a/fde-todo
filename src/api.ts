import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Bootstrap, Folder, ImportPreview, Settings, Snapshot, Tag, Task, TaskList } from './types.ts'

export const native = isTauri()
const PREVIEW_KEY = 'fde-todo-browser-preview-v1'
// Only for browser UI development. The desktop never reads or writes this storage.
function initial(): Snapshot {
  return { schema_version: 1, exported_at: new Date().toISOString(), folders: [], lists: [{ id: 'inbox', name: '收集箱', color: '#547a9c', folder_id: null }], tags: [], tasks: [], settings: { theme: 'system', week_start: 1 } }
}
let preview: Snapshot = initial()
if (!native) {
  try { const raw = localStorage.getItem(PREVIEW_KEY); if (raw) preview = JSON.parse(raw) as Snapshot } catch { /* Keep corrupt preview data untouched until the next explicit write. */ }
}
function persist() { localStorage.setItem(PREVIEW_KEY, JSON.stringify(preview)) }
function upsert<T extends { id: string }>(collection: T[], item: T) { const index = collection.findIndex(x => x.id === item.id); if (index < 0) collection.push(structuredClone(item)); else collection[index] = structuredClone(item); persist() }
function desktopOnly(): never { throw new Error('请在桌面版使用文件导入、导出和数据库备份。浏览器当前是界面预览。') }
export const api = {
  async bootstrap(): Promise<Bootstrap> { return native ? invoke('bootstrap') : { data: structuredClone(preview), data_dir: '浏览器界面预览 · 正式桌面版使用 SQLite', database_path: '' } },
  async saveTask(task: Task): Promise<void> { if (!task.title.trim()) throw new Error('任务标题不能为空'); if (task.start_date && task.due_date && task.start_date > task.due_date) throw new Error('开始日期不能晚于截止日期，原日期已保留'); if (native) await invoke('save_task', { task }); else upsert(preview.tasks, task) },
  async saveTasks(tasks: Task[]): Promise<void> { if (native) await invoke('save_tasks', { tasks }); else { const before=structuredClone(preview); try { for(const task of tasks) upsert(preview.tasks,task) } catch(e) { preview=before; persist(); throw e } } },
  async saveList(list: TaskList): Promise<void> { if (native) await invoke('save_list', { list }); else upsert(preview.lists, list) },
  async saveFolder(folder: Folder): Promise<void> { if (native) await invoke('save_folder', { folder }); else upsert(preview.folders, folder) },
  async saveTag(tag: Tag): Promise<void> { if (native) await invoke('save_tag', { tag }); else upsert(preview.tags, tag) },
  async saveSettings(settings: Settings): Promise<void> { if (native) await invoke('save_settings', { settings }); else { preview.settings = structuredClone(settings); persist() } },
  async purgeTask(id: string): Promise<void> { if (native) await invoke('purge_task', { id }); else { preview.tasks = preview.tasks.filter(t => t.id !== id || !t.deleted_at); persist() } },
  async exportJson(): Promise<string | null> { return native ? invoke('export_json') : desktopOnly() },
  async previewImport(): Promise<ImportPreview | null> { return native ? invoke('preview_import') : desktopOnly() },
  async applyImport(data: Snapshot, overwrite: boolean): Promise<number> { return native ? invoke('apply_import', { data, overwrite }) : desktopOnly() },
  async backup(): Promise<string | null> { return native ? invoke('create_backup') : desktopOnly() },
  async restore(): Promise<string | null> { return native ? invoke('restore_backup') : desktopOnly() },
}
