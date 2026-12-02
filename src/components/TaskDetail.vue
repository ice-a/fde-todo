<script setup lang="ts">
import { computed, ref, watch, toRaw } from 'vue'
import { X, Trash2, RotateCcw, Plus, Check, CalendarDays, Flag, Tag as TagIcon, ListChecks, Save, Sparkles } from 'lucide-vue-next'
import type { Task, TaskList, Tag, AIAction } from '../types.ts'
import { priorityLabel } from '../domain.ts'
const props = defineProps<{ task: Task; lists: TaskList[]; tags: Tag[]; busy: boolean }>()
const emit = defineEmits<{ ai: [action?: AIAction]; aiText: [text: string]; close: []; save: [task: Task]; remove: []; restore: []; purge: []; dirty: [value: boolean] }>()
const draft = ref<Task>(structuredClone(toRaw(props.task)))
const checkTitle = ref('')
const noteSelection = ref('')
function captureSelection(event: Event) { const el = event.target as HTMLTextAreaElement; noteSelection.value = el.value.slice(el.selectionStart, el.selectionEnd) }
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(props.task))
watch(dirty, value => emit('dirty', value))
watch(() => [props.task.id, props.task.updated_at, props.task.deleted_at, props.task.completed_at], () => { draft.value = structuredClone(toRaw(props.task)); checkTitle.value = ''; emit('dirty', false) })
function addCheck() { if (!checkTitle.value.trim()) return; draft.value.checklist.push({ id: crypto.randomUUID(), title: checkTitle.value.trim(), completed: false }); checkTitle.value = '' }
function toggleTag(id: string) { const tags = draft.value.tag_ids; draft.value.tag_ids = tags.includes(id) ? tags.filter(t => t !== id) : [...tags, id] }
function submit() { if (!draft.value.title.trim()) return; emit('save', structuredClone(toRaw(draft.value))) }
defineExpose({ getDraft: () => structuredClone(toRaw(draft.value)), resetDraft: () => { draft.value = structuredClone(toRaw(props.task)); emit('dirty', false) } })
function clearTime() { if (!draft.value.due_date) draft.value.due_time = null }
</script>

<template>
  <aside class="detail-panel" aria-label="任务详情">
    <header class="detail-top"><span><span class="tiny-dot"></span>任务详情</span><button class="icon-button" aria-label="关闭任务详情" @click="emit('close')"><X :size="18" /></button></header>
    <form id="task-detail-form" class="detail-form" @submit.prevent="submit">
      <div v-if="task.deleted_at" class="notice">此任务位于回收站，恢复后可继续编辑。</div>
      <fieldset :disabled="!!task.deleted_at || busy">
        <label class="sr-only" for="detail-title">任务标题</label>
        <textarea id="detail-title" v-model="draft.title" class="detail-title" rows="2" maxlength="300" required placeholder="任务标题"></textarea>
        <label class="property-row"><span><ListChecks :size="15" />所属清单</span><select v-model="draft.list_id"><option v-for="list in lists" :key="list.id" :value="list.id">{{ list.name }}</option></select></label>
        <label class="property-row"><span><Flag :size="15" />优先级</span><select v-model="draft.priority" aria-label="优先级"><option v-for="p in [0, 1, 2, 3]" :key="p" :value="p">{{ priorityLabel(p) }}</option></select></label>
        <label class="property-row"><span><CalendarDays :size="15" />开始日期</span><input v-model="draft.start_date" type="date" :max="draft.due_date ?? undefined" @change="draft.start_date ||= null" /></label>
        <label class="property-row"><span><CalendarDays :size="15" />截止日期</span><input v-model="draft.due_date" type="date" :min="draft.start_date ?? undefined" @change="draft.due_date ||= null; clearTime()" /></label>
        <label class="property-row"><span>具体时间</span><input v-model="draft.due_time" type="time" :disabled="!draft.due_date" @change="draft.due_time ||= null" /></label>
        <div class="detail-section"><h3><TagIcon :size="14" />标签</h3><div class="tag-picker"><button v-for="tag in tags" :key="tag.id" type="button" class="tag-choice" :class="{ active: draft.tag_ids.includes(tag.id) }" :aria-pressed="draft.tag_ids.includes(tag.id)" @click="toggleTag(tag.id)"><i :style="{ background: tag.color }"></i>{{ tag.name }}<Check v-if="draft.tag_ids.includes(tag.id)" :size="12" /></button><span v-if="!tags.length" class="muted small">从左侧添加标签，再用于整理任务。</span></div></div>
        <div class="detail-section"><h3><ListChecks :size="14" />检查项 <span>{{ draft.checklist.filter(c => c.completed).length }}/{{ draft.checklist.length }}</span></h3>
          <div v-for="(item, index) in draft.checklist" :key="item.id" class="checklist-row"><input v-model="item.completed" type="checkbox" :aria-label="`完成检查项 ${index + 1}`" /><input v-model="item.title" class="plain-input" :aria-label="`检查项 ${index + 1}`" maxlength="300" required /><button type="button" class="icon-button" :aria-label="`删除检查项 ${index + 1}`" @click="draft.checklist.splice(index, 1)"><X :size="13" /></button></div>
          <div class="check-add"><Plus :size="14" /><input v-model="checkTitle" placeholder="添加检查项，按回车确认" aria-label="新检查项" maxlength="300" @keydown.enter.prevent="addCheck" /><button type="button" class="text-button" :disabled="!checkTitle.trim()" @click="addCheck">添加</button></div>
        </div>
        <div class="detail-section"><div class="notes-toolbar"><label class="notes-label" for="detail-notes">备注</label><button type="button" class="text-button" @click="emit('ai', 'rewrite')"><Sparkles :size="13" />AI 整理</button><button v-if="noteSelection.trim()" type="button" class="text-button" @mousedown.prevent @click="emit('aiText', noteSelection)">对选中文字提问</button></div><textarea id="detail-notes" v-model="draft.notes" @select="captureSelection" @keyup="captureSelection" @mouseup="captureSelection" class="notes-input" rows="6" placeholder="写下细节、想法，或下一步行动……"></textarea></div>
      </fieldset>
      <button v-if="!task.deleted_at" type="button" class="secondary-button detail-ai" :disabled="busy" @click="emit('ai')"><Sparkles :size="14" />用 AI 拆分或整理</button>

    </form>
      <div class="detail-save"><span class="small muted">{{ dirty ? '有未保存的修改' : '修改已保存' }}</span><button v-if="!task.deleted_at" type="submit" form="task-detail-form" class="primary-button" :disabled="!dirty || busy || !draft.title.trim()"><Save :size="14" />保存修改</button></div>
    <footer class="detail-footer"><span>{{ new Date(task.created_at).toLocaleDateString('zh-CN') }} 创建</span><template v-if="task.deleted_at"><button class="text-button" :disabled="busy" @click="emit('restore')"><RotateCcw :size="14" />恢复</button><button class="text-button danger" :disabled="busy" @click="emit('purge')">永久删除</button></template><button v-else class="icon-button danger" aria-label="删除任务" :disabled="busy" @click="emit('remove')"><Trash2 :size="16" /></button></footer>
  </aside>
</template>
