import assert from 'node:assert/strict'
import test from 'node:test'
import { chapters, depthChapters, frame } from './timeline.mjs'

test('the chapter links land on stable reading holds in both studies', () => {
  for (const deep of [false, true]) {
    const selected = deep ? depthChapters : chapters
    selected.forEach((chapter, i) => {
      const shot = frame(chapter.at, deep)
      assert.equal(shot.chapter, i)
      assert.equal(shot.beat, i)
      assert.ok(shot.chapterProgress >= 0 && shot.chapterProgress <= 1)
    })
  }
})

test('each study can be scrubbed backwards to exactly the same frame', () => {
  const points = Array.from({ length: 101 }, (_, i) => i / 100)
  for (const deep of [false, true]) {
    assert.deepEqual(points.map(p => frame(p, deep)),points.toReversed().map(p => frame(p, deep)).reverse())
  }
  assert.ok(frame(.31, true).scale > frame(.31, false).scale)
  assert.equal(frame(-1, false).progress, 0)
  assert.equal(frame(2, false).progress, 1)
})

test('the consultation holds on discussion before revealing the real appointment', () => {
  assert.equal(frame(.85,false).wipes[3],1)
  assert.equal(frame(.92,false).discussion,1)
  assert.equal(frame(.92,false).appointment,0)
  assert.equal(frame(1,false).appointment,1)
})
