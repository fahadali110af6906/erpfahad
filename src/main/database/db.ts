import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs'
import { join } from 'path'
import { invalidateSession } from '../services/authSession'
import { computeVerifiedInwardAmountPaisa } from './inwardAmount'

let dbInstance: Database.Database | null = null
let activeDbPath: string | null = null

export interface Migration {
  version: number
  name: string
  beforeSql?: (db: Database.Database) => void
  sql: string
  afterSql?: (db: Database.Database) => void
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
  },
  {
    version: 5,
    name: 'create_unified_factory_ledger_schema',
    beforeSql: (db: Database.Database) => {
      // Pre-check duplicate (batch_id, purchase_line_id) before creating uq_inward_batch_purchase_line
      const dups = db
        .prepare(
          `SELECT batch_id, purchase_line_id, COUNT(*) AS cnt
           FROM inward_batch_lines
           GROUP BY batch_id, purchase_line_id
           HAVING COUNT(*) > 1`
        )
        .all() as Array<{ batch_id: number; purchase_line_id: number; cnt: number }>
      if (dups.length > 0) {
        const detail = dups
          .map((d) => `(batch_id=${d.batch_id}, purchase_line_id=${d.purchase_line_id}, count=${d.cnt})`)
          .join(', ')
        throw new Error(
          `Migration v5 aborted: duplicate inward_batch_lines detected for ${detail}. Resolve duplicates without data loss before upgrading.`
        )
      }
    },
    sql: `
      -- 0. Rebuild stock_transactions to add 'factory_purchase_inward_reversal' (preserving all rows & IDs)
      CREATE TABLE IF NOT EXISTS stock_transactions_v5 (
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
            'factory_purchase_inward_reversal',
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

      INSERT INTO stock_transactions_v5 (
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      )
      SELECT
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      FROM stock_transactions;

      DROP TABLE stock_transactions;
      ALTER TABLE stock_transactions_v5 RENAME TO stock_transactions;

      CREATE INDEX IF NOT EXISTS idx_stock_transactions_date_type
        ON stock_transactions(transaction_date, movement_type);

      -- Unique inward line per (batch_id, purchase_line_id); allows distinct 6-pair & 12-pair lines for same design/color
      DROP INDEX IF EXISTS uq_inward_batch_purchase_line;
      CREATE UNIQUE INDEX uq_inward_batch_purchase_line
        ON inward_batch_lines(batch_id, purchase_line_id);

      -- 1. factory_ledger_entries
      CREATE TABLE IF NOT EXISTS factory_ledger_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        entry_type TEXT NOT NULL CHECK (entry_type IN (
          'opening_payable', 'opening_advance', 'inward_payable',
          'payment_payable', 'advance_payment', 'advance_adjustment',
          'deduction', 'reversal',
          'future_raw_material_issue', 'future_labor_production',
          'future_damaged_loss', 'future_customer_claim',
          'future_repair_cost', 'future_clearance_recovery'
        )),
        bucket TEXT NOT NULL CHECK (bucket IN ('payable', 'advance')),
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        description TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK (source_type IN (
          'opening_balance', 'inward_batch', 'factory_payment',
          'advance_adjustment', 'factory_deduction', 'ledger_reversal'
        )),
        source_id INTEGER NOT NULL,
        source_ref TEXT NOT NULL,
        purchase_id INTEGER NULL,
        reversal_of_entry_id INTEGER NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK (
          (entry_type = 'reversal' AND source_type = 'ledger_reversal' AND reversal_of_entry_id IS NOT NULL AND source_id = reversal_of_entry_id) OR
          (entry_type != 'reversal' AND source_type != 'ledger_reversal' AND reversal_of_entry_id IS NULL)
        )
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_fle_source_leg
        ON factory_ledger_entries(source_type, source_id, bucket, direction) WHERE entry_type != 'reversal';
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fle_single_reversal
        ON factory_ledger_entries(reversal_of_entry_id) WHERE reversal_of_entry_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_fle_factory_date ON factory_ledger_entries(factory_id, entry_date, id);
      CREATE INDEX IF NOT EXISTS idx_fle_source ON factory_ledger_entries(source_type, source_id);
      CREATE INDEX IF NOT EXISTS idx_fle_purchase ON factory_ledger_entries(purchase_id) WHERE purchase_id IS NOT NULL;

      -- 2. factory_opening_balances
      CREATE TABLE IF NOT EXISTS factory_opening_balances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        factory_id INTEGER NOT NULL,
        effective_date TEXT NOT NULL,
        opening_payable_paisa INTEGER NOT NULL DEFAULT 0 CHECK (opening_payable_paisa >= 0),
        opening_advance_paisa INTEGER NOT NULL DEFAULT 0 CHECK (opening_advance_paisa >= 0),
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reversed')),
        supersedes_opening_id INTEGER NULL UNIQUE,
        payable_ledger_entry_id INTEGER NULL UNIQUE,
        advance_ledger_entry_id INTEGER NULL UNIQUE,
        authorized_by_name TEXT NOT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        reversal_reason TEXT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (supersedes_opening_id) REFERENCES factory_opening_balances(id) ON DELETE RESTRICT,
        FOREIGN KEY (payable_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (advance_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK (opening_payable_paisa > 0 OR opening_advance_paisa > 0),
        CHECK ((opening_payable_paisa > 0 AND payable_ledger_entry_id IS NOT NULL) OR (opening_payable_paisa = 0 AND payable_ledger_entry_id IS NULL)),
        CHECK ((opening_advance_paisa > 0 AND advance_ledger_entry_id IS NOT NULL) OR (opening_advance_paisa = 0 AND advance_ledger_entry_id IS NULL)),
        CHECK (
          (status = 'active' AND reversal_reason IS NULL AND reversed_at IS NULL AND reversed_by_name IS NULL) OR
          (status = 'reversed' AND reversal_reason IS NOT NULL AND length(trim(reversal_reason)) > 0 AND reversed_at IS NOT NULL AND reversed_by_name IS NOT NULL)
        )
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_fob_one_active_per_factory
        ON factory_opening_balances(factory_id) WHERE status = 'active';

      -- 3. factory_inward_ledger_links
      CREATE TABLE IF NOT EXISTS factory_inward_ledger_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inward_batch_id INTEGER NOT NULL UNIQUE,
        purchase_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        ledger_entry_id INTEGER NOT NULL UNIQUE,
        computed_amount_paisa INTEGER NOT NULL CHECK (computed_amount_paisa > 0),
        origin TEXT NOT NULL CHECK (origin IN ('live_inward', 'migration_v5_backfill')),
        created_at TEXT NOT NULL,
        FOREIGN KEY (inward_batch_id) REFERENCES inward_batches(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_fill_purchase ON factory_inward_ledger_links(purchase_id);
      CREATE INDEX IF NOT EXISTS idx_fill_factory ON factory_inward_ledger_links(factory_id);

      -- 4. factory_inward_batch_reversals
      CREATE TABLE IF NOT EXISTS factory_inward_batch_reversals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reversal_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        inward_batch_id INTEGER NOT NULL UNIQUE,
        inward_link_id INTEGER NOT NULL UNIQUE,
        purchase_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        reversal_stock_tx_id INTEGER NOT NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NOT NULL UNIQUE,
        reversed_pairs INTEGER NOT NULL CHECK (reversed_pairs > 0),
        reversed_amount_paisa INTEGER NOT NULL CHECK (reversed_amount_paisa > 0),
        reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
        authorized_by_id TEXT NOT NULL,
        authorized_by_name TEXT NOT NULL,
        authorized_by_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (inward_batch_id) REFERENCES inward_batches(id) ON DELETE RESTRICT,
        FOREIGN KEY (inward_link_id) REFERENCES factory_inward_ledger_links(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_stock_tx_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT
      );

      -- 5. factory_payments
      CREATE TABLE IF NOT EXISTS factory_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        payment_kind TEXT NOT NULL CHECK (payment_kind IN ('payable_settlement', 'advance')),
        method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'jazzcash', 'easypaisa', 'cheque')),
        payment_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        reference_no TEXT NOT NULL DEFAULT '',
        account_label TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        split_group_id TEXT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'pending_clearance', 'posted', 'bounced', 'cancelled', 'reversed')),
        ledger_entry_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        entered_by_id TEXT NOT NULL,
        entered_by_name TEXT NOT NULL,
        entered_by_role TEXT NOT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        reversal_reason TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK ((status IN ('draft', 'pending_clearance', 'bounced', 'cancelled') AND ledger_entry_id IS NULL) OR (status IN ('posted', 'reversed') AND ledger_entry_id IS NOT NULL)),
        CHECK ((status = 'reversed' AND reversal_ledger_entry_id IS NOT NULL AND reversal_reason IS NOT NULL AND length(trim(reversal_reason)) > 0) OR (status != 'reversed' AND reversal_ledger_entry_id IS NULL)),
        CHECK ((method = 'cheque') OR (status NOT IN ('pending_clearance', 'bounced')))
      );

      CREATE INDEX IF NOT EXISTS idx_fp_factory_status ON factory_payments(factory_id, status, payment_date);
      CREATE INDEX IF NOT EXISTS idx_fp_split_group ON factory_payments(split_group_id) WHERE split_group_id IS NOT NULL;

      -- 6. factory_payment_allocations
      CREATE TABLE IF NOT EXISTS factory_payment_allocations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        allocation_kind TEXT NOT NULL CHECK (allocation_kind IN ('purchase', 'general_payable')),
        purchase_id INTEGER NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        status TEXT NOT NULL CHECK (status IN ('draft', 'posted', 'reversed')),
        ledger_entry_id INTEGER NULL,
        reversal_of_allocation_id INTEGER NULL,
        reversal_ledger_entry_id INTEGER NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (payment_id) REFERENCES factory_payments(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_allocation_id) REFERENCES factory_payment_allocations(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK ((allocation_kind = 'purchase' AND purchase_id IS NOT NULL) OR (allocation_kind = 'general_payable' AND purchase_id IS NULL)),
        CHECK (
          (status = 'draft'    AND ledger_entry_id IS NULL     AND reversal_of_allocation_id IS NULL     AND reversal_ledger_entry_id IS NULL) OR
          (status = 'posted'   AND ledger_entry_id IS NOT NULL AND reversal_of_allocation_id IS NULL     AND reversal_ledger_entry_id IS NULL) OR
          (status = 'reversed' AND ledger_entry_id IS NULL     AND reversal_of_allocation_id IS NOT NULL AND reversal_ledger_entry_id IS NOT NULL)
        )
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_fpa_payment_purchase
        ON factory_payment_allocations(payment_id, purchase_id) WHERE allocation_kind = 'purchase' AND reversal_of_allocation_id IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fpa_payment_general
        ON factory_payment_allocations(payment_id) WHERE allocation_kind = 'general_payable' AND reversal_of_allocation_id IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fpa_single_reversal
        ON factory_payment_allocations(reversal_of_allocation_id) WHERE reversal_of_allocation_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_fpa_purchase_status ON factory_payment_allocations(purchase_id, status) WHERE purchase_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_fpa_factory_kind ON factory_payment_allocations(factory_id, allocation_kind, status);

      -- 7. factory_cheques
      CREATE TABLE IF NOT EXISTS factory_cheques (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_id INTEGER NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        payment_kind TEXT NOT NULL CHECK (payment_kind IN ('payable_settlement', 'advance')),
        cheque_no TEXT NOT NULL,
        bank_name TEXT NOT NULL,
        branch_name TEXT NOT NULL DEFAULT '',
        issue_date TEXT NOT NULL,
        due_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        status TEXT NOT NULL CHECK (status IN ('issued_pending', 'cleared', 'bounced', 'cancelled')),
        cleared_date TEXT NULL,
        status_reason TEXT NOT NULL DEFAULT '',
        updated_by_name TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (payment_id) REFERENCES factory_payments(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        UNIQUE (bank_name, cheque_no),
        CHECK ((status = 'cleared' AND cleared_date IS NOT NULL) OR (status != 'cleared' AND cleared_date IS NULL))
      );

      -- 8. factory_cheque_events
      CREATE TABLE IF NOT EXISTS factory_cheque_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cheque_id INTEGER NOT NULL,
        from_status TEXT NULL,
        to_status TEXT NOT NULL CHECK (to_status IN ('issued_pending', 'cleared', 'bounced', 'cancelled', 'reversed')),
        event_date TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (cheque_id) REFERENCES factory_cheques(id) ON DELETE RESTRICT,
        CHECK (
          (from_status IS NULL AND to_status = 'issued_pending') OR
          (from_status = 'issued_pending' AND to_status IN ('cleared', 'bounced', 'cancelled')) OR
          (from_status = 'cleared' AND to_status = 'reversed')
        )
      );

      -- 9. factory_advance_adjustments
      CREATE TABLE IF NOT EXISTS factory_advance_adjustments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        adjustment_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        adjustment_date TEXT NOT NULL,
        allocation_kind TEXT NOT NULL CHECK (allocation_kind IN ('purchase', 'general_payable')),
        target_purchase_id INTEGER NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('posted', 'reversed')),
        payable_ledger_entry_id INTEGER NOT NULL UNIQUE,
        advance_ledger_entry_id INTEGER NOT NULL UNIQUE,
        reversal_payable_entry_id INTEGER NULL UNIQUE,
        reversal_advance_entry_id INTEGER NULL UNIQUE,
        created_by_name TEXT NOT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        reversal_reason TEXT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (target_purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (payable_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (advance_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_payable_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_advance_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK ((allocation_kind = 'purchase' AND target_purchase_id IS NOT NULL) OR (allocation_kind = 'general_payable' AND target_purchase_id IS NULL)),
        CHECK ((status = 'posted' AND reversal_payable_entry_id IS NULL AND reversal_advance_entry_id IS NULL) OR (status = 'reversed' AND reversal_payable_entry_id IS NOT NULL AND reversal_advance_entry_id IS NOT NULL AND reversal_reason IS NOT NULL AND length(trim(reversal_reason)) > 0))
      );

      CREATE INDEX IF NOT EXISTS idx_faa_purchase ON factory_advance_adjustments(target_purchase_id) WHERE target_purchase_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_faa_factory_kind ON factory_advance_adjustments(factory_id, allocation_kind, status);

      -- 10. factory_advance_allocations
      CREATE TABLE IF NOT EXISTS factory_advance_allocations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        adjustment_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        source_kind TEXT NOT NULL CHECK (source_kind IN ('advance_payment', 'opening_advance')),
        source_payment_id INTEGER NULL,
        source_opening_balance_id INTEGER NULL,
        source_ledger_entry_id INTEGER NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        entry_kind TEXT NOT NULL CHECK (entry_kind IN ('consume', 'reversal')),
        reversal_of_alloc_id INTEGER NULL,
        reversal_ledger_entry_id INTEGER NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (adjustment_id) REFERENCES factory_advance_adjustments(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (source_payment_id) REFERENCES factory_payments(id) ON DELETE RESTRICT,
        FOREIGN KEY (source_opening_balance_id) REFERENCES factory_opening_balances(id) ON DELETE RESTRICT,
        FOREIGN KEY (source_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_alloc_id) REFERENCES factory_advance_allocations(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK ((source_kind = 'advance_payment' AND source_payment_id IS NOT NULL AND source_opening_balance_id IS NULL) OR (source_kind = 'opening_advance' AND source_opening_balance_id IS NOT NULL AND source_payment_id IS NULL)),
        CHECK ((entry_kind = 'consume' AND reversal_of_alloc_id IS NULL AND reversal_ledger_entry_id IS NULL) OR (entry_kind = 'reversal' AND reversal_of_alloc_id IS NOT NULL AND reversal_ledger_entry_id IS NOT NULL))
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_fal_adj_source
        ON factory_advance_allocations(adjustment_id, source_ledger_entry_id) WHERE entry_kind = 'consume';
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fal_single_reversal
        ON factory_advance_allocations(reversal_of_alloc_id) WHERE reversal_of_alloc_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_fal_source_entry ON factory_advance_allocations(source_ledger_entry_id, entry_kind);
      CREATE INDEX IF NOT EXISTS idx_fal_factory ON factory_advance_allocations(factory_id);

      -- 11. factory_deductions
      CREATE TABLE IF NOT EXISTS factory_deductions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        deduction_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        deduction_date TEXT NOT NULL,
        allocation_kind TEXT NOT NULL CHECK (allocation_kind IN ('purchase', 'general_payable')),
        target_purchase_id INTEGER NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        reason TEXT NOT NULL,
        supporting_ref_type TEXT NOT NULL DEFAULT 'manual',
        supporting_ref_id INTEGER NULL,
        supporting_ref_no TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('draft', 'posted', 'reversed', 'cancelled')),
        ledger_entry_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        entered_by_name TEXT NOT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        reversal_reason TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (target_purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        CHECK ((allocation_kind = 'purchase' AND target_purchase_id IS NOT NULL) OR (allocation_kind = 'general_payable' AND target_purchase_id IS NULL)),
        CHECK (
          (status IN ('draft', 'cancelled') AND ledger_entry_id IS NULL     AND reversal_ledger_entry_id IS NULL) OR
          (status = 'posted'               AND ledger_entry_id IS NOT NULL AND reversal_ledger_entry_id IS NULL) OR
          (status = 'reversed'             AND ledger_entry_id IS NOT NULL AND reversal_ledger_entry_id IS NOT NULL AND reversal_reason IS NOT NULL AND length(trim(reversal_reason)) > 0)
        )
      );

      CREATE INDEX IF NOT EXISTS idx_fd_purchase ON factory_deductions(target_purchase_id) WHERE target_purchase_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_fd_factory_kind ON factory_deductions(factory_id, allocation_kind, status);

      -- ===================== TRIGGERS =====================

      -- factory_ledger_entries triggers
      DROP TRIGGER IF EXISTS trg_fle_cross_table_insert;
      CREATE TRIGGER trg_fle_cross_table_insert BEFORE INSERT ON factory_ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'Ledger entry purchase does not belong to ledger factory.')
        WHERE NEW.purchase_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.id = NEW.purchase_id AND p.factory_id = NEW.factory_id);
        SELECT RAISE(ABORT, 'Inward batch ledger entry mismatch.')
        WHERE NEW.source_type = 'inward_batch' AND NOT EXISTS (
          SELECT 1 FROM inward_batches b WHERE b.id = NEW.source_id AND b.factory_id = NEW.factory_id
            AND b.purchase_id = NEW.purchase_id AND b.status = 'confirmed'
            AND NEW.entry_type = 'inward_payable' AND NEW.bucket = 'payable' AND NEW.direction = 'credit'
        );
        SELECT RAISE(ABORT, 'Factory payment ledger entry mismatch or invalid payment state.')
        WHERE NEW.source_type = 'factory_payment' AND NOT EXISTS (
          SELECT 1 FROM factory_payments fp WHERE fp.id = NEW.source_id AND fp.factory_id = NEW.factory_id
            AND fp.amount_paisa = NEW.amount_paisa AND fp.status IN ('draft', 'pending_clearance') AND fp.ledger_entry_id IS NULL
            AND NEW.purchase_id IS NULL AND NEW.direction = 'debit'
            AND ((fp.payment_kind = 'payable_settlement' AND NEW.entry_type = 'payment_payable' AND NEW.bucket = 'payable') OR
                 (fp.payment_kind = 'advance'            AND NEW.entry_type = 'advance_payment' AND NEW.bucket = 'advance'))
        );
        SELECT RAISE(ABORT, 'Factory deduction ledger entry mismatch or invalid deduction state.')
        WHERE NEW.source_type = 'factory_deduction' AND NOT EXISTS (
          SELECT 1 FROM factory_deductions fd WHERE fd.id = NEW.source_id AND fd.factory_id = NEW.factory_id
            AND fd.amount_paisa = NEW.amount_paisa AND fd.status = 'draft' AND fd.ledger_entry_id IS NULL
            AND fd.target_purchase_id IS NEW.purchase_id
            AND NEW.entry_type = 'deduction' AND NEW.bucket = 'payable' AND NEW.direction = 'debit'
        );
        SELECT RAISE(ABORT, 'Reversal must match original factory, bucket, purchase, amount, and opposite direction.')
        WHERE NEW.source_type = 'ledger_reversal' AND NOT EXISTS (
          SELECT 1 FROM factory_ledger_entries orig WHERE orig.id = NEW.reversal_of_entry_id AND orig.entry_type != 'reversal'
            AND orig.factory_id = NEW.factory_id AND orig.bucket = NEW.bucket
            AND orig.amount_paisa = NEW.amount_paisa AND orig.direction != NEW.direction
            AND orig.purchase_id IS NEW.purchase_id
        );
      END;

      DROP TRIGGER IF EXISTS trg_fle_no_update;
      CREATE TRIGGER trg_fle_no_update BEFORE UPDATE ON factory_ledger_entries
      BEGIN SELECT RAISE(ABORT, 'Posted factory ledger entries are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fle_no_delete;
      CREATE TRIGGER trg_fle_no_delete BEFORE DELETE ON factory_ledger_entries
      BEGIN SELECT RAISE(ABORT, 'Posted factory ledger entries cannot be deleted.'); END;

      -- factory_opening_balances triggers
      DROP TRIGGER IF EXISTS trg_fob_cross_table_insert;
      CREATE TRIGGER trg_fob_cross_table_insert BEFORE INSERT ON factory_opening_balances
      BEGIN
        SELECT RAISE(ABORT, 'Opening balance must start as active.') WHERE NEW.status != 'active';
        SELECT RAISE(ABORT, 'Superseded opening balance must belong to same factory and be reversed.')
        WHERE NEW.supersedes_opening_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM factory_opening_balances prev WHERE prev.id = NEW.supersedes_opening_id AND prev.factory_id = NEW.factory_id AND prev.status = 'reversed');
        SELECT RAISE(ABORT, 'Opening payable ledger entry mismatch.')
        WHERE NEW.payable_ledger_entry_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.payable_ledger_entry_id AND e.factory_id = NEW.factory_id AND e.source_type = 'opening_balance' AND e.source_id = NEW.id AND e.entry_type = 'opening_payable' AND e.bucket = 'payable' AND e.direction = 'credit' AND e.amount_paisa = NEW.opening_payable_paisa AND e.purchase_id IS NULL);
        SELECT RAISE(ABORT, 'Opening advance ledger entry mismatch.')
        WHERE NEW.advance_ledger_entry_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.advance_ledger_entry_id AND e.factory_id = NEW.factory_id AND e.source_type = 'opening_balance' AND e.source_id = NEW.id AND e.entry_type = 'opening_advance' AND e.bucket = 'advance' AND e.direction = 'debit' AND e.amount_paisa = NEW.opening_advance_paisa AND e.purchase_id IS NULL);
      END;

      DROP TRIGGER IF EXISTS trg_fob_guard_update;
      CREATE TRIGGER trg_fob_guard_update BEFORE UPDATE ON factory_opening_balances
      BEGIN
        SELECT RAISE(ABORT, 'Reversed opening balances are immutable.') WHERE OLD.status = 'reversed';
        SELECT RAISE(ABORT, 'Opening balance fields are immutable.')
        WHERE NEW.status != 'reversed' OR NEW.factory_id != OLD.factory_id OR NEW.effective_date != OLD.effective_date
           OR NEW.opening_payable_paisa != OLD.opening_payable_paisa OR NEW.opening_advance_paisa != OLD.opening_advance_paisa
           OR NEW.supersedes_opening_id IS NOT OLD.supersedes_opening_id OR NEW.payable_ledger_entry_id IS NOT OLD.payable_ledger_entry_id
           OR NEW.advance_ledger_entry_id IS NOT OLD.advance_ledger_entry_id OR NEW.authorized_by_name != OLD.authorized_by_name OR NEW.created_at != OLD.created_at;
        SELECT RAISE(ABORT, 'Reverse payable entry first.') WHERE OLD.payable_ledger_entry_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.reversal_of_entry_id = OLD.payable_ledger_entry_id);
        SELECT RAISE(ABORT, 'Reverse advance entry first.') WHERE OLD.advance_ledger_entry_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.reversal_of_entry_id = OLD.advance_ledger_entry_id);
      END;

      DROP TRIGGER IF EXISTS trg_fob_no_delete;
      CREATE TRIGGER trg_fob_no_delete BEFORE DELETE ON factory_opening_balances
      BEGIN SELECT RAISE(ABORT, 'Opening balance records cannot be deleted.'); END;

      -- factory_inward_ledger_links triggers
      DROP TRIGGER IF EXISTS trg_fill_cross_table_insert;
      CREATE TRIGGER trg_fill_cross_table_insert BEFORE INSERT ON factory_inward_ledger_links
      BEGIN
        SELECT RAISE(ABORT, 'Inward link batch mismatch.') WHERE NOT EXISTS (SELECT 1 FROM inward_batches b WHERE b.id = NEW.inward_batch_id AND b.purchase_id = NEW.purchase_id AND b.factory_id = NEW.factory_id AND b.status = 'confirmed');
        SELECT RAISE(ABORT, 'Inward link ledger mismatch.') WHERE NOT EXISTS (SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.ledger_entry_id AND e.factory_id = NEW.factory_id AND e.purchase_id = NEW.purchase_id AND e.entry_type = 'inward_payable' AND e.bucket = 'payable' AND e.direction = 'credit' AND e.amount_paisa = NEW.computed_amount_paisa AND e.source_type = 'inward_batch' AND e.source_id = NEW.inward_batch_id);
      END;

      DROP TRIGGER IF EXISTS trg_fill_no_update;
      CREATE TRIGGER trg_fill_no_update BEFORE UPDATE ON factory_inward_ledger_links
      BEGIN SELECT RAISE(ABORT, 'Inward ledger links are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fill_no_delete;
      CREATE TRIGGER trg_fill_no_delete BEFORE DELETE ON factory_inward_ledger_links
      BEGIN SELECT RAISE(ABORT, 'Inward ledger links cannot be deleted.'); END;

      -- factory_inward_batch_reversals trigger (EXACT composite-key aggregated verification)
      DROP TRIGGER IF EXISTS trg_fibr_cross_table_insert;
      CREATE TRIGGER trg_fibr_cross_table_insert BEFORE INSERT ON factory_inward_batch_reversals
      BEGIN
        SELECT RAISE(ABORT, 'Inward reversal link/batch/location mismatch.')
        WHERE NOT EXISTS (
          SELECT 1 FROM factory_inward_ledger_links l
          INNER JOIN inward_batches b ON b.id = l.inward_batch_id
          WHERE l.id = NEW.inward_link_id AND l.inward_batch_id = NEW.inward_batch_id
            AND l.purchase_id = NEW.purchase_id AND l.factory_id = NEW.factory_id
            AND b.location_id = NEW.location_id
            AND l.computed_amount_paisa = NEW.reversed_amount_paisa
            AND b.total_received_pairs = NEW.reversed_pairs
        );
        SELECT RAISE(ABORT, 'Inward reversal stock transaction header mismatch.')
        WHERE NOT EXISTS (
          SELECT 1 FROM stock_transactions st
          WHERE st.id = NEW.reversal_stock_tx_id
            AND st.movement_type = 'factory_purchase_inward_reversal'
            AND st.source_location_id = NEW.location_id
            AND st.destination_location_id IS NULL
            AND st.reference_no = NEW.reversal_no COLLATE NOCASE
        );
        SELECT RAISE(ABORT, 'Inward reversal stock line count mismatch.')
        WHERE (
          SELECT COUNT(*) FROM stock_transaction_lines stl
          WHERE stl.transaction_id = NEW.reversal_stock_tx_id
        ) != (
          SELECT COUNT(*) FROM (
            SELECT bl.design_id, bl.color_id, bsq.size
            FROM inward_batch_lines bl
            INNER JOIN inward_batch_size_quantities bsq ON bsq.batch_line_id = bl.id
            WHERE bl.batch_id = NEW.inward_batch_id
            GROUP BY bl.design_id, bl.color_id, bsq.size
            HAVING SUM(bsq.received_pairs) > 0
          )
        );
        SELECT RAISE(ABORT, 'Inward reversal stock lines do not match aggregated design/color/size/qty 1:1.')
        WHERE EXISTS (
          SELECT 1 FROM (
            SELECT bl.design_id, bl.color_id, bsq.size, SUM(bsq.received_pairs) AS total_qty
            FROM inward_batch_lines bl
            INNER JOIN inward_batch_size_quantities bsq ON bsq.batch_line_id = bl.id
            WHERE bl.batch_id = NEW.inward_batch_id
            GROUP BY bl.design_id, bl.color_id, bsq.size
            HAVING SUM(bsq.received_pairs) > 0
          ) orig
          WHERE (
            SELECT COUNT(*) FROM stock_transaction_lines stl
            WHERE stl.transaction_id = NEW.reversal_stock_tx_id
              AND stl.design_id = orig.design_id
              AND stl.color_id = orig.color_id
              AND stl.location_id = NEW.location_id
              AND stl.size = orig.size
              AND stl.delta_pairs = -orig.total_qty
          ) != 1
        );
        SELECT RAISE(ABORT, 'Inward reversal stock transaction line total mismatch.')
        WHERE (
          SELECT COALESCE(SUM(stl.delta_pairs), 0)
          FROM stock_transaction_lines stl
          WHERE stl.transaction_id = NEW.reversal_stock_tx_id
        ) != -NEW.reversed_pairs;
        SELECT RAISE(ABORT, 'Inward reversal ledger entry mismatch.')
        WHERE NOT EXISTS (
          SELECT 1 FROM factory_inward_ledger_links l
          INNER JOIN factory_ledger_entries r ON r.id = NEW.reversal_ledger_entry_id
          WHERE l.id = NEW.inward_link_id AND r.entry_type = 'reversal'
            AND r.reversal_of_entry_id = l.ledger_entry_id AND r.factory_id = NEW.factory_id
            AND r.purchase_id = NEW.purchase_id AND r.bucket = 'payable'
            AND r.direction = 'debit' AND r.amount_paisa = NEW.reversed_amount_paisa
        );
      END;

      DROP TRIGGER IF EXISTS trg_fibr_no_update;
      CREATE TRIGGER trg_fibr_no_update BEFORE UPDATE ON factory_inward_batch_reversals
      BEGIN SELECT RAISE(ABORT, 'Inward batch reversals are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fibr_no_delete;
      CREATE TRIGGER trg_fibr_no_delete BEFORE DELETE ON factory_inward_batch_reversals
      BEGIN SELECT RAISE(ABORT, 'Inward batch reversals cannot be deleted.'); END;

      -- factory_payments triggers
      DROP TRIGGER IF EXISTS trg_fp_require_draft_insert;
      CREATE TRIGGER trg_fp_require_draft_insert BEFORE INSERT ON factory_payments
      BEGIN SELECT RAISE(ABORT, 'New payments must start as draft.') WHERE NEW.status != 'draft' OR NEW.ledger_entry_id IS NOT NULL OR NEW.reversal_ledger_entry_id IS NOT NULL; END;

      DROP TRIGGER IF EXISTS trg_fp_no_delete_non_draft;
      CREATE TRIGGER trg_fp_no_delete_non_draft BEFORE DELETE ON factory_payments
      WHEN OLD.status != 'draft' BEGIN SELECT RAISE(ABORT, 'Only draft payments may be deleted.'); END;

      DROP TRIGGER IF EXISTS trg_fp_lock_terminal;
      CREATE TRIGGER trg_fp_lock_terminal BEFORE UPDATE ON factory_payments
      WHEN OLD.status IN ('bounced', 'cancelled', 'reversed') BEGIN SELECT RAISE(ABORT, 'Terminal payment records are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fp_guard_draft_transition;
      CREATE TRIGGER trg_fp_guard_draft_transition BEFORE UPDATE ON factory_payments
      WHEN OLD.status = 'draft' AND NEW.status != 'draft'
      BEGIN
        SELECT RAISE(ABORT, 'Core payment fields cannot change after draft.')
        WHERE NEW.payment_no != OLD.payment_no OR NEW.idempotency_key != OLD.idempotency_key OR NEW.factory_id != OLD.factory_id
           OR NEW.payment_kind != OLD.payment_kind OR NEW.method != OLD.method OR NEW.payment_date != OLD.payment_date
           OR NEW.amount_paisa != OLD.amount_paisa OR NEW.reference_no != OLD.reference_no OR NEW.account_label != OLD.account_label
           OR NEW.split_group_id IS NOT OLD.split_group_id OR NEW.entered_by_id != OLD.entered_by_id
           OR NEW.entered_by_name != OLD.entered_by_name OR NEW.entered_by_role != OLD.entered_by_role OR NEW.created_at != OLD.created_at;
        SELECT RAISE(ABORT, 'Invalid non-cheque draft transition.') WHERE OLD.method != 'cheque' AND NEW.status NOT IN ('posted', 'cancelled');
        SELECT RAISE(ABORT, 'Cheque payments must enter pending_clearance before posting.') WHERE OLD.method = 'cheque' AND NEW.status NOT IN ('pending_clearance', 'cancelled');
        SELECT RAISE(ABORT, 'Owner approval metadata required.') WHERE NEW.status IN ('posted', 'pending_clearance') AND (NEW.approved_by_id IS NULL OR NEW.approved_by_name IS NULL OR NEW.approved_at IS NULL);
        SELECT RAISE(ABORT, 'Draft allocations must equal payment amount before posting/issuing.')
        WHERE OLD.payment_kind = 'payable_settlement' AND NEW.status IN ('posted', 'pending_clearance')
          AND (SELECT COALESCE(SUM(a.amount_paisa), 0) FROM factory_payment_allocations a WHERE a.payment_id = OLD.id AND a.status = 'draft') != OLD.amount_paisa;
        SELECT RAISE(ABORT, 'Payment ledger entry mismatch on posting.')
        WHERE NEW.status = 'posted' AND NOT EXISTS (
          SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.ledger_entry_id AND e.factory_id = OLD.factory_id
            AND e.source_type = 'factory_payment' AND e.source_id = OLD.id AND e.amount_paisa = OLD.amount_paisa
            AND e.purchase_id IS NULL AND e.direction = 'debit'
            AND ((OLD.payment_kind = 'payable_settlement' AND e.entry_type = 'payment_payable' AND e.bucket = 'payable') OR
                 (OLD.payment_kind = 'advance'            AND e.entry_type = 'advance_payment' AND e.bucket = 'advance'))
        );
      END;

      DROP TRIGGER IF EXISTS trg_fp_guard_active_transitions;
      CREATE TRIGGER trg_fp_guard_active_transitions BEFORE UPDATE ON factory_payments
      WHEN OLD.status IN ('pending_clearance', 'posted')
      BEGIN
        SELECT RAISE(ABORT, 'Core payment fields are immutable after submission.')
        WHERE NEW.payment_no != OLD.payment_no OR NEW.idempotency_key != OLD.idempotency_key OR NEW.factory_id != OLD.factory_id
           OR NEW.payment_kind != OLD.payment_kind OR NEW.method != OLD.method OR NEW.payment_date != OLD.payment_date
           OR NEW.amount_paisa != OLD.amount_paisa OR NEW.reference_no != OLD.reference_no OR NEW.account_label != OLD.account_label
           OR NEW.split_group_id IS NOT OLD.split_group_id OR NEW.entered_by_id != OLD.entered_by_id
           OR NEW.entered_by_name != OLD.entered_by_name OR NEW.entered_by_role != OLD.entered_by_role OR NEW.created_at != OLD.created_at;
        SELECT RAISE(ABORT, 'Invalid pending_clearance transition.') WHERE OLD.status = 'pending_clearance' AND NEW.status NOT IN ('posted', 'bounced', 'cancelled');
        SELECT RAISE(ABORT, 'Cleared cheque allocation total must equal payment amount.')
        WHERE OLD.status = 'pending_clearance' AND OLD.payment_kind = 'payable_settlement' AND NEW.status = 'posted'
          AND (SELECT COALESCE(SUM(a.amount_paisa), 0) FROM factory_payment_allocations a WHERE a.payment_id = OLD.id AND a.status = 'draft') != OLD.amount_paisa;
        SELECT RAISE(ABORT, 'Cleared cheque ledger entry mismatch.')
        WHERE OLD.status = 'pending_clearance' AND NEW.status = 'posted' AND NOT EXISTS (
          SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.ledger_entry_id AND e.factory_id = OLD.factory_id
            AND e.source_type = 'factory_payment' AND e.source_id = OLD.id AND e.amount_paisa = OLD.amount_paisa
            AND e.purchase_id IS NULL AND e.direction = 'debit'
            AND ((OLD.payment_kind = 'payable_settlement' AND e.entry_type = 'payment_payable' AND e.bucket = 'payable') OR
                 (OLD.payment_kind = 'advance'            AND e.entry_type = 'advance_payment' AND e.bucket = 'advance'))
        );
        SELECT RAISE(ABORT, 'Posted payment may only reverse with matching reversal ledger entry.')
        WHERE OLD.status = 'posted' AND (
          NEW.status != 'reversed' OR NEW.ledger_entry_id IS NOT OLD.ledger_entry_id
          OR NEW.approved_by_id IS NOT OLD.approved_by_id OR NEW.approved_by_name IS NOT OLD.approved_by_name
          OR NEW.approved_at IS NOT OLD.approved_at
          OR NOT EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.id = NEW.reversal_ledger_entry_id AND r.entry_type = 'reversal' AND r.reversal_of_entry_id = OLD.ledger_entry_id AND r.factory_id = OLD.factory_id AND r.amount_paisa = OLD.amount_paisa)
        );
      END;

      -- factory_payment_allocations triggers
      DROP TRIGGER IF EXISTS trg_fpa_cross_table_insert;
      CREATE TRIGGER trg_fpa_cross_table_insert BEFORE INSERT ON factory_payment_allocations
      BEGIN
        SELECT RAISE(ABORT, 'Allocations cannot be inserted directly as posted.') WHERE NEW.status = 'posted';
        SELECT RAISE(ABORT, 'Draft allocations allowed only while payment is draft.')
        WHERE NEW.status = 'draft' AND NOT EXISTS (SELECT 1 FROM factory_payments fp WHERE fp.id = NEW.payment_id AND fp.factory_id = NEW.factory_id AND fp.payment_kind = 'payable_settlement' AND fp.status = 'draft');
        SELECT RAISE(ABORT, 'Allocated purchase invalid, draft, or different factory.')
        WHERE NEW.purchase_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.id = NEW.purchase_id AND p.factory_id = NEW.factory_id AND p.status != 'draft');
        SELECT RAISE(ABORT, 'Reversal allocation must mirror original posted allocation.')
        WHERE NEW.status = 'reversed' AND NOT EXISTS (
          SELECT 1 FROM factory_payment_allocations orig
          INNER JOIN factory_ledger_entries rev_e ON rev_e.id = NEW.reversal_ledger_entry_id
          WHERE orig.id = NEW.reversal_of_allocation_id AND orig.status = 'posted'
            AND orig.payment_id = NEW.payment_id AND orig.factory_id = NEW.factory_id
            AND orig.allocation_kind = NEW.allocation_kind AND orig.purchase_id IS NEW.purchase_id
            AND orig.amount_paisa = NEW.amount_paisa AND rev_e.factory_id = NEW.factory_id
            AND rev_e.entry_type = 'reversal' AND rev_e.bucket = 'payable' AND rev_e.direction = 'credit'
            AND rev_e.reversal_of_entry_id = orig.ledger_entry_id
        );
      END;

      DROP TRIGGER IF EXISTS trg_fpa_no_delete_non_draft;
      CREATE TRIGGER trg_fpa_no_delete_non_draft BEFORE DELETE ON factory_payment_allocations
      WHEN OLD.status != 'draft' BEGIN SELECT RAISE(ABORT, 'Non-draft allocations cannot be deleted.'); END;

      DROP TRIGGER IF EXISTS trg_fpa_immutable_non_draft;
      CREATE TRIGGER trg_fpa_immutable_non_draft BEFORE UPDATE ON factory_payment_allocations
      WHEN OLD.status IN ('posted', 'reversed') BEGIN SELECT RAISE(ABORT, 'Posted/reversed allocations are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fpa_draft_to_posted_guard;
      CREATE TRIGGER trg_fpa_draft_to_posted_guard BEFORE UPDATE ON factory_payment_allocations
      WHEN OLD.status = 'draft' AND NEW.status = 'posted'
      BEGIN
        SELECT RAISE(ABORT, 'Allocation identity/amount locked on posting.')
        WHERE NEW.payment_id != OLD.payment_id OR NEW.factory_id != OLD.factory_id OR NEW.allocation_kind != OLD.allocation_kind
           OR NEW.purchase_id IS NOT OLD.purchase_id OR NEW.amount_paisa != OLD.amount_paisa
           OR NEW.created_by_name != OLD.created_by_name OR NEW.created_at != OLD.created_at;
        SELECT RAISE(ABORT, 'Allocation ledger entry mismatch.')
        WHERE NOT EXISTS (SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.ledger_entry_id AND e.factory_id = NEW.factory_id AND e.entry_type = 'payment_payable' AND e.bucket = 'payable' AND e.direction = 'debit' AND e.source_type = 'factory_payment' AND e.source_id = NEW.payment_id);
      END;

      -- factory_cheques triggers
      DROP TRIGGER IF EXISTS trg_fc_cross_table_insert;
      CREATE TRIGGER trg_fc_cross_table_insert BEFORE INSERT ON factory_cheques
      BEGIN
        SELECT RAISE(ABORT, 'New cheque must be issued_pending.') WHERE NEW.status != 'issued_pending';
        SELECT RAISE(ABORT, 'Cheque must match pending_clearance cheque payment.')
        WHERE NOT EXISTS (SELECT 1 FROM factory_payments fp WHERE fp.id = NEW.payment_id AND fp.method = 'cheque' AND fp.status = 'pending_clearance' AND fp.factory_id = NEW.factory_id AND fp.payment_kind = NEW.payment_kind AND fp.amount_paisa = NEW.amount_paisa);
      END;

      DROP TRIGGER IF EXISTS trg_fc_no_delete;
      CREATE TRIGGER trg_fc_no_delete BEFORE DELETE ON factory_cheques
      BEGIN SELECT RAISE(ABORT, 'Cheque records cannot be deleted.'); END;

      DROP TRIGGER IF EXISTS trg_fc_guard_update;
      CREATE TRIGGER trg_fc_guard_update BEFORE UPDATE ON factory_cheques
      BEGIN
        SELECT RAISE(ABORT, 'Terminal cheque status cannot be modified.') WHERE OLD.status IN ('cleared', 'bounced', 'cancelled');
        SELECT RAISE(ABORT, 'Cheque identity/amount immutable.')
        WHERE NEW.payment_id != OLD.payment_id OR NEW.factory_id != OLD.factory_id OR NEW.payment_kind != OLD.payment_kind
           OR NEW.cheque_no != OLD.cheque_no OR NEW.bank_name != OLD.bank_name OR NEW.branch_name != OLD.branch_name
           OR NEW.issue_date != OLD.issue_date OR NEW.due_date != OLD.due_date OR NEW.amount_paisa != OLD.amount_paisa;
        SELECT RAISE(ABORT, 'Invalid cheque status transition.') WHERE OLD.status = 'issued_pending' AND NEW.status NOT IN ('cleared', 'bounced', 'cancelled');
        SELECT RAISE(ABORT, 'Cheque cannot clear without posted payment and ledger entry.')
        WHERE NEW.status = 'cleared' AND NOT EXISTS (SELECT 1 FROM factory_payments fp WHERE fp.id = OLD.payment_id AND fp.status = 'posted' AND fp.ledger_entry_id IS NOT NULL);
        SELECT RAISE(ABORT, 'Bounced/cancelled cheque payment must match status with NULL ledger entry.')
        WHERE NEW.status IN ('bounced', 'cancelled') AND NOT EXISTS (SELECT 1 FROM factory_payments fp WHERE fp.id = OLD.payment_id AND fp.status = NEW.status AND fp.ledger_entry_id IS NULL);
      END;

      -- factory_cheque_events triggers
      DROP TRIGGER IF EXISTS trg_fce_enforce_sequence;
      CREATE TRIGGER trg_fce_enforce_sequence BEFORE INSERT ON factory_cheque_events
      BEGIN
        SELECT RAISE(ABORT, 'Initial cheque event already exists or cheque is not issued_pending.')
        WHERE NEW.from_status IS NULL AND (
          EXISTS (SELECT 1 FROM factory_cheque_events WHERE cheque_id = NEW.cheque_id) OR
          NOT EXISTS (SELECT 1 FROM factory_cheques c WHERE c.id = NEW.cheque_id AND c.status = 'issued_pending')
        );
        SELECT RAISE(ABORT, 'Out-of-order cheque event.')
        WHERE NEW.from_status IS NOT NULL AND NEW.from_status IS NOT (SELECT to_status FROM factory_cheque_events WHERE cheque_id = NEW.cheque_id ORDER BY id DESC LIMIT 1);
        SELECT RAISE(ABORT, 'Event to_status must match current cheque status.')
        WHERE NEW.to_status IN ('cleared', 'bounced', 'cancelled') AND NOT EXISTS (SELECT 1 FROM factory_cheques c WHERE c.id = NEW.cheque_id AND c.status = NEW.to_status);
        SELECT RAISE(ABORT, 'Reversal event requires cleared cheque and reversed payment.')
        WHERE NEW.to_status = 'reversed' AND NOT EXISTS (SELECT 1 FROM factory_cheques c INNER JOIN factory_payments fp ON fp.id = c.payment_id WHERE c.id = NEW.cheque_id AND c.status = 'cleared' AND fp.status = 'reversed');
      END;

      DROP TRIGGER IF EXISTS trg_fce_no_update;
      CREATE TRIGGER trg_fce_no_update BEFORE UPDATE ON factory_cheque_events
      BEGIN SELECT RAISE(ABORT, 'Cheque audit events are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fce_no_delete;
      CREATE TRIGGER trg_fce_no_delete BEFORE DELETE ON factory_cheque_events
      BEGIN SELECT RAISE(ABORT, 'Cheque audit events cannot be deleted.'); END;

      -- factory_advance_adjustments triggers
      DROP TRIGGER IF EXISTS trg_faa_cross_table_insert;
      CREATE TRIGGER trg_faa_cross_table_insert BEFORE INSERT ON factory_advance_adjustments
      BEGIN
        SELECT RAISE(ABORT, 'New advance adjustment must be posted.') WHERE NEW.status != 'posted';
        SELECT RAISE(ABORT, 'Target purchase invalid, draft, or different factory.')
        WHERE NEW.target_purchase_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.id = NEW.target_purchase_id AND p.factory_id = NEW.factory_id AND p.status != 'draft');
        SELECT RAISE(ABORT, 'Adjustment payable ledger entry mismatch.')
        WHERE NOT EXISTS (SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.payable_ledger_entry_id AND e.factory_id = NEW.factory_id AND e.source_type = 'advance_adjustment' AND e.source_id = NEW.id AND e.entry_type = 'advance_adjustment' AND e.bucket = 'payable' AND e.direction = 'debit' AND e.amount_paisa = NEW.amount_paisa AND e.purchase_id IS NEW.target_purchase_id);
        SELECT RAISE(ABORT, 'Adjustment advance ledger entry mismatch.')
        WHERE NOT EXISTS (SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.advance_ledger_entry_id AND e.factory_id = NEW.factory_id AND e.source_type = 'advance_adjustment' AND e.source_id = NEW.id AND e.entry_type = 'advance_adjustment' AND e.bucket = 'advance' AND e.direction = 'credit' AND e.amount_paisa = NEW.amount_paisa AND e.purchase_id IS NULL);
      END;

      DROP TRIGGER IF EXISTS trg_faa_no_delete;
      CREATE TRIGGER trg_faa_no_delete BEFORE DELETE ON factory_advance_adjustments
      BEGIN SELECT RAISE(ABORT, 'Advance adjustments cannot be deleted.'); END;

      DROP TRIGGER IF EXISTS trg_faa_guard_update;
      CREATE TRIGGER trg_faa_guard_update BEFORE UPDATE ON factory_advance_adjustments
      BEGIN
        SELECT RAISE(ABORT, 'Reversed advance adjustments immutable.') WHERE OLD.status = 'reversed';
        SELECT RAISE(ABORT, 'Adjustment fields immutable or reversal entries mismatched.')
        WHERE NEW.adjustment_no != OLD.adjustment_no OR NEW.idempotency_key != OLD.idempotency_key OR NEW.factory_id != OLD.factory_id
           OR NEW.adjustment_date != OLD.adjustment_date OR NEW.allocation_kind != OLD.allocation_kind
           OR NEW.target_purchase_id IS NOT OLD.target_purchase_id OR NEW.amount_paisa != OLD.amount_paisa
           OR NEW.payable_ledger_entry_id != OLD.payable_ledger_entry_id OR NEW.advance_ledger_entry_id != OLD.advance_ledger_entry_id
           OR NEW.created_by_name != OLD.created_by_name OR NEW.created_at != OLD.created_at OR NEW.status != 'reversed'
           OR NOT EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.id = NEW.reversal_payable_entry_id AND r.reversal_of_entry_id = OLD.payable_ledger_entry_id)
           OR NOT EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.id = NEW.reversal_advance_entry_id AND r.reversal_of_entry_id = OLD.advance_ledger_entry_id);
      END;

      -- factory_advance_allocations triggers
      DROP TRIGGER IF EXISTS trg_fal_cross_table_insert;
      CREATE TRIGGER trg_fal_cross_table_insert BEFORE INSERT ON factory_advance_allocations
      BEGIN
        SELECT RAISE(ABORT, 'Cannot consume on missing/reversed adjustment or wrong factory.')
        WHERE NEW.entry_kind = 'consume' AND NOT EXISTS (SELECT 1 FROM factory_advance_adjustments adj WHERE adj.id = NEW.adjustment_id AND adj.factory_id = NEW.factory_id AND adj.status = 'posted');
        SELECT RAISE(ABORT, 'Source ledger entry must be advance debit in same factory.')
        WHERE NOT EXISTS (SELECT 1 FROM factory_ledger_entries se WHERE se.id = NEW.source_ledger_entry_id AND se.factory_id = NEW.factory_id AND se.bucket = 'advance' AND se.direction = 'debit');
        SELECT RAISE(ABORT, 'Reversed advance source cannot be consumed.')
        WHERE NEW.entry_kind = 'consume' AND EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.reversal_of_entry_id = NEW.source_ledger_entry_id);
        SELECT RAISE(ABORT, 'Advance source payment invalid or not posted.')
        WHERE NEW.source_kind = 'advance_payment' AND NOT EXISTS (SELECT 1 FROM factory_payments fp WHERE fp.id = NEW.source_payment_id AND fp.factory_id = NEW.factory_id AND fp.payment_kind = 'advance' AND fp.status = 'posted' AND fp.ledger_entry_id = NEW.source_ledger_entry_id);
        SELECT RAISE(ABORT, 'Advance source opening balance invalid or inactive.')
        WHERE NEW.source_kind = 'opening_advance' AND NOT EXISTS (SELECT 1 FROM factory_opening_balances ob WHERE ob.id = NEW.source_opening_balance_id AND ob.factory_id = NEW.factory_id AND ob.advance_ledger_entry_id = NEW.source_ledger_entry_id AND (NEW.entry_kind = 'reversal' OR ob.status = 'active'));
        SELECT RAISE(ABORT, 'Reversal advance allocation must mirror original consume row.')
        WHERE NEW.entry_kind = 'reversal' AND NOT EXISTS (
          SELECT 1 FROM factory_advance_allocations orig
          INNER JOIN factory_advance_adjustments adj ON adj.id = orig.adjustment_id
          INNER JOIN factory_ledger_entries rev_e ON rev_e.id = NEW.reversal_ledger_entry_id
          WHERE orig.id = NEW.reversal_of_alloc_id AND orig.entry_kind = 'consume'
            AND orig.adjustment_id = NEW.adjustment_id AND orig.factory_id = NEW.factory_id
            AND orig.source_kind = NEW.source_kind AND orig.source_payment_id IS NEW.source_payment_id
            AND orig.source_opening_balance_id IS NEW.source_opening_balance_id
            AND orig.source_ledger_entry_id = NEW.source_ledger_entry_id AND orig.amount_paisa = NEW.amount_paisa
            AND rev_e.factory_id = NEW.factory_id AND rev_e.entry_type = 'reversal'
            AND rev_e.bucket = 'advance' AND rev_e.direction = 'debit'
            AND rev_e.reversal_of_entry_id = adj.advance_ledger_entry_id
        );
      END;

      DROP TRIGGER IF EXISTS trg_fal_no_update;
      CREATE TRIGGER trg_fal_no_update BEFORE UPDATE ON factory_advance_allocations
      BEGIN SELECT RAISE(ABORT, 'Advance source allocations are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fal_no_delete;
      CREATE TRIGGER trg_fal_no_delete BEFORE DELETE ON factory_advance_allocations
      BEGIN SELECT RAISE(ABORT, 'Advance source allocations cannot be deleted.'); END;

      -- factory_deductions triggers
      DROP TRIGGER IF EXISTS trg_fd_require_draft_insert;
      CREATE TRIGGER trg_fd_require_draft_insert BEFORE INSERT ON factory_deductions
      BEGIN
        SELECT RAISE(ABORT, 'New deductions must start as draft.') WHERE NEW.status != 'draft' OR NEW.ledger_entry_id IS NOT NULL OR NEW.reversal_ledger_entry_id IS NOT NULL;
        SELECT RAISE(ABORT, 'Deduction target purchase invalid, draft, or different factory.')
        WHERE NEW.target_purchase_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.id = NEW.target_purchase_id AND p.factory_id = NEW.factory_id AND p.status != 'draft');
      END;

      DROP TRIGGER IF EXISTS trg_fd_no_delete_non_draft;
      CREATE TRIGGER trg_fd_no_delete_non_draft BEFORE DELETE ON factory_deductions
      WHEN OLD.status != 'draft' BEGIN SELECT RAISE(ABORT, 'Non-draft deductions cannot be deleted.'); END;

      DROP TRIGGER IF EXISTS trg_fd_lock_terminal;
      CREATE TRIGGER trg_fd_lock_terminal BEFORE UPDATE ON factory_deductions
      WHEN OLD.status IN ('reversed', 'cancelled') BEGIN SELECT RAISE(ABORT, 'Terminal deduction records are immutable.'); END;

      DROP TRIGGER IF EXISTS trg_fd_guard_draft_transition;
      CREATE TRIGGER trg_fd_guard_draft_transition BEFORE UPDATE ON factory_deductions
      WHEN OLD.status = 'draft' AND NEW.status != 'draft'
      BEGIN
        SELECT RAISE(ABORT, 'Invalid draft deduction transition.') WHERE NEW.status NOT IN ('posted', 'cancelled');
        SELECT RAISE(ABORT, 'Deduction fields immutable on posting.')
        WHERE NEW.deduction_no != OLD.deduction_no OR NEW.idempotency_key != OLD.idempotency_key OR NEW.factory_id != OLD.factory_id
           OR NEW.deduction_date != OLD.deduction_date OR NEW.allocation_kind != OLD.allocation_kind
           OR NEW.target_purchase_id IS NOT OLD.target_purchase_id OR NEW.amount_paisa != OLD.amount_paisa
           OR NEW.reason != OLD.reason OR NEW.supporting_ref_type != OLD.supporting_ref_type
           OR NEW.supporting_ref_id IS NOT OLD.supporting_ref_id OR NEW.supporting_ref_no != OLD.supporting_ref_no
           OR NEW.entered_by_name != OLD.entered_by_name OR NEW.created_at != OLD.created_at;
        SELECT RAISE(ABORT, 'Approved deduction requires metadata and matching debit ledger entry.')
        WHERE NEW.status = 'posted' AND (
          NEW.approved_by_name IS NULL OR NEW.approved_at IS NULL OR NOT EXISTS (
            SELECT 1 FROM factory_ledger_entries e WHERE e.id = NEW.ledger_entry_id AND e.factory_id = NEW.factory_id
              AND e.entry_type = 'deduction' AND e.bucket = 'payable' AND e.direction = 'debit'
              AND e.amount_paisa = NEW.amount_paisa AND e.source_type = 'factory_deduction'
              AND e.source_id = NEW.id AND e.purchase_id IS NEW.target_purchase_id
          )
        );
      END;

      DROP TRIGGER IF EXISTS trg_fd_guard_posted;
      CREATE TRIGGER trg_fd_guard_posted BEFORE UPDATE ON factory_deductions
      WHEN OLD.status = 'posted'
      BEGIN
        SELECT RAISE(ABORT, 'Posted deduction immutable or reversal entry mismatch.')
        WHERE NEW.deduction_no != OLD.deduction_no OR NEW.idempotency_key != OLD.idempotency_key OR NEW.factory_id != OLD.factory_id
           OR NEW.deduction_date != OLD.deduction_date OR NEW.allocation_kind != OLD.allocation_kind
           OR NEW.target_purchase_id IS NOT OLD.target_purchase_id OR NEW.amount_paisa != OLD.amount_paisa
           OR NEW.reason != OLD.reason OR NEW.supporting_ref_type != OLD.supporting_ref_type
           OR NEW.supporting_ref_id IS NOT OLD.supporting_ref_id OR NEW.supporting_ref_no != OLD.supporting_ref_no
           OR NEW.ledger_entry_id IS NOT OLD.ledger_entry_id OR NEW.entered_by_name != OLD.entered_by_name
           OR NEW.approved_by_name IS NOT OLD.approved_by_name OR NEW.approved_at IS NOT OLD.approved_at
           OR NEW.created_at != OLD.created_at OR NEW.status != 'reversed'
           OR NOT EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.id = NEW.reversal_ledger_entry_id AND r.entry_type = 'reversal' AND r.reversal_of_entry_id = OLD.ledger_entry_id AND r.factory_id = OLD.factory_id AND r.amount_paisa = OLD.amount_paisa);
      END;
    `,
    afterSql: (db: Database.Database) => {
      // Idempotent automatic backfill of all eligible historical confirmed inward batches
      const batches = db
        .prepare("SELECT id FROM inward_batches WHERE status = 'confirmed' ORDER BY id ASC")
        .all() as Array<{ id: number }>

      const existingLinkStmt = db.prepare(
        'SELECT id FROM factory_inward_ledger_links WHERE inward_batch_id = ?'
      )
      const insLedger = db.prepare(
        `INSERT INTO factory_ledger_entries (
           entry_no, idempotency_key, factory_id, entry_date, entry_type,
           bucket, direction, amount_paisa, description, source_type,
           source_id, source_ref, purchase_id, reversal_of_entry_id,
           created_by_id, created_by_name, created_by_role, created_at
         ) VALUES (?, ?, ?, ?, 'inward_payable', 'payable', 'credit', ?, ?, 'inward_batch', ?, ?, ?, NULL, 'system-migration-v5', 'Migration v5 Backfill', 'owner', ?)`
      )
      const insLink = db.prepare(
        `INSERT INTO factory_inward_ledger_links (
           inward_batch_id, purchase_id, factory_id, ledger_entry_id,
           computed_amount_paisa, origin, created_at
         ) VALUES (?, ?, ?, ?, ?, 'migration_v5_backfill', ?)`
      )

      const now = new Date().toISOString()
      for (const b of batches) {
        const already = existingLinkStmt.get(b.id)
        if (already) continue

        const verified = computeVerifiedInwardAmountPaisa(db, b.id)
        const entryNo = `FL-BF-${String(verified.batchId).padStart(6, '0')}`
        const idemKey = `backfill:inward_batch:${verified.batchId}`
        const description = `Historical inward backfill: ${verified.batchNo} (${verified.purchaseNo}, ${verified.totalReceivedPairs} pairs)`

        const res = insLedger.run(
          entryNo,
          idemKey,
          verified.factoryId,
          verified.receivingDate,
          verified.totalAmountPaisa,
          description,
          verified.batchId,
          verified.batchNo,
          verified.purchaseId,
          now
        )
        const ledgerEntryId = Number(res.lastInsertRowid)
        insLink.run(
          verified.batchId,
          verified.purchaseId,
          verified.factoryId,
          ledgerEntryId,
          verified.totalAmountPaisa,
          now
        )
      }
    }
  },
  {
    version: 6,
    name: 'create_auth_rbac_audit_schema',
    sql: `
      CREATE TABLE users (
        id                     TEXT PRIMARY KEY,
        username               TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name           TEXT NOT NULL,
        role                   TEXT NOT NULL CHECK (role IN ('owner', 'salesman')),
        password_hash          TEXT NOT NULL,
        is_active              INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        must_change_password   INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
        failed_login_attempts  INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
        locked_until_utc       TEXT NULL,
        last_login_at          TEXT NULL,
        password_changed_at    TEXT NOT NULL,
        created_at             TEXT NOT NULL,
        updated_at             TEXT NOT NULL,
        created_by_user_id     TEXT NULL REFERENCES users(id) ON DELETE RESTRICT
      );

      CREATE UNIQUE INDEX uq_users_single_owner
        ON users(role)
        WHERE role = 'owner';

      CREATE INDEX idx_users_role_active ON users(role, is_active);

      CREATE TRIGGER trg_users_immutable_username
      BEFORE UPDATE OF username ON users
      WHEN NEW.username != OLD.username
      BEGIN
        SELECT RAISE(ABORT, 'Username is immutable after account creation.');
      END;

      CREATE TRIGGER trg_users_prevent_owner_delete
      BEFORE DELETE ON users
      WHEN OLD.role = 'owner'
      BEGIN
        SELECT RAISE(ABORT, 'Cannot delete the Owner account.');
      END;

      CREATE TRIGGER trg_users_prevent_owner_deactivate
      BEFORE UPDATE OF is_active, role ON users
      WHEN OLD.role = 'owner' AND (NEW.is_active = 0 OR NEW.role != 'owner')
      BEGIN
        SELECT RAISE(ABORT, 'Cannot deactivate or demote the Owner account.');
      END;

      CREATE TABLE user_permissions (
        id                 TEXT PRIMARY KEY,
        user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        permission_key     TEXT NOT NULL,
        granted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        granted_at         TEXT NOT NULL,
        UNIQUE (user_id, permission_key)
      );

      CREATE INDEX idx_user_permissions_user ON user_permissions(user_id);

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view',
        'catalog.view',
        'catalog.create',
        'catalog.edit',
        'stock.view',
        'stock.ledger.view',
        'damaged.view',
        'factory.view',
        'purchase.view',
        'purchase.draft.create',
        'purchase.draft.edit'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view',
        'catalog.view',
        'catalog.create',
        'catalog.edit',
        'stock.view',
        'stock.ledger.view',
        'damaged.view',
        'factory.view',
        'purchase.view',
        'purchase.draft.create',
        'purchase.draft.edit'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TABLE owner_recovery_codes (
        id               TEXT PRIMARY KEY,
        owner_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        code_hash        TEXT NOT NULL,
        created_at       TEXT NOT NULL,
        used_at          TEXT NULL,
        superseded_at    TEXT NULL
      );

      CREATE INDEX idx_recovery_codes_owner ON owner_recovery_codes(owner_user_id);

      CREATE TABLE security_settings (
        id                           INTEGER PRIMARY KEY CHECK (id = 1),
        inactivity_timeout_minutes   INTEGER NOT NULL DEFAULT 10
                                     CHECK (inactivity_timeout_minutes IN (5, 10, 15, 30)),
        max_failed_login_attempts    INTEGER NOT NULL DEFAULT 5
                                     CHECK (max_failed_login_attempts = 5),
        lockout_duration_minutes     INTEGER NOT NULL DEFAULT 15
                                     CHECK (lockout_duration_minutes = 15),
        min_password_length          INTEGER NOT NULL DEFAULT 10
                                     CHECK (min_password_length >= 10),
        updated_at                   TEXT NOT NULL,
        updated_by_user_id           TEXT NULL REFERENCES users(id) ON DELETE RESTRICT
      );

      INSERT INTO security_settings (id, updated_at)
      VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

      CREATE TABLE auth_audit_logs (
        id               TEXT PRIMARY KEY,
        occurred_at      TEXT NOT NULL,
        actor_user_id    TEXT NULL REFERENCES users(id) ON DELETE RESTRICT,
        actor_username   TEXT NULL,
        actor_role       TEXT NULL,
        event_type       TEXT NOT NULL,
        target_type      TEXT NULL,
        target_id        TEXT NULL,
        outcome          TEXT NOT NULL CHECK (outcome IN ('success', 'failure')),
        details_json     TEXT NULL
      );

      CREATE INDEX idx_audit_occurred_at ON auth_audit_logs(occurred_at DESC);
      CREATE INDEX idx_audit_actor ON auth_audit_logs(actor_user_id);
      CREATE INDEX idx_audit_event_type ON auth_audit_logs(event_type);
      CREATE INDEX idx_audit_outcome ON auth_audit_logs(outcome);

      CREATE TRIGGER trg_audit_no_update
      BEFORE UPDATE ON auth_audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be updated.');
      END;

      CREATE TRIGGER trg_audit_no_delete
      BEFORE DELETE ON auth_audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be deleted.');
      END;
    `
  },
  {
    version: 7,
    name: 'create_customer_sales_ledger_schema',
    beforeSql: (db) => {
      // Save exact SQL for any existing triggers referencing stock_transactions (e.g., trg_fibr_cross_table_insert)
      const triggers = db
        .prepare(
          `SELECT name, sql FROM sqlite_master
           WHERE type = 'trigger' AND sql LIKE '%stock_transactions%' AND tbl_name != 'stock_transactions'`
        )
        .all() as Array<{ name: string; sql: string }>
      ;(globalThis as Record<string, unknown>).__v7SavedTriggers = triggers
      for (const t of triggers) {
        db.exec(`DROP TRIGGER IF EXISTS "${t.name.replace(/"/g, '""')}";`)
      }
    },
    afterSql: (db) => {
      const triggers = ((globalThis as Record<string, unknown>).__v7SavedTriggers ?? []) as Array<{
        name: string
        sql: string
      }>
      delete (globalThis as Record<string, unknown>).__v7SavedTriggers
      for (const t of triggers) {
        db.exec(t.sql)
      }
    },
    sql: `
      -- 1. Rebuild stock_transactions to add 'sales_invoice_outward' and 'sales_invoice_reversal'
      CREATE TABLE IF NOT EXISTS stock_transactions_v7 (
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
            'factory_purchase_inward_reversal',
            'damaged_stock_loss',
            'damaged_stock_reversal',
            'sales_invoice_outward',
            'sales_invoice_reversal'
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

      INSERT INTO stock_transactions_v7 (
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      )
      SELECT
        id, reference_no, movement_type, transaction_date, source_location_id,
        destination_location_id, reason, notes, user_id, user_name, user_role, created_at
      FROM stock_transactions;

      DROP TABLE stock_transactions;
      ALTER TABLE stock_transactions_v7 RENAME TO stock_transactions;

      CREATE INDEX IF NOT EXISTS idx_stock_transactions_date_type
        ON stock_transactions(transaction_date, movement_type);

      -- 2. Customers (immutable customer_code)
      CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        customer_type TEXT NOT NULL CHECK (customer_type IN ('wholesaler', 'retailer', 'other')),
        contact_person TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_by_id TEXT NOT NULL,
        updated_by_name TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_customers_status_name ON customers(status, name COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS idx_customers_type ON customers(customer_type);

      CREATE TRIGGER trg_customers_immutable_code
      BEFORE UPDATE OF customer_code ON customers
      BEGIN
        SELECT RAISE(ABORT, 'customer_code is immutable after creation.');
      END;

      -- 3. Historical Import Batches
      CREATE TABLE IF NOT EXISTS customer_import_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        import_mode TEXT NOT NULL CHECK (import_mode IN ('opening_balance', 'historical_detail', 'combined')),
        opening_balance_effective_date TEXT NULL,
        historical_start_date TEXT NULL,
        cutoff_date TEXT NOT NULL,
        source_filename TEXT NOT NULL,
        source_sha256 TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'validated', 'approved_posted', 'rejected')),
        total_rows INTEGER NOT NULL DEFAULT 0,
        valid_rows INTEGER NOT NULL DEFAULT 0,
        duplicate_rows INTEGER NOT NULL DEFAULT 0,
        error_rows INTEGER NOT NULL DEFAULT 0,
        total_debit_paisa INTEGER NOT NULL DEFAULT 0,
        total_credit_paisa INTEGER NOT NULL DEFAULT 0,
        expected_closing_paisa INTEGER NOT NULL DEFAULT 0,
        reconciliation_passed INTEGER NOT NULL DEFAULT 0 CHECK (reconciliation_passed IN (0, 1)),
        reconciliation_notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        CHECK (
          (import_mode = 'opening_balance' AND opening_balance_effective_date = cutoff_date AND historical_start_date IS NULL) OR
          (import_mode = 'historical_detail' AND opening_balance_effective_date IS NULL AND historical_start_date IS NOT NULL AND historical_start_date < cutoff_date) OR
          (import_mode = 'combined' AND opening_balance_effective_date IS NOT NULL AND historical_start_date IS NOT NULL AND opening_balance_effective_date = historical_start_date AND historical_start_date < cutoff_date)
        )
      );

      -- 4. Append-Only Immutable Customer Ledger (single financial source of truth, integer paisa)
      CREATE TABLE IF NOT EXISTS customer_ledger_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        customer_id INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        entry_type TEXT NOT NULL CHECK (
          entry_type IN (
            'opening_balance',
            'opening_balance_reversal',
            'sales_invoice',
            'sales_invoice_reversal',
            'historical_sale',
            'historical_receipt',
            'historical_adjustment',
            'historical_reversal'
          )
        ),
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        description TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK (
          source_type IN ('customer_opening_balance', 'sales_invoice', 'historical_import')
        ),
        source_id INTEGER NOT NULL,
        source_ref TEXT NOT NULL,
        origin_kind TEXT NOT NULL CHECK (origin_kind IN ('opening', 'historical', 'system')),
        reversal_of_entry_id INTEGER NULL UNIQUE,
        import_batch_id INTEGER NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (import_batch_id) REFERENCES customer_import_batches(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_cust_ledger_customer_date ON customer_ledger_entries(customer_id, entry_date, origin_kind, id);
      CREATE INDEX IF NOT EXISTS idx_cust_ledger_source ON customer_ledger_entries(source_type, source_id);

      CREATE TRIGGER trg_cle_no_update
      BEFORE UPDATE ON customer_ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'customer_ledger_entries is immutable.');
      END;

      CREATE TRIGGER trg_cle_no_delete
      BEFORE DELETE ON customer_ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'customer_ledger_entries is immutable.');
      END;

      -- 5. Opening Balance Metadata & Uniqueness Registry (1:1 link to authoritative ledger entry)
      CREATE TABLE IF NOT EXISTS customer_opening_balances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER NOT NULL UNIQUE,
        as_of_date TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        notes TEXT NOT NULL DEFAULT '',
        source_mode TEXT NOT NULL DEFAULT 'manual' CHECK (source_mode IN ('manual', 'historical_import')),
        import_batch_id INTEGER NULL,
        ledger_entry_id INTEGER NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        reversed_at TEXT NULL,
        reversed_by_id TEXT NULL,
        reversal_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (import_batch_id) REFERENCES customer_import_batches(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT
      );

      -- 6. Historical Import Staging Rows
      CREATE TABLE IF NOT EXISTS customer_import_rows (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id INTEGER NOT NULL,
        row_number INTEGER NOT NULL,
        customer_id INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        external_ref TEXT NOT NULL,
        entry_type TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        idempotency_key TEXT NOT NULL,
        validation_status TEXT NOT NULL CHECK (validation_status IN ('valid', 'duplicate', 'error', 'posted')),
        validation_message TEXT NOT NULL DEFAULT '',
        posted_ledger_entry_id INTEGER NULL,
        FOREIGN KEY (batch_id) REFERENCES customer_import_batches(id) ON DELETE CASCADE,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (posted_ledger_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT,
        UNIQUE (batch_id, row_number)
      );

      -- 7. Sales Invoices (DRF-* for drafts, SINV-* assigned ONLY on Owner approval)
      CREATE TABLE IF NOT EXISTS sales_invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        draft_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        invoice_no TEXT NULL UNIQUE COLLATE NOCASE,
        revised_from_invoice_id INTEGER NULL,
        customer_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        invoice_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (
          status IN ('draft', 'rejected', 'cancelled_draft', 'approved', 'reversed')
        ),
        subtotal_gross_paisa INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_gross_paisa >= 0),
        line_discount_total_paisa INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_total_paisa >= 0),
        invoice_discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (invoice_discount_paisa >= 0),
        net_total_paisa INTEGER NOT NULL DEFAULT 0 CHECK (net_total_paisa >= 0),
        total_packets_6 INTEGER NOT NULL DEFAULT 0 CHECK (total_packets_6 >= 0),
        total_packets_12 INTEGER NOT NULL DEFAULT 0 CHECK (total_packets_12 >= 0),
        total_pairs INTEGER NOT NULL DEFAULT 0 CHECK (total_pairs >= 0),
        has_rate_override INTEGER NOT NULL DEFAULT 0 CHECK (has_rate_override IN (0, 1)),
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        rejected_by_id TEXT NULL,
        rejected_by_name TEXT NULL,
        rejected_at TEXT NULL,
        rejection_reason TEXT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        stock_transaction_id INTEGER NULL UNIQUE,
        ledger_entry_id INTEGER NULL UNIQUE,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        reversal_reason TEXT NULL,
        reversal_mode TEXT NULL CHECK (reversal_mode IN ('pre_handover')),
        stock_restored INTEGER NOT NULL DEFAULT 0 CHECK (stock_restored IN (0, 1)),
        reversal_stock_transaction_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        CHECK (
          (status IN ('draft', 'rejected', 'cancelled_draft') AND invoice_no IS NULL) OR
          (status IN ('approved', 'reversed') AND invoice_no IS NOT NULL)
        ),
        CHECK (
          (status != 'reversed' AND reversal_mode IS NULL AND stock_restored = 0 AND reversal_stock_transaction_id IS NULL) OR
          (status = 'reversed' AND reversal_mode = 'pre_handover' AND stock_restored = 1 AND reversal_stock_transaction_id IS NOT NULL AND reversal_ledger_entry_id IS NOT NULL)
        ),
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (revised_from_invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT,
        FOREIGN KEY (stock_transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_stock_transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_sales_invoices_status_date ON sales_invoices(status, invoice_date);
      CREATE INDEX IF NOT EXISTS idx_sales_invoices_customer ON sales_invoices(customer_id, invoice_date);

      CREATE TRIGGER trg_sales_invoices_no_delete
      BEFORE DELETE ON sales_invoices
      BEGIN
        SELECT RAISE(ABORT, 'sales_invoices records cannot be deleted.');
      END;

      CREATE TRIGGER trg_sales_invoices_immutable
      BEFORE UPDATE ON sales_invoices
      WHEN OLD.status IN ('rejected', 'cancelled_draft', 'reversed')
        OR (OLD.status = 'approved' AND NEW.status != 'reversed')
      BEGIN
        SELECT RAISE(ABORT, 'Finalized or rejected sales invoice cannot be modified.');
      END;

      -- 8. Sales Invoice Lines (strict 6-pair / 12-pair, integer paisa)
      CREATE TABLE IF NOT EXISTS sales_invoice_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_id INTEGER NOT NULL,
        line_no INTEGER NOT NULL CHECK (line_no >= 1),
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
        packet_count INTEGER NOT NULL CHECK (packet_count > 0),
        total_pairs INTEGER NOT NULL CHECK (
          (packing_type = '6-pair' AND total_pairs = packet_count * 6) OR
          (packing_type = '12-pair' AND total_pairs = packet_count * 12)
        ),
        catalog_rate_paisa INTEGER NOT NULL CHECK (catalog_rate_paisa > 0),
        unit_rate_paisa INTEGER NOT NULL CHECK (unit_rate_paisa > 0),
        line_gross_paisa INTEGER NOT NULL CHECK (line_gross_paisa = total_pairs * unit_rate_paisa),
        line_discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (
          line_discount_paisa >= 0 AND line_discount_paisa <= line_gross_paisa
        ),
        line_net_paisa INTEGER NOT NULL CHECK (line_net_paisa = line_gross_paisa - line_discount_paisa),
        notes TEXT NOT NULL DEFAULT '',
        FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        UNIQUE (invoice_id, line_no)
      );

      -- 9. Sales Invoice Line Size Quantities (frozen snapshot 36-41)
      CREATE TABLE IF NOT EXISTS sales_invoice_line_size_quantities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_line_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        pairs_qty INTEGER NOT NULL CHECK (pairs_qty > 0),
        FOREIGN KEY (invoice_line_id) REFERENCES sales_invoice_lines(id) ON DELETE CASCADE,
        UNIQUE (invoice_line_id, size)
      );

      -- 10. Expand user_permissions delegable-only triggers to allow Phase 10 delegable keys (preserving v6 history)
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view',
        'catalog.view',
        'catalog.create',
        'catalog.edit',
        'stock.view',
        'stock.ledger.view',
        'damaged.view',
        'factory.view',
        'purchase.view',
        'purchase.draft.create',
        'purchase.draft.edit',
        'customer.view',
        'customer.create',
        'customer.edit',
        'sales.invoice.view',
        'sales.invoice.draft.create',
        'sales.invoice.draft.edit',
        'sales.discount.apply',
        'customer_ledger.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view',
        'catalog.view',
        'catalog.create',
        'catalog.edit',
        'stock.view',
        'stock.ledger.view',
        'damaged.view',
        'factory.view',
        'purchase.view',
        'purchase.draft.create',
        'purchase.draft.edit',
        'customer.view',
        'customer.create',
        'customer.edit',
        'sales.invoice.view',
        'sales.invoice.draft.create',
        'sales.invoice.draft.edit',
        'sales.discount.apply',
        'customer_ledger.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 8,
    name: 'create_customer_receipts_schema',
    beforeSql: (db) => {
      const triggers = db
        .prepare(
          `SELECT name, sql FROM sqlite_master
           WHERE type = 'trigger' AND sql LIKE '%customer_ledger_entries%' AND tbl_name != 'customer_ledger_entries'`
        )
        .all() as Array<{ name: string; sql: string }>
      ;(globalThis as Record<string, unknown>).__v8SavedTriggers = triggers
      for (const t of triggers) {
        db.exec(`DROP TRIGGER IF EXISTS "${t.name.replace(/"/g, '""')}";`)
      }
    },
    afterSql: (db) => {
      const triggers = ((globalThis as Record<string, unknown>).__v8SavedTriggers ?? []) as Array<{
        name: string
        sql: string
      }>
      delete (globalThis as Record<string, unknown>).__v8SavedTriggers
      for (const t of triggers) {
        db.exec(t.sql)
      }
    },
    sql: `
      -- 1. Rebuild customer_ledger_entries to add receipt/reversal/advance entry_type & source_type
      CREATE TABLE IF NOT EXISTS customer_ledger_entries_v8 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        idempotency_key TEXT NOT NULL UNIQUE,
        customer_id INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        entry_type TEXT NOT NULL CHECK (
          entry_type IN (
            'opening_balance',
            'opening_balance_reversal',
            'sales_invoice',
            'sales_invoice_reversal',
            'historical_sale',
            'historical_receipt',
            'historical_adjustment',
            'historical_reversal',
            'customer_receipt',
            'customer_receipt_reversal',
            'customer_advance_applied'
          )
        ),
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        description TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK (
          source_type IN (
            'customer_opening_balance',
            'sales_invoice',
            'historical_import',
            'customer_receipt',
            'customer_advance_allocation'
          )
        ),
        source_id INTEGER NOT NULL,
        source_ref TEXT NOT NULL,
        origin_kind TEXT NOT NULL CHECK (origin_kind IN ('opening', 'historical', 'system')),
        reversal_of_entry_id INTEGER NULL UNIQUE,
        import_batch_id INTEGER NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_entry_id) REFERENCES customer_ledger_entries_v8(id) ON DELETE RESTRICT,
        FOREIGN KEY (import_batch_id) REFERENCES customer_import_batches(id) ON DELETE RESTRICT
      );

      INSERT INTO customer_ledger_entries_v8 (
        id, entry_no, idempotency_key, customer_id, entry_date, entry_type,
        direction, amount_paisa, description, source_type, source_id, source_ref,
        origin_kind, reversal_of_entry_id, import_batch_id,
        created_by_id, created_by_name, created_by_role, created_at
      )
      SELECT
        id, entry_no, idempotency_key, customer_id, entry_date, entry_type,
        direction, amount_paisa, description, source_type, source_id, source_ref,
        origin_kind, reversal_of_entry_id, import_batch_id,
        created_by_id, created_by_name, created_by_role, created_at
      FROM customer_ledger_entries;

      DROP TABLE customer_ledger_entries;
      ALTER TABLE customer_ledger_entries_v8 RENAME TO customer_ledger_entries;

      CREATE INDEX IF NOT EXISTS idx_cust_ledger_customer_date ON customer_ledger_entries(customer_id, entry_date, origin_kind, id);
      CREATE INDEX IF NOT EXISTS idx_cust_ledger_source ON customer_ledger_entries(source_type, source_id);

      CREATE TRIGGER trg_cle_no_update
      BEFORE UPDATE ON customer_ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'customer_ledger_entries is immutable.');
      END;

      CREATE TRIGGER trg_cle_no_delete
      BEFORE DELETE ON customer_ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'customer_ledger_entries is immutable.');
      END;

      -- 2. Customer Receipts
      CREATE TABLE IF NOT EXISTS customer_receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        customer_id INTEGER NOT NULL,
        receipt_date TEXT NOT NULL,
        payment_method TEXT NOT NULL CHECK (
          payment_method IN ('cash', 'bank_transfer', 'jazzcash', 'easypaisa', 'cheque')
        ),
        reference_no TEXT NOT NULL DEFAULT '',
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        allocated_paisa INTEGER NOT NULL DEFAULT 0 CHECK (allocated_paisa >= 0 AND allocated_paisa <= amount_paisa),
        unallocated_advance_paisa INTEGER NOT NULL DEFAULT 0 CHECK (unallocated_advance_paisa >= 0 AND allocated_paisa + unallocated_advance_paisa = amount_paisa),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (
          status IN ('draft', 'pending_clearance', 'posted', 'bounced', 'cancelled', 'reversed')
        ),
        notes TEXT NOT NULL DEFAULT '',
        ledger_entry_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_reason TEXT NULL,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_cust_receipts_customer ON customer_receipts(customer_id, receipt_date);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_cust_receipt_ref
        ON customer_receipts(payment_method, reference_no COLLATE NOCASE)
        WHERE reference_no != '' AND status NOT IN ('cancelled', 'bounced', 'reversed');

      -- 3. Customer Receipt Allocations (1 receipt -> 1..N approved invoices)
      CREATE TABLE IF NOT EXISTS customer_receipt_allocations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt_id INTEGER NOT NULL,
        invoice_id INTEGER NOT NULL,
        allocated_paisa INTEGER NOT NULL CHECK (allocated_paisa > 0),
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        created_at TEXT NOT NULL,
        FOREIGN KEY (receipt_id) REFERENCES customer_receipts(id) ON DELETE RESTRICT,
        FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_cust_rcpt_alloc_inv ON customer_receipt_allocations(invoice_id, status);

      -- 4. Customer Cheques & Immutable Event History
      CREATE TABLE IF NOT EXISTS customer_cheques (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt_id INTEGER NOT NULL UNIQUE,
        customer_id INTEGER NOT NULL,
        cheque_no TEXT NOT NULL,
        bank_name TEXT NOT NULL,
        cheque_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        status TEXT NOT NULL DEFAULT 'issued_pending' CHECK (
          status IN ('issued_pending', 'cleared', 'bounced', 'cancelled')
        ),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (receipt_id) REFERENCES customer_receipts(id) ON DELETE RESTRICT,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS customer_cheque_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cheque_id INTEGER NOT NULL,
        from_status TEXT NULL,
        to_status TEXT NOT NULL CHECK (to_status IN ('issued_pending', 'cleared', 'bounced', 'cancelled')),
        event_date TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (cheque_id) REFERENCES customer_cheques(id) ON DELETE RESTRICT
      );
      CREATE TRIGGER trg_cust_cheque_events_no_update
      BEFORE UPDATE ON customer_cheque_events
      BEGIN SELECT RAISE(ABORT, 'customer_cheque_events is immutable.'); END;
      CREATE TRIGGER trg_cust_cheque_events_no_delete
      BEFORE DELETE ON customer_cheque_events
      BEGIN SELECT RAISE(ABORT, 'customer_cheque_events is immutable.'); END;

      -- 5. Customer Advance Allocations (apply unallocated receipt advance to invoice)
      CREATE TABLE IF NOT EXISTS customer_advance_allocations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER NOT NULL,
        source_receipt_id INTEGER NOT NULL,
        invoice_id INTEGER NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        allocation_date TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (source_receipt_id) REFERENCES customer_receipts(id) ON DELETE RESTRICT,
        FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT
      );

      -- 6. Expand user_permissions delegable-only triggers for Phase 11 keys
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 9,
    name: 'create_cash_bank_schema',
    sql: `
      -- 1. Financial Accounts (Cash, Multiple Banks, JazzCash, Easypaisa)
      CREATE TABLE IF NOT EXISTS financial_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank', 'jazzcash', 'easypaisa')),
        account_name TEXT NOT NULL,
        bank_name TEXT NOT NULL DEFAULT '',
        account_number TEXT NOT NULL DEFAULT '',
        iban TEXT NOT NULL DEFAULT '',
        branch TEXT NOT NULL DEFAULT '',
        allow_negative INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative IN (0, 1)),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- 2. Immutable Account Ledger Entries (Integer Paisa)
      CREATE TABLE IF NOT EXISTS financial_ledger_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        entry_type TEXT NOT NULL CHECK (
          entry_type IN (
            'opening_balance',
            'receipt_voucher',
            'payment_voucher',
            'bank_deposit',
            'bank_withdrawal',
            'transfer_in',
            'transfer_out',
            'expense',
            'customer_receipt_in',
            'factory_payment_out',
            'reversal'
          )
        ),
        source_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        reference_no TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        reversal_of_entry_id INTEGER NULL UNIQUE,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_fin_ledger_acct_date ON financial_ledger_entries(account_id, entry_date, id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_ledger_source_once
        ON financial_ledger_entries(source_type, source_id, entry_type)
        WHERE source_type IN ('opening_balance', 'voucher', 'expense', 'customer_receipt', 'factory_payment');

      CREATE TRIGGER trg_fin_ledger_no_update
      BEFORE UPDATE ON financial_ledger_entries
      BEGIN SELECT RAISE(ABORT, 'financial_ledger_entries is immutable.'); END;
      CREATE TRIGGER trg_fin_ledger_no_delete
      BEFORE DELETE ON financial_ledger_entries
      BEGIN SELECT RAISE(ABORT, 'financial_ledger_entries is immutable.'); END;

      -- 3. Opening Balances (Owner-only, one active opening balance per account)
      CREATE TABLE IF NOT EXISTS financial_opening_balances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        as_of_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa >= 0),
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        ledger_entry_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_opening_active_acct
        ON financial_opening_balances(account_id)
        WHERE status = 'posted';

      -- 4. Expense Categories
      CREATE TABLE IF NOT EXISTS expense_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL
      );

      -- 5. Vouchers & Business Expenses
      CREATE TABLE IF NOT EXISTS financial_vouchers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        voucher_no TEXT NOT NULL UNIQUE,
        voucher_type TEXT NOT NULL CHECK (
          voucher_type IN ('receipt_voucher', 'payment_voucher', 'bank_deposit', 'bank_withdrawal', 'expense')
        ),
        voucher_date TEXT NOT NULL,
        account_id INTEGER NOT NULL,
        counterparty_name TEXT NOT NULL DEFAULT '',
        expense_category_id INTEGER NULL,
        reference_no TEXT NOT NULL DEFAULT '',
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'reversed', 'cancelled')),
        ledger_entry_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_voucher_ref
        ON financial_vouchers(voucher_type, account_id, reference_no COLLATE NOCASE)
        WHERE reference_no != '' AND status = 'posted';

      -- 6. Atomic Transfers Between Cash/Bank/Wallet Accounts
      CREATE TABLE IF NOT EXISTS financial_transfers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transfer_no TEXT NOT NULL UNIQUE,
        transfer_date TEXT NOT NULL,
        from_account_id INTEGER NOT NULL,
        to_account_id INTEGER NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        reference_no TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        out_ledger_entry_id INTEGER NOT NULL UNIQUE,
        in_ledger_entry_id INTEGER NOT NULL UNIQUE,
        reversal_out_entry_id INTEGER NULL UNIQUE,
        reversal_in_entry_id INTEGER NULL UNIQUE,
        reversal_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        CHECK (from_account_id != to_account_id),
        FOREIGN KEY (from_account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (to_account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (out_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (in_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_out_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_in_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT
      );

      -- 7. External Links (Customer Receipts & Factory Payments -> Financial Account, STRICTLY ONCE)
      CREATE TABLE IF NOT EXISTS financial_external_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        link_type TEXT NOT NULL CHECK (link_type IN ('customer_receipt', 'factory_payment')),
        external_id INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        linked_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        ledger_entry_id INTEGER NOT NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(link_type, external_id),
        FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT
      );

      -- 8. Daily Cash Closing & Physical Reconciliation
      CREATE TABLE IF NOT EXISTS daily_cash_closings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        closing_date TEXT NOT NULL,
        system_opening_paisa INTEGER NOT NULL,
        total_in_paisa INTEGER NOT NULL CHECK (total_in_paisa >= 0),
        total_out_paisa INTEGER NOT NULL CHECK (total_out_paisa >= 0),
        expected_closing_paisa INTEGER NOT NULL,
        physical_counted_paisa INTEGER NOT NULL CHECK (physical_counted_paisa >= 0),
        variance_paisa INTEGER NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        closed_by_id TEXT NOT NULL,
        closed_by_name TEXT NOT NULL,
        closed_at TEXT NOT NULL,
        UNIQUE(account_id, closing_date),
        FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT
      );

      -- 9. Bank Reconciliations & Matched Entry Items
      CREATE TABLE IF NOT EXISTS bank_reconciliations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        statement_date TEXT NOT NULL,
        statement_ref TEXT NOT NULL,
        statement_closing_paisa INTEGER NOT NULL,
        book_closing_paisa INTEGER NOT NULL,
        difference_paisa INTEGER NOT NULL,
        matched_count INTEGER NOT NULL DEFAULT 0,
        unmatched_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed')),
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(account_id, statement_ref COLLATE NOCASE),
        FOREIGN KEY (account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS bank_reconciliation_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reconciliation_id INTEGER NOT NULL,
        ledger_entry_id INTEGER NOT NULL UNIQUE,
        matched_at TEXT NOT NULL,
        FOREIGN KEY (reconciliation_id) REFERENCES bank_reconciliations(id) ON DELETE RESTRICT,
        FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT
      );

      -- 10. Expand user_permissions delegable-only triggers for Phase 12 keys
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `,
    afterSql: (db) => {
      const now = new Date().toISOString()
      db.prepare(
        `INSERT OR IGNORE INTO financial_accounts
         (code, account_type, account_name, bank_name, account_number, iban, branch, allow_negative, is_active, is_default, created_at, updated_at)
         VALUES ('CASH-MAIN', 'cash', 'Main Cash Register', '', '', '', '', 0, 1, 1, ?, ?)`
      ).run(now, now)

      const insertCat = db.prepare(
        `INSERT OR IGNORE INTO expense_categories (code, name, is_active, created_at) VALUES (?, ?, 1, ?)`
      )
      for (const [code, name] of [
        ['RENT', 'Shop / Warehouse Rent'],
        ['UTILITIES', 'Electricity & Utilities'],
        ['CARGO', 'Cargo & Delivery Charges'],
        ['OFFICE', 'Tea, Refreshment & Office'],
        ['MAINTENANCE', 'Repairs & Maintenance'],
        ['MISC', 'Miscellaneous Expense']
      ]) {
        insertCat.run(code, name, now)
      }
    }
  },
  {
    version: 10,
    name: 'create_raw_materials_schema',
    sql: `
      -- 1. Configurable Raw Material Categories (Sole, Upper, Tie, Baker, Owner-defined)
      CREATE TABLE IF NOT EXISTS raw_material_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL
      );

      -- 2. Raw Material Catalog (quantities in milli-units, WAC cost in integer paisa)
      CREATE TABLE IF NOT EXISTS raw_materials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        category_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        base_unit TEXT NOT NULL CHECK (base_unit IN ('pcs', 'pair', 'dozen', 'meter', 'yard', 'kg', 'gram', 'sheet', 'roll', 'liter')),
        specification TEXT NOT NULL DEFAULT '',
        variant TEXT NOT NULL DEFAULT '',
        reorder_threshold_milli INTEGER NOT NULL DEFAULT 0 CHECK (reorder_threshold_milli >= 0),
        avg_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (avg_cost_paisa >= 0),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (category_id) REFERENCES raw_material_categories(id) ON DELETE RESTRICT
      );

      -- 3. Raw Material Suppliers (vendor directory ONLY — factories/artisans remain unified in factories.id)
      CREATE TABLE IF NOT EXISTS raw_material_suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL
      );

      -- 4. Raw Material Purchases & Goods Receiving
      CREATE TABLE IF NOT EXISTS raw_material_purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_no TEXT NOT NULL UNIQUE,
        supplier_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        purchase_date TEXT NOT NULL,
        reference_no TEXT NOT NULL,
        total_amount_paisa INTEGER NOT NULL CHECK (total_amount_paisa >= 0),
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(supplier_id, reference_no COLLATE NOCASE),
        FOREIGN KEY (supplier_id) REFERENCES raw_material_suppliers(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS raw_material_purchase_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL,
        material_id INTEGER NOT NULL,
        qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
        unit_cost_paisa INTEGER NOT NULL CHECK (unit_cost_paisa >= 0),
        line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
        FOREIGN KEY (purchase_id) REFERENCES raw_material_purchases(id) ON DELETE RESTRICT,
        FOREIGN KEY (material_id) REFERENCES raw_materials(id) ON DELETE RESTRICT
      );

      -- 5. Traceable Material Issue to Unified Factory (factories.id)
      CREATE TABLE IF NOT EXISTS raw_material_factory_issues (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        issue_no TEXT NOT NULL UNIQUE,
        material_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        design_id INTEGER NULL,
        work_order_ref TEXT NOT NULL DEFAULT '',
        issue_date TEXT NOT NULL,
        reference_no TEXT NOT NULL,
        issued_qty_milli INTEGER NOT NULL CHECK (issued_qty_milli > 0),
        returned_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (returned_qty_milli >= 0),
        consumed_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (consumed_qty_milli >= 0),
        wastage_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (wastage_qty_milli >= 0),
        unit_cost_paisa INTEGER NOT NULL CHECK (unit_cost_paisa >= 0),
        issued_value_paisa INTEGER NOT NULL CHECK (issued_value_paisa >= 0),
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reconciled')),
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        CHECK (returned_qty_milli + consumed_qty_milli + wastage_qty_milli <= issued_qty_milli),
        UNIQUE(factory_id, material_id, reference_no COLLATE NOCASE),
        FOREIGN KEY (material_id) REFERENCES raw_materials(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT
      );

      -- 6. Immutable Raw Material Stock Ledger
      CREATE TABLE IF NOT EXISTS raw_material_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        material_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        factory_id INTEGER NULL,
        design_id INTEGER NULL,
        issue_id INTEGER NULL,
        movement_date TEXT NOT NULL,
        movement_type TEXT NOT NULL CHECK (
          movement_type IN (
            'opening',
            'purchase_receive',
            'issue_to_factory',
            'return_from_factory',
            'consumption',
            'wastage',
            'adjustment_in',
            'adjustment_out'
          )
        ),
        qty_delta_milli INTEGER NOT NULL,
        unit_cost_paisa INTEGER NOT NULL CHECK (unit_cost_paisa >= 0),
        total_cost_paisa INTEGER NOT NULL CHECK (total_cost_paisa >= 0),
        reference_no TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (material_id) REFERENCES raw_materials(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (issue_id) REFERENCES raw_material_factory_issues(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_rm_ledger_mat_loc ON raw_material_ledger(material_id, location_id);
      CREATE INDEX IF NOT EXISTS idx_rm_ledger_factory ON raw_material_ledger(factory_id, movement_date);

      CREATE TRIGGER trg_rm_ledger_no_update
      BEFORE UPDATE ON raw_material_ledger
      BEGIN SELECT RAISE(ABORT, 'raw_material_ledger is immutable.'); END;
      CREATE TRIGGER trg_rm_ledger_no_delete
      BEFORE DELETE ON raw_material_ledger
      BEGIN SELECT RAISE(ABORT, 'raw_material_ledger is immutable.'); END;

      -- 7. Expand user_permissions delegable-only triggers for Phase 13 keys
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `,
    afterSql: (db) => {
      const now = new Date().toISOString()
      const ins = db.prepare(
        `INSERT OR IGNORE INTO raw_material_categories (code, name, is_active, created_at) VALUES (?, ?, 1, ?)`
      )
      for (const [code, name] of [
        ['SOLE', 'Sole'],
        ['UPPER', 'Upper'],
        ['TIE', 'Tie'],
        ['BAKER', 'Baker'],
        ['OTHER', 'Other Material']
      ]) {
        ins.run(code, name, now)
      }
    }
  },
  {
    version: 11,
    name: 'create_production_schema',
    sql: `
      -- 1. Production / Work Orders (strictly unified factories.id & strict 6/12-pair packing)
      CREATE TABLE IF NOT EXISTS production_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_no TEXT NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
        planned_packets INTEGER NOT NULL CHECK (planned_packets > 0),
        planned_pairs INTEGER NOT NULL CHECK (planned_pairs > 0),
        received_packets INTEGER NOT NULL DEFAULT 0 CHECK (received_packets >= 0 AND received_packets <= planned_packets),
        received_pairs INTEGER NOT NULL DEFAULT 0 CHECK (received_pairs >= 0 AND received_pairs <= planned_pairs),
        labor_rate_per_pair_paisa INTEGER NOT NULL DEFAULT 0 CHECK (labor_rate_per_pair_paisa >= 0),
        order_date TEXT NOT NULL,
        expected_completion_date TEXT NULL,
        status TEXT NOT NULL DEFAULT 'in_production' CHECK (
          status IN ('draft', 'in_production', 'partially_received', 'completed', 'cancelled')
        ),
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_prod_orders_factory ON production_orders(factory_id, order_date);

      -- 2. Owner-Configurable BOM / Material Requirements per Work Order
      CREATE TABLE IF NOT EXISTS production_order_boms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        material_id INTEGER NOT NULL,
        qty_per_pair_milli INTEGER NOT NULL CHECK (qty_per_pair_milli > 0),
        planned_qty_milli INTEGER NOT NULL CHECK (planned_qty_milli > 0),
        unit_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paisa >= 0),
        UNIQUE(order_id, material_id),
        FOREIGN KEY (order_id) REFERENCES production_orders(id) ON DELETE RESTRICT,
        FOREIGN KEY (material_id) REFERENCES raw_materials(id) ON DELETE RESTRICT
      );

      -- 3. Links Phase 13 Raw Material Factory Issues to Production Orders (each issue linked once)
      CREATE TABLE IF NOT EXISTS production_material_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        issue_id INTEGER NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        FOREIGN KEY (order_id) REFERENCES production_orders(id) ON DELETE RESTRICT,
        FOREIGN KEY (issue_id) REFERENCES raw_material_factory_issues(id) ON DELETE RESTRICT
      );

      -- 4. Traceable Finished-Goods Receipts (strict complete packets + unique stock_tx_id)
      CREATE TABLE IF NOT EXISTS production_finished_receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt_no TEXT NOT NULL UNIQUE,
        order_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        receipt_date TEXT NOT NULL,
        packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
        packet_count INTEGER NOT NULL CHECK (packet_count > 0),
        total_pairs INTEGER NOT NULL CHECK (total_pairs > 0),
        stock_tx_id INTEGER NOT NULL UNIQUE,
        labor_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (labor_cost_paisa >= 0),
        material_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (material_cost_paisa >= 0),
        total_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_paisa >= 0),
        unit_cost_per_pair_paisa INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_per_pair_paisa >= 0),
        reference_no TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(order_id, reference_no COLLATE NOCASE),
        FOREIGN KEY (order_id) REFERENCES production_orders(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (stock_tx_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT
      );

      -- 5. Approved Production Cost Records (Labor / Material Deduction / Other Cost)
      CREATE TABLE IF NOT EXISTS production_cost_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        cost_type TEXT NOT NULL CHECK (cost_type IN ('labor', 'material_deduction', 'other_cost')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        effective_date TEXT NOT NULL,
        reference_no TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'reversed')),
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(order_id, cost_type, reference_no COLLATE NOCASE),
        FOREIGN KEY (order_id) REFERENCES production_orders(id) ON DELETE RESTRICT
      );

      -- 6. Expand user_permissions delegable-only triggers for Phase 14 keys
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 12,
    name: 'create_customer_claims_schema',
    sql: `
      -- 1. Customer Claims Header (defective-goods exception workflow; NEVER enters sellable stock)
      CREATE TABLE IF NOT EXISTS customer_claims (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_no TEXT NOT NULL UNIQUE,
        customer_id INTEGER NOT NULL,
        claim_date TEXT NOT NULL,
        reference_no TEXT NOT NULL,
        evidence_note TEXT NOT NULL DEFAULT '',
        total_pairs INTEGER NOT NULL CHECK (total_pairs > 0),
        total_claim_paisa INTEGER NOT NULL CHECK (total_claim_paisa > 0),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected', 'returned_to_factory')),
        rejection_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        UNIQUE(customer_id, reference_no COLLATE NOCASE),
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT
      );

      -- 2. Individual Defective Pair Records (1, 2, 3+ pairs from mixed designs/factories)
      CREATE TABLE IF NOT EXISTS customer_claim_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id INTEGER NOT NULL,
        invoice_id INTEGER NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        factory_id INTEGER NULL,
        factory_confirmed_by_owner INTEGER NOT NULL DEFAULT 0 CHECK (factory_confirmed_by_owner IN (0, 1)),
        defect_reason TEXT NOT NULL,
        claim_amount_paisa INTEGER NOT NULL CHECK (claim_amount_paisa > 0),
        routing_decision TEXT NOT NULL DEFAULT 'return_to_factory' CHECK (
          routing_decision IN ('pending', 'return_to_factory', 'repair', 'rejected')
        ),
        factory_deduction_id INTEGER NULL,
        factory_ledger_entry_id INTEGER NULL,
        return_id INTEGER NULL,
        FOREIGN KEY (claim_id) REFERENCES customer_claims(id) ON DELETE RESTRICT,
        FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_deduction_id) REFERENCES factory_deductions(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_claim_items_claim ON customer_claim_items(claim_id);
      CREATE INDEX IF NOT EXISTS idx_claim_items_factory ON customer_claim_items(factory_id, routing_decision);

      -- 3. Physical Return-to-Factory Dispatch & Acknowledgement
      CREATE TABLE IF NOT EXISTS customer_claim_factory_returns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        return_no TEXT NOT NULL UNIQUE,
        claim_id INTEGER NOT NULL,
        factory_id INTEGER NOT NULL,
        dispatch_date TEXT NOT NULL,
        challan_ref TEXT NOT NULL,
        pair_count INTEGER NOT NULL CHECK (pair_count > 0),
        status TEXT NOT NULL DEFAULT 'dispatched' CHECK (status IN ('dispatched', 'acknowledged')),
        acknowledged_date TEXT NULL,
        acknowledged_by_note TEXT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(claim_id, factory_id),
        FOREIGN KEY (claim_id) REFERENCES customer_claims(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT
      );

      -- 4. Expand user_permissions delegable-only triggers for Phase 15 keys
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 13,
    name: 'create_repairs_schema',
    sql: `
      -- 1. Repair Cases (factory always pays repair cost; repaired shoes return directly to customer; NEVER enters sellable stock)
      CREATE TABLE IF NOT EXISTS repair_cases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        repair_no TEXT NOT NULL UNIQUE,
        claim_item_id INTEGER NULL UNIQUE,
        customer_id INTEGER NOT NULL,
        invoice_id INTEGER NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
        factory_id INTEGER NOT NULL,
        defect_description TEXT NOT NULL,
        repair_instructions TEXT NOT NULL DEFAULT '',
        evidence_note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'created' CHECK (
          status IN (
            'created',
            'sent_to_factory',
            'received_by_factory',
            'in_progress',
            'repaired',
            'qc_passed',
            'returned_to_customer',
            'failed',
            'resolved_via_claim'
          )
        ),
        due_date TEXT NULL,
        repair_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (repair_cost_paisa >= 0),
        cost_approved INTEGER NOT NULL DEFAULT 0 CHECK (cost_approved IN (0, 1)),
        factory_deduction_id INTEGER NULL UNIQUE,
        factory_ledger_entry_id INTEGER NULL UNIQUE,
        customer_returned_date TEXT NULL,
        customer_ack_note TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (claim_item_id) REFERENCES customer_claim_items(id) ON DELETE RESTRICT,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_deduction_id) REFERENCES factory_deductions(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_repair_cases_factory ON repair_cases(factory_id, status);

      -- 2. Immutable Repair Status Event History
      CREATE TABLE IF NOT EXISTS repair_case_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        repair_id INTEGER NOT NULL,
        from_status TEXT NULL,
        to_status TEXT NOT NULL,
        event_date TEXT NOT NULL,
        handover_ref TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (repair_id) REFERENCES repair_cases(id) ON DELETE RESTRICT
      );
      CREATE TRIGGER trg_repair_events_no_update
      BEFORE UPDATE ON repair_case_events
      BEGIN SELECT RAISE(ABORT, 'repair_case_events is immutable.'); END;
      CREATE TRIGGER trg_repair_events_no_delete
      BEFORE DELETE ON repair_case_events
      BEGIN SELECT RAISE(ABORT, 'repair_case_events is immutable.'); END;

      -- 3. Expand user_permissions delegable-only triggers for Phase 16
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create',
        'repair.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create',
        'repair.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 14,
    name: 'create_clearance_schema',
    sql: `
      -- 1. Controlled Clearance Sales (strict 6/12-pair packing ONLY; recovery = max(0, cost - clearance))
      CREATE TABLE IF NOT EXISTS clearance_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        clearance_no TEXT NOT NULL UNIQUE,
        factory_id INTEGER NOT NULL,
        design_id INTEGER NOT NULL,
        color_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
        packet_count INTEGER NOT NULL CHECK (packet_count > 0),
        total_pairs INTEGER NOT NULL CHECK (total_pairs > 0),
        original_cost_per_pair_paisa INTEGER NOT NULL CHECK (original_cost_per_pair_paisa > 0),
        clearance_price_per_pair_paisa INTEGER NOT NULL CHECK (clearance_price_per_pair_paisa > 0),
        total_purchase_cost_paisa INTEGER NOT NULL CHECK (total_purchase_cost_paisa > 0),
        total_clearance_sale_paisa INTEGER NOT NULL CHECK (total_clearance_sale_paisa > 0),
        factory_recovery_paisa INTEGER NOT NULL CHECK (factory_recovery_paisa >= 0),
        clearance_date TEXT NOT NULL,
        reference_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        reason TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'reversed', 'cancelled')),
        stock_tx_id INTEGER NULL UNIQUE,
        reversal_stock_tx_id INTEGER NULL UNIQUE,
        factory_deduction_id INTEGER NULL UNIQUE,
        factory_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE RESTRICT,
        FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
        FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
        FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
        FOREIGN KEY (stock_tx_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_stock_tx_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_deduction_id) REFERENCES factory_deductions(id) ON DELETE RESTRICT,
        FOREIGN KEY (factory_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_ledger_entry_id) REFERENCES factory_ledger_entries(id) ON DELETE RESTRICT
      );

      -- 2. Expand user_permissions delegable-only triggers for Phase 17
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create',
        'repair.view',
        'clearance.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create',
        'repair.view',
        'clearance.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 15,
    name: 'create_delivery_schema',
    sql: `
      -- 1. Delivery Person Master
      CREATE TABLE IF NOT EXISTS delivery_persons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        vehicle_info TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL
      );

      -- 2. Delivery Jobs (strictly approved sales_invoices ONLY; UNIQUE invoice_id prevents duplicate dispatch)
      CREATE TABLE IF NOT EXISTS delivery_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_no TEXT NOT NULL UNIQUE,
        invoice_id INTEGER NOT NULL UNIQUE,
        customer_id INTEGER NOT NULL,
        delivery_person_id INTEGER NULL,
        address TEXT NOT NULL,
        contact_phone TEXT NOT NULL,
        instructions TEXT NOT NULL DEFAULT '',
        promised_date TEXT NOT NULL,
        delivery_charge_paisa INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge_paisa >= 0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (
          status IN ('pending', 'assigned', 'dispatched', 'delivered', 'partially_delivered', 'failed', 'returned')
        ),
        dispatched_at TEXT NULL,
        delivered_at TEXT NULL,
        receiver_name TEXT NULL,
        evidence_note TEXT NULL,
        failure_reason TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
        FOREIGN KEY (delivery_person_id) REFERENCES delivery_persons(id) ON DELETE RESTRICT
      );

      -- 3. Immutable Delivery Event History
      CREATE TABLE IF NOT EXISTS delivery_job_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL,
        from_status TEXT NULL,
        to_status TEXT NOT NULL,
        event_date TEXT NOT NULL,
        handover_ref TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (job_id) REFERENCES delivery_jobs(id) ON DELETE RESTRICT
      );
      CREATE TRIGGER trg_delivery_events_no_update
      BEFORE UPDATE ON delivery_job_events
      BEGIN SELECT RAISE(ABORT, 'delivery_job_events is immutable.'); END;
      CREATE TRIGGER trg_delivery_events_no_delete
      BEFORE DELETE ON delivery_job_events
      BEGIN SELECT RAISE(ABORT, 'delivery_job_events is immutable.'); END;

      -- 4. Expand user_permissions delegable-only triggers for Phase 18
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_insert;
      DROP TRIGGER IF EXISTS trg_user_permissions_delegable_only_update;

      CREATE TRIGGER trg_user_permissions_delegable_only_insert
      BEFORE INSERT ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create',
        'repair.view',
        'clearance.view',
        'delivery.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;

      CREATE TRIGGER trg_user_permissions_delegable_only_update
      BEFORE UPDATE OF permission_key ON user_permissions
      WHEN NEW.permission_key NOT IN (
        'dashboard.view', 'catalog.view', 'catalog.create', 'catalog.edit',
        'stock.view', 'stock.ledger.view', 'damaged.view', 'factory.view',
        'purchase.view', 'purchase.draft.create', 'purchase.draft.edit',
        'customer.view', 'customer.create', 'customer.edit',
        'sales.invoice.view', 'sales.invoice.draft.create', 'sales.invoice.draft.edit',
        'sales.discount.apply', 'customer_ledger.view',
        'customer_receipt.view', 'customer_receipt.draft.create',
        'cash_bank.view', 'cash_bank.voucher.draft',
        'raw_material.view', 'raw_material.draft',
        'production.view',
        'customer_claim.view', 'customer_claim.create',
        'repair.view',
        'clearance.view',
        'delivery.view'
      )
      BEGIN
        SELECT RAISE(ABORT, 'Non-delegable Owner-only permission cannot be assigned.');
      END;
    `
  },
  {
    version: 16,
    name: 'phase_29_1_staff_payroll_foundation',
    sql: `
      -- 1. Staff & Payroll Settings singleton (monthly divisor fixed at 30; half-day rate starts UNCONFIGURED / NULL)
      CREATE TABLE IF NOT EXISTS staff_payroll_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        monthly_salary_divisor INTEGER NOT NULL DEFAULT 30 CHECK (monthly_salary_divisor = 30),
        half_day_deduction_pct REAL NULL CHECK (
          half_day_deduction_pct IS NULL OR (half_day_deduction_pct >= 0 AND half_day_deduction_pct <= 100)
        ),
        updated_by_id TEXT NULL,
        updated_by_name TEXT NULL,
        updated_at TEXT NULL
      );
      INSERT OR IGNORE INTO staff_payroll_settings (id, monthly_salary_divisor, half_day_deduction_pct)
      VALUES (1, 30, NULL);

      -- 2. Employees master (independent of users login table; optional unique linked_user_id)
      CREATE TABLE IF NOT EXISTS employees (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        full_name TEXT NOT NULL,
        cnic TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        designation TEXT NOT NULL,
        department TEXT NOT NULL DEFAULT 'shop' CHECK (
          department IN ('shop', 'warehouse', 'office', 'delivery', 'other')
        ),
        joining_date TEXT NOT NULL,
        leaving_date TEXT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'terminated')),
        pay_type TEXT NOT NULL DEFAULT 'monthly' CHECK (pay_type IN ('monthly', 'daily', 'weekly')),
        base_salary_paisa INTEGER NOT NULL CHECK (base_salary_paisa >= 0),
        linked_user_id TEXT NULL UNIQUE,
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (linked_user_id) REFERENCES users(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
      CREATE INDEX IF NOT EXISTS idx_employees_department ON employees(department);
      CREATE TRIGGER trg_employees_code_immutable
      BEFORE UPDATE OF employee_code ON employees
      WHEN NEW.employee_code != OLD.employee_code
      BEGIN
        SELECT RAISE(ABORT, 'employee_code is immutable.');
      END;

      -- 3. Immutable employee salary history (no overlapping/ambiguous effective date per employee)
      CREATE TABLE IF NOT EXISTS employee_salary_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL,
        effective_date TEXT NOT NULL,
        pay_type TEXT NOT NULL CHECK (pay_type IN ('monthly', 'daily', 'weekly')),
        base_salary_paisa INTEGER NOT NULL CHECK (base_salary_paisa >= 0),
        reason TEXT NOT NULL,
        approved_by_id TEXT NOT NULL,
        approved_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (employee_id, effective_date),
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_emp_salary_hist_emp_date ON employee_salary_history(employee_id, effective_date);
      CREATE TRIGGER trg_emp_salary_history_no_update
      BEFORE UPDATE ON employee_salary_history
      BEGIN SELECT RAISE(ABORT, 'employee_salary_history is immutable.'); END;
      CREATE TRIGGER trg_emp_salary_history_no_delete
      BEFORE DELETE ON employee_salary_history
      BEGIN SELECT RAISE(ABORT, 'employee_salary_history is immutable.'); END;

      -- 4. Offline daily attendance (strictly Owner-only in service/IPC)
      CREATE TABLE IF NOT EXISTS employee_attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL,
        attendance_date TEXT NOT NULL,
        status TEXT NOT NULL CHECK (
          status IN ('present', 'absent', 'half_day', 'paid_leave', 'unpaid_leave')
        ),
        late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
        overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
        notes TEXT NOT NULL DEFAULT '',
        recorded_by_id TEXT NOT NULL,
        recorded_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (employee_id, attendance_date),
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_emp_attendance_date ON employee_attendance(attendance_date);

      -- 5. Immutable two-bucket employee sub-ledger (salary_payable vs advance_receivable)
      CREATE TABLE IF NOT EXISTS employee_ledger_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        idempotency_key TEXT NOT NULL UNIQUE,
        employee_id INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('salary_payable', 'advance_receivable')),
        entry_type TEXT NOT NULL CHECK (
          entry_type IN (
            'payroll_accrual',
            'advance_disbursed',
            'advance_recovery',
            'bonus',
            'deduction',
            'salary_payment',
            'reversal'
          )
        ),
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        description TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        source_ref TEXT NOT NULL DEFAULT '',
        reversal_of_entry_id INTEGER NULL UNIQUE,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_of_entry_id) REFERENCES employee_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_emp_ledger_emp_bucket ON employee_ledger_entries(employee_id, bucket);
      CREATE INDEX IF NOT EXISTS idx_emp_ledger_source ON employee_ledger_entries(source_type, source_id);
      CREATE TRIGGER trg_emp_ledger_no_update
      BEFORE UPDATE ON employee_ledger_entries
      BEGIN SELECT RAISE(ABORT, 'employee_ledger_entries is immutable.'); END;
      CREATE TRIGGER trg_emp_ledger_no_delete
      BEFORE DELETE ON employee_ledger_entries
      BEGIN SELECT RAISE(ABORT, 'employee_ledger_entries is immutable.'); END;

      -- 6. Payroll runs (partial unique index allows replacement ONLY after full reversal)
      CREATE TABLE IF NOT EXISTS payroll_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        period_year INTEGER NOT NULL CHECK (period_year >= 2020 AND period_year <= 2100),
        period_month INTEGER NOT NULL CHECK (period_month >= 1 AND period_month <= 12),
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'reversed')),
        replaces_run_id INTEGER NULL UNIQUE,
        half_day_deduction_pct_snapshot REAL NULL,
        total_gross_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_gross_paisa >= 0),
        total_overtime_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_overtime_paisa >= 0),
        total_bonus_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_bonus_paisa >= 0),
        total_deduction_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_deduction_paisa >= 0),
        total_advance_recovery_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_advance_recovery_paisa >= 0),
        total_net_payable_paisa INTEGER NOT NULL DEFAULT 0 CHECK (total_net_payable_paisa >= 0),
        approved_by_id TEXT NULL,
        approved_by_name TEXT NULL,
        approved_at TEXT NULL,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        reversal_reason TEXT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (replaces_run_id) REFERENCES payroll_runs(id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_runs_active_period
      ON payroll_runs(period_year, period_month)
      WHERE status IN ('draft', 'approved');

      -- 7. Payroll run lines (immutable snapshot once run is approved)
      CREATE TABLE IF NOT EXISTS payroll_run_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payroll_run_id INTEGER NOT NULL,
        employee_id INTEGER NOT NULL,
        present_days INTEGER NOT NULL DEFAULT 0,
        half_days INTEGER NOT NULL DEFAULT 0,
        absent_days INTEGER NOT NULL DEFAULT 0,
        paid_leave_days INTEGER NOT NULL DEFAULT 0,
        unpaid_leave_days INTEGER NOT NULL DEFAULT 0,
        late_minutes INTEGER NOT NULL DEFAULT 0,
        overtime_minutes INTEGER NOT NULL DEFAULT 0,
        pay_type TEXT NOT NULL CHECK (pay_type IN ('monthly', 'daily', 'weekly')),
        base_salary_paisa INTEGER NOT NULL CHECK (base_salary_paisa >= 0),
        earned_salary_paisa INTEGER NOT NULL CHECK (earned_salary_paisa >= 0),
        half_day_deduction_paisa INTEGER NOT NULL DEFAULT 0 CHECK (half_day_deduction_paisa >= 0),
        overtime_paisa INTEGER NOT NULL DEFAULT 0 CHECK (overtime_paisa >= 0),
        bonus_paisa INTEGER NOT NULL DEFAULT 0 CHECK (bonus_paisa >= 0),
        deduction_paisa INTEGER NOT NULL DEFAULT 0 CHECK (deduction_paisa >= 0),
        advance_recovery_paisa INTEGER NOT NULL DEFAULT 0 CHECK (advance_recovery_paisa >= 0),
        net_payable_paisa INTEGER NOT NULL CHECK (net_payable_paisa >= 0),
        accrual_ledger_entry_id INTEGER NULL UNIQUE,
        recovery_salary_ledger_entry_id INTEGER NULL UNIQUE,
        recovery_advance_ledger_entry_id INTEGER NULL UNIQUE,
        notes TEXT NOT NULL DEFAULT '',
        UNIQUE (payroll_run_id, employee_id),
        FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id) ON DELETE RESTRICT,
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT,
        FOREIGN KEY (accrual_ledger_entry_id) REFERENCES employee_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (recovery_salary_ledger_entry_id) REFERENCES employee_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (recovery_advance_ledger_entry_id) REFERENCES employee_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_payroll_lines_emp ON payroll_run_lines(employee_id);

      -- 8. Employee payments (salary & advance payouts linked to existing financial_accounts / financial_ledger_entries)
      CREATE TABLE IF NOT EXISTS employee_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        employee_id INTEGER NOT NULL,
        payroll_run_id INTEGER NULL,
        payment_kind TEXT NOT NULL CHECK (payment_kind IN ('salary', 'advance')),
        payment_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        financial_account_id INTEGER NOT NULL,
        financial_ledger_entry_id INTEGER NULL UNIQUE,
        employee_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_financial_ledger_entry_id INTEGER NULL UNIQUE,
        reversal_employee_ledger_entry_id INTEGER NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
        reference_no TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        reversal_reason TEXT NULL,
        reversed_by_id TEXT NULL,
        reversed_by_name TEXT NULL,
        reversed_at TEXT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT,
        FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id) ON DELETE RESTRICT,
        FOREIGN KEY (financial_account_id) REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        FOREIGN KEY (financial_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (employee_ledger_entry_id) REFERENCES employee_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_financial_ledger_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
        FOREIGN KEY (reversal_employee_ledger_entry_id) REFERENCES employee_ledger_entries(id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_emp_payments_emp ON employee_payments(employee_id);
      CREATE INDEX IF NOT EXISTS idx_emp_payments_run ON employee_payments(payroll_run_id);
    `
  }
]

export function getAllMigrations(): Migration[] {
  return [...MIGRATIONS]
}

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

    // Invalidate any in-memory authenticated session after database restore
    invalidateSession('database_restored')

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
    const rebuildsStockTx =
      migration.version === 3 ||
      migration.version === 4 ||
      migration.version === 5 ||
      migration.version === 7 ||
      migration.version === 8
    if (rebuildsStockTx) {
      db.pragma('foreign_keys = OFF')
    }
    try {
      const applyTx = db.transaction(() => {
        migration.beforeSql?.(db)
        db.exec(migration.sql)
        migration.afterSql?.(db)
        insertMigration.run(migration.version, migration.name, new Date().toISOString())
      })
      applyTx.immediate()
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
