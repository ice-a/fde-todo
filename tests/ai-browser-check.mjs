import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
mkdirSync('test-results',{recursive:true})
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','1429','--strictPort'],{stdio:'pipe',windowsHide:true})
let log='';server.stderr.on('data',d=>log+=d)
for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:1429/')).ok)break}catch{}if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1280,height:900},colorScheme:'light'})
const errors=[];page.on('pageerror',e=>errors.push(e.message))
const results=[];function pass(name){results.push(name);console.log('PASS '+name)}
await page.addInitScript(()=>{
 window.isTauri=true
 const saved=JSON.parse(localStorage.getItem('mock-state')||'null')
 const state=saved||{schema_version:1,exported_at:new Date().toISOString(),folders:[],lists:[{id:'inbox',name:'收集箱',color:'#176957',folder_id:null}],tags:[],tasks:[],settings:{theme:'light',week_start:1}}
 let providers=JSON.parse(localStorage.getItem('mock-providers')||'[]');let pending
 window.testRequests=[];window.testMode='normal'
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedText=text}},configurable:true})
 const persist=()=>{localStorage.setItem('mock-state',JSON.stringify(state));localStorage.setItem('mock-providers',JSON.stringify(providers))}
 window.__TAURI_INTERNALS__={transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args)=>{
 if(cmd.startsWith('plugin:event|'))return 1
 switch(cmd){
 case 'bootstrap':return {data:structuredClone(state),data_dir:'测试隔离目录',database_path:'mock'}
 case 'ai_providers':return structuredClone(providers)
 case 'save_settings':state.settings=args.settings;persist();return
 case 'fetch_ai_models':window.testRequests.push({cmd,provider:args.provider});return ['model-a','model-b']
 case 'save_ai_provider':{const p=args.provider;const previous=providers.find(x=>x.id===p.id);const value={id:p.id,name:p.name,kind:p.kind,base_url:p.base_url,model:p.model,active:p.active,has_key:p.clear_key?false:!!p.api_key||!!previous?.has_key};providers=providers.filter(x=>x.id!==p.id);if(value.active)providers.forEach(x=>x.active=false);providers.push(value);persist();return}
 case 'delete_ai_provider':providers=providers.filter(p=>p.id!==args.id);persist();return
 case 'ai_assist':window.testRequests.push({cmd,input:args.input});if(window.testMode==='error')throw '鉴权失败，请检查 API Key';if(window.testMode==='pending')return new Promise((resolve,reject)=>pending={resolve,reject});return args.input.action==='create'?{tasks:[{title:'确认范围',notes:'确认目标与交付物'},{title:'执行计划',notes:'逐项推进'}],checklist:[],notes:null}:args.input.action==='split'?{tasks:[],checklist:['确认范围','核对结果'],notes:null}:{tasks:[],checklist:[],notes:args.input.action==='ask'?'分析建议：先确认目标，再推进执行。':'整理后的备注'}
 case 'cancel_ai_request':if(pending){pending.reject('AI 请求已取消');pending=null}window.testRequests.push({cmd});return
 case 'save_tasks':state.tasks.push(...args.tasks);persist();return
 case 'save_task':{const task={...args.task,updated_at:new Date().toISOString()};const i=state.tasks.findIndex(t=>t.id===task.id);if(i<0)state.tasks.push(task);else state.tasks[i]=task;persist();return}
 default:throw Error('Unexpected command '+cmd)
 }}}
})
try{
 await page.goto('http://127.0.0.1:1429/');await page.locator('.page-heading h1').waitFor()
 await page.getByRole('button',{name:'设置与数据',exact:true}).click()
 for(const [name,id]of [['松林绿','forest'],['海盐蓝','ocean'],['暖砂金','sand'],['蔷薇红','rose'],['石墨灰','graphite'],['薄荷青','mint']]){await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(id=>document.documentElement.dataset.palette===id,id)}
 await page.getByRole('button',{name:'霞鹜文楷',exact:true}).click();await page.waitForFunction(()=>document.documentElement.dataset.font==='wenkai')
 await page.getByLabel('界面字号',{exact:true}).selectOption('17');await page.waitForFunction(()=>getComputedStyle(document.documentElement).fontSize==='17px')
 assert.equal((await page.evaluate(async()=>{await document.fonts.load('16px "FDE WenKai"','中文字体');return [...document.fonts].filter(f=>f.family==='FDE WenKai'&&f.status==='loaded').length})),1)
 await page.reload();await page.waitForFunction(()=>document.documentElement.dataset.font==='wenkai'&&getComputedStyle(document.documentElement).fontSize==='17px')
 await page.getByRole('button',{name:'设置与数据',exact:true}).click();await page.getByRole('button',{name:'Noto Sans 简体',exact:true}).click();await page.getByLabel('界面字号',{exact:true}).selectOption('15')
 assert.equal((await page.evaluate(async()=>{const faces=await document.fonts.load('15px "FDE Noto Sans"','中文字体');return faces.length})),1)
 pass('two bundled Chinese fonts load locally; family and size persist after reload')
 await page.getByRole('button',{name:'深色',exact:true}).click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark')
 await page.screenshot({animations:'disabled',path:'test-results/themes-dark.png'})
 await page.getByRole('button',{name:'浅色',exact:true}).click();await page.getByRole('button',{name:'海盐蓝',exact:true}).click();await page.reload();await page.waitForFunction(()=>document.documentElement.dataset.palette==='ocean');pass('six palettes switch immediately and persist independently from light/dark mode')
 await page.getByRole('button',{name:'AI 助手',exact:true}).click();await page.getByRole('button',{name:'配置 AI 来源',exact:true}).last().click()
 await page.getByLabel('AI 来源名称',{exact:true}).fill('我的兼容服务');await page.getByLabel('AI API 基础地址',{exact:true}).fill('http://127.0.0.1:9000/v1');await page.getByLabel('AI API Key',{exact:true}).fill('fake-ui-key')
 await page.getByRole('button',{name:'拉取模型',exact:true}).click();await page.getByLabel('选择已拉取模型').selectOption('model-b');await page.getByLabel('AI 模型 ID',{exact:true}).fill('manual-model');await page.getByRole('button',{name:'保存 AI 来源',exact:true}).click();await page.getByText('AI 来源已保存',{exact:true}).waitFor();assert.equal(await page.getByLabel('AI API Key',{exact:true}).inputValue(),'');assert.equal(await page.getByLabel('AI API Key',{exact:true}).getAttribute('type'),'password')
 await page.screenshot({animations:'disabled',path:'test-results/ai-settings.png'});pass('custom provider, fetched model selection, manual model and key clearing after save')
 await page.getByRole('button',{name:'关闭对话框'}).click();await page.getByRole('button',{name:'AI 助手',exact:true}).click();await page.getByLabel('AI 请求内容').fill('准备产品发布');await page.getByRole('button',{name:'生成建议',exact:true}).click();await page.getByLabel('建议任务标题 1',{exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mock-state')).tasks.length),0)
 await page.getByLabel('采用建议任务 2',{exact:true}).uncheck();await page.getByLabel('建议任务标题 1',{exact:true}).fill('确认发布范围');await page.screenshot({animations:'disabled',path:'test-results/ai-preview.png'});await page.getByRole('button',{name:'添加 1 条任务',exact:true}).click();await page.getByRole('button',{name:'查看任务：确认发布范围',exact:true}).click();pass('generated tasks require preview confirmation; editing and subset selection work')
 const detail=page.locator('.detail-panel');await detail.getByRole('textbox',{name:'新检查项'}).fill('原有步骤');await detail.getByRole('textbox',{name:'新检查项'}).press('Enter');await detail.getByRole('button',{name:'保存修改'}).click();await page.waitForFunction(()=>document.querySelector('.detail-save')?.textContent.includes('修改已保存'))
 await detail.getByRole('button',{name:'用 AI 拆分或整理'}).click();await page.getByRole('button',{name:'生成建议',exact:true}).click();await page.getByRole('button',{name:'追加 2 个检查项',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.checklist-row').length===3);pass('AI checklist appends and preserves existing steps')
 await detail.getByRole('button',{name:'用 AI 拆分或整理'}).click();await page.getByRole('button',{name:'整理备注',exact:true}).click();await page.getByRole('button',{name:'生成建议',exact:true}).click();await page.getByRole('button',{name:'替换任务备注',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#detail-notes')?.value==='整理后的备注');await detail.getByRole('button',{name:'关闭任务详情'}).click();await page.getByRole('button',{name:'撤销',exact:true}).click();await page.getByRole('button',{name:'查看任务：确认发布范围',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#detail-notes')?.value==='确认目标与交付物');pass('AI note rewrite requires apply and supports undo')
 await detail.getByRole('button',{name:'用 AI 拆分或整理'}).click();await page.evaluate(()=>window.testMode='error');await page.getByRole('button',{name:'生成建议',exact:true}).click();await page.getByRole('alert').filter({hasText:'鉴权失败'}).waitFor();await page.evaluate(()=>window.testMode='pending');await page.getByRole('button',{name:'生成建议',exact:true}).click();await page.getByRole('button',{name:'取消请求'}).click();assert.equal(await page.locator('.ai-result').count(),0);assert.ok(await page.evaluate(()=>window.testRequests.some(r=>r.cmd==='cancel_ai_request')));pass('service errors shown and cancellation discards pending results')
 await page.getByRole('button',{name:'关闭对话框'}).click();await detail.getByRole('button',{name:'关闭任务详情'}).click();await page.evaluate(()=>window.testMode='normal')
 await page.getByRole('textbox',{name:'新任务标题'}).fill('筹备读书分享会');await page.getByRole('button',{name:'用 AI 展开这个想法'}).click();assert.equal(await page.getByLabel('AI 请求内容').inputValue(),'筹备读书分享会');await page.getByRole('button',{name:'关闭对话框'}).click();await page.getByRole('textbox',{name:'新任务标题'}).fill('')
 await page.getByRole('button',{name:'AI 分析当前视图'}).click();assert.ok((await page.getByLabel('AI 请求内容').inputValue()).includes('确认发布范围'));assert.equal(await page.evaluate(()=>window.testRequests.filter(r=>r.cmd==='ai_assist').at(-1).input.action),'split')
 const countBefore=await page.evaluate(()=>JSON.parse(localStorage.getItem('mock-state')).tasks.length)
 await page.getByRole('button',{name:'发送问题',exact:true}).click();await page.getByLabel('AI 回答',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mock-state')).tasks.length),countBefore)
 await page.getByRole('button',{name:'复制回答',exact:true}).click();assert.ok((await page.evaluate(()=>window.copiedText)).includes('分析建议'))
 await page.getByText('另存为任务',{exact:true}).click();await page.getByLabel('回答任务标题',{exact:true}).fill('今天的执行建议');await page.getByRole('button',{name:'保存为新任务',exact:true}).click();await page.getByRole('button',{name:'查看任务：今天的执行建议',exact:true}).waitFor()
 await page.getByLabel('选择任务：确认发布范围',{exact:true}).check();await page.getByRole('button',{name:'AI 分析已选任务'}).click();const batchText=await page.getByLabel('AI 请求内容').inputValue();assert.ok(batchText.includes('确认发布范围'));assert.ok(!batchText.includes('今天的执行建议'));await page.getByRole('button',{name:'关闭对话框'}).click()
 await page.getByRole('button',{name:'AI 处理任务：确认发布范围',exact:true}).click();assert.ok((await page.getByLabel('AI 请求内容').inputValue()).startsWith('确认发布范围'));await page.getByRole('button',{name:'关闭对话框'}).click();pass('quick capture, view planning, selected-task scope and row AI entry use explicit editable context')
 await page.keyboard.press('Control+j');await page.getByRole('dialog',{name:'AI 助手',exact:true}).waitFor();await page.getByRole('button',{name:'关闭对话框'}).click()
 await page.getByRole('button',{name:'查看任务：确认发布范围',exact:true}).click();await detail.getByLabel('备注',{exact:true}).focus();await detail.getByLabel('备注',{exact:true}).evaluate(el=>{el.setSelectionRange(0,4);el.dispatchEvent(new Event('select'))});await page.keyboard.press('Control+j');assert.ok((await page.getByLabel('AI 请求内容').inputValue()).includes('确认目标'));await page.getByRole('button',{name:'关闭对话框'}).click();pass('Ctrl J opens global AI and includes only selected text when present')
 await page.screenshot({animations:'disabled',path:'test-results/comfortable-detail.png'})
 await detail.getByRole('button',{name:'关闭任务详情'}).click();await page.screenshot({animations:'disabled',path:'test-results/minimal-workspace.png'})
 assert.equal(await page.locator('.day-panel').count(),0);const rowHeight=await page.locator('.task-row').first().evaluate(el=>el.getBoundingClientRect().height);assert.ok(rowHeight>=80);assert.equal(await page.locator('.task-name').first().evaluate(el=>getComputedStyle(el).fontSize),'15px')
 await page.getByRole('button',{name:'查看任务：确认发布范围',exact:true}).click();await detail.getByLabel('备注',{exact:true}).fill('未保存修改');
await detail.getByRole('button',{name:'用 AI 拆分或整理'}).click();await page.getByText('请先保存任务详情，再使用 AI',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog',{name:'AI 助手',exact:true}).count(),0);pass('unsaved task edits block stale AI context')
 assert.deepEqual(errors,[]);writeFileSync('test-results/ai-browser-report.json',JSON.stringify({passed:results,errors,scope:'Mocked Tauri IPC; Rust HTTP and encryption tested separately.'},null,2))
}catch(e){await page.screenshot({animations:'disabled',path:'test-results/ai-failure.png'});writeFileSync('test-results/ai-failure.txt',await page.locator('body').innerText());throw e}finally{await browser.close();server.kill()}
