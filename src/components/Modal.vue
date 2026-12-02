<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref } from 'vue'
import { focusableElements } from '../focus.ts'
import { X } from 'lucide-vue-next'
const props = defineProps<{ title: string; wide?: boolean; locked?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLElement>()
const previous = document.activeElement as HTMLElement | null
function keydown(e: KeyboardEvent) {
  const panels = document.querySelectorAll('.dialog')
  if (panels[panels.length - 1] !== panel.value) return
  if (e.key === 'Escape') { e.preventDefault(); if (!props.locked) emit('close') }
  if (e.key !== 'Tab') return
  const focusable = focusableElements(panel.value)
  if (!focusable?.length) return
  const first = focusable[0]!, last = focusable[focusable.length - 1]!
  if (e.shiftKey && (document.activeElement === first || !panel.value?.contains(document.activeElement) || document.activeElement === panel.value)) { last.focus(); e.preventDefault() }
  if (!e.shiftKey && (document.activeElement === last || !panel.value?.contains(document.activeElement) || document.activeElement === panel.value)) { first.focus(); e.preventDefault() }
}
onMounted(async () => { document.addEventListener('keydown', keydown); await nextTick(); const initial = panel.value?.querySelector<HTMLElement>('[autofocus], input, select, textarea'); (initial ?? panel.value)?.focus() })
onBeforeUnmount(() => { document.removeEventListener('keydown', keydown); if (previous?.isConnected) previous.focus() })
</script>

<template>
  <div class="modal-backdrop" @mousedown.self="!locked && emit('close')">
    <section ref="panel" class="dialog" :class="{ wide }" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1">
      <header class="dialog-header"><h2>{{ title }}</h2><button class="icon-button" aria-label="关闭对话框" :disabled="locked" @click="emit('close')"><X :size="18" /></button></header>
      <slot />
    </section>
  </div>
</template>
