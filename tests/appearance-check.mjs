import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync,writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','1430','--strictPort'],{stdio:'pipe',windowsHide:true})
let log='';server.stderr.on('data',d=>log+=d)
for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:1430/')).ok)break}catch{}if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:950},colorScheme:'light'});const errors=[];page.on('pageerror',e=>errors.push(e.message));mkdirSync('test-results',{recursive:true})
try{
 await page.goto('http://127.0.0.1:1430/');await page.locator('.page-heading h1').waitFor()
 for(const title of ['今天整理下周计划','今天阅读一章，记录三个想法','今天预留一点空闲时间']){await page.getByLabel('新任务标题',{exact:true}).fill(title);await page.getByLabel('新任务标题',{exact:true}).press('Enter');await page.waitForFunction(()=>document.querySelector('.quick-add input')?.value==='')}
 await page.evaluate(()=>document.fonts.ready);await page.screenshot({animations:'disabled',path:'test-results/appearance-noto.png'})
 await page.getByRole('button',{name:'设置与数据',exact:true}).click();await page.getByRole('button',{name:'霞鹜文楷',exact:true}).click();await page.getByLabel('界面字号',{exact:true}).selectOption('17');await page.getByRole('button',{name:'关闭对话框'}).click();await page.evaluate(()=>document.fonts.ready)
 await page.screenshot({animations:'disabled',path:'test-results/appearance-wenkai.png'})
 const results=[]
 for(const width of [1440,1024,768,390,320]){await page.setViewportSize({width,height:950});const metrics=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,undoRight:document.querySelector('.workspace-footer button').getBoundingClientRect().right,size:getComputedStyle(document.querySelector('.task-name')).fontSize}));assert.equal(metrics.overflow,false,`page overflow at ${width}`);assert.ok(metrics.undoRight<=width,`undo clipped at ${width}`);results.push({width,...metrics});await page.screenshot({animations:'disabled',path:`test-results/appearance-${width}.png`})}
 await page.setViewportSize({width:1440,height:950});await page.getByRole('button',{name:'设置与数据',exact:true}).click();await page.getByRole('button',{name:'Noto Sans 简体',exact:true}).click();await page.getByLabel('界面字号',{exact:true}).selectOption('16');await page.getByRole('button',{name:'海盐蓝',exact:true}).click();await page.getByRole('button',{name:'深色',exact:true}).click();await page.getByRole('button',{name:'关闭对话框'}).click();await page.screenshot({animations:'disabled',path:'test-results/appearance-dark.png'})
 assert.deepEqual(errors,[]);writeFileSync('test-results/appearance-report.json',JSON.stringify({passed:true,largeFontLayouts:results,errors},null,2));console.log('PASS open-source font appearance, 17px layouts at 1440/1024/768/390/320, footer visibility and dark theme')
}catch(e){await page.screenshot({animations:'disabled',path:'test-results/appearance-failure.png'});throw e}finally{await browser.close();server.kill()}
