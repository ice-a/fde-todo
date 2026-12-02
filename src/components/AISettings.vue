<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, toRaw } from 'vue'
import { Plus, RefreshCw, Check, Trash2, Eye, EyeOff, Server, KeyRound, Cpu, LoaderCircle } from 'lucide-vue-next'
import { aiApi } from '../ai-api.ts'
import { native } from '../api.ts'
import type { AIProvider, AIProviderInput } from '../types.ts'
const props=defineProps<{ confirm:(title:string,text:string)=>Promise<boolean> }>()
const providers=ref<AIProvider[]>([])
const form=ref<AIProviderInput | null>(null)
const models=ref<string[]>([])
const busy=ref(false)
const error=ref('')
const status=ref('')
const showKey=ref(false)
const preset=ref('custom')
const existing=computed(()=>providers.value.find(p=>p.id===form.value?.id))
const canRequest=computed(()=>native && !!form.value?.base_url.trim() && !!form.value?.name.trim() && !busy.value)
async function reload(){providers.value=await aiApi.list()}
function select(provider:AIProvider){form.value={id:provider.id,name:provider.name,kind:provider.kind,base_url:provider.base_url,model:provider.model,active:provider.active,api_key:null,clear_key:false}; models.value=[];error.value='';status.value='';showKey.value=false;preset.value='custom'}
function add(){form.value={id:crypto.randomUUID(),name:'自定义来源',kind:'openai',base_url:'',model:'',active:providers.value.length===0,api_key:null,clear_key:false};models.value=[];error.value='';status.value='';preset.value='custom';showKey.value=false}
function usePreset(value:string){if(!form.value)return;preset.value=value;form.value.kind=value==='ollama'?'ollama':'openai';form.value.base_url=value==='ollama'?'http://localhost:11434':value==='openai'?'https://api.openai.com/v1':'';form.value.name=value==='ollama'?'本地 Ollama':value==='openai'?'OpenAI':'自定义来源';form.value.model='';models.value=[];status.value=''}
async function operation(fn:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';status.value='';try{await fn()}catch(e){error.value=String(e)}finally{busy.value=false}}
async function fetchModels(){if(!form.value)return;const input=structuredClone(toRaw(form.value));await operation(async()=>{models.value=await aiApi.models(input);status.value=models.value.length?`已拉取 ${models.value.length} 个模型，可从下方选择。`:'服务没有返回模型，可手动填写模型 ID。';if(models.value.length&&!form.value!.model)form.value!.model=models.value[0]!})}
async function save(){if(!form.value)return;const input=structuredClone(toRaw(form.value));await operation(async()=>{await aiApi.save(input);await reload();const updated=providers.value.find(p=>p.id===input.id);if(updated)select(updated);status.value='AI 来源已保存';})}
async function remove(){const saved=existing.value;if(!saved)return;if(!await props.confirm('删除 AI 来源？',`将删除“${saved.name}”的配置及本机保存的密钥，任务数据不受影响。`))return;await operation(async()=>{await aiApi.remove(saved.id);await reload();if(providers.value[0])select(providers.value[0]);else add();status.value='来源已删除'})}
onMounted(async()=>{try{await reload();const selected=providers.value.find(p=>p.active)??providers.value[0];if(selected)select(selected);else add()}catch(e){error.value=String(e)}})
onBeforeUnmount(()=>{if(form.value)form.value.api_key=null})
</script>

<template>
  <section id="ai-settings" class="settings-section ai-settings">
    <div class="section-title-row"><div><h3><Server :size="16" />AI 来源与模型</h3><p class="muted small">自定义接口，连接自己的模型服务。</p></div><button class="secondary-button" :disabled="busy || !native" @click="add"><Plus :size="14" />添加来源</button></div>
    <div v-if="!native" class="notice">浏览器仅预览界面。请在桌面版保存来源、拉取模型和使用 AI。</div>
    <div v-if="providers.length" class="provider-tabs"><button v-for="provider in providers" :key="provider.id" :disabled="busy" :class="{active:form?.id===provider.id}" @click="select(provider)"><span class="tiny-dot"></span>{{ provider.name }}<span v-if="provider.active" class="provider-default">默认</span></button></div>
    <form v-if="form" class="provider-form" @submit.prevent="save">
      <fieldset :disabled="busy || !native">
        <div class="provider-presets"><span>快速填写</span><button v-for="item in [{id:'custom',name:'自定义兼容接口'},{id:'openai',name:'OpenAI'},{id:'ollama',name:'Ollama'}]" :key="item.id" type="button" :class="{active:preset===item.id}" @click="usePreset(item.id)">{{ item.name }}</button></div>
        <div class="provider-field-grid"><label>来源名称<input v-model="form.name" aria-label="AI 来源名称" maxlength="100" required placeholder="例如：我的模型服务" /></label><label>接口协议<select v-model="form.kind" aria-label="AI 接口协议" @change="models=[]"><option value="openai">OpenAI 兼容</option><option value="ollama">Ollama 原生</option></select></label></div>
        <label class="provider-field"><span><Server :size="13" />API 基础地址</span><input v-model="form.base_url" aria-label="AI API 基础地址" type="url" required placeholder="https://your-service.example/v1" @input="models=[]" /><small>{{ form.kind==='ollama'?'例如 http://localhost:11434。拉取的是已安装模型列表，不会下载模型权重。':'填写基础地址，例如 https://api.openai.com/v1；应用会追加 /models 和 /chat/completions。' }}</small></label>
        <label class="provider-field"><span><KeyRound :size="13" />API Key <small>本地服务可留空</small></span><span class="secret-input"><input v-model="form.api_key" aria-label="AI API Key" :type="showKey?'text':'password'" autocomplete="new-password" spellcheck="false" :placeholder="existing?.has_key?'已保存密钥，留空保持不变':'输入 API Key（可选）'" /><button type="button" class="icon-button" :aria-label="showKey?'隐藏密钥':'显示密钥'" @click="showKey=!showKey"><component :is="showKey?EyeOff:Eye" :size="16" /></button></span></label>
        <label v-if="existing?.has_key" class="checkbox-label"><input v-model="form.clear_key" type="checkbox" />清除已保存的 API Key</label>
        <div class="model-field"><label class="provider-field"><span><Cpu :size="13" />模型 ID</span><input v-model="form.model" aria-label="AI 模型 ID" maxlength="300" placeholder="拉取后选择，或直接手动输入" /></label><button type="button" class="secondary-button" :disabled="!canRequest" @click="fetchModels"><LoaderCircle v-if="busy" class="spinning" :size="14" /><RefreshCw v-else :size="14" />拉取模型</button></div>
        <label v-if="models.length" class="provider-field"><span>服务返回的模型</span><select v-model="form.model" aria-label="选择已拉取模型"><option v-if="!models.includes(form.model)" :value="form.model">{{ form.model || '请选择' }}</option><option v-for="model in models" :key="model" :value="model">{{ model }}</option></select></label>
        <label class="checkbox-label"><input v-model="form.active" type="checkbox" />设为默认来源</label>
      </fieldset>
      <div v-if="error" class="error-message" role="alert">{{ error }}</div><p v-if="status" class="ai-success" role="status"><Check :size="14" />{{ status }}</p>
      <div class="provider-actions"><button v-if="existing" type="button" class="text-button danger" :disabled="busy" @click="remove"><Trash2 :size="14" />删除来源</button><button type="submit" class="primary-button" :disabled="busy || !native || !form.name.trim() || !form.base_url.trim()"><Check :size="14" />保存 AI 来源</button></div>
    </form>
    <p class="muted small ai-storage-note">API Key 由 Rust 使用当前 Windows 账户加密保存在本机，不会回传到界面。AI 来源单独保存，不包含在任务 JSON 导出或任务数据库备份中。</p>
  </section>
</template>
