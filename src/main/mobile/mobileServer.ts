// Mobile access server: optional, OFF by default. Lets the owner use the ERP
// from a phone on the same WiFi (or via Tailscale from outside). Login uses the
// existing ERP user credentials; every data endpoint requires a session token.
// Read-only API (summary, customers/udhaar, invoices, stock) — entries are
// still made on the desktop app, so shop data cannot be corrupted from a phone.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes, timingSafeEqual } from 'crypto'
import { networkInterfaces } from 'os'
import type Database from 'better-sqlite3'
import { verifyLoginCredentials } from '../services/authService'
import { MOBILE_HTML } from './mobileHtml'

export interface MobileSession { username: string; displayName: string; role: string; expiresAt: number }
const sessions = new Map<string, MobileSession>()
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>()
const SESSION_MS = 12 * 60 * 60 * 1000

export function createMobileToken(): string { return randomBytes(32).toString('hex') }
export function isTokenValid(token: string | null, now = Date.now()): MobileSession | null {
  if (!token) return null
  for (const [key, session] of sessions) {
    const a = Buffer.from(key); const b = Buffer.from(token)
    if (a.length === b.length && timingSafeEqual(a, b)) {
      if (session.expiresAt < now) { sessions.delete(key); return null }
      return session
    }
  }
  return null
}
export function registerMobileSession(token: string, s: Omit<MobileSession, 'expiresAt'>): void {
  sessions.set(token, { ...s, expiresAt: Date.now() + SESSION_MS })
}
export function lanAddresses(port: number): string[] {
  const urls: string[] = []
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) urls.push(`http://${net.address}:${port}`)
    }
  }
  return urls
}
function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}
function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c) => { data += c; if (data.length > 65536) req.destroy() })
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')) } catch { resolve({}) } })
    req.on('error', () => resolve({}))
  })
}
function rows(db: Database.Database, sql: string, ...params: unknown[]): Record<string, unknown>[] {
  try { return db.prepare(sql).all(...(params as never[])) as Record<string, unknown>[] } catch { return [] }
}
function pick(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of keys) if (k in row) out[k] = row[k]
  return out
}

export function createMobileServer(getDb: () => Database.Database): Server {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname
    if (path === '/' || path === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(MOBILE_HTML); return
    }
    if (path === '/api/login' && req.method === 'POST') {
      const ip = req.socket.remoteAddress ?? 'unknown'
      const attempt = loginAttempts.get(ip)
      if (attempt && attempt.lockedUntil > Date.now()) {
        sendJson(res, 429, { ok: false, error: 'Too many attempts. Try again in a few minutes.' }); return
      }
      const body = await readBody(req)
      try {
        const user = verifyLoginCredentials(getDb(), { username: body.username, password: body.password })
        loginAttempts.delete(ip)
        const token = createMobileToken()
        registerMobileSession(token, { username: user.username, displayName: user.displayName, role: user.role })
        sendJson(res, 200, { ok: true, token, displayName: user.displayName, role: user.role })
      } catch {
        const next = { count: (attempt?.count ?? 0) + 1, lockedUntil: 0 }
        if (next.count >= 5) { next.lockedUntil = Date.now() + 5 * 60 * 1000; next.count = 0 }
        loginAttempts.set(ip, next)
        sendJson(res, 401, { ok: false, error: 'Invalid username or password.' })
      }
      return
    }
    const auth = req.headers.authorization ?? ''
    const session = isTokenValid(auth.startsWith('Bearer ') ? auth.slice(7) : null)
    if (!session) { sendJson(res, 401, { ok: false, error: 'Login required.' }); return }
    const db = getDb()
    const ownerOnly = () => session.role === 'owner'
    try {
      if (path === '/api/summary') {
        if (!ownerOnly()) { sendJson(res, 403, { ok: false, error: 'Owner only.' }); return }
        const one = (sql: string) => Number((rows(db, sql)[0]?.v as number) ?? 0)
        sendJson(res, 200, { ok: true, data: {
          customers: one('SELECT COUNT(*) v FROM customers'),
          invoices: one('SELECT COUNT(*) v FROM sales_invoices'),
          designs: one('SELECT COUNT(*) v FROM designs'),
          stockPairs: one('SELECT COALESCE(SUM(pairs),0) v FROM stock_balances')
        } }); return
      }
      if (path === '/api/customers') {
        if (!ownerOnly()) { sendJson(res, 403, { ok: false, error: 'Owner only.' }); return }
        const q = `%${url.searchParams.get('q') ?? ''}%`
        const list = rows(db, 'SELECT * FROM customers WHERE customer_name LIKE ? OR shop_name LIKE ? OR city LIKE ? ORDER BY customer_name LIMIT 100', q, q, q)
          .map((r) => pick(r, ['id', 'customer_code', 'customer_name', 'shop_name', 'city', 'phone', 'balance_paisa', 'opening_balance_paisa']))
        sendJson(res, 200, { ok: true, data: list }); return
      }
      if (path === '/api/invoices') {
        if (!ownerOnly()) { sendJson(res, 403, { ok: false, error: 'Owner only.' }); return }
        const list = rows(db, 'SELECT * FROM sales_invoices ORDER BY id DESC LIMIT 50')
          .map((r) => pick(r, ['id', 'invoice_no', 'invoice_number', 'customer_id', 'status', 'total_paisa', 'grand_total_paisa', 'created_at', 'invoice_date']))
        sendJson(res, 200, { ok: true, data: list }); return
      }
      if (path === '/api/stock') {
        const list = rows(db, 'SELECT * FROM stock_balances ORDER BY pairs DESC LIMIT 100')
          .map((r) => pick(r, ['id', 'design_id', 'location_id', 'size', 'pairs', 'cartons']))
        sendJson(res, 200, { ok: true, data: list }); return
      }
      sendJson(res, 404, { ok: false, error: 'Not found.' })
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Server error.' })
    }
  })
}

let running: Server | null = null
export function startMobileServer(getDb: () => Database.Database, port = 8787): Promise<string[]> {
  return new Promise((resolve, reject) => {
    if (running) { resolve(lanAddresses(port)); return }
    const server = createMobileServer(getDb)
    server.once('error', reject)
    server.listen(port, '0.0.0.0', () => { running = server; resolve(lanAddresses(port)) })
  })
}
export function stopMobileServer(): Promise<void> {
  return new Promise((resolve) => {
    if (!running) { resolve(); return }
    running.close(() => { running = null; sessions.clear(); resolve() })
  })
}
export function isMobileServerRunning(): boolean { return running !== null }
