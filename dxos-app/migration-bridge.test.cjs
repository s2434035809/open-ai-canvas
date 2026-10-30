'use strict'

const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { execFileSync } = require('node:child_process')

const {
  DATABASE_NAME,
  DEV_LEDGER,
  MAIN_LEDGER,
  readLedger,
  reconcileMainMigrationLedger,
} = require('./mcp/migration-bridge')

const SQLITE3 = (process.env.YINGCE_SQLITE3 || '/usr/bin/sqlite3').trim()

function sqlite(dbPath, sql) {
  return execFileSync(SQLITE3, ['-batch', '-bail', dbPath, sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function quote(value) {
  return "'" + String(value).replaceAll("'", "''") + "'"
}

function createDatabase(t, ledger, { prefixRows = [] } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingce-migration-bridge-'))
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }))
  const dbPath = path.join(dataDir, DATABASE_NAME)
  const rows = [...prefixRows, ...ledger].map((row) => (
    `(${row.version},${quote(row.name)},${quote(row.checksum)},'2026-10-30 00:00:00+00:00')`
  )).join(',\n')
  sqlite(dbPath, `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at datetime NOT NULL
);
CREATE TABLE business_marker (
  id INTEGER PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO business_marker(id,value) VALUES(1,'must-survive');
${rows ? `INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES ${rows};` : ''}
`)
  return { dataDir, dbPath }
}

function digest(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function businessMarker(dbPath) {
  return sqlite(dbPath, 'SELECT value FROM business_marker WHERE id=1;').trim()
}

test('精确保留 dev v60-v73 账本时迁移到纯上游 main', (t) => {
  const { dataDir, dbPath } = createDatabase(t, DEV_LEDGER, {
    prefixRows: [
      { version: 59, name: 'channel_model_protocol_length', checksum: 'sha256:channel-model-protocol-length-v59' },
    ],
  })
  const logs = []

  const result = reconcileMainMigrationLedger(dataDir, { log: (message) => logs.push(message) })

  assert.equal(result.status, 'migrated')
  assert.deepEqual(readLedger(dbPath), MAIN_LEDGER)
  assert.equal(sqlite(dbPath, 'SELECT version FROM schema_migrations WHERE version=59;').trim(), '59')
  assert.equal(businessMarker(dbPath), 'must-survive')
  assert.ok(result.backupPath.startsWith(path.join(dataDir, 'backups') + path.sep))
  assert.ok(fs.existsSync(result.backupPath))
  assert.ok(fs.statSync(result.backupPath).size > 0)
  assert.equal(fs.statSync(result.backupPath).mode & 0o777, 0o600)
  assert.deepEqual(readLedger(result.backupPath), DEV_LEDGER)
  assert.equal(businessMarker(result.backupPath), 'must-survive')
  assert.ok(logs.some((message) => message.includes('已备份')))
})

test('WAL 库没有 -shm/-wal 时仍可读取并迁移', (t) => {
  const { dataDir, dbPath } = createDatabase(t, DEV_LEDGER)
  sqlite(dbPath, 'PRAGMA journal_mode=WAL;')
  for (const suffix of ['-shm', '-wal']) {
    fs.rmSync(dbPath + suffix, { force: true })
  }

  assert.deepEqual(readLedger(dbPath), DEV_LEDGER)
  const result = reconcileMainMigrationLedger(dataDir)

  assert.equal(result.status, 'migrated')
  assert.deepEqual(readLedger(dbPath), MAIN_LEDGER)
  assert.equal(businessMarker(dbPath), 'must-survive')
})

test('纯上游 main 账本（含后续迁移）保持不变且不创建备份', (t) => {
  const futureRows = [
    { version: 72, name: 'future_72', checksum: 'sha256:future-72' },
    { version: 73, name: 'future_73', checksum: 'sha256:future-73' },
    { version: 74, name: 'future_74', checksum: 'sha256:future-74' },
    { version: 75, name: 'future_75', checksum: 'sha256:future-75' },
    { version: 76, name: 'future_76', checksum: 'sha256:future-76' },
    { version: 77, name: 'future_77', checksum: 'sha256:future-77' },
  ]
  const { dataDir, dbPath } = createDatabase(t, [...MAIN_LEDGER, ...futureRows])
  const before = digest(dbPath)

  const result = reconcileMainMigrationLedger(dataDir)

  assert.equal(result.status, 'noop')
  assert.equal(result.backupPath, '')
  assert.deepEqual(readLedger(dbPath), [...MAIN_LEDGER, ...futureRows])
  assert.equal(digest(dbPath), before)
  assert.equal(fs.existsSync(path.join(dataDir, 'backups')), false)
})

test('无法精确识别的账本明确拒绝且数据库保持不变', (t) => {
  const mismatched = DEV_LEDGER.map((row) => ({ ...row }))
  mismatched[7].checksum = 'sha256:tampered-v68'
  const { dataDir, dbPath } = createDatabase(t, mismatched)
  const before = digest(dbPath)

  assert.throws(
    () => reconcileMainMigrationLedger(dataDir),
    /既不是纯上游 main，也不是可识别的 dev v60-v73/
  )

  assert.deepEqual(readLedger(dbPath), mismatched)
  assert.equal(digest(dbPath), before)
  assert.equal(businessMarker(dbPath), 'must-survive')
  assert.equal(fs.existsSync(path.join(dataDir, 'backups')), false)
})

test('dev 账本后已有额外迁移时拒绝猜测', (t) => {
  const { dataDir, dbPath } = createDatabase(t, [
    ...DEV_LEDGER,
    { version: 74, name: 'unexpected_74', checksum: 'sha256:unexpected-74' },
  ])
  const before = digest(dbPath)

  assert.throws(() => reconcileMainMigrationLedger(dataDir), /拒绝启动/)
  assert.equal(digest(dbPath), before)
})

test('数据库尚未创建时返回 missing', (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingce-migration-bridge-missing-'))
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }))
  assert.deepEqual(reconcileMainMigrationLedger(dataDir), { status: 'missing', backupPath: '' })
})
