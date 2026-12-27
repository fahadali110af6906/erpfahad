import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

describe('Phase 30.5 — Comprehensive Audit Remediation Regression Checks', () => {
  it('AUD-004: interactive backup IPC handlers use isolationConfig.documentsBackupRoot instead of app.getPath("documents")', () => {
    const mainSrc = readFileSync(resolve(process.cwd(), 'src/main/index.ts'), 'utf-8')
    const docPathMatches = mainSrc.match(/app\.getPath\(['"]documents['"]\)/g) ?? []
    // Only the initial startup constant capture should call app.getPath('documents')
    expect(docPathMatches.length).toBe(1)
    expect(mainSrc).toContain('getBackupDashboard(dataDirectory, isolationConfig.documentsBackupRoot)')
    expect(mainSrc).toContain('listBackups(dataDirectory, isolationConfig.documentsBackupRoot)')
    expect(mainSrc).toContain('documentsDir: isolationConfig.documentsBackupRoot')
  })

  it('AUD-005: FactoryLedgerTab.vue has zero Electron-unsupported window.prompt() calls', () => {
    const flSrc = readFileSync(
      resolve(process.cwd(), 'src/renderer/src/components/factoryLedger/FactoryLedgerTab.vue'),
      'utf-8'
    )
    expect(flSrc).not.toMatch(/window\.prompt\s*\(/)
    expect(flSrc).toContain('openReasonModal(')
  })

  it('AUD-001: printHtmlDocument hidden BrowserWindow disables JavaScript', () => {
    const psSrc = readFileSync(resolve(process.cwd(), 'src/main/services/printService.ts'), 'utf-8')
    expect(psSrc).toContain(
      'webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false }'
    )
  })

  it('AUD-002: mainWindow denies all popup windows and blocks external navigation', () => {
    const mainSrc = readFileSync(resolve(process.cwd(), 'src/main/index.ts'), 'utf-8')
    expect(mainSrc).not.toContain('shell.openExternal')
    expect(mainSrc).toContain("mainWindow.webContents.on('will-navigate'")
  })

  it('AUD-003: About dialog displays accurate Schema v16', () => {
    const appSrc = readFileSync(resolve(process.cwd(), 'src/renderer/src/App.vue'), 'utf-8')
    expect(appSrc).toContain('Schema v16')
    expect(appSrc).not.toContain('Schema v15')
  })
})
