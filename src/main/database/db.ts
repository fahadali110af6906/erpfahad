import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs'
import { join } from 'path'

let dbInstance: Database.Database | null = null
let activeDbPath: string | null = null

export interface Migration {
  version: number
  name: string
  sql: string
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'create_product_catalog_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS product_designs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        article_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_product_designs_status
        ON product_designs(status);

      CREATE INDEX IF NOT EXISTS idx_product_designs_name
        ON product_designs(name COLLATE NOCASE);

      CREATE TABLE IF NOT EXISTS product_colors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        design_id INTEGER NOT NULL,
        color_name TEXT NOT NULL COLLATE NOCASE,
        hex_code TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE CASCADE,
        UNIQUE (design_id, color_name)
      );

      CREATE INDEX IF NOT EXISTS idx_product_colors_design
        ON product_colors(design_id);

      CREATE INDEX IF NOT EXISTS idx_product_colors_name
        ON product_colors(color_name COLLATE NOCASE);

      CREATE TABLE IF NOT EXISTS packing_configurations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        design_id INTEGER NOT NULL,
        packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
        total_pairs INTEGER NOT NULL CHECK (
          (packing_type = '6-pair' AND total_pairs = 6) OR
          (packing_type = '12-pair' AND total_pairs = 12)
        ),
        is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE CASCADE,
        UNIQUE (design_id, packing_type)
      );

      CREATE INDEX IF NOT EXISTS idx_packing_configurations_design
        ON packing_configurations(design_id);

      CREATE TABLE IF NOT EXISTS packing_size_configurations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        packing_config_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        pairs_count INTEGER NOT NULL CHECK (pairs_count IN (1, 2)),
        FOREIGN KEY (packing_config_id) REFERENCES packing_configurations(id) ON DELETE CASCADE,
        UNIQUE (packing_config_id, size)
      );

      CREATE TABLE IF NOT EXISTS product_pricing (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        design_id INTEGER NOT NULL UNIQUE,
        currency TEXT NOT NULL DEFAULT 'PKR',
        per_pair_price REAL NOT NULL CHECK (per_pair_price > 0),
        updated_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS product_image_metadata (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        design_id INTEGER NOT NULL,
        color_id INTEGER NULL,
        original_name TEXT NOT NULL,
        stored_filename TEXT NOT NULL UNIQUE,
        mime_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL CHECK (byte_size > 0),
        is_primary INTEGER NOT NULL DEFAULT 1 CHECK (is_primary IN (0, 1)),
        created_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE CASCADE,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_product_images_design
        ON product_image_metadata(design_id);
    `
  },
  {
    version: 2,
    name: 'create_stock_inventory_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS stock_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        location_type TEXT NOT NULL CHECK (location_type IN ('shop', 'warehouse')),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stock_balances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        quantity_pairs INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pairs >= 0),
        updated_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        UNIQUE (design_id, color_id, location_id, size)
      );

      CREATE INDEX IF NOT EXISTS idx_stock_balances_lookup
        ON stock_balances(design_id, color_id, location_id);

      CREATE TABLE IF NOT EXISTS stock_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        movement_type TEXT NOT NULL CHECK (
          movement_type IN (
            'opening_stock',
            'adjustment_increase',
            'adjustment_decrease',
            'transfer_shop_to_warehouse',
            'transfer_warehouse_to_shop'
          )
        ),
        transaction_date TEXT NOT NULL,
        source_location_id INTEGER NULL,
        destination_location_id INTEGER NULL,
        reason TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (source_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (destination_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_stock_transactions_date_type
        ON stock_transactions(transaction_date, movement_type);

      CREATE TABLE IF NOT EXISTS stock_transaction_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id INTEGER NOT NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        delta_pairs INTEGER NOT NULL CHECK (delta_pairs != 0),
        packing_type_ref TEXT NULL CHECK (packing_type_ref IN ('6-pair', '12-pair') OR packing_type_ref IS NULL),
        packet_count_ref INTEGER NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_stock_tx_lines_tx
        ON stock_transaction_lines(transaction_id);

      CREATE INDEX IF NOT EXISTS idx_stock_tx_lines_key
        ON stock_transaction_lines(design_id, color_id, location_id, size);

      CREATE TABLE IF NOT EXISTS stock_transfers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id INTEGER NOT NULL UNIQUE,
        reference_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        source_location_id INTEGER NOT NULL,
        destination_location_id INTEGER NOT NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        total_pairs_moved INTEGER NOT NULL CHECK (total_pairs_moved > 0),
        created_at TEXT NOT NULL,
        FOREIGN KEY (transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
        FOREIGN KEY (source_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (destination_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT
      );
    `
  },
  {
    version: 3,
    name: 'create_factory_purchase_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS stock_transactions_v3 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        movement_type TEXT NOT NULL CHECK (
          movement_type IN (
            'opening_stock',
            'adjustment_increase',
            'adjustment_decrease',
            'transfer_shop_to_warehouse',
            'transfer_warehouse_to_shop',
            'factory_purchase_inward'
          )
        ),
        transaction_date TEXT NOT NULL,
        source_location_id INTEGER NULL,
        destination_location_id INTEGER NULL,
        reason TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (source_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (destination_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT
      );

      INSERT INTO stock_transactions_v3 (
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      )
      SELECT
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      FROM stock_transactions;

      DROP TABLE stock_transactions;
      ALTER TABLE stock_transactions_v3 RENAME TO stock_transactions;

      CREATE INDEX IF NOT EXISTS idx_stock_transactions_date_type
        ON stock_transactions(transaction_date, movement_type);

      CREATE TABLE IF NOT EXISTS factories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        contact_person TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL,
        address TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_factories_status_name
        ON factories(status, name COLLATE NOCASE);

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        factory_id INTEGER NOT NULL,
        purchase_date TEXT NOT NULL,
        expected_delivery_date TEXT NOT NULL DEFAULT '',
        reference TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (
          status IN ('draft', 'confirmed', 'partially_received', 'fully_received')
        ),
        total_ordered_pairs INTEGER NOT NULL DEFAULT 0 CHECK (total_ordered_pairs >= 0),
        total_received_pairs INTEGER NOT NULL DEFAULT 0 CHECK (total_received_pairs >= 0),
        total_amount REAL NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
        created_by TEXT NOT NULL,
        confirmed_by TEXT NULL,
        confirmed_at TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_purchases_factory_date
        ON purchases(factory_id, purchase_date);

      CREATE INDEX IF NOT EXISTS idx_purchases_status
        ON purchases(status);

      CREATE TABLE IF NOT EXISTS purchase_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
        packet_count INTEGER NOT NULL CHECK (packet_count > 0),
        per_pair_rate REAL NOT NULL CHECK (per_pair_rate > 0),
        ordered_pairs INTEGER NOT NULL CHECK (ordered_pairs > 0),
        received_pairs INTEGER NOT NULL DEFAULT 0 CHECK (received_pairs >= 0),
        line_amount REAL NOT NULL CHECK (line_amount > 0),
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_purchase_lines_purchase
        ON purchase_lines(purchase_id);

      CREATE TABLE IF NOT EXISTS purchase_line_size_quantities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_line_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        ordered_pairs INTEGER NOT NULL CHECK (ordered_pairs >= 0),
        received_pairs INTEGER NOT NULL DEFAULT 0 CHECK (received_pairs >= 0),
        FOREIGN KEY (purchase_line_id) REFERENCES purchase_lines(id) ON DELETE CASCADE,
        UNIQUE (purchase_line_id, size)
      );

      CREATE TABLE IF NOT EXISTS inward_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        purchase_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        receiving_date TEXT NOT NULL,
        location_id INTEGER NOT NULL,
        stock_transaction_id INTEGER NOT NULL UNIQUE,
        total_received_pairs INTEGER NOT NULL CHECK (total_received_pairs > 0),
        notes TEXT NOT NULL DEFAULT '',
        received_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status = 'confirmed'),
        created_at TEXT NOT NULL,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (stock_transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_inward_batches_purchase
        ON inward_batches(purchase_id);

      CREATE TABLE IF NOT EXISTS inward_batch_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id INTEGER NOT NULL,
        purchase_line_id INTEGER NOT NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        received_pairs INTEGER NOT NULL CHECK (received_pairs > 0),
        FOREIGN KEY (batch_id) REFERENCES inward_batches(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_line_id) REFERENCES purchase_lines(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS inward_batch_size_quantities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_line_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        received_pairs INTEGER NOT NULL CHECK (received_pairs >= 0),
        FOREIGN KEY (batch_line_id) REFERENCES inward_batch_lines(id) ON DELETE RESTRICT,
        UNIQUE (batch_line_id, size)
      );
    `
  },
  {
    version: 4,
    name: 'create_damaged_stock_exceptions_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS stock_transactions_v4 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        movement_type TEXT NOT NULL CHECK (
          movement_type IN (
            'opening_stock',
            'adjustment_increase',
            'adjustment_decrease',
            'transfer_shop_to_warehouse',
            'transfer_warehouse_to_shop',
            'factory_purchase_inward',
            'damaged_stock_loss',
            'damaged_stock_reversal'
          )
        ),
        transaction_date TEXT NOT NULL,
        source_location_id INTEGER NULL,
        destination_location_id INTEGER NULL,
        reason TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (source_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (destination_location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT
      );

      INSERT INTO stock_transactions_v4 (
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      )
      SELECT
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      FROM stock_transactions;

      DROP TABLE stock_transactions;
      ALTER TABLE stock_transactions_v4 RENAME TO stock_transactions;

      CREATE INDEX IF NOT EXISTS idx_stock_transactions_date_type
        ON stock_transactions(transaction_date, movement_type);

      CREATE TABLE IF NOT EXISTS damaged_stock_exceptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        exception_date TEXT NOT NULL,
        stage TEXT NOT NULL CHECK (stage IN ('in_stock', 'at_factory')),
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        quantity_pairs INTEGER NOT NULL CHECK (quantity_pairs > 0),
        location_id INTEGER NULL,
        factory_id INTEGER NULL,
        purchase_id INTEGER NULL,
        inward_batch_id INTEGER NULL,
        recoverable_amount_ref REAL NULL CHECK (recoverable_amount_ref IS NULL OR recoverable_amount_ref >= 0),
        stock_transaction_id INTEGER NULL UNIQUE,
        reason TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        reversal_reason TEXT NULL,
        reversed_by TEXT NULL,
        reversed_at TEXT NULL,
        authorized_by TEXT NOT NULL,
        authorized_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (inward_batch_id) REFERENCES inward_batches(id) ON DELETE RESTRICT,
        FOREIGN KEY (stock_transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_damaged_exceptions_stage_status
        ON damaged_stock_exceptions(stage, status);
    `
  }
]

function seedDefaultLocations(db: Database.Database): void {
  const now = new Date().toISOString()
  const insert = db.prepare(
    `INSERT OR IGNORE INTO stock_locations (code, name, location_type, is_active, created_at)
     VALUES (?, ?, ?, 1, ?)`
  )
  insert.run('SHOP', 'Main Shop', 'shop', now)
  insert.run('WAREHOUSE', 'Main Warehouse', 'warehouse', now)
}

export function createDatabaseBackup(
  db: Database.Database,
  dbPath: string,
  tag: string
): string | null {
  if (!existsSync(dbPath) || statSync(dbPath).size === 0) return null
  db.pragma('wal_checkpoint(FULL)')
  const safeTag = tag.replace(/[^a-zA-Z0-9_-]/g, '')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${dbPath}.pre-${safeTag}-${stamp}.bak`
  copyFileSync(dbPath, backupPath)
  return backupPath
}

export function verifyBackupDatabase(backupPath: string): {
  ok: boolean
  tableCount: number
  integrity: string
} {
  const testDb = new Database(backupPath, { readonly: true })
  try {
    const integrityRow = testDb.pragma('integrity_check') as Array<{ integrity_check: string }>
    const tables = testDb
      .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table'")
      .get() as { c: number }
    const integrity = integrityRow[0]?.integrity_check ?? 'unknown'
    return { ok: integrity === 'ok', tableCount: tables.c, integrity }
  } finally {
    testDb.close()
  }
}

export interface RestoreHooks {
  /** Optional fault-injection hook executed after copying backup to staging file. */
  afterStageCopy?: (stagingPath: string) => void
  /** Optional fault-injection hook executed right before replacing target database. */
  beforeReplace?: (targetDbPath: string, stagingPath: string) => void
  /** Optional fault-injection hook executed after replacing target, before reopening. */
  afterReplaceBeforeReopen?: (targetDbPath: string) => void
}

function removeSidecars(dbPath: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`
    if (existsSync(sidecar)) {
      unlinkSync(sidecar)
    }
  }
}

/**
 * Safely restores af-shoes-erp.db from a verified SQLite backup inside targetDataDir.
 * 1. Validates backup before touching target.
 * 2. Copies backup to a staging file in targetDataDir and validates integrity + foreign keys.
 * 3. Creates a verified safety backup of existing target DB (preserved for recovery).
 * 4. Safely swaps staging into target (Windows-compatible rename sequence) and removes stale WAL/SHM.
 * 5. Reopens via initDatabase() and verifies integrity_check & foreign_key_check.
 * 6. On any failure during replacement/reopen, attempts rollback to the safety copy before rethrowing.
 */
export function restoreDatabaseFromBackup(
  backupPath: string,
  targetDataDir: string,
  hooks?: RestoreHooks
): {
  restoredDbPath: string
  safetyBackupPath: string | null
  integrity: string
  fkIssues: unknown[]
} {
  if (!existsSync(backupPath)) {
    throw new Error(`Backup file not found: ${backupPath}`)
  }
  const check = verifyBackupDatabase(backupPath)
  if (!check.ok) {
    throw new Error(`Backup integrity check failed: ${check.integrity}`)
  }

  mkdirSync(targetDataDir, { recursive: true })
  const targetDbPath = join(targetDataDir, 'af-shoes-erp.db')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const stagingPath = join(targetDataDir, `af-shoes-erp.db.restore-staging-${stamp}.tmp`)

  // Step 1: Copy backup to staging file & validate BEFORE closing/touching target
  try {
    copyFileSync(backupPath, stagingPath)
    hooks?.afterStageCopy?.(stagingPath)

    const stageDb = new Database(stagingPath, { readonly: true })
    try {
      const stageIntegrity = (
        stageDb.pragma('integrity_check') as Array<{ integrity_check: string }>
      )[0]?.integrity_check
      if (stageIntegrity !== 'ok') {
        throw new Error(`Staged database failed integrity_check: ${stageIntegrity}`)
      }
      const stageFk = stageDb.pragma('foreign_key_check') as unknown[]
      if (stageFk.length > 0) {
        throw new Error(`Staged database failed foreign_key_check: ${JSON.stringify(stageFk)}`)
      }
    } finally {
      stageDb.close()
    }
  } catch (err) {
    if (existsSync(stagingPath)) {
      try {
        unlinkSync(stagingPath)
      } catch {
        // Ignore cleanup failure
      }
    }
    throw err
  }

  // Step 2: Close active connection & create verified safety backup of existing target DB
  let safetyBackupPath: string | null = null
  if (dbInstance && activeDbPath === targetDbPath) {
    try {
      safetyBackupPath = createDatabaseBackup(dbInstance, targetDbPath, 'pre-restore')
    } catch {
      // Fallback to raw copy if target is already corrupted and cannot be checkpointed
      safetyBackupPath = `${targetDbPath}.pre-restore-${stamp}.bak`
      copyFileSync(targetDbPath, safetyBackupPath)
    }
    closeDatabase()
  } else {
    closeDatabase()
    if (existsSync(targetDbPath) && statSync(targetDbPath).size > 0) {
      safetyBackupPath = `${targetDbPath}.pre-restore-${stamp}.bak`
      copyFileSync(targetDbPath, safetyBackupPath)
    }
  }

  // Step 3: Windows-safe replacement via rename-aside + rename staging into place
  const displacedPath = `${targetDbPath}.old-${stamp}.bak`
  let targetMovedAside = false
  let stagingMovedIn = false

  try {
    hooks?.beforeReplace?.(targetDbPath, stagingPath)
    removeSidecars(targetDbPath)

    if (existsSync(targetDbPath)) {
      renameSync(targetDbPath, displacedPath)
      targetMovedAside = true
    }

    renameSync(stagingPath, targetDbPath)
    stagingMovedIn = true

    hooks?.afterReplaceBeforeReopen?.(targetDbPath)

    // Step 4: Reopen through real initDatabase() and validate integrity & foreign keys
    const restored = initDatabase(targetDataDir)
    const integrity =
      (restored.pragma('integrity_check') as Array<{ integrity_check: string }>)[0]
        ?.integrity_check ?? 'unknown'
    const fkIssues = restored.pragma('foreign_key_check') as unknown[]

    if (integrity !== 'ok') {
      throw new Error(`Restored database failed integrity_check: ${integrity}`)
    }
    if (fkIssues.length > 0) {
      throw new Error(`Restored database failed foreign_key_check: ${JSON.stringify(fkIssues)}`)
    }

    // Cleanup displaced temp copy only after successful reopen & validation (keep safetyBackupPath!)
    if (targetMovedAside && existsSync(displacedPath)) {
      try {
        unlinkSync(displacedPath)
      } catch {
        // Non-fatal
      }
    }

    return { restoredDbPath: targetDbPath, safetyBackupPath, integrity, fkIssues }
  } catch (err) {
    // Rollback attempt: restore displaced previous target safely
    closeDatabase()
    removeSidecars(targetDbPath)

    if (stagingMovedIn && existsSync(targetDbPath)) {
      try {
        unlinkSync(targetDbPath)
      } catch {
        // Non-fatal
      }
    }
    if (targetMovedAside && existsSync(displacedPath)) {
      renameSync(displacedPath, targetDbPath)
    } else if (!existsSync(targetDbPath) && safetyBackupPath && existsSync(safetyBackupPath)) {
      copyFileSync(safetyBackupPath, targetDbPath)
    }
    if (existsSync(stagingPath)) {
      try {
        unlinkSync(stagingPath)
      } catch {
        // Non-fatal
      }
    }
    throw err
  }
}

export function runMigrations(
  db: Database.Database,
  dbPath: string,
  migrationsList: Migration[] = MIGRATIONS
): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `)

  const appliedStmt = db.prepare('SELECT version FROM schema_migrations')
  const applied = new Set<number>(
    (appliedStmt.all() as Array<{ version: number }>).map((row) => row.version)
  )

  const pending = migrationsList.filter((m) => !applied.has(m.version))
  if (pending.length > 0 && applied.size > 0) {
    // Automatic pre-migration backup on existing populated databases
    createDatabaseBackup(db, dbPath, `v${pending[0].version}`)
  }

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  )

  for (const migration of pending) {
    const rebuildsStockTx = migration.version === 3 || migration.version === 4
    if (rebuildsStockTx) {
      db.pragma('foreign_keys = OFF')
    }
    try {
      const applyTx = db.transaction(() => {
        db.exec(migration.sql)
        insertMigration.run(migration.version, migration.name, new Date().toISOString())
      })
      applyTx()
    } finally {
      if (rebuildsStockTx) {
        db.pragma('foreign_keys = ON')
        const fkIssues = db.pragma('foreign_key_check') as unknown[]
        if (fkIssues.length > 0) {
          throw new Error(
            `Foreign key integrity check failed after migration v${migration.version}: ${JSON.stringify(fkIssues)}`
          )
        }
      }
    }
  }

  seedDefaultLocations(db)
}

export function initDatabase(dataDir: string): Database.Database {
  mkdirSync(dataDir, { recursive: true })
  const dbPath = join(dataDir, 'af-shoes-erp.db')

  if (dbInstance && activeDbPath === dbPath) {
    return dbInstance
  }

  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
    activeDbPath = null
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')

  runMigrations(db, dbPath)

  dbInstance = db
  activeDbPath = dbPath
  return db
}

export function getDatabase(): Database.Database {
  if (!dbInstance) {
    throw new Error('Catalog database has not been initialized.')
  }
  return dbInstance
}

export function getDatabasePath(): string {
  return activeDbPath ?? ''
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
    activeDbPath = null
  }
}
