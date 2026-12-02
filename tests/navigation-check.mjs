import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'

mkdirSync('test-results', { recursive: true })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '1431', '--strictPort'], { stdio: 'pipe', windowsHide: true })
let log = ''; server.stderr.on('data', d => { log += d })
for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:1431/')).ok) break } catch {} if (server.exitCode !== null) throw Error(log); await new Promise(r => setTimeout(r, 100)) }
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, colorScheme: 'light' })
page.setDefaultTimeout(10000)
const errors = [], results = []
page.on('pageerror', e => errors.push(e.message))
const pass = name => { results.push(name); console.log('PASS ' + name) }
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('fde-todo-browser-preview-v1'))?.settings)
const nav = name => page.locator('.sidebar').getByRole('button', { name, exact: true })
const separator = page.getByRole('separator', { name: '调整侧栏宽度' })
async function widthIs(value) { await page.waitForFunction(value => document.querySelector('[role="separator"]')?.getAttribute('aria-valuenow') === String(value), value) }
async function saveSettled() { await page.waitForFunction(() => !document.querySelector('.workspace-status')?.textContent.includes('正在保存')) }
async function quick(title) { const el = page.getByLabel('新任务标题', { exact: true }); await el.fill(title); await el.press('Enter'); await page.waitForFunction(() => document.querySelector('.quick-add input')?.value === '') }
async function drag(x, finish = true) { const box = await separator.boundingBox(); await page.mouse.move(box.x + box.width / 2, 180); await page.mouse.down(); await page.mouse.move(x, 180, { steps: 5 }); if (finish) await page.mouse.up() }
try {
  await page.goto('http://127.0.0.1:1431/', { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.locator('.page-heading h1').waitFor()
  await quick('今天制定交互计划'); await quick('今天核对所有布局')
  await page.getByRole('button', { name: '折叠侧栏', exact: true }).first().click(); await page.locator('.sidebar.compact').waitFor(); await saveSettled()
  assert.equal((await saved()).sidebar_collapsed, true)
  await page.reload(); await page.locator('.sidebar.compact').waitFor()
  await nav('浏览清单与标签').click(); await page.getByRole('dialog', { name: '主导航', exact: true }).waitFor()
  await nav('全部任务').click(); await page.waitForFunction(() => !document.querySelector('.nav-drawer'))
  assert.equal((await page.locator('.page-heading h1').innerText()).replace(/\s/g, ''), '全部任务2')
  await page.keyboard.press('Control+b'); await separator.waitFor(); await widthIs(240)
  pass('collapse persists; compact rail exposes full navigation; Ctrl+B expands')

  await drag(320, false); await widthIs(320); assert.equal((await saved()).sidebar_width, undefined, 'drag does not persist intermediate pixels')
  await page.mouse.up(); await saveSettled(); assert.equal((await saved()).sidebar_width, 320)
  await page.reload(); await widthIs(320)
  await drag(500); await widthIs(360); await saveSettled()
  await drag(100); await widthIs(200); await saveSettled()
  await drag(280, false); await separator.dispatchEvent('pointercancel'); await page.mouse.up(); await widthIs(200)
  await separator.focus(); await page.keyboard.press('End'); await widthIs(360)
  await page.keyboard.press('ArrowLeft'); await widthIs(348)
  await page.keyboard.press('Shift+ArrowLeft'); await widthIs(324)
  await page.keyboard.press('Home'); await widthIs(200)
  await separator.dblclick(); await widthIs(240); await saveSettled()
  pass('resize clamps at 200/360; commit, cancel, keyboard and double-click reset work')

  await nav('新建文件夹').click(); await page.getByRole('dialog').getByLabel('名称').fill('工作'); await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click()
  await nav('新建清单').click(); await page.getByRole('dialog').getByLabel('名称').fill('产品设计'); await page.getByRole('dialog').getByLabel('文件夹', { exact: true }).selectOption({ label: '工作' }); await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click()
  await nav('工作').click(); assert.equal(await nav('产品设计').isVisible(), false)
  await saveSettled(); await page.reload(); assert.equal(await nav('产品设计').isVisible(), false)
  await nav('工作').click(); await nav('我的清单').click(); assert.equal(await nav('产品设计').isVisible(), false)
  await nav('我的清单').click(); await nav('产品设计').waitFor()
  pass('folder and collection groups collapse independently and survive reload')

  await page.keyboard.press('Control+k'); const palette = page.getByRole('dialog', { name: '搜索与跳转', exact: true })
  await palette.getByRole('combobox').fill('产品设计'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('.page-heading h1')?.textContent.includes('产品设计'))
  await quick('绘制交互草图'); await page.keyboard.press('Control+f'); await page.getByLabel('搜索任务', { exact: true }).fill('草图')
  await page.getByRole('button', { name: '看板', exact: true }).click(); await page.getByLabel('任务排序', { exact: true }).selectOption('priority')
  await nav('今天').click(); assert.equal(await page.getByLabel('搜索任务', { exact: true }).count(), 0)
  await nav('产品设计').click(); assert.equal(await page.getByLabel('搜索任务', { exact: true }).inputValue(), '草图'); assert.equal(await page.getByRole('button', { name: '看板', exact: true }).getAttribute('aria-pressed'), 'true'); assert.equal(await page.getByLabel('任务排序').inputValue(), 'priority')
  await page.keyboard.press('Control+k'); await palette.getByRole('combobox').fill('制定交互计划'); await page.keyboard.press('Enter')
  const detail = page.locator('.detail-panel'); await detail.getByLabel('任务标题', { exact: true }).waitFor()
  pass('Ctrl+K finds lists/tasks; Ctrl+F searches current view; view filters/layout restore')

  const title = detail.getByLabel('任务标题', { exact: true }), prompt = page.getByRole('dialog', { name: '保存未完成的修改？', exact: true })
  await title.fill('保存后的计划'); await nav('收集箱').click(); await prompt.getByRole('button', { name: '取消', exact: true }).click(); assert.equal(await title.inputValue(), '保存后的计划')
  await nav('收集箱').click(); await prompt.getByRole('button', { name: '保存并继续', exact: true }).click(); await page.waitForFunction(() => !document.querySelector('.detail-panel'))
  await page.keyboard.press('Control+k'); await palette.getByRole('combobox').fill('保存后的计划'); await page.keyboard.press('Enter'); await title.fill('需要放弃的内容'); await nav('今天').click(); await prompt.getByRole('button', { name: '放弃修改', exact: true }).click()
  await page.getByRole('button', { name: '查看任务：保存后的计划', exact: true }).click(); assert.equal(await title.inputValue(), '保存后的计划')
  await detail.getByLabel('开始日期').fill('2026-12-20'); await detail.getByLabel('截止日期').fill('2026-12-01'); await nav('收集箱').click(); await prompt.getByRole('button', { name: '保存并继续', exact: true }).click(); await prompt.getByRole('alert').waitFor(); assert.equal(await title.inputValue(), '保存后的计划'); await prompt.getByRole('button', { name: '取消', exact: true }).click()
  await detail.getByRole('button', { name: '关闭任务详情' }).click(); await prompt.getByRole('button', { name: '放弃修改', exact: true }).click()
  pass('unsaved edits support cancel, save-and-continue, discard and failed-save recovery')

  await page.setViewportSize({ width: 1500, height: 950 }); await page.getByRole('button', { name: '查看任务：保存后的计划', exact: true }).click(); await page.locator('.has-detail.detail-docked').waitFor()
  await drag(360); await widthIs(360); await saveSettled(); assert.equal((await saved()).sidebar_width, 360); await page.waitForFunction(() => document.querySelector('.app-shell')?.classList.contains('detail-docked'))
  await page.setViewportSize({ width: 1400, height: 950 }); await page.getByRole('dialog', { name: '任务详情', exact: true }).waitFor()
  const saveBox = await detail.locator('.detail-save').boundingBox(); assert.ok(saveBox.y >= 0 && saveBox.y + saveBox.height <= 950)
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.detail-panel')), true)
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.detail-panel'))
  pass('detail docking follows available space; overlay traps focus; save bar remains visible')

  await page.setViewportSize({ width: 768, height: 950 }); await page.locator('.sidebar.compact').waitFor()
  await page.getByRole('button', { name: '打开导航', exact: true }).click(); const drawer = page.getByRole('dialog', { name: '主导航', exact: true }); await drawer.waitFor()
  await drawer.getByRole('button', { name: '设置与数据', exact: true }).focus(); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '关闭导航')
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.nav-drawer')); assert.equal(await page.getByRole('button', { name: '打开导航', exact: true }).evaluate(el => el === document.activeElement), true)
  await page.getByRole('button', { name: '打开导航', exact: true }).click(); await page.locator('.navigation-scrim').click({ position: { x: 700, y: 300 } }); await page.waitForFunction(() => !document.querySelector('.nav-drawer'))
  await page.setViewportSize({ width: 1440, height: 950 }); await separator.waitFor(); await widthIs(360)
  pass('narrow windows use a focus-trapped drawer; Escape/backdrop close; desktop width retained')

  await nav('设置与数据').click(); await page.getByRole('button', { name: '霞鹜文楷', exact: true }).click(); await page.getByLabel('界面字号', { exact: true }).selectOption('17'); await page.getByRole('button', { name: '关闭对话框' }).click()
  await separator.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Control+b'); await saveSettled(); assert.equal((await saved()).font_family, 'wenkai'); assert.equal((await saved()).font_size, 17)
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow at ' + width)
    await page.screenshot({ animations: 'disabled', path: `test-results/navigation-${width}.png` })
  }
  await page.setViewportSize({ width: 1440, height: 950 }); await page.getByRole('button', { name: '展开侧栏', exact: true }).waitFor(); await page.keyboard.press('Control+b'); await separator.waitFor(); await page.getByRole('button', { name: '查看任务：保存后的计划', exact: true }).click(); await page.screenshot({ animations: 'disabled', path: 'test-results/navigation-detail.png' })
  assert.deepEqual(errors, []); pass('font settings survive navigation preference writes; no overflow at 17px across five widths')
  writeFileSync('test-results/navigation-report.json', JSON.stringify({ passed: results, errors }, null, 2))
} catch (e) { await page.screenshot({ animations: 'disabled', path: 'test-results/navigation-failure.png' }); writeFileSync('test-results/navigation-failure.txt', await page.locator('body').innerText()); throw e }
finally { await browser.close(); server.kill() }
