/**
 * 阅读页上的注释弹层: 拦住 foliate 的 link 事件, 能对上注释就弹出, 否则照旧跳转。
 */
import { onBeforeUnmount, ref } from 'vue'
import { anchorOnScreen, anchorRect, footnoteRefKind, loadFootnote, type AnchorRect, type FootnotePlace } from '../services/footnotePopup'

export interface FootnoteState {
  href: string
  html: string
  label: string
  rect: AnchorRect
  place?: FootnotePlace
}

type ReaderView = {
  goTo?: (href: string) => Promise<unknown>
  renderer?: { goTo?: (target: { index: number; anchor: (doc: Document) => Element | null }) => Promise<unknown> }
} | null

export function useFootnotePopup(getView: () => ReaderView) {
  const note = ref<FootnoteState | null>(null)
  let token = 0
  let release: (() => void) | undefined
  let anchorEl: Element | null = null

  function dropRelease() {
    const fn = release
    release = undefined
    try { fn?.() } catch { /* 章节已经卸过 */ }
  }

  function close() {
    token++
    anchorEl = null
    dropRelease()
    note.value = null
  }

  /** 翻页 / 滚动 / 窗口变化后, 上标还在屏幕上就跟着移, 离开屏幕就收起 */
  function follow() {
    const a = anchorEl
    if (!a) return
    const rect = anchorOnScreen(a)
    if (!rect) {
      close()
      return
    }
    if (!note.value) return
    const prev = note.value.rect
    if (Math.abs(prev.left - rect.left) < 1 && Math.abs(prev.top - rect.top) < 1
      && Math.abs(prev.bottom - rect.bottom) < 1) return
    note.value = { ...note.value, rect }
  }

  function onLink(e: Event) {
    const ev = e as CustomEvent<{ a?: Element; href?: string }>
    const a = ev.detail?.a
    const href = ev.detail?.href
    if (!a || !href) return
    const kind = footnoteRefKind(a)
    if (kind === 'no') return
    ev.preventDefault()
    if (note.value?.href === href) {
      close()
      return
    }
    anchorEl = a
    const my = ++token
    dropRelease()
    const rect = anchorRect(a)
    const label = (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 32)
    void loadFootnote(getView(), href, kind, a).then(result => {
      if (my !== token) {
        result?.release?.()
        return
      }
      if (!result?.html) {
        anchorEl = null
        note.value = null
        getView()?.goTo?.(href)?.catch(() => {})
        return
      }
      release = result.release
      note.value = { href, html: result.html, label, rect, place: result.place }
    }).catch(() => {
      if (my !== token) return
      anchorEl = null
      note.value = null
      getView()?.goTo?.(href)?.catch(() => {})
    })
  }

  /** 翻到章末这条注释。先按元素 id 落点, kindle:pos 对不上元素时不能靠它跳 */
  async function goto() {
    const current = note.value
    if (!current) return
    const place = current.place
    const href = current.href
    close()
    const view = getView()
    if (place && view?.renderer?.goTo) {
      try {
        await view.renderer.goTo({
          index: place.index,
          anchor: doc => doc.getElementById(place.id),
        })
        return
      } catch { /* 再试书内链接 */ }
    }
    await view?.goTo?.(href)?.catch(() => {})
  }

  onBeforeUnmount(close)
  return { note, onLink, close, follow, goto }
}
