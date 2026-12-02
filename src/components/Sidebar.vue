<script setup lang="ts">
import { computed, ref, nextTick, watch, onBeforeUnmount } from 'vue'
import { Inbox, CalendarDays, CalendarRange, Layers, CheckCheck, Trash2, Search, Plus, ChevronRight, Settings2, FolderClosed, Hash, Check, Pencil, Sparkles, BarChart3, X, PanelLeftClose } from 'lucide-vue-next'
import type { Snapshot, View } from '../types.ts'
import { focusableElements } from '../focus.ts'
const props = defineProps<{ data: Snapshot | null; view: View; target: string; compact: boolean; drawer: boolean; closedGroups: string[]; count: (view: View, id?: string) => number }>()
const emit = defineEmits<{ navigate: [view: View, id?: string]; edit: [type: 'list' | 'folder' | 'tag', id?: string]; group: [id: string]; search: []; ai: []; settings: []; browse: []; close: []; collapse: [] }>()
const panel = ref<HTMLElement>()
let previous: HTMLElement | null = null
const navItems = [{ id: 'inbox', name: '收集箱', icon: Inbox }, { id: 'today', name: '今天', icon: CalendarDays }, { id: 'upcoming', name: '未来 7 天', icon: CalendarRange }, { id: 'all', name: '全部任务', icon: Layers }] as const
const secondary = [{ id: 'completed', name: '已完成', icon: CheckCheck }, { id: 'trash', name: '回收站', icon: Trash2 }, { id: 'stats', name: '统计与回顾', icon: BarChart3 }] as const
const plainLists = computed(() => props.data?.lists.filter(l => l.id !== 'inbox' && !l.folder_id) ?? [])
const opened = (id: string) => !props.closedGroups.includes(id)
function trap(event: KeyboardEvent) {
  if (!props.drawer || document.querySelector('.dialog')) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); emit('close') }
  if (event.key !== 'Tab') return
  const items = focusableElements(panel.value)
  const first = items[0], last = items.at(-1)
  if (event.shiftKey && (document.activeElement === first || !panel.value?.contains(document.activeElement))) { event.preventDefault(); last?.focus() }
  else if (!event.shiftKey && (document.activeElement === last || !panel.value?.contains(document.activeElement))) { event.preventDefault(); first?.focus() }
}
watch(() => props.drawer, async value => {
  if (value) { previous = document.activeElement as HTMLElement; document.addEventListener('keydown', trap); await nextTick(); panel.value?.querySelector<HTMLElement>('[aria-label="关闭导航"]')?.focus() }
  else { document.removeEventListener('keydown', trap); await nextTick(); if (previous?.isConnected) previous.focus(); else document.querySelector<HTMLElement>('.workspace-navigation > button')?.focus() }
})
onBeforeUnmount(() => document.removeEventListener('keydown', trap))
</script>

<template>
  <aside id="main-navigation" ref="panel" class="sidebar" :class="{ compact, 'nav-drawer': drawer }" :role="drawer ? 'dialog' : undefined" :aria-modal="drawer ? true : undefined" aria-label="主导航">
    <div class="sidebar-brand"><div class="brand"><div class="brand-mark"><Check :size="19" :stroke-width="3" /></div><span>FDE <b>清单</b></span></div><button v-if="!compact" class="icon-button" :aria-label="drawer ? '关闭导航' : '折叠侧栏'" :title="drawer ? '关闭导航' : '折叠侧栏 · Ctrl+B'" @click="drawer ? emit('close') : emit('collapse')"><X v-if="drawer" :size="18" /><PanelLeftClose v-else :size="18" /></button></div>
    <button class="sidebar-search" aria-label="全局搜索与跳转" title="搜索与跳转 · Ctrl+K" @click="emit('search')"><Search :size="17" /><span>搜索与跳转</span><kbd>Ctrl K</kbd></button>
    <nav class="primary-nav" aria-label="任务范围"><button v-for="nav in navItems" :key="nav.id" class="nav-item" :class="{ active: view === nav.id }" :aria-current="view === nav.id ? 'page' : undefined" :aria-label="nav.name" :title="compact ? nav.name : undefined" @click="emit('navigate', nav.id)"><component :is="nav.icon" :size="18" /><span>{{ nav.name }}</span><span class="nav-count">{{ count(nav.id) || '' }}</span></button></nav>
    <div class="sidebar-scroll">
      <button v-if="compact" class="nav-item" :class="{ active: view === 'list' || view === 'tag' }" aria-label="浏览清单与标签" title="清单与标签" @click="emit('browse')"><FolderClosed :size="18" /></button>
      <template v-else>
        <div class="nav-heading"><button class="group-toggle" :aria-expanded="opened('lists')" aria-controls="navigation-lists" @click="emit('group', 'lists')"><ChevronRight :size="13" :class="{ rotated: opened('lists') }" />我的清单</button><div><button class="icon-button" aria-label="新建文件夹" title="新建文件夹" @click="emit('edit', 'folder')"><FolderClosed :size="14" /></button><button class="icon-button" aria-label="新建清单" title="新建清单" @click="emit('edit', 'list')"><Plus :size="16" /></button></div></div>
        <div v-show="opened('lists')" id="navigation-lists">
          <div v-for="list in plainLists" :key="list.id" class="nav-line"><button class="nav-item" :class="{ active: view === 'list' && target === list.id }" :aria-label="list.name" :title="list.name" @click="emit('navigate', 'list', list.id)"><span class="list-dot" :style="{ background: list.color }"></span><span>{{ list.name }}</span><span class="nav-count">{{ count('list', list.id) || '' }}</span></button><button class="nav-edit icon-button" :aria-label="`编辑清单 ${list.name}`" @click="emit('edit', 'list', list.id)"><Pencil :size="12" /></button></div>
          <div v-for="folder in data?.folders" :key="folder.id" class="folder-group"><div class="folder-label"><button class="group-toggle" :aria-expanded="opened('folder:' + folder.id)" :aria-controls="'folder-' + folder.id" @click="emit('group', 'folder:' + folder.id)"><ChevronRight :size="13" :class="{ rotated: opened('folder:' + folder.id) }" /><FolderClosed :size="14" /><span>{{ folder.name }}</span></button><button class="nav-edit icon-button" :aria-label="`编辑文件夹 ${folder.name}`" @click="emit('edit', 'folder', folder.id)"><Pencil :size="12" /></button></div><div v-show="opened('folder:' + folder.id)" :id="'folder-' + folder.id"><div v-for="list in data?.lists.filter(l => l.folder_id === folder.id)" :key="list.id" class="nav-line nested"><button class="nav-item" :class="{ active: view === 'list' && target === list.id }" :aria-label="list.name" :title="list.name" @click="emit('navigate', 'list', list.id)"><span class="list-dot" :style="{ background: list.color }"></span><span>{{ list.name }}</span><span class="nav-count">{{ count('list', list.id) || '' }}</span></button><button class="nav-edit icon-button" :aria-label="`编辑清单 ${list.name}`" @click="emit('edit', 'list', list.id)"><Pencil :size="12" /></button></div></div></div>
          <button v-if="!plainLists.length && !data?.folders.length" class="sidebar-empty" @click="emit('edit', 'list')"><Plus :size="14" />创建第一个清单</button>
        </div>
        <div class="nav-heading tags-heading"><button class="group-toggle" :aria-expanded="opened('tags')" aria-controls="navigation-tags" @click="emit('group', 'tags')"><ChevronRight :size="13" :class="{ rotated: opened('tags') }" />标签</button><button class="icon-button" aria-label="新建标签" @click="emit('edit', 'tag')"><Plus :size="16" /></button></div>
        <div v-show="opened('tags')" id="navigation-tags"><div v-for="tag in data?.tags" :key="tag.id" class="nav-line"><button class="nav-item" :class="{ active: view === 'tag' && target === tag.id }" :aria-label="tag.name" @click="emit('navigate', 'tag', tag.id)"><Hash :size="16" :style="{ color: tag.color }" /><span>{{ tag.name }}</span><span class="nav-count">{{ count('tag', tag.id) || '' }}</span></button><button class="nav-edit icon-button" :aria-label="`编辑标签 ${tag.name}`" @click="emit('edit', 'tag', tag.id)"><Pencil :size="12" /></button></div></div>
      </template>
      <div class="sidebar-divider"></div><button v-for="nav in secondary" :key="nav.id" class="nav-item quiet" :class="{ active: view === nav.id }" :aria-label="nav.name" :title="compact ? nav.name : undefined" :aria-current="view === nav.id ? 'page' : undefined" @click="emit('navigate', nav.id)"><component :is="nav.icon" :size="17" /><span>{{ nav.name }}</span><span v-if="nav.id !== 'stats'" class="nav-count">{{ count(nav.id) || '' }}</span></button>
    </div>
    <footer class="sidebar-footer"><button class="settings-button ai-launch" aria-label="AI 助手" title="AI 助手 · Ctrl+J" @click="emit('ai')"><Sparkles :size="18" /><span>AI 助手</span><kbd>Ctrl J</kbd></button><button class="settings-button" aria-label="设置与数据" title="设置与数据" @click="emit('settings')"><Settings2 :size="18" /><span>设置与数据</span></button></footer>
  </aside>
</template>
