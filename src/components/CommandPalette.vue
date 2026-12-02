<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Search, ArrowUpRight } from 'lucide-vue-next'
import Modal from './Modal.vue'
export interface Command { id: string; name: string; hint: string; run: () => unknown }
const props = defineProps<{ commands: Command[] }>()
const emit = defineEmits<{ close: [] }>()
const query = ref(''), index = ref(0)
const results = computed(() => props.commands.filter(c => `${c.name} ${c.hint}`.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())).slice(0, 30))
watch(query, () => { index.value = 0 })
function move(delta: number) { if (!results.value.length) return; index.value = (index.value + delta + results.value.length) % results.value.length; document.getElementById(`command-${index.value}`)?.scrollIntoView({ block: 'nearest' }) }
function choose(i: number) { const item = results.value[i]; if (item) { emit('close'); void item.run() } }
</script>
<template>
  <Modal title="搜索与跳转" @close="emit('close')"><div class="command-palette"><div class="command-search"><Search :size="19" /><input v-model="query" autofocus role="combobox" aria-label="搜索全部任务、清单与操作" aria-autocomplete="list" aria-expanded="true" aria-controls="command-results" :aria-activedescendant="results.length ? `command-${index}` : undefined" placeholder="任务、清单，或想做的操作…" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="choose(index)" /></div><div id="command-results" class="command-results" role="listbox" aria-label="搜索结果"><button v-for="(item, i) in results" :id="`command-${i}`" :key="item.id" role="option" :aria-selected="i === index" :class="{ active: i === index }" tabindex="-1" @click="choose(i)"><span><strong>{{ item.name }}</strong><small>{{ item.hint }}</small></span><ArrowUpRight :size="15" /></button><p v-if="!results.length" class="muted">没有找到结果，换个关键词试试。</p></div><footer><span>↑ ↓ 选择 · Enter 打开</span><span>Esc 关闭</span></footer></div></Modal>
</template>
