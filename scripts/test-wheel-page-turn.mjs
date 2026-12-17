/**
 * 分页滚轮翻页 (src/services/wheelPageTurn.ts):
 * 鼠标一格一页, 连转每一格都翻; 触控板一次滑动只翻一页。
 *
 *   npm run test:wheel-page-turn
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WHEEL_GESTURE_GAP_MS,
  WHEEL_NOTCH_ALONE_MS,
  WHEEL_NOTCH_GAP_MS,
  WHEEL_NOTCH_PX,
  WHEEL_TRACK_LOCK_MS,
  WHEEL_TRACK_PX,
  createWheelTurnQueue,
  createWheelTurnState,
  readerWheelTurn,
  WHEEL_RUSH_AT,
  WHEEL_TURN_CAP,
} from '../src/services/wheelPageTurn.ts'

function events() {
  const state = createWheelTurnState()
  const prevented = []
  const turns = []
  const send = (deltaY, at, extra = {}) => {
    let preventedOnce = false
    const turn = readerWheelTurn({
      deltaX: extra.deltaX ?? 0,
      deltaY,
      deltaMode: extra.deltaMode ?? 0,
      ctrlKey: extra.ctrlKey ?? false,
      metaKey: extra.metaKey ?? false,
      cancelable: extra.cancelable,
      preventDefault: () => { preventedOnce = true },
    }, state, extra.paginated ?? true, at)
    prevented.push(preventedOnce)
    turns.push(turn)
    return turn
  }
  return { send, prevented, turns }
}

test('mouse notch: down is next, up is prev, one event one page', () => {
  const { send } = events()
  assert.equal(send(100, 0), 'next')
  assert.equal(send(-100, 200), 'prev')
  assert.equal(send(120, 400), 'next')
})

test('duplicate events of one notch do not turn a second page', () => {
  const { send } = events()
  assert.equal(send(100, 0), 'next')
  assert.equal(send(100, 8), null)
  assert.equal(send(100, WHEEL_NOTCH_GAP_MS - 1), null)
})

test('a spinning wheel turns once per notch', () => {
  const { send, turns } = events()
  for (let i = 0; i < 6; i++) send(100, i * 80)
  assert.deepEqual(turns, ['next', 'next', 'next', 'next', 'next', 'next'])
})

test('trackpad: small deltas add up to one page, the rest of the flick is inertia', () => {
  const { send, turns } = events()
  for (let i = 0; i < 20; i++) send(12, i * 16)
  const pages = turns.filter(Boolean)
  assert.deepEqual(pages, ['next'])
  assert.ok(20 * 16 < WHEEL_TRACK_LOCK_MS)
})

test('a continued trackpad gesture can turn again after the inertia lock', () => {
  const { send } = events()
  let at = 0
  for (let i = 0; i < 8; i++) send(12, at += 16)
  assert.equal(send(12, at), null, 'still inside the lock')
  const later = at + WHEEL_TRACK_LOCK_MS
  assert.equal(send(WHEEL_TRACK_PX, later), 'next')
})

test('a flick that opens with a large event still turns only one page', () => {
  const { send, turns } = events()
  send(90, 0)
  send(70, 16)
  send(40, 32)
  send(16, 48)
  send(8, 64)
  assert.deepEqual(turns.filter(Boolean), ['next'])
})

test('a mouse notch after a trackpad flick still turns once the flick has paused', () => {
  const { send } = events()
  assert.equal(send(90, 0), 'next')
  assert.equal(send(12, 16), null)
  const during = 16 + WHEEL_NOTCH_ALONE_MS - 10
  assert.equal(send(100, during), null)
  assert.equal(send(100, during + WHEEL_NOTCH_ALONE_MS), 'next')
})

test('after a notch, the small tail of a flick does not turn another page', () => {
  const { send } = events()
  assert.equal(send(100, 0), 'next')
  assert.equal(send(20, 40), null)
  assert.equal(send(30, 80), null)
  assert.equal(send(WHEEL_TRACK_PX, WHEEL_TRACK_LOCK_MS + 50), 'next')
})

test('a quiet gap drops a partial trackpad gesture', () => {
  const { send } = events()
  assert.equal(send(39, 0), null)
  assert.equal(send(39, 20), null)
  // 前两次加起来已经接近一页, 但停过之后要重新算
  assert.equal(send(39, 20 + WHEEL_GESTURE_GAP_MS + 5), null)
})

test('line mode and page mode are mouse notches', () => {
  const { send } = events()
  assert.equal(send(1, 0, { deltaMode: 1 }), 'next')
  assert.equal(send(-3, 100, { deltaMode: 1 }), 'prev')
  assert.equal(send(1, 200, { deltaMode: 2 }), 'next')
  assert.equal(send(-1, 300, { deltaMode: 2 }), 'prev')
})

test('horizontal scrolling, zoom chords, and scrolled layout do not turn pages', () => {
  const { send, prevented } = events()
  assert.equal(send(20, 0, { deltaX: 80 }), null)
  assert.equal(prevented[0], false)
  assert.equal(send(100, 20, { ctrlKey: true }), null)
  assert.equal(prevented[1], false)
  assert.equal(send(100, 40, { metaKey: true }), null)
  assert.equal(prevented[2], false)
  assert.equal(send(100, 60, { paginated: false }), null)
  assert.equal(prevented[3], false)
})

test('a notch below the threshold still prevents the page from scrolling', () => {
  const { send, prevented } = events()
  assert.equal(send(WHEEL_NOTCH_PX - 1, 0), null)
  assert.equal(prevented[0], true)
})

test('an already-cancelled event is not prevented again', () => {
  const { send, prevented } = events()
  assert.equal(send(100, 0, { cancelable: false }), 'next')
  assert.equal(prevented[0], false)
})

test('three or more queued pages use the short animation, and the rest are dropped', async () => {
  const flags = []
  let rushed = 0
  let release
  const gate = new Promise(r => { release = r })
  const queue = createWheelTurnQueue(async (_dir, info) => {
    flags.push(info.rush)
    if (flags.length === 1) await gate
    return 'moved'
  }, { onRush: () => { rushed++ } })
  for (let i = 0; i < WHEEL_TURN_CAP + 3; i++) queue.push('next')
  assert.equal(flags[0], false, 'the first page starts at the normal speed')
  assert.ok(rushed >= 1, 'the in-flight page is told to speed up once three are waiting')
  release()
  await queue.whenIdle()
  assert.equal(flags.length, WHEEL_TURN_CAP)
  assert.ok(flags.slice(1).every(Boolean), 'every page after the first in a long spin is rushed')
  assert.equal(WHEEL_RUSH_AT, 3)
})

test('notches that arrive after the first page lands still stop at the cap', async () => {
  const log = []
  let release
  const gate = new Promise(r => { release = r })
  const queue = createWheelTurnQueue(async () => {
    log.push(1)
    if (log.length === 1) await gate
    else queue.push('next')
    return 'moved'
  })
  for (let i = 0; i < WHEEL_TURN_CAP; i++) queue.push('next')
  release()
  await queue.whenIdle()
  assert.equal(log.length, WHEEL_TURN_CAP)
})

test('two pages keep the normal animation', async () => {
  const flags = []
  let rushed = 0
  const queue = createWheelTurnQueue(async (_dir, info) => {
    flags.push(info.rush)
    await new Promise(r => setTimeout(r, 10))
    return 'moved'
  }, { onRush: () => { rushed++ } })
  queue.push('next')
  queue.push('next')
  await queue.whenIdle()
  assert.deepEqual(flags, [false, false])
  assert.equal(rushed, 0)
})

test('notches that arrive during a page turn still happen afterwards', async () => {
  const log = []
  const queue = createWheelTurnQueue(async (dir) => {
    log.push(dir)
    await new Promise(r => setTimeout(r, 15))
    return 'moved'
  })
  queue.push('next')
  queue.push('next')
  queue.push('next')
  await queue.whenIdle()
  assert.deepEqual(log, ['next', 'next', 'next'])
})

test('a turn the renderer is busy with is tried again', async () => {
  const log = []
  let calls = 0
  const queue = createWheelTurnQueue(async () => {
    calls++
    if (calls === 1) return 'busy'
    log.push('next')
    return 'moved'
  })
  queue.push('next')
  await queue.whenIdle()
  assert.equal(calls, 2)
  assert.deepEqual(log, ['next'])
})

test('reaching the edge drops the rest of that direction', async () => {
  const log = []
  const queue = createWheelTurnQueue(async (dir) => {
    log.push(dir)
    return log.length === 1 ? 'moved' : 'edge'
  })
  queue.push('next')
  queue.push('next')
  queue.push('next')
  await queue.whenIdle()
  assert.deepEqual(log, ['next', 'next'])
})

test('leaving paginated layout clears a half-finished gesture', () => {
  const { send } = events()
  assert.equal(send(39, 0), null)
  assert.equal(send(39, 10), null)
  assert.equal(send(1, 20, { paginated: false }), null)
  assert.equal(send(39, 30), null, 'the earlier distance is not still banked')
})
