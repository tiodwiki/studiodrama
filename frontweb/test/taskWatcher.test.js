import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createTaskWatcher,
  TASK_WATCH_INTERVAL_MS,
  TASK_WATCH_MAX_DURATION_MS,
} from '../src/utils/taskWatcher.js'

// Manual clock: advance moves to the target time; timers that come due fire one by one, waiting for their async callbacks to finish,
// so "poll → terminal state/timeout → clear timer" happens in the real order.
function makeClock() {
  let now = 0
  let seq = 0
  const timers = new Map()
  const nextFire = new Map()
  const clock = {
    now: () => now,
    setInterval: (fn, ms) => {
      const id = ++seq
      timers.set(id, { fn, ms })
      nextFire.set(id, now + ms)
      return id
    },
    clearInterval: (id) => {
      timers.delete(id)
      nextFire.delete(id)
    },
    advance: async (ms) => {
      const target = now + ms
      for (;;) {
        let due = null
        for (const [id, fireAt] of nextFire) {
          if (fireAt <= target && (!due || fireAt < due.fireAt)) due = { id, fireAt }
        }
        if (!due) break
        now = due.fireAt
        const timer = timers.get(due.id)
        if (!timer) break
        nextFire.set(due.id, due.fireAt + timer.ms)
        await timer.fn()
      }
      now = target
    },
  }
  return clock
}

function makeWatcher(clock, getTask, overrides = {}) {
  return createTaskWatcher({
    getTask,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    ...overrides,
  })
}

test('poll interval and overall cap constants', () => {
  assert.equal(TASK_WATCH_INTERVAL_MS, 3000)
  assert.equal(TASK_WATCH_MAX_DURATION_MS, 15 * 60 * 1000)
})

test('stops polling after completed terminal state and calls back with task data', async () => {
  const clock = makeClock()
  let polls = 0
  const responses = [
    { status: 'processing' },
    { status: 'processing' },
    { status: 'completed', result: JSON.stringify({ image_url: 'a.png', count: 2 }) },
  ]
  const watcher = makeWatcher(clock, async () => ({
    data: responses[Math.min(polls++, responses.length - 1)],
  }))
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  await clock.advance(TASK_WATCH_INTERVAL_MS * 3)
  assert.equal(polls, 3)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].status, 'completed')
  assert.ok(String(seen[0].task.result).includes('image_url'))
  assert.equal(watcher.size(), 0)

  const after = polls
  await clock.advance(TASK_WATCH_INTERVAL_MS * 5)
  assert.equal(polls, after)
  assert.equal(seen.length, 1)
})

test('stops polling after failed terminal state and calls back with the error', async () => {
  const clock = makeClock()
  let polls = 0
  const watcher = makeWatcher(clock, async () => ({
    data: polls++ === 0 ? { status: 'processing' } : { status: 'failed', error: 'boom' },
  }))
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  await clock.advance(TASK_WATCH_INTERVAL_MS * 2)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].status, 'failed')
  assert.equal(seen[0].task.error, 'boom')
  assert.equal(watcher.size(), 0)
})

test('supports bare task responses not wrapped in data', async () => {
  const clock = makeClock()
  let polls = 0
  const watcher = makeWatcher(clock, async () => {
    polls += 1
    return { status: 'completed', result: '{}' }
  })
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  await clock.advance(TASK_WATCH_INTERVAL_MS)
  assert.equal(polls, 1)
  assert.equal(seen[0].status, 'completed')
})

test('stays processing: stops polling at the overall cap and calls back timeout (#79 regression)', async () => {
  const clock = makeClock()
  let polls = 0
  const watcher = makeWatcher(clock, async () => {
    polls += 1
    return { status: 'processing' }
  })
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  // Within the cap, keep polling every 3 seconds; don't give up early
  await clock.advance(TASK_WATCH_MAX_DURATION_MS - TASK_WATCH_INTERVAL_MS)
  assert.equal(seen.length, 0)
  assert.equal(polls, (TASK_WATCH_MAX_DURATION_MS - TASK_WATCH_INTERVAL_MS) / TASK_WATCH_INTERVAL_MS)

  // At the cap: stop polling and call back timeout once
  await clock.advance(TASK_WATCH_INTERVAL_MS)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].status, 'timeout')
  assert.equal(watcher.size(), 0)

  // No more requests after that
  const after = polls
  await clock.advance(TASK_WATCH_INTERVAL_MS * 10)
  assert.equal(polls, after)
  assert.equal(seen.length, 1)
})

test('persistent API errors are also bound by the overall cap (#79 regression)', async () => {
  const clock = makeClock()
  let polls = 0
  const watcher = makeWatcher(clock, async () => {
    polls += 1
    throw new Error('boom')
  })
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  await clock.advance(TASK_WATCH_MAX_DURATION_MS + TASK_WATCH_INTERVAL_MS)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].status, 'timeout')
  assert.equal(polls, TASK_WATCH_MAX_DURATION_MS / TASK_WATCH_INTERVAL_MS)
  assert.equal(watcher.size(), 0)

  const after = polls
  await clock.advance(TASK_WATCH_INTERVAL_MS * 10)
  assert.equal(polls, after)
})

test('empty responses are also bound by the overall cap (#79 regression)', async () => {
  const clock = makeClock()
  let polls = 0
  const watcher = makeWatcher(clock, async () => {
    polls += 1
    return null
  })
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  await clock.advance(TASK_WATCH_MAX_DURATION_MS + TASK_WATCH_INTERVAL_MS)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].status, 'timeout')
  assert.equal(polls, TASK_WATCH_MAX_DURATION_MS / TASK_WATCH_INTERVAL_MS)
})

test('a terminal state on the cap round calls back as terminal, without a false timeout', async () => {
  const clock = makeClock()
  let polls = 0
  const responses = Array.from({ length: TASK_WATCH_MAX_DURATION_MS / TASK_WATCH_INTERVAL_MS - 1 }, () => ({
    status: 'processing',
  }))
  responses.push({ status: 'completed', result: '{}' })
  const watcher = makeWatcher(clock, async () => ({
    data: responses[Math.min(polls++, responses.length - 1)],
  }))
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))

  await clock.advance(TASK_WATCH_MAX_DURATION_MS)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].status, 'completed')
  assert.equal(watcher.size(), 0)
})

test('stopAll clears all unfinished watchers (component unmount path)', async () => {
  const clock = makeClock()
  let polls = 0
  const watcher = makeWatcher(clock, async () => {
    polls += 1
    return { status: 'processing' }
  })
  const seen = []
  watcher.watch('t1', (event) => seen.push(event))
  watcher.watch('t2', (event) => seen.push(event))
  assert.equal(watcher.size(), 2)

  watcher.stopAll()
  assert.equal(watcher.size(), 0)

  await clock.advance(TASK_WATCH_INTERVAL_MS * 3)
  assert.equal(polls, 0)
  assert.equal(seen.length, 0)
})
