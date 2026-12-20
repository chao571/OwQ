import assert from 'node:assert/strict'
import test from 'node:test'
import { siteMark } from '../src/site-marks.js'
test('matches site names at label boundaries and uses the most specific logo', () => {
  assert.equal(siteMark('music.youtube.com'), 'youtubemusic')
  assert.equal(siteMark('www.youtube.com'), 'youtube')
  assert.equal(siteMark('Docs.Google.com'), 'googledocs')
  assert.equal(siteMark('github.com.example.org'), undefined)
  assert.equal(siteMark('notgithub.com'), undefined)
})
