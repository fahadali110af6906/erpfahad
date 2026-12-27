import { isAbsolute, join, normalize, resolve } from 'path'

export interface ResolvedIsolationConfig {
  isTestMode: boolean
  dataDir: string
  userDataDir: string
  documentsBackupRoot: string
  databasePath: string
  source: 'production-default' | 'env:AF_ERP_DATA_DIR' | 'arg:--test-data-dir'
}

function normalizeForComparison(p: string): string {
  const abs = normalize(resolve(p))
  return process.platform === 'win32' ? abs.toLowerCase() : abs
}

function isSameOrSubpath(candidate: string, base: string): boolean {
  const c = normalizeForComparison(candidate)
  const b = normalizeForComparison(base)
  if (c === b) return true
  const sep = process.platform === 'win32' ? '\\' : '/'
  const prefix = b.endsWith(sep) ? b : b + sep
  return c.startsWith(prefix)
}

export function extractTestDataDirArg(argv: string[]): string | null {
  for (const arg of argv) {
    if (arg.startsWith('--test-data-dir=')) {
      const val = arg.slice('--test-data-dir='.length).trim()
      return val.length > 0 ? val : null
    }
  }
  return null
}

/**
 * Resolves the effective application data directory and enforces strict
 * production-data isolation when explicit test mode is activated via
 * `--test-data-dir=<path>` or `AF_ERP_DATA_DIR`.
 *
 * Production default remains 100% unchanged when neither is supplied.
 */
export function resolveIsolationConfig(params: {
  productionUserDataDir: string
  productionDocumentsDir: string
  argv: string[]
  env: Record<string, string | undefined>
}): ResolvedIsolationConfig {
  const argDir = extractTestDataDirArg(params.argv)
  const envDir = params.env['AF_ERP_DATA_DIR']?.trim() || null
  const requestedRaw = argDir || envDir
  const source: ResolvedIsolationConfig['source'] = argDir
    ? 'arg:--test-data-dir'
    : envDir
      ? 'env:AF_ERP_DATA_DIR'
      : 'production-default'

  if (!requestedRaw) {
    return {
      isTestMode: false,
      dataDir: params.productionUserDataDir,
      userDataDir: params.productionUserDataDir,
      documentsBackupRoot: params.productionDocumentsDir,
      databasePath: join(params.productionUserDataDir, 'af-shoes-erp.sqlite'),
      source
    }
  }

  if (!isAbsolute(requestedRaw)) {
    throw new Error(
      `Isolated test data directory must be an absolute path. Received: "${requestedRaw}".`
    )
  }

  const resolvedTarget = resolve(requestedRaw)

  if (isSameOrSubpath(resolvedTarget, params.productionUserDataDir)) {
    throw new Error(
      `Refusing to start in isolated test mode: requested path "${resolvedTarget}" resolves to or inside the production data directory "${params.productionUserDataDir}".`
    )
  }

  if (isSameOrSubpath(params.productionUserDataDir, resolvedTarget)) {
    throw new Error(
      `Refusing to start in isolated test mode: requested path "${resolvedTarget}" contains the production data directory "${params.productionUserDataDir}".`
    )
  }

  return {
    isTestMode: true,
    dataDir: resolvedTarget,
    userDataDir: resolvedTarget,
    documentsBackupRoot: join(resolvedTarget, 'backup-documents'),
    databasePath: join(resolvedTarget, 'af-shoes-erp.sqlite'),
    source
  }
}
