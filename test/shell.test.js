import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchShell } from '../cloudflare/shell.js'

test('older page HTML is pointed at the deployed built files', () => {
  const shell =
    '<script type="module" src="/assets/index-DvggGchZ.js"></script><link rel="modulepreload" href="/assets/rolldown-runtime-Dl_DZoUm.js"><link rel="stylesheet" href="/assets/index-CIbEA3JR.css">'
  const old =
    '<title>x</title><script type="module" src="/assets/index-DLRzIX8n.js"></script><link rel="modulepreload" href="/assets/rolldown-runtime-Ab_cd-12.js"><link rel="stylesheet" href="/assets/index-C8aMdbpT.css"><img src="/assets/logo-Zz9Zz9Zz.png">'
  assert.equal(
    matchShell(old, shell),
    '<title>x</title><script type="module" src="/assets/index-DvggGchZ.js"></script><link rel="modulepreload" href="/assets/rolldown-runtime-Dl_DZoUm.js"><link rel="stylesheet" href="/assets/index-CIbEA3JR.css"><img src="/assets/logo-Zz9Zz9Zz.png">',
  )
  assert.equal(matchShell(shell, shell), shell)
  assert.equal(matchShell(old, '<p>no files</p>'), old)
})
