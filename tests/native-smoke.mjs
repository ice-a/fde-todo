import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const executable = resolve('src-tauri/target/debug/fde-todo.exe')
assert.ok(existsSync(executable), 'Build the embedded desktop executable first')
const dataDir = resolve('.test-data/native-' + Date.now())
mkdirSync(dataDir, { recursive: true })
mkdirSync('test-results', { recursive: true })
const child = spawn(executable, [], { env: { ...process.env, FDE_TODO_TEST_DATA_DIR: dataDir }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = '', stdout = ''
child.stderr.on('data', data => { stderr += data })
child.stdout.on('data', data => { stdout += data })
let spawnError
child.on('error', error => { spawnError = error })
try {
  await new Promise(resolve => setTimeout(resolve, 8000))
  if (spawnError) throw spawnError
  assert.equal(child.exitCode, null, `Desktop app exited: ${stderr}`)
  const dbPath = resolve(dataDir, 'fde-todo.sqlite3')
  assert.ok(existsSync(dbPath), `Desktop did not initialize SQLite: ${stderr}`)
  assert.equal(readFileSync(dbPath).subarray(0, 15).toString(), 'SQLite format 3')
  const aiDbPath = resolve(dataDir, 'ai-providers.sqlite3')
  assert.ok(existsSync(aiDbPath), 'AI provider database was not initialized')
  assert.equal(readFileSync(aiDbPath).subarray(0, 15).toString(), 'SQLite format 3')
  assert.ok(!stderr.toLowerCase().includes('panicked'), stderr)
  const report = { processStarted: true, runningAfterSeconds: 8, sqliteInitialized: true, aiDatabaseInitialized: true, isolatedData: dataDir, stderr, stdout, limitation: 'Process/startup check only; native dialogs, tray clicks and Windows shortcut behavior were not manually tested.' }
  writeFileSync('test-results/native-smoke.json', JSON.stringify(report, null, 2))
  console.log('PASS native Windows startup stays alive and initializes isolated task and AI SQLite databases')
  if (stderr) console.log('Native diagnostic: ' + stderr)
} finally { if (child.exitCode === null && child.pid) child.kill() }
