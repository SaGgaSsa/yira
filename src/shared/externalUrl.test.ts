import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeExternalUrl } from './externalUrl'

test('allows web and mail links in normalized form', () => {
  assert.equal(normalizeExternalUrl('HTTPS://Example.com'), 'https://example.com/')
  assert.equal(normalizeExternalUrl('http://localhost:5173/a?b=1#c'), 'http://localhost:5173/a?b=1#c')
  assert.equal(normalizeExternalUrl('mailto:someone@example.com'), 'mailto:someone@example.com')
})

test('rejects other protocols and unparsable values', () => {
  for (const value of [
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ms-msdt:/id',
    'C:\\Windows\\System32\\calc.exe',
    '\\\\server\\share',
    'example.com',
    '',
  ]) {
    assert.equal(normalizeExternalUrl(value), null, value)
  }
})
