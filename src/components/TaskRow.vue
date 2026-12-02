<script setup lang="ts">
import { CalendarDays, Flag, ListChecks, Sparkles } from 'lucide-vue-next'
import type { Task, TaskList, Tag } from '../types.ts'
import { dateLabel, priorityLabel } from '../domain.ts'
defineProps<{ task: Task; list?: TaskList; tags: Tag[]; selected: boolean; checked: boolean; today: string; busy: boolean }>()
const emit = defineEmits<{ ai: []; open: []; toggle: []; select: [] }>()
</script>

<template>
  <article class="task-row" :class="{ selected, done: task.completed_at, trashed: task.deleted_at }" draggable="true" @dragstart="($event.dataTransfer?.setData('text/plain', task.id))">
    <input class="batch-check" type="checkbox" :checked="checked" :aria-label="`选择任务：${task.title}`" @change="emit('select')" />
    <button class="task-check" :class="[`priority-${task.priority}`, { completed: task.completed_at }]" :disabled="busy || !!task.deleted_at" :aria-label="`${task.completed_at ? '恢复' : '完成'}任务：${task.title}`" @click="emit('toggle')"><span v-if="task.completed_at">✓</span></button>
    <button class="task-open" :aria-label="`查看任务：${task.title}`" @click="emit('open')">
      <span class="task-name">{{ task.title }}</span>
      <span class="task-meta">
        <span v-if="task.due_date" class="date-meta" :class="{ overdue: task.due_date < today && !task.completed_at }"><CalendarDays :size="12" />{{ dateLabel(task.due_date, today) }}<template v-if="task.due_time"> {{ task.due_time }}</template></span>
        <span v-if="task.checklist.length"><ListChecks :size="12" />{{ task.checklist.filter(c => c.completed).length }}/{{ task.checklist.length }}</span>
        <span v-for="tag in tags.filter(t => task.tag_ids.includes(t.id))" :key="tag.id" class="tag-text" :style="{ color: tag.color }"># {{ tag.name }}</span>
        <span v-if="task.notes" class="note-hint">有备注</span>
      </span>
    </button>
    <span v-if="task.priority" class="row-flag" :class="`priority-${task.priority}`" :title="priorityLabel(task.priority)"><Flag :size="14" :fill="task.priority === 3 ? 'currentColor' : 'none'" /></span>
    <button v-if="!task.deleted_at" class="icon-button row-ai" :aria-label="`AI 处理任务：${task.title}`" title="AI 拆分与整理" :disabled="busy" @click="emit('ai')"><Sparkles :size="16" /></button>
    <span class="row-list"><i :style="{ background: list?.color }"></i>{{ list?.name ?? '收集箱' }}</span>
  </article>
</template>
