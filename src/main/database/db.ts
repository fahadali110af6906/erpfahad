import Database from 'better-sqlite3'
import { mkdirSync } from 'fs'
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

function runMigrations(db: Database.Database): void {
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

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  )

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue
    const applyTx = db.transaction(() => {
      db.exec(migration.sql)
      insertMigration.run(migration.version, migration.name, new Date().toISOString())
    })
    applyTx()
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

  runMigrations(db)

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
