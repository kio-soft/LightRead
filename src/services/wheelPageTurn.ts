/**
 * 分页排版下的滚轮翻页。
 *
 * 鼠标一格就是一页 (往下下一页, 往上上一页, 与 PageDown / PageUp 同一个阅读顺序)。
 * 快速连转时每一格都翻, 同一格发出的重复事件不翻第二次。
 *
 * 触控板一次滑动会连发很多小位移, 凑够一段才翻一页, 随后的惯性不再连翻;
 * 滑动开头若是一个很大的事件, 也只翻一页, 紧接着的事件算同一次滑动。
 * 滚动排版不在这里处理, 交给页面自己滚。
 */

/** 达到这么多像素算鼠标的一格 (再小的是触控板) */
export const WHEEL_NOTCH_PX = 40
/** 触控板要滑过这么多才翻一页 */
export const WHEEL_TRACK_PX = 80
/** 同一格滚轮的重复事件都落在这么短的时间里 */
export const WHEEL_NOTCH_GAP_MS = 32
/** 翻过一页之后, 这段时间里的小位移算惯性 */
export const WHEEL_TRACK_LOCK_MS = 420
/** 停顿这么久, 没凑够的滑动作废, 不跟下一次加在一起 */
export const WHEEL_GESTURE_GAP_MS = 180
/** 离上一个事件这么久的一格, 算新的鼠标动作, 不再被触控板的惯性锁吃掉 */
export const WHEEL_NOTCH_ALONE_MS = 80

export type WheelKind = 'none' | 'notch' | 'track'

export interface WheelTurnState {
  accum: number
  /** 上一个滚轮事件的时间 */
  lastAt: number
  /** 最近一次真正翻页的鼠标格的时间 */
  notchAt: number
  /** 在这之前的小位移不再翻页 */
  trackLock: number
  lastKind: WheelKind
}

const NEVER = Number.NEGATIVE_INFINITY

export function createWheelTurnState(): WheelTurnState {
  return { accum: 0, lastAt: NEVER, notchAt: NEVER, trackLock: NEVER, lastKind: 'none' }
}

export function resetWheelTurnState(state: WheelTurnState) {
  state.accum = 0
  state.lastAt = NEVER
  state.notchAt = NEVER
  state.trackLock = NEVER
  state.lastKind = 'none'
}

/**
 * 把滚轮位移换成像素。
 * 行 / 页 (Firefox 的鼠标滚轮) 是一格一格的, 不是触控板那种连续位移。
 */
export function normalizeWheelDelta(delta: number, mode: number): number {
  if (!delta) return 0
  if (mode === 1 || mode === 2) return Math.sign(delta) * Math.max(1, Math.abs(delta)) * WHEEL_NOTCH_PX
  return delta
}

export interface WheelSample {
  deltaX: number
  deltaY: number
  now: number
}

export interface WheelDecision {
  turn: 'next' | 'prev' | null
  /** 这次滚动已经拿去翻页, 不要再让页面跟着滚 */
  prevent: boolean
}

function turned(state: WheelTurnState, dy: number, now: number, kind: WheelKind): WheelDecision {
  state.accum = 0
  state.lastAt = now
  state.lastKind = kind
  state.trackLock = now + WHEEL_TRACK_LOCK_MS
  if (kind === 'notch') state.notchAt = now
  return { turn: dy > 0 ? 'next' : 'prev', prevent: true }
}

export function wheelPageTurn(state: WheelTurnState, sample: WheelSample): WheelDecision {
  const { deltaX: dx, deltaY: dy, now } = sample
  if (Math.abs(dx) > Math.abs(dy) || dy === 0) return { turn: null, prevent: false }

  if (Math.abs(dy) >= WHEEL_NOTCH_PX) {
    // 这一格刚翻过, 紧跟着的是同一格的重复事件
    if (state.lastKind === 'notch' && now - state.notchAt < WHEEL_NOTCH_GAP_MS) {
      state.lastAt = now
      return { turn: null, prevent: true }
    }
    // 上一格之后又来一格, 或这格是隔了一会儿单独来的: 鼠标在翻页, 不受触控板惯性锁限制
    const since = now - state.lastAt
    const spinning = state.lastKind === 'notch' && since >= WHEEL_NOTCH_GAP_MS
    const alone = since >= WHEEL_NOTCH_ALONE_MS
    if (now < state.trackLock && !spinning && !alone) {
      state.lastAt = now
      state.lastKind = 'track'
      return { turn: null, prevent: true }
    }
    return turned(state, dy, now, 'notch')
  }

  if (now < state.trackLock) {
    state.lastAt = now
    state.lastKind = 'track'
    return { turn: null, prevent: true }
  }
  if (now - state.lastAt > WHEEL_GESTURE_GAP_MS) state.accum = 0
  state.lastAt = now
  state.lastKind = 'track'
  state.accum += dy
  if (Math.abs(state.accum) < WHEEL_TRACK_PX) return { turn: null, prevent: true }
  return turned(state, state.accum, now, 'track')
}

export interface WheelEventLike {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  cancelable?: boolean
  preventDefault(): void
}

/**
 * 分页时把滚轮换成翻页。滚动排版、捏合缩放 (ctrl / ⌘ + 滚轮) 保持原样。
 * 返回 'next' / 'prev' 时调用方去翻页。
 */
export function readerWheelTurn(
  e: WheelEventLike,
  state: WheelTurnState,
  paginated: boolean,
  now = performance.now(),
): 'next' | 'prev' | null {
  if (!paginated) {
    if (state.lastKind !== 'none') resetWheelTurnState(state)
    return null
  }
  if (e.ctrlKey || e.metaKey) return null
  const decision = wheelPageTurn(state, {
    deltaX: normalizeWheelDelta(e.deltaX, e.deltaMode),
    deltaY: normalizeWheelDelta(e.deltaY, e.deltaMode),
    now,
  })
  if (decision.prevent && e.cancelable !== false) e.preventDefault()
  return decision.turn
}

/** 翻页动画进行中, 渲染器会丢掉紧接着的下一次 */
export type WheelTurnResult = 'moved' | 'busy' | 'edge'

/** 一次连转最多翻这么多页。再多的格丢掉, 免得动画再短也翻过想停的地方 */
export const WHEEL_TURN_CAP = 4
/** 连着要翻这么多页时, 翻页动画改短 */
export const WHEEL_RUSH_AT = 3
/** 连转时的翻页动画。普通翻页是 300ms */
export const WHEEL_RUSH_MS = 100

export interface WheelTurnInfo {
  /** 这一连已经有三格以上, 用短动画 */
  rush: boolean
}

/**
 * 鼠标连转时每一格都要翻, 但翻页动画没结束前再调用会被丢掉。
 * 先记着, 等这一页落地再翻下一页; 到了书的尽头就停。
 * 排到三页以上就通知加快当前动画, 并且后面几页也用短动画。
 */
export function createWheelTurnQueue(
  turn: (dir: 'next' | 'prev', info: WheelTurnInfo) => Promise<WheelTurnResult>,
  hooks?: { onRush?: () => void; onIdle?: () => void },
) {
  let pending = 0
  let running = false
  let rushed = false
  /** 这一轮连转已经收下的页数和方向。翻页变快后队列会腾出空位, 后面的格也不能再加进来 */
  let accepted = 0
  let acceptedDir = 0
  let idle = Promise.resolve()
  let resolveIdle = () => {}

  function burstSize() {
    return (running ? 1 : 0) + Math.abs(pending)
  }

  async function drain() {
    let busy = 0
    try {
      while (pending !== 0) {
        const step = pending > 0 ? 1 : -1
        pending -= step
        const dir = step > 0 ? 'next' : 'prev'
        const rush = rushed || Math.abs(pending) + 1 >= WHEEL_RUSH_AT
        if (rush) rushed = true
        let result: WheelTurnResult
        try {
          result = await turn(dir, { rush })
        } catch {
          pending = 0
          break
        }
        if (result === 'busy') {
          pending += step
          if (++busy > 8) {
            pending = 0
            break
          }
          await new Promise(r => setTimeout(r, 40))
          continue
        }
        busy = 0
        if (result === 'edge') pending = step > 0 ? Math.min(pending, 0) : Math.max(pending, 0)
      }
    } finally {
      running = false
      if (pending === 0) {
        rushed = false
        accepted = 0
        acceptedDir = 0
        hooks?.onIdle?.()
      }
      resolveIdle()
      if (pending !== 0) arm()
    }
  }

  function arm() {
    if (running) return
    running = true
    idle = new Promise(resolve => { resolveIdle = resolve })
    void drain()
  }

  return {
    push(dir: 'next' | 'prev') {
      const step = dir === 'next' ? 1 : -1
      if (acceptedDir !== step) {
        acceptedDir = step
        accepted = 0
      }
      if (accepted >= WHEEL_TURN_CAP) return
      const sameWay = pending === 0 || Math.sign(pending) === step
      // 反向是在抵消已经排上的页, 不受上限挡住
      if (sameWay && burstSize() + 1 > WHEEL_TURN_CAP) return
      pending += step
      accepted += 1
      if (burstSize() >= WHEEL_RUSH_AT) {
        rushed = true
        hooks?.onRush?.()
      }
      arm()
    },
    whenIdle: () => idle,
  }
}
