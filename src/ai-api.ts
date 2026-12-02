import { invoke } from '@tauri-apps/api/core'
import { native } from './api.ts'
import type { AIProvider, AIProviderInput, AIAssistInput, AISuggestion } from './types.ts'

// Browser preview intentionally has no credentials or external network adapter.
function desktopOnly(): never { throw new Error('请在桌面版配置和使用 AI，浏览器预览不会保存密钥或发送 AI 请求。') }
export const aiApi = {
  list: ():Promise<AIProvider[]> => native?invoke('ai_providers'):Promise.resolve([]),
  save: (provider:AIProviderInput):Promise<void> => native?invoke('save_ai_provider',{provider}):desktopOnly(),
  remove: (id:string):Promise<void> => native?invoke('delete_ai_provider',{id}):desktopOnly(),
  models: (provider:AIProviderInput):Promise<string[]> => native?invoke('fetch_ai_models',{provider}):desktopOnly(),
  assist: (input:AIAssistInput):Promise<AISuggestion> => native?invoke('ai_assist',{input}):desktopOnly(),
  cancel: (id:string):Promise<void> => native?invoke('cancel_ai_request',{id}):Promise.resolve(),
}
