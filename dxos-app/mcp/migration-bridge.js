'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const SQLITE3 = (process.env.YINGCE_SQLITE3 || '/usr/bin/sqlite3').trim()
const DATABASE_NAME = 'open_ai_canvas.db'
const LINEAGE_FILE_NAME = 'lineage.json'

// 纯上游 main 的 v60-v71。dev 曾把 v60/v61 用于自己的迁移，并把 upstream
// v60-v71 顺延成 v62-v73；这里只修正账本编号，不重跑任何业务迁移。
const DEV_LEDGER = [
  { version: 60, name: 'design_documents', checksum: 'sha256:design-documents-v59-20261021' },
  { version: 61, name: 'homepage_agent_workflow', checksum: 'sha256:homepage-agent-workflow-v61' },
  { version: 62, name: 'user_feedbacks', checksum: 'sha256:user-feedbacks-v60-20261020' },
  { version: 63, name: 'drama_production', checksum: 'sha256:drama-production-v61-20261024' },
  { version: 64, name: 'drama_shot_segments', checksum: 'sha256:drama-shot-segments-v62-20261024' },
  { version: 65, name: 'drama_job_attempts', checksum: 'sha256:drama-job-attempts-v63-20261024' },
  { version: 66, name: 'drama_media_release', checksum: 'sha256:drama-media-release-v64-20261024' },
  { version: 67, name: 'drama_shot_transition', checksum: 'sha256:drama-shot-transition-v65-20261025' },
  { version: 68, name: 'drama_prompt_overrides', checksum: 'sha256:drama-prompt-overrides-v66-20261025' },
  { version: 69, name: 'drama_segment_production', checksum: 'sha256:drama-segment-production-v67-20261026' },
  { version: 70, name: 'drama_segment_revision', checksum: 'sha256:drama-segment-revision-v68-20261026' },
  { version: 71, name: 'storage_products', checksum: 'sha256:storage-products-v69-20261026' },
  { version: 72, name: 'resource_offload_jobs', checksum: 'sha256:resource-offload-jobs-v70-20261026' },
  { version: 73, name: 'drama_segment_mode', checksum: 'sha256:drama-segment-mode-v71-20261026' },
]

// dev 线当前完整迁移计划 v60-v81。dev 包本身能识别这些版本，桥接层只读校验，
// 不再把账本改回上游 main；否则每次重启都会把已经迁移好的数据库判成未知状态。
const DEV_FULL_LEDGER = [
  ...DEV_LEDGER,
  { version: 74, name: 'referral_center', checksum: 'sha256:referral-center-v72-20261027' },
  { version: 75, name: 'drama_episode_source_format', checksum: 'sha256:drama-episode-source-format-v73-20261027' },
  { version: 76, name: 'drama_segment_references', checksum: 'sha256:drama-segment-references-v74-20261027' },
  { version: 77, name: 'user_groups_pricing_currency', checksum: 'sha256:user-groups-pricing-currency-v75-20261028' },
  { version: 78, name: 'agent_memory_document_skill_discovery', checksum: 'sha256:agent-memory-document-skill-discovery-v76-20261028' },
  { version: 79, name: 'agent_memory_document_columns', checksum: 'sha256:agent-memory-document-columns-v77-20261028' },
  { version: 80, name: 'drama_cast_voice_looks', checksum: 'sha256:drama-cast-voice-looks-v78-20261101' },
  { version: 81, name: 'ecommerce_agent_and_knowledge', checksum: 'sha256:ecommerce-agent-and-knowledge-v79-20261101' },
]

const MAIN_LEDGER = [
  { version: 60, name: 'user_feedbacks', checksum: 'sha256:user-feedbacks-v60-20261020' },
  { version: 61, name: 'drama_production', checksum: 'sha256:drama-production-v61-20261024' },
  { version: 62, name: 'drama_shot_segments', checksum: 'sha256:drama-shot-segments-v62-20261024' },
  { version: 63, name: 'drama_job_attempts', checksum: 'sha256:drama-job-attempts-v63-20261024' },
  { version: 64, name: 'drama_media_release', checksum: 'sha256:drama-media-release-v64-20261024' },
  { version: 65, name: 'drama_shot_transition', checksum: 'sha256:drama-shot-transition-v65-20261025' },
  { version: 66, name: 'drama_prompt_overrides', checksum: 'sha256:drama-prompt-overrides-v66-20261025' },
  { version: 67, name: 'drama_segment_production', checksum: 'sha256:drama-segment-production-v67-20261026' },
  { version: 68, name: 'drama_segment_revision', checksum: 'sha256:drama-segment-revision-v68-20261026' },
  { version: 69, name: 'storage_products', checksum: 'sha256:storage-products-v69-20261026' },
  { version: 70, name: 'resource_offload_jobs', checksum: 'sha256:resource-offload-jobs-v70-20261026' },
  { version: 71, name: 'drama_segment_mode', checksum: 'sha256:drama-segment-mode-v71-20261026' },
]

// 上游 1.7.3/1.7.3.4/1.7.3.5 在 main 的 v72-v79 与 dev 的 v74-v81 是同一组迁移。
// main 包遇到完整 dev 账本时，可以把 v62-v81 整体前移两位，得到 main v60-v79。
const MAIN_V173_TAIL = [
  { version: 72, name: 'referral_center', checksum: 'sha256:referral-center-v72-20261027' },
  { version: 73, name: 'drama_episode_source_format', checksum: 'sha256:drama-episode-source-format-v73-20261027' },
  { version: 74, name: 'drama_segment_references', checksum: 'sha256:drama-segment-references-v74-20261027' },
  { version: 75, name: 'user_groups_pricing_currency', checksum: 'sha256:user-groups-pricing-currency-v75-20261028' },
  { version: 76, name: 'agent_memory_document_skill_discovery', checksum: 'sha256:agent-memory-document-skill-discovery-v76-20261028' },
  { version: 77, name: 'agent_memory_document_columns', checksum: 'sha256:agent-memory-document-columns-v77-20261028' },
  { version: 78, name: 'drama_cast_voice_looks', checksum: 'sha256:drama-cast-voice-looks-v78-20261101' },
  { version: 79, name: 'ecommerce_agent_and_knowledge', checksum: 'sha256:ecommerce-agent-and-knowledge-v79-20261101' },
]

const MAIN_V173_LEDGER = [...MAIN_LEDGER, ...MAIN_V173_TAIL]

// 安装包内的 lineage.json 优先于宿主保存的 env：DXOS 升级会沿用旧连接器配置，
// 只改 mcp.json 无法让已安装实例拿到新标记。
function resolveSourceLineage(dir = __dirname) {
  let fileLineage = ''
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, LINEAGE_FILE_NAME), 'utf8'))
    fileLineage = String(raw?.lineage || '').trim().toLowerCase()
  } catch (_) {}
  const lineage = (fileLineage || process.env.YINGCE_SOURCE_LINEAGE || 'main').trim().toLowerCase()
  if (lineage !== 'main' && lineage !== 'dev') {
    throw new Error(`无法识别安装包源码线：${lineage || '空值'}`)
  }
  return lineage
}

function sqlite(dbPath, sql, { readonly = false } = {}) {
  const args = ['-batch', '-bail', '-json']
  args.push(dbPath)
  // WAL 库在最后一个连接关闭后会移除 -shm/-wal；此时 SQLite CLI 的
  // -readonly 无法创建新的共享内存文件，会误报 unable to open database file。
  // 改为普通打开后立即 PRAGMA query_only，既能重建只读视图，也禁止本连接写入。
  const effectiveSql = readonly ? 'PRAGMA query_only=ON;\n' + (sql || '') : sql
  if (effectiveSql) args.push(effectiveSql)
  try {
    return execFileSync(SQLITE3, args, {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    const detail = String(error?.stderr || error?.message || error).trim()
    throw new Error('SQLite 操作失败：' + detail)
  }
}

function readLedger(dbPath) {
  if (!fs.existsSync(dbPath)) return null
  const table = JSON.parse(sqlite(dbPath,
    "SELECT count(*) AS present FROM sqlite_master WHERE type='table' AND name='schema_migrations';",
    { readonly: true }) || '[]')
  if (!Number(table[0]?.present)) return []
  const rows = JSON.parse(sqlite(dbPath,
    'SELECT version,name,checksum FROM schema_migrations WHERE version>=60 ORDER BY version;',
    { readonly: true }) || '[]')
  return rows.map((row) => ({
    version: Number(row.version),
    name: String(row.name || ''),
    checksum: String(row.checksum || ''),
  }))
}

function sameLedger(actual, expected) {
  return actual.length === expected.length && expected.every((row, index) => {
    const found = actual[index]
    return found && found.version === row.version && found.name === row.name && found.checksum === row.checksum
  })
}

function isDevLedger(rows) {
  return sameLedger(rows, DEV_LEDGER)
}

function isDevFullLedger(rows) {
  return sameLedger(rows, DEV_FULL_LEDGER)
}

function startsWithLedger(actual, expected) {
  return actual.length >= expected.length && expected.every((row, index) => {
    const found = actual[index]
    return found && found.version === row.version && found.name === row.name && found.checksum === row.checksum
  })
}

function isMainLedger(rows) {
  const prefix = rows.filter((row) => row.version < 72)
  return sameLedger(prefix, MAIN_LEDGER)
}

function isMainV173Ledger(rows) {
  return sameLedger(rows, MAIN_V173_LEDGER)
}

function ledgerSummary(rows) {
  return rows.slice(0, 14).map((row) => `${row.version}:${row.name}`).join(', ') || '空'
}

function quoteSql(value) {
  return "'" + String(value).replaceAll("'", "''") + "'"
}

function backupDatabase(dbPath, dataDir, rows) {
  const backupDir = path.join(dataDir, 'backups')
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 })
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('.', '').replace('Z', 'Z')
  const backupPath = path.join(backupDir, `open_ai_canvas-before-main-ledger-${stamp}.db`)
  sqlite(dbPath, `PRAGMA busy_timeout=5000;\nVACUUM INTO ${quoteSql(backupPath)};`)
  if (!fs.existsSync(backupPath) || fs.statSync(backupPath).size === 0) {
    throw new Error('迁移账本修正前备份失败：备份文件为空')
  }
  fs.chmodSync(backupPath, 0o600)
  if (!sameLedger(readLedger(backupPath), rows)) {
    throw new Error('迁移账本修正前备份校验失败：备份中的账本与源库不一致')
  }
  return backupPath
}

function migrationSql() {
  const values = DEV_LEDGER
    .map((row) => `(${row.version},${quoteSql(row.name)},${quoteSql(row.checksum)})`)
    .join(',\n')
  const shifts = DEV_LEDGER.slice(2)
    .map((row) => `UPDATE schema_migrations SET version=${row.version - 2} WHERE version=${row.version} AND name=${quoteSql(row.name)} AND checksum=${quoteSql(row.checksum)};`)
    .join('\n')
  const expectedMain = MAIN_LEDGER
    .map((row) => `(${row.version},${quoteSql(row.name)},${quoteSql(row.checksum)})`)
    .join(',\n')
  return `
PRAGMA busy_timeout=5000;
BEGIN IMMEDIATE;
CREATE TEMP TABLE __yingce_expected (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL
);
INSERT INTO __yingce_expected(version,name,checksum) VALUES
${values};
CREATE TEMP TABLE __yingce_guard (valid INTEGER NOT NULL CHECK (valid = 1));
INSERT INTO __yingce_guard(valid)
SELECT CASE WHEN
  (SELECT count(*) FROM schema_migrations WHERE version BETWEEN 60 AND 73) = 14
  AND NOT EXISTS (
    SELECT 1
    FROM __yingce_expected e
    LEFT JOIN schema_migrations m ON m.version=e.version
    WHERE m.version IS NULL OR m.name<>e.name OR m.checksum<>e.checksum
  )
  AND NOT EXISTS (
    SELECT 1
    FROM schema_migrations m
    LEFT JOIN __yingce_expected e ON e.version=m.version
    WHERE m.version BETWEEN 60 AND 73 AND e.version IS NULL
  )
  AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 73)
THEN 1 ELSE 0 END;
DELETE FROM schema_migrations WHERE version IN (60,61);
${shifts}
CREATE TEMP TABLE __yingce_main_expected (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL
);
INSERT INTO __yingce_main_expected(version,name,checksum) VALUES
${expectedMain};
CREATE TEMP TABLE __yingce_post_guard (valid INTEGER NOT NULL CHECK (valid = 1));
INSERT INTO __yingce_post_guard(valid)
SELECT CASE WHEN
  (SELECT count(*) FROM schema_migrations WHERE version BETWEEN 60 AND 71) = 12
  AND NOT EXISTS (
    SELECT 1
    FROM __yingce_main_expected e
    LEFT JOIN schema_migrations m ON m.version=e.version
    WHERE m.version IS NULL OR m.name<>e.name OR m.checksum<>e.checksum
  )
  AND NOT EXISTS (
    SELECT 1
    FROM schema_migrations m
    LEFT JOIN __yingce_main_expected e ON e.version=m.version
    WHERE m.version BETWEEN 60 AND 71 AND e.version IS NULL
  )
THEN 1 ELSE 0 END;
COMMIT;
`
}

function migrationSqlFull() {
  const values = DEV_FULL_LEDGER
    .map((row) => `(${row.version},${quoteSql(row.name)},${quoteSql(row.checksum)})`)
    .join(',\n')
  const shifts = DEV_FULL_LEDGER.slice(2)
    .map((row) => `UPDATE schema_migrations SET version=${row.version - 2} WHERE version=${row.version} AND name=${quoteSql(row.name)} AND checksum=${quoteSql(row.checksum)};`)
    .join('\n')
  const expectedMain = MAIN_V173_LEDGER
    .map((row) => `(${row.version},${quoteSql(row.name)},${quoteSql(row.checksum)})`)
    .join(',\n')
  return `
PRAGMA busy_timeout=5000;
BEGIN IMMEDIATE;
CREATE TEMP TABLE __yingce_expected (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL
);
INSERT INTO __yingce_expected(version,name,checksum) VALUES
${values};
CREATE TEMP TABLE __yingce_guard (valid INTEGER NOT NULL CHECK (valid = 1));
INSERT INTO __yingce_guard(valid)
SELECT CASE WHEN
  (SELECT count(*) FROM schema_migrations WHERE version BETWEEN 60 AND 81) = 22
  AND NOT EXISTS (
    SELECT 1
    FROM __yingce_expected e
    LEFT JOIN schema_migrations m ON m.version=e.version
    WHERE m.version IS NULL OR m.name<>e.name OR m.checksum<>e.checksum
  )
  AND NOT EXISTS (
    SELECT 1
    FROM schema_migrations m
    LEFT JOIN __yingce_expected e ON e.version=m.version
    WHERE m.version BETWEEN 60 AND 81 AND e.version IS NULL
  )
  AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version > 81)
THEN 1 ELSE 0 END;
DELETE FROM schema_migrations WHERE version IN (60,61);
${shifts}
CREATE TEMP TABLE __yingce_main_expected (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL
);
INSERT INTO __yingce_main_expected(version,name,checksum) VALUES
${expectedMain};
CREATE TEMP TABLE __yingce_post_guard (valid INTEGER NOT NULL CHECK (valid = 1));
INSERT INTO __yingce_post_guard(valid)
SELECT CASE WHEN
  (SELECT count(*) FROM schema_migrations WHERE version BETWEEN 60 AND 79) = 20
  AND NOT EXISTS (
    SELECT 1
    FROM __yingce_main_expected e
    LEFT JOIN schema_migrations m ON m.version=e.version
    WHERE m.version IS NULL OR m.name<>e.name OR m.checksum<>e.checksum
  )
  AND NOT EXISTS (
    SELECT 1
    FROM schema_migrations m
    LEFT JOIN __yingce_main_expected e ON e.version=m.version
    WHERE m.version BETWEEN 60 AND 79 AND e.version IS NULL
  )
THEN 1 ELSE 0 END;
COMMIT;
`
}

/**
 * 兼容检查/修正迁移账本。
 *
 * dev 包：后端自己就是 dev 迁移计划，完整 dev 账本只读放行，不做任何改写。
 * main 包：把 dev v60-v73 调整为 main v60-v71，或把完整 dev v60-v81 调整为 main v60-v79。
 * 只在账本逐行完全匹配时执行；其它状态明确拒绝启动。
 * 返回值 status: missing | noop | migrated。
 */
function reconcileMainMigrationLedger(dataDir, { log = () => {}, lineage = resolveSourceLineage() } = {}) {
  const dbPath = path.join(dataDir, DATABASE_NAME)
  const rows = readLedger(dbPath)
  if (rows === null) return { status: 'missing', backupPath: '' }
  if (rows.length === 0) return { status: 'noop', backupPath: '' }

  if (lineage === 'dev') {
    // 后端会自己把上游账本顺延成 dev 账本，并在启动时校验完整迁移计划。
    // 这里只拒绝无法识别或校验和被篡改的账本，避免桥接层误改用户数据。
    if (startsWithLedger(rows, DEV_FULL_LEDGER) || isDevLedger(rows) || isMainLedger(rows)) {
      return { status: 'noop', backupPath: '' }
    }
    throw new Error(
      'dev 包无法识别当前数据库迁移账本；为避免损坏数据，拒绝启动。当前账本：' + ledgerSummary(rows)
    )
  }

  if (isMainLedger(rows)) return { status: 'noop', backupPath: '' }
  const fullDev = isDevFullLedger(rows)
  if (!isDevLedger(rows) && !fullDev) {
    throw new Error(
      '数据库迁移账本既不是纯上游 main，也不是可识别的 dev v60-v73/v60-v81；' +
      '为避免损坏数据，拒绝启动。当前账本：' + ledgerSummary(rows)
    )
  }

  const backupPath = backupDatabase(dbPath, dataDir, rows)
  log(`检测到 dev 迁移账本，已备份到 ${backupPath}`)
  sqlite(dbPath, fullDev ? migrationSqlFull() : migrationSql())
  const migrated = readLedger(dbPath)
  if (!(fullDev ? isMainV173Ledger(migrated) : isMainLedger(migrated))) {
    throw new Error('迁移账本修正后校验失败，请使用备份恢复并检查数据库')
  }
  log(fullDev
    ? '迁移账本已对齐纯上游 main v60-v79；业务表未改动'
    : '迁移账本已对齐纯上游 main v60-v71；业务表未改动')
  return { status: 'migrated', backupPath }
}

module.exports = {
  DATABASE_NAME,
  DEV_LEDGER,
  DEV_FULL_LEDGER,
  LINEAGE_FILE_NAME,
  MAIN_LEDGER,
  MAIN_V173_LEDGER,
  readLedger,
  reconcileMainMigrationLedger,
  resolveSourceLineage,
}
