import { describe, expect, it } from 'vitest'
import { createMobileToken, isTokenValid, registerMobileSession } from '../src/main/mobile/mobileServer'

describe('mobile access auth', () => {
  it('rejects missing/unknown tokens', () => {
    expect(isTokenValid(null)).toBeNull()
    expect(isTokenValid('not-a-token')).toBeNull()
  })
  it('accepts a registered session token', () => {
    const token = createMobileToken()
    registerMobileSession(token, { username: 'owner', displayName: 'Owner', role: 'owner' })
    expect(isTokenValid(token)?.username).toBe('owner')
  })
})
