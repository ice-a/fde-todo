<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { Sparkles, Settings2, ArrowRight, LoaderCircle, Plus, X, Check, ListChecks, FileText, ShieldCheck, Cpu as CpuIcon, MessageSquare, Copy } from 'lucide-vue-next'
import Modal from './Modal.vue'
import { aiApi } from '../ai-api.ts'
import { useTasks } from '../store.ts'
import { newTask } from '../domain.ts'
import type { AIAction, AIProvider, Task } from '../types.ts'
const props=defineProps<{ task?:Task; defaultList:string; initialAction?:AIAction; initialText?:string; contextLabel?:string }>()
const emit=defineEmits<{ close:[]; settings:[]; applied:[message:string,listId:string|null] }>()
const store=useTasks()
const sourceId=props.task?.id
const sourceVersion=props.task?.updated_at
const action=ref<AIAction>(props.initialAction??(props.task?'split':'create'))
const providers=ref<AIProvider[]>([])
const providerId=ref('')
const input=ref(props.initialText??(props.task?`${props.task.title}\n\n${props.task.notes}`.trim():''))
const listId=ref(props.defaultList)
const running=ref(false), applying=ref(false), error=ref(''), generated=ref(false)
const requestId=ref('')
const tasks=ref<{title:string;notes:string;checked:boolean}[]>([])
const checklist=ref<{title:string;checked:boolean}[]>([])
const notes=ref('')
const answerTitle=ref('AI 分析记录')
const copied=ref(false)
async function copyAnswer(){try{await navigator.clipboard.writeText(notes.value);copied.value=true}catch{error.value='无法访问剪贴板，请选择回答文字后复制'}}
const selectedProvider=computed(()=>providers.value.find(p=>p.id===providerId.value))
const canGenerate=computed(()=>!!selectedProvider.value?.model && !!input.value.trim() && !running.value && !applying.value)
const applyLabel=computed(()=>action.value==='create'?`添加 ${tasks.value.filter(t=>t.checked).length} 条任务`:action.value==='split'?`追加 ${checklist.value.filter(t=>t.checked).length} 个检查项`:action.value==='ask'?'保存为新任务':'替换任务备注')
const canApply=computed(()=>generated.value&&!running.value&&!applying.value&&(action.value==='create'?tasks.value.some(t=>t.checked)&&tasks.value.filter(t=>t.checked).every(t=>t.title.trim()):action.value==='split'?checklist.value.some(t=>t.checked)&&checklist.value.filter(t=>t.checked).every(t=>t.title.trim()):!!notes.value.trim()&&(action.value!=='ask'||!!answerTitle.value.trim())))
function resetResult(){generated.value=false;tasks.value=[];checklist.value=[];notes.value='';error.value='';copied.value=false}
watch([action,providerId],resetResult)
async function cancel(){const id=requestId.value;requestId.value='';running.value=false;if(id)await aiApi.cancel(id).catch(()=>{})}
async function close(){if(applying.value)return;await cancel();emit('close')}
async function generate(){if(!canGenerate.value)return;resetResult();running.value=true;const id=crypto.randomUUID();requestId.value=id;try{const result=await aiApi.assist({request_id:id,provider_id:providerId.value,action:action.value,text:input.value});if(requestId.value!==id)return;tasks.value=result.tasks.map(t=>({...t,checked:true}));checklist.value=result.checklist.map(title=>({title,checked:true}));notes.value=result.notes??'';generated.value=true}catch(e){if(requestId.value===id)error.value=String(e)}finally{if(requestId.value===id){requestId.value='';running.value=false}}}
async function apply(){if(!canApply.value)return;applying.value=true;error.value='';try{
  if(action.value==='ask'){await store.save({...newTask(answerTitle.value,listId.value),notes:notes.value});emit('applied','AI 回答已另存为任务',listId.value)}
  else if(action.value==='create'){const values=tasks.value.filter(t=>t.checked).map(t=>({...newTask(t.title,listId.value),notes:t.notes}));await store.saveMany(values);emit('applied',`已添加 ${values.length} 条 AI 建议任务`,listId.value)}
  else{const current=store.tasks.find(t=>t.id===sourceId);if(!current||current.deleted_at)throw new Error('原任务已删除，无法应用建议');if(current.updated_at!==sourceVersion)throw new Error('原任务已修改，请关闭助手后重新生成，避免覆盖新内容');const value=structuredClone(toRaw(current));if(action.value==='split'){const titles=new Set(value.checklist.map(c=>c.title.trim()));for(const item of checklist.value.filter(c=>c.checked)){if(!titles.has(item.title.trim())){value.checklist.push({id:crypto.randomUUID(),title:item.title.trim(),completed:false});titles.add(item.title.trim())}}}else value.notes=notes.value;await store.save(value,true);emit('applied',action.value==='split'?'检查项已追加，原有内容已保留':'备注已更新，可撤销',null)}
}catch(e){error.value=String(e)}finally{applying.value=false}}
onMounted(async()=>{try{providers.value=await aiApi.list();providerId.value=(providers.value.find(p=>p.active)??providers.value[0])?.id??''}catch(e){error.value=String(e)}})
onBeforeUnmount(()=>{void cancel()})
</script>

<template>
  <Modal title="AI 助手" wide :locked="applying" @close="close">
    <div class="assistant-content">
      <div class="assistant-intro"><span class="assistant-symbol"><Sparkles :size="22" /></span><div><h3>按需提问，确认后保存。</h3><p>AI 提供建议，内容由你确认后保存。</p></div><button class="icon-button" aria-label="配置 AI 来源" :disabled="running||applying" @click="emit('settings')"><Settings2 :size="18" /></button></div>
      <div v-if="!providers.length" class="ai-empty"><CpuIcon /><h3>连接你的 AI 服务</h3><p>先添加一个来源和模型，再开始生成建议。<br />支持自定义 OpenAI 兼容接口与本地 Ollama。</p><button class="primary-button" @click="emit('settings')">配置 AI 来源<ArrowRight :size="14" /></button></div>
      <template v-else>
        <div class="assistant-modes"><button v-for="mode in ([{id:'ask',name:'自由提问',icon:MessageSquare},{id:'create',name:'生成任务',icon:Plus},{id:'split',name:'拆分检查项',icon:ListChecks},{id:'rewrite',name:'整理备注',icon:FileText}] as const)" :key="mode.id" :disabled="running||applying||(['split','rewrite'].includes(mode.id)&&!sourceId)" :class="{active:action===mode.id}" @click="action=mode.id"><component :is="mode.icon" :size="15" />{{ mode.name }}</button></div>
        <p v-if="contextLabel" class="ai-context-label">已带入：{{ contextLabel }}。发送前可编辑下方内容。</p><label class="provider-field"><span>使用的来源与模型</span><select v-model="providerId" aria-label="助手 AI 来源" :disabled="running||applying"><option v-for="provider in providers" :key="provider.id" :value="provider.id">{{ provider.name }} · {{ provider.model||'尚未选择模型' }}</option></select></label>
        <p v-if="!selectedProvider?.model" class="notice">此来源尚未选择模型，请在 AI 设置中填写或拉取模型。</p>
        <label class="provider-field"><span>{{ action==='create'?'想完成什么？':action==='ask'?'你的问题与背景':'将发送给模型的内容' }}</span><textarea v-model="input" aria-label="AI 请求内容" rows="5" :disabled="running||applying" maxlength="15000" :placeholder="action==='create'?'例如：帮我把准备一次产品发布拆成可执行的任务清单。':'输入任务背景或需要整理的内容。'"></textarea></label>
        <div class="ai-request-note"><ShieldCheck :size="13" /><span>点击生成后，仅将上方内容发送至 {{ selectedProvider?.base_url }}。</span></div>
        <div class="generate-actions"><button v-if="running" class="secondary-button" @click="cancel"><X :size="14" />取消请求</button><button class="primary-button" :disabled="!canGenerate" @click="generate"><LoaderCircle v-if="running" class="spinning" :size="15" /><Sparkles v-else :size="15" />{{ running?'正在生成…':action==='ask'?'发送问题':generated?'重新生成':'生成建议' }}</button></div>
        <section v-if="generated" class="ai-result"><header><h3><Check :size="15" />{{ action==='ask'?'回答':'建议预览' }}</h3><span>{{ action==='ask'?'可复制，或另存为任务':'可修改、取消勾选后再应用' }}</span></header>
          <template v-if="action==='ask'"><textarea v-model="notes" class="rewrite-preview" aria-label="AI 回答" rows="9" maxlength="20000"></textarea><button class="text-button copy-answer" :disabled="applying" @click="copyAnswer"><Copy :size="14" />{{ copied?'已复制':'复制回答' }}</button><details class="answer-save-options"><summary>另存为任务</summary><label class="provider-field"><span>任务标题</span><input v-model="answerTitle" aria-label="回答任务标题" maxlength="300" /></label><label class="provider-field"><span>保存到清单</span><select v-model="listId" aria-label="回答目标清单"><option v-for="list in store.data?.lists" :key="list.id" :value="list.id">{{ list.name }}</option></select></label></details></template>
          <template v-else-if="action==='create'"><label class="provider-field"><span>添加到清单</span><select v-model="listId" aria-label="AI 任务目标清单"><option v-for="list in store.data?.lists" :key="list.id" :value="list.id">{{ list.name }}</option></select></label><div v-for="(value,index) in tasks" :key="index" class="suggested-task"><input v-model="value.checked" type="checkbox" :aria-label="`采用建议任务 ${index+1}`" /><div><input v-model="value.title" :aria-label="`建议任务标题 ${index+1}`" maxlength="300" /><textarea v-model="value.notes" :aria-label="`建议任务备注 ${index+1}`" rows="2" maxlength="20000"></textarea></div></div></template>
          <template v-else-if="action==='split'"><p class="small muted">仅追加勾选的检查项，保留原有检查项，跳过相同标题。</p><div v-for="(value,index) in checklist" :key="index" class="suggested-check"><input v-model="value.checked" type="checkbox" :aria-label="`采用检查项 ${index+1}`" /><input v-model="value.title" :aria-label="`建议检查项 ${index+1}`" maxlength="300" /></div></template>
          <template v-else><p class="small muted">应用后替换该任务现有备注，可使用撤销恢复。</p><textarea v-model="notes" class="rewrite-preview" aria-label="AI 整理后的备注" rows="8" maxlength="20000"></textarea></template>
          <div class="action-row"><button class="secondary-button" :disabled="applying" @click="resetResult">丢弃建议</button><button class="primary-button" :disabled="!canApply" @click="apply"><Check :size="14" />{{ applying?'正在保存…':applyLabel }}</button></div>
        </section>
      </template>
      <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    </div>
  </Modal>
</template>

