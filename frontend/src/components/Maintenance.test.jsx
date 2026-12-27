// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { underMaintenance } from './Maintenance.jsx'

describe('closed for maintenance', () => {
  const on = { maintenance: { note: '' } }
  it('is for signed-in members: not the owner, not someone training without an account', () => {
    expect(underMaintenance(on, { id: 'a' })).toBe(true)
    expect(underMaintenance(on, { id: 'a', owner: true })).toBe(false)
    expect(underMaintenance(on, null)).toBe(false)
    expect(underMaintenance({}, { id: 'a' })).toBe(false)
    expect(underMaintenance(null, { id: 'a' })).toBe(false)
  })
})
