<script setup lang="ts">
import { ref, toRaw, onMounted, nextTick } from 'vue'
import { Database, Download, Upload, Archive, RotateCcw, ShieldCheck, FolderOpen, Monitor, Sun, Moon } from 'lucide-vue-next'
import Modal from './Modal.vue'
import AISettings from './AISettings.vue'
import { themes } from '../themes.ts'
import { fonts } from '../fonts.ts'
import { useTasks } from '../store.ts'
import { api, native } from '../api.ts'
import type { ImportPreview } from '../types.ts'
const props = defineProps<{ initialSection?: 'ai'; confirm: (title: string, text: string) => Promise<boolean> }>()
onMounted(async () => { if (props.initialSection === 'ai') { await nextTick(); document.getElementById('ai-settings')?.scrollIntoView({ block: 'start' }) } })
const emit = defineEmits<{ close: []; message: [text: string] }>()
const store = useTasks()
const running = ref(false)
const error = ref('')
const imported = ref<ImportPreview | null>(null)
const overwrite = ref(false)
async function operation(fn: () => Promise<unknown>) { if (running.value) return; running.value = true; error.value = ''; try { await fn() } catch (e) { error.value = String(e) } finally { running.value = false } }
async function loadImport() { await operation(async () => { imported.value = await api.previewImport(); overwrite.value = false }) }
async function applyImport() { if (!imported.value) return; const data = structuredClone(toRaw(imported.value.data)); await operation(async () => { const count = await store.transact(() => api.applyImport(data, overwrite.value)); imported.value = null; store.undoStack = []; emit('message', `已导入 ${count} 条任务`) }) }
async function restore() { if (!(await props.confirm('恢复数据库备份', '将用备份替换当前数据。恢复前会自动保存当前数据库，请确认后选择备份文件。'))) return; await operation(async () => { const path = await store.transact(() => api.restore()); if (path) { store.undoStack = []; emit('message', `恢复完成。原数据备份：${path}`) } }) }
</script>

<template>
  <Modal title="设置与数据" wide :locked="running" @close="!running && emit('close')">
    <div class="settings-content">
      <div v-if="!native" class="notice">浏览器仅用于界面预览，正式桌面版使用本地 SQLite。文件操作请在桌面版使用。</div>
      <section class="settings-section"><h3>外观与阅读</h3><div class="font-options" aria-label="界面字体"><button v-for="font in fonts" :key="font.id" class="font-option" :aria-label="font.name" :aria-pressed="(store.data?.settings.font_family ?? 'noto-sans') === font.id" :class="{ active: (store.data?.settings.font_family ?? 'noto-sans') === font.id }" :disabled="running" :style="{ fontFamily: font.family }" @click="operation(() => store.patchSettings({ font_family: font.id }))"><span class="font-sample">把生活，慢慢理清。</span><strong>{{ font.name }}</strong><small>{{ font.description }}</small></button></div><label class="setting-line">界面字号<select aria-label="界面字号" :disabled="running" :value="store.data?.settings.font_size ?? 15" @change="operation(() => store.patchSettings({ font_size: Number(($event.target as HTMLSelectElement).value) }))"><option :value="15">标准 · 15 px</option><option :value="16">偏大 · 16 px</option><option :value="17">更大 · 17 px</option></select></label><p class="small muted font-local-note">两款开源字体随应用内置，断网也可切换。下方可单独选择配色和明暗模式。</p><div class="theme-options"><button v-for="theme in ([{ id: 'light', label: '浅色', icon: Sun }, { id: 'dark', label: '深色', icon: Moon }, { id: 'system', label: '跟随系统', icon: Monitor }] as const)" :key="theme.id" class="theme-option" :disabled="running" :class="{ active: store.data?.settings.theme === theme.id }" @click="operation(() => store.patchSettings({ theme: theme.id }))"><component :is="theme.icon" :size="20" />{{ theme.label }}</button></div><div class="palette-options" aria-label="主题配色"><button v-for="palette in themes" :key="palette.id" class="palette-option" :class="{ active: (store.data?.settings.theme_style ?? 'forest') === palette.id }" :aria-pressed="(store.data?.settings.theme_style ?? 'forest') === palette.id" :aria-label="palette.name" :disabled="running" @click="operation(() => store.patchSettings({ theme_style: palette.id }))"><span class="palette-preview" :style="{ background: palette.light.bg, borderColor: palette.light.line }"><i :style="{ background: palette.light.sidebar }"></i><b :style="{ background: palette.light.accent }"></b><em :style="{ background: palette.light['accent-soft'] }"></em></span><strong>{{ palette.name }}</strong><small>{{ palette.description }}</small></button></div><label class="setting-line">每周开始于<select :value="store.data?.settings.week_start" @change="operation(() => store.patchSettings({ week_start: Number(($event.target as HTMLSelectElement).value) }))"><option :value="1">周一</option><option :value="0">周日</option></select></label></section>
      <AISettings :confirm="props.confirm" />
      <section class="settings-section"><h3><Database :size="16" />本地数据</h3><p class="muted small">任务保存在此设备。无需登录，核心功能断网可用。</p><div class="data-location"><FolderOpen :size="17" /><code>{{ store.dataDir }}</code></div></section>
      <section class="settings-section"><h3>导入与导出</h3><div class="settings-actions"><button class="secondary-button" :disabled="running" @click="operation(async () => { const path = await api.exportJson(); if (path) emit('message', 'JSON 已导出：' + path) })"><Download :size="16" />导出 JSON</button><button class="secondary-button" :disabled="running" @click="loadImport"><Upload :size="16" />导入 JSON</button></div><p class="muted small">完整保留任务、清单、标签、检查项及日期关系。导入前预览，相同 ID 可跳过或覆盖；本机外观设置保持不变。</p></section>
      <section v-if="imported" class="import-preview"><h3>导入预览</h3><div class="import-counts"><strong>{{ imported.data.tasks.length }} <span>条任务</span></strong><strong>{{ imported.data.lists.length }} <span>个清单</span></strong><strong>{{ imported.conflicts }} <span>条 ID 冲突</span></strong></div><p v-for="warning in imported.warnings" :key="warning" class="small muted">{{ warning }}</p><label class="setting-line">冲突处理<select v-model="overwrite"><option :value="false">跳过已有 ID（默认）</option><option :value="true">用导入内容覆盖同 ID 数据</option></select></label><div class="action-row"><button class="secondary-button" @click="imported = null">取消导入</button><button class="primary-button" :disabled="running" @click="applyImport">确认合并导入</button></div></section>
      <section class="settings-section"><h3><ShieldCheck :size="16" />数据库备份</h3><div class="settings-actions"><button class="secondary-button" :disabled="running" @click="operation(async () => { const path = await api.backup(); if (path) emit('message', '备份已保存：' + path) })"><Archive :size="16" />创建备份</button><button class="secondary-button" :disabled="running" @click="restore"><RotateCcw :size="16" />恢复备份</button></div><p class="muted small">备份包含数据库的完整快照。恢复会替换当前数据，系统会先检查备份并保存原数据库。</p></section>
      <section class="settings-section"><h3>快捷键</h3><div class="shortcut-lines"><span>快速新增 <kbd>Ctrl N</kbd></span><span>全局搜索与跳转 <kbd>Ctrl K</kbd></span><span>搜索当前视图 <kbd>Ctrl F</kbd></span><span>折叠 / 展开侧栏 <kbd>Ctrl B</kbd></span><span>AI 助手 / 选中文字提问 <kbd>Ctrl J</kbd></span><span>撤销最近操作 <kbd>Ctrl Z</kbd></span><span>全局新增（桌面）<kbd>Ctrl Shift Space</kbd></span></div><p class="muted small">桌面版关闭窗口后留在托盘，通过托盘菜单彻底退出。</p></section>
      <div v-if="error" class="error-message" role="alert">{{ error }}</div>
    </div>
  </Modal>
</template>
