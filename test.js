import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  vsversion_to_versionnumber,
  vsversion_to_year,
  setupMSVCDevCmd,
} from './lib.js'

describe('msvc-dev-cmd ESM migration', () => {
  it('converts Visual Studio years to version numbers', () => {
    assert.equal(vsversion_to_versionnumber('2026'), '18.0')
    assert.equal(vsversion_to_versionnumber('2022'), '17.0')
    assert.equal(vsversion_to_versionnumber('17.0'), '17.0')
    assert.equal(vsversion_to_versionnumber(''), '')
  })

  it('converts Visual Studio version numbers to years', () => {
    assert.equal(vsversion_to_year('18.0'), '2026')
    assert.equal(vsversion_to_year('17.0'), '2022')
    assert.equal(vsversion_to_year('2022'), '2022')
  })

  it('handles non-Windows platforms gracefully', () => {
    if (process.platform !== 'win32') {
      assert.doesNotThrow(() => setupMSVCDevCmd('x64'))
    }
  })
})
