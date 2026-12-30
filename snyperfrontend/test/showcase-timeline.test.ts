import assert from 'node:assert/strict';
import test from 'node:test';
import { chapters, showcaseFrame, showcaseHandoff } from '../src/features/landing/showcase/timeline.ts';

test('each homepage chapter has an assembled reading hold', () => {
  chapters.forEach(({ at }, index) => {
    const shot = showcaseFrame(at);
    assert.equal(shot.chapter, index);
    assert.equal(shot.beat, index);
  });
});

test('the expert discussion precedes the consultation interface and reverses with scroll', () => {
  const discussion = showcaseFrame(.92);
  assert.equal(discussion.discussion, 1);
  assert.equal(discussion.appointment, 0);
  assert.equal(showcaseFrame(1).appointment, 1);
  assert.deepEqual(showcaseFrame(.92), discussion);
});

test('the consultation docks before the mission reveal and retraces the same frames', () => {
  const release = 0.8;
  const at = (progress: number) => showcaseHandoff(progress, release);
  assert.equal(at(release * 0.975).dock, 0);
  assert.deepEqual(at(release), { chapterProgress: 1, dock: 1, reveal: 0 });
  const entering = at(0.85);
  assert.ok(entering.reveal > 0 && entering.reveal < 1);
  assert.equal(at(0.95).reveal, 1);
  assert.deepEqual(at(0.85), entering);
});
