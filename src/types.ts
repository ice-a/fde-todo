export interface Folder { id: string; name: string }
export interface TaskList { id: string; name: string; color: string; folder_id: string | null }
export interface Tag { id: string; name: string; color: string }
export interface ChecklistItem { id: string; title: string; completed: boolean }
export interface Task {
  id: string
  title: string
  notes: string
  list_id: string
  priority: number
  due_date: string | null
  due_time: string | null
  start_date: string | null
  completed_at: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
  position: number
  tag_ids: string[]
  checklist: ChecklistItem[]
}
export type ThemeStyle = 'forest' | 'ocean' | 'sand' | 'rose' | 'graphite' | 'mint'
export type UIFont = 'noto-sans' | 'wenkai' | 'system'
export interface Settings { sidebar_collapsed?: boolean; sidebar_width?: number; sidebar_closed_groups?: string[]; font_family?: UIFont; font_size?: number; theme: 'light' | 'dark' | 'system'; theme_style?: ThemeStyle; week_start: number; [key: string]: unknown }
export interface Snapshot {
  schema_version: number
  exported_at: string
  folders: Folder[]
  lists: TaskList[]
  tags: Tag[]
  tasks: Task[]
  settings: Settings
}
export interface Bootstrap { data: Snapshot; data_dir: string; database_path: string }
export interface ImportPreview { data: Snapshot; conflicts: number; warnings: string[] }
export type View = 'today' | 'inbox' | 'upcoming' | 'all' | 'completed' | 'trash' | 'list' | 'tag' | 'stats'
export type Layout = 'list' | 'board' | 'calendar' | 'matrix'
export interface AIProvider { id: string; name: string; kind: 'openai' | 'ollama'; base_url: string; model: string; active: boolean; has_key: boolean }
export interface AIProviderInput { id: string; name: string; kind: 'openai' | 'ollama'; base_url: string; model: string; active: boolean; api_key: string | null; clear_key: boolean }
export type AIAction = 'create' | 'split' | 'rewrite' | 'ask'
export interface AIAssistInput { request_id: string; provider_id: string; action: AIAction; text: string }
export interface AISuggestion { tasks: { title: string; notes: string }[]; checklist: string[]; notes: string | null }
