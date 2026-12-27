import { describe, expect, it } from 'vitest'
import { join, resolve } from 'path'
import { resolveIsolationConfig } from '../src/main/services/isolationConfig'

const PROD_USER_DATA = resolve('C:\\Users\\TestOwner\\AppData\\Roaming\\af-shoes-erp')
const PROD_DOCS = resolve('C:\\Users\\TestOwner\\Documents')

describe('Phase 30.4 — Isolated Test-Mode Path Validation & Guardrails', () => {
  it('preserves production defaults unchanged when no test override is supplied', () => {
    const cfg = resolveIsolationConfig({
      productionUserDataDir: PROD_USER_DATA,
      productionDocumentsDir: PROD_DOCS,
      argv: ['af-shoes-erp.exe'],
      env: {}
    })
    expect(cfg.isTestMode).toBe(false)
    expect(cfg.source).toBe('production-default')
    expect(cfg.dataDir).toBe(PROD_USER_DATA)
    expect(cfg.userDataDir).toBe(PROD_USER_DATA)
    expect(cfg.documentsBackupRoot).toBe(PROD_DOCS)
    expect(cfg.databasePath).toBe(join(PROD_USER_DATA, 'af-shoes-erp.sqlite'))
  })

  it('redirects userData, dataDir, databasePath, and backup root when AF_ERP_DATA_DIR is explicitly set', () => {
    const iso = resolve('C:\\AFERP_PHASE30_4_TEST_DATA')
    const cfg = resolveIsolationConfig({
      productionUserDataDir: PROD_USER_DATA,
      productionDocumentsDir: PROD_DOCS,
      argv: ['af-shoes-erp.exe'],
      env: { AF_ERP_DATA_DIR: iso }
    })
    expect(cfg.isTestMode).toBe(true)
    expect(cfg.source).toBe('env:AF_ERP_DATA_DIR')
    expect(cfg.dataDir).toBe(iso)
    expect(cfg.userDataDir).toBe(iso)
    expect(cfg.documentsBackupRoot).toBe(join(iso, 'backup-documents'))
    expect(cfg.databasePath).toBe(join(iso, 'af-shoes-erp.sqlite'))
  })

  it('supports --test-data-dir=<path> CLI switch with precedence over env var', () => {
    const cliDir = resolve('C:\\AFERP_CLI_TEST_DATA')
    const envDir = resolve('C:\\AFERP_ENV_TEST_DATA')
    const cfg = resolveIsolationConfig({
      productionUserDataDir: PROD_USER_DATA,
      productionDocumentsDir: PROD_DOCS,
      argv: ['af-shoes-erp.exe', `--test-data-dir=${cliDir}`],
      env: { AF_ERP_DATA_DIR: envDir }
    })
    expect(cfg.isTestMode).toBe(true)
    expect(cfg.source).toBe('arg:--test-data-dir')
    expect(cfg.dataDir).toBe(cliDir)
  })

  it('refuses relative paths and refuses paths equal to, inside, or containing the production directory', () => {
    expect(() =>
      resolveIsolationConfig({
        productionUserDataDir: PROD_USER_DATA,
        productionDocumentsDir: PROD_DOCS,
        argv: [],
        env: { AF_ERP_DATA_DIR: 'relative/path' }
      })
    ).toThrow(/absolute/i)

    expect(() =>
      resolveIsolationConfig({
        productionUserDataDir: PROD_USER_DATA,
        productionDocumentsDir: PROD_DOCS,
        argv: [],
        env: { AF_ERP_DATA_DIR: PROD_USER_DATA }
      })
    ).toThrow(/production data directory/i)

    expect(() =>
      resolveIsolationConfig({
        productionUserDataDir: PROD_USER_DATA,
        productionDocumentsDir: PROD_DOCS,
        argv: [],
        env: { AF_ERP_DATA_DIR: join(PROD_USER_DATA, 'sub') }
      })
    ).toThrow(/inside the production data directory/i)

    expect(() =>
      resolveIsolationConfig({
        productionUserDataDir: PROD_USER_DATA,
        productionDocumentsDir: PROD_DOCS,
        argv: [],
        env: { AF_ERP_DATA_DIR: resolve('C:\\Users\\TestOwner\\AppData\\Roaming') }
      })
    ).toThrow(/contains the production data directory/i)
  })
})
