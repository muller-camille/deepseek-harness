import { describe, expect, it } from 'vitest'
import { fsErrorCode, isLinkRefusal, isMissingPath } from '../src/errors.ts'

const coded = (code: unknown): Error => Object.assign(new Error('failed'), { code })

describe('filesystem error classification', () => {
  it('reads only string codes of Error values', () => {
    expect(fsErrorCode('ENOENT')).toBeUndefined()
    expect(fsErrorCode(new Error('plain'))).toBeUndefined()
    expect(fsErrorCode(coded(2))).toBeUndefined()
    expect(fsErrorCode(coded('EACCES'))).toBe('EACCES')
  })

  it('classifies missing paths and refused links', () => {
    expect([coded('ENOENT'), coded('ENOTDIR'), coded('ELOOP'), 'x'].map(isMissingPath)).toEqual([true, true, false, false])
    expect([coded('ELOOP'), coded('EMLINK'), coded('ENOENT'), 'x'].map(isLinkRefusal)).toEqual([true, true, false, false])
  })
})
