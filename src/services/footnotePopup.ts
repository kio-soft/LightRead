/**
 * 正文里的上标 / 注释号: 点一下在旁边弹出对应注释, 不跳到章末或书末。
 * 明确的 epub 注释 (epub:type="noteref") 一定弹; 写成 [13]、〔14〕、注2、① 的链接,
 * 以及上标里的短数字, 也试着弹。对不上短注释时交回原来的跳转。
 */

const OPS = 'http://www.idpf.org/2007/ops'
const INLINE = new Set([
  'a', 'span', 'sup', 'sub', 'em', 'strong', 'i', 'b', 'small', 'big', 'abbr', 'cite', 'q',
  'code', 'img', 'br', 'ruby', 'rt', 'rp', 'bdo', 'bdi', 'mark', 'u', 's', 'dfn', 'time',
  'kbd', 'samp', 'var', 'wbr', 'font',
])
const DROP = new Set(['script', 'style', 'link', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'noscript', 'template'])
const REF_TYPES = ['biblioref', 'glossref', 'noteref']
const REF_ROLES = ['doc-biblioref', 'doc-glossref', 'doc-noteref']
const CIRCLED = '\\u2460-\\u2473\\u24EA\\u2776-\\u277F\\u278A-\\u2793\\u3251-\\u325F\\u32B1-\\u32BF\\u2474-\\u2487'

/** [13] （3） 〔14〕 【1】 注2 ① — 不必是上标也像注释号 */
const STRONG_MARKER = new RegExp(
  `^\\s*(?:注\\s*\\d{1,4}|[[(（［〔【]\\s*(?:\\d{1,4}|[*†‡§¶]+|[a-z]|[${CIRCLED}])\\s*[\\])）］〕】]|[${CIRCLED}])\\s*$`,
  'iu',
)
/** 2 / a / * — 只有放在上标里才当注释号, 避免把章节链接拦下来 */
const BARE_MARKER = /^\s*(?:\d{1,3}|[a-z]|[*†‡§¶]+)\s*$/i
const NOTE_CLASS = /(?:^|\s)(?:duokan-footnote|footnote-ref|noteref|calibre-footnote)(?:\s|$)/i
const NOTE_BOX_CLASS = /(?:^|\s)(?:footnote|footnotes|endnote|endnotes|note|notes|duokan-footnote-item|calibre-footnote)(?:\s|$)/i
const NOTE_ID = /(?:^|[-_:])(?:note|fn|footnote|endnote|rearnote|anno|comment)(?:$|[-_:]|\d)|^[nf]\d{1,4}$/i

export type NoteRefKind = 'yes' | 'maybe' | 'no'

export interface AnchorRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface ExtractedNote {
  html: string
}

export interface FootnotePlace {
  index: number
  id: string
}

export interface LoadedNote extends ExtractedNote {
  release?: () => void
  /** 章末注释所在的章节和元素, 弹层上的跳转用它, 不靠 kindle:pos */
  place?: FootnotePlace
}

function typesOf(el: Element): Set<string> {
  const raw = el.getAttributeNS(OPS, 'type') || el.getAttribute('epub:type') || ''
  return new Set(raw.split(/\s+/).filter(Boolean))
}

function rolesOf(el: Element): Set<string> {
  return new Set((el.getAttribute('role') || '').split(/\s+/).filter(Boolean))
}

export function isStrongMarker(text: string): boolean {
  return STRONG_MARKER.test(text)
}

export function isBareMarker(text: string): boolean {
  return BARE_MARKER.test(text.trim())
}

function isSuperscript(el: Element | null): boolean {
  if (!el) return false
  if (el.localName === 'sup') return true
  const cls = el.getAttribute('class') ?? ''
  if (/(?:^|\s)(?:sup|super|superscript)(?:\s|$)/i.test(cls)) return true
  const style = el.getAttribute('style') ?? ''
  if (/vertical-align\s*:\s*(super|top|text-top|\d)/i.test(style)) return true
  const view = el.ownerDocument?.defaultView
  if (!view?.getComputedStyle) return false
  try {
    const v = view.getComputedStyle(el).verticalAlign
    return v === 'super' || v === 'top' || v === 'text-top' || /^\d/.test(v)
  } catch {
    return false
  }
}

/** 注释条目上的回链 (点了应该回到正文, 而不是再弹一次) */
function looksLikeBacklink(a: Element): boolean {
  const types = typesOf(a)
  const roles = rolesOf(a)
  if (types.has('backlink') || roles.has('doc-backlink')) return true
  const marker = (a.textContent ?? '').trim()
  if (!isStrongMarker(marker) && !isBareMarker(marker)) return false
  if (insideFootnote(a)) return true
  const block = noteBlock(a.ownerDocument, a)
  if (!block) return false
  const text = (block.textContent ?? '').trim()
  if (!text.startsWith(marker) || text.length <= marker.length + 4) return false
  if (block.querySelector('a[href]') !== a) return false
  const id = noteIdOf(a, block)
  if (!id || !NOTE_ID.test(id)) return false
  const frag = fragmentId(a.getAttribute('href') ?? '')
  return frag !== id
}

function insideFootnote(a: Element): boolean {
  let el: Element | null = a.parentElement
  while (el && el.localName !== 'body') {
    const types = typesOf(el)
    const roles = rolesOf(el)
    if (types.has('footnote') || types.has('endnote') || types.has('rearnote')
      || roles.has('doc-footnote') || roles.has('doc-endnote')) return true
    // 只认块级容器。行内 span.footnote 常常包的是正文里的注释号, 不是注释条目
    if (!INLINE.has(el.localName) && NOTE_BOX_CLASS.test(el.getAttribute('class') ?? '')) return true
    el = el.parentElement
  }
  return false
}

function noteIdOf(a: Element, block: Element): string {
  let el: Element | null = a
  const stop = block.parentElement
  while (el && el !== stop) {
    const id = el.getAttribute('id')
    if (id && NOTE_ID.test(id)) return id
    el = el.parentElement
  }
  return ''
}

/**
 * yes: 书里标明了这是注释引用。
 * maybe: 像注释号 (上标或 [13] 这类), 抽取失败就改回跳转。
 * no: 普通链接, 包括注释里跳回正文的回链。
 */
export function footnoteRefKind(a: Element): NoteRefKind {
  if (a.localName !== 'a' || !a.getAttribute('href')) return 'no'
  if (looksLikeBacklink(a)) return 'no'
  const types = typesOf(a)
  const roles = rolesOf(a)
  if (REF_ROLES.some(r => roles.has(r)) || REF_TYPES.some(t => types.has(t))) return 'yes'
  const text = a.textContent ?? ''
  if (isStrongMarker(text)) return 'maybe'
  const sup = isSuperscript(a) || isSuperscript(a.parentElement)
    || (a.childElementCount === 1 && isSuperscript(a.children[0]))
  const classHit = NOTE_CLASS.test(a.getAttribute('class') ?? '')
  if ((sup || classHit) && (isBareMarker(text) || !text.trim() || !!a.querySelector('img'))) return 'maybe'
  return 'no'
}

export function isFootnoteLinkTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  const a = el?.closest?.('a[href]')
  return !!a && footnoteRefKind(a) !== 'no'
}

export function fragmentId(href: string): string | null {
  const i = href.indexOf('#')
  if (i < 0 || i === href.length - 1) return null
  const raw = href.slice(i + 1)
  try { return decodeURIComponent(raw) } catch { return raw }
}

/** 相对当前章节的链接写成书内路径, 弹层里再点才能跳到正确的一章 */
export function bookHref(href: string, base: string): string | null {
  if (!href || /^\s*javascript:/i.test(href)) return null
  if (/^https?:/i.test(href)) return href
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null
  if (href.startsWith('#')) return `${base}${href}`
  try {
    const url = new URL(href, `https://book.invalid/${base.replace(/^\//, '')}`)
    return decodeURIComponent(url.pathname.replace(/^\//, '')) + url.hash
  } catch {
    return null
  }
}

function cssEscape(s: string): string {
  const esc = (globalThis as { CSS?: { escape?: (v: string) => string } }).CSS?.escape
  if (esc) return esc(s)
  return s.replace(/["\\]/g, '\\$&')
}

function findById(doc: Document, id: string): Element | null {
  return doc.getElementById(id)
    ?? doc.querySelector(`[id="${cssEscape(id)}"]`)
    ?? doc.querySelector(`[name="${cssEscape(id)}"]`)
}

function noteBlock(doc: Document, start: Element): Element | null {
  let el = start
  while (INLINE.has(el.localName)) {
    const parent = el.parentElement
    if (!parent || parent === doc.body || parent.localName === 'body') break
    el = parent
  }
  if (el === doc.body || el.localName === 'body' || el.localName === 'html') {
    const sibling = start.nextElementSibling
    if (sibling && !INLINE.has(sibling.localName)) return sibling
    return null
  }
  return el
}

function cloneWithAbsoluteMedia(el: Element): Element {
  const clone = el.cloneNode(true) as Element
  const orig = [el, ...el.querySelectorAll('img')]
  const copied = [clone, ...clone.querySelectorAll('img')]
  orig.forEach((node, i) => {
    const c = copied[i]
    const src = (node as HTMLImageElement).currentSrc || (node as HTMLImageElement).src || ''
    if (c && /^(blob:|https?:|data:)/i.test(src)) c.setAttribute('src', src)
  })
  return clone
}

function rewriteLinks(root: Element, baseHref: string) {
  for (const a of root.querySelectorAll('a[href]')) {
    const abs = bookHref(a.getAttribute('href') ?? '', baseHref)
    if (abs) a.setAttribute('href', abs)
    else a.removeAttribute('href')
  }
}

function stripDanger(root: Element) {
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el !== root && DROP.has(el.localName)) {
      el.remove()
      continue
    }
    for (const attr of [...el.attributes]) {
      const n = attr.name.toLowerCase()
      if (n.startsWith('on') || n === 'srcdoc' || n === 'style') el.removeAttribute(attr.name)
    }
  }
}

function stripLeadingBacklink(root: Element) {
  const a = root.querySelector('a[href]')
  if (!a) return
  const marker = (a.textContent ?? '').trim()
  if (!isStrongMarker(marker) && !isBareMarker(marker)) return
  const text = (root.textContent ?? '').trim()
  if (!text.startsWith(marker)) return
  const parent = a.parentElement
  a.remove()
  if (parent && parent !== root && parent.localName === 'sup' && !(parent.textContent ?? '').trim()) parent.remove()
}

/**
 * Kindle 把注释号前后写成空锚点 w12, 对应的注释在同一章的 m12。
 * 对不上时, 同一章里唯一一条以这个注释号开头的 .note 也算。
 */
function localNoteStart(a: Element): Element | null {
  const doc = a.ownerDocument
  if (!doc) return null
  const near = [a.previousElementSibling, a.parentElement?.previousElementSibling]
  for (const el of near) {
    const m = /^w(\d+)$/i.exec(el?.getAttribute('id') ?? '')
    if (!m) continue
    const note = doc.getElementById(`m${m[1]}`)
    if (note && note !== a && !a.contains(note)) return note
  }
  const marker = (a.textContent ?? '').trim()
  if (!isStrongMarker(marker) && !isBareMarker(marker)) return null
  const hits: Element[] = []
  for (const box of doc.querySelectorAll('p.note, li.note, aside.note, div.note, section.note')) {
    if (box.contains(a)) continue
    const lead = (box.querySelector('a')?.textContent ?? '').trim()
    const start = (box.textContent ?? '').trim()
    if (lead === marker || start.startsWith(marker)) hits.push(box)
  }
  return hits.length === 1 ? hits[0] : null
}

function placeId(el: Element | null): string | null {
  if (!el) return null
  const own = el.getAttribute('id')
  if (own) return own
  const parent = el.parentElement
  const parentId = parent && parent !== el.ownerDocument?.body ? parent.getAttribute('id') : null
  if (parentId) return parentId
  return el.querySelector('[id]')?.getAttribute('id') ?? null
}

function placeFor(view: { renderer?: { getContents?: () => Array<{ index?: number; doc?: Document }> } } | null, el: Element | null, index: number): FootnotePlace | undefined {
  const id = placeId(el)
  if (!id) return undefined
  const doc = el?.ownerDocument
  const open = doc ? view?.renderer?.getContents?.()?.find(c => c.doc === doc) : undefined
  const at = typeof open?.index === 'number' ? open.index : index
  return at >= 0 ? { index: at, id } : undefined
}

function baseHrefFor(view: { book?: { sections?: Array<{ id?: string }> }; renderer?: { getContents?: () => Array<{ index?: number; doc?: Document }> } } | null, doc: Document): string {
  const open = view?.renderer?.getContents?.()?.find(c => c.doc === doc)
  const id = open && view?.book?.sections?.[open.index ?? -1]?.id
  return typeof id === 'string' ? id : ''
}

/**
 * 从已经打开的章节文档里取出注释正文。
 * maybe 对不上 (标题、整章、太长) 时返回 null, 调用方改回跳转。
 * start 给定时不再要求链接里有 #id (Kindle 的 kindle:pos 没有片段)。
 */
export function extractFootnote(doc: Document, href: string, baseHref: string, kind: NoteRefKind, start?: Element | null): ExtractedNote | null {
  if (kind === 'no') return null
  const id = fragmentId(href)
  const found = start ?? (id ? findById(doc, id) : null)
  if (!found || found.closest('nav')) return null
  const startEl = found
  const block = noteBlock(doc, startEl)
  if (!block || /^h[1-6]$/.test(block.localName)) return null
  const text = (block.textContent ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const paras = block.querySelectorAll('p').length
  if (kind === 'maybe' && (text.length > 1800 || paras > 4)) return null
  if (kind === 'yes' && text.length > 8000) return null
  const clone = cloneWithAbsoluteMedia(block)
  stripLeadingBacklink(clone)
  rewriteLinks(clone, baseHref)
  stripDanger(clone)
  const left = (clone.textContent ?? '').replace(/\s+/g, ' ').trim()
  if (!left && !clone.querySelector('img')) return null
  return { html: clone.innerHTML.trim() }
}

function sectionIndex(book: { sections?: Array<{ id?: string }> }, href: string, resolved: number | undefined): number {
  if (typeof resolved === 'number' && resolved >= 0) return resolved
  const path = decodeURI(href.split('#')[0] ?? '')
  const sections = book.sections ?? []
  const exact = sections.findIndex(s => s.id === path)
  if (exact >= 0) return exact
  return sections.findIndex(s => typeof s.id === 'string' && (s.id === path || s.id.endsWith(`/${path}`) || path.endsWith(`/${s.id}`)))
}

/** 打开注释所在的那一章 (已经显示在屏幕上的直接用), 抽出注释 HTML */
export async function loadFootnote(view: any, href: string, kind: NoteRefKind, source?: Element | null): Promise<LoadedNote | null> {
  if (kind === 'no') return null
  const local = source ? localNoteStart(source) : null
  if (local?.ownerDocument) {
    const note = extractFootnote(local.ownerDocument, href, baseHrefFor(view, local.ownerDocument), kind, local)
    if (!note) return null
    return { ...note, place: placeFor(view, local, -1) }
  }
  const book = view?.book
  if (!book?.resolveHref) return null
  let resolved: { index?: number; anchor?: (doc: Document) => unknown } | null = null
  try { resolved = await Promise.resolve(book.resolveHref(href)) } catch { return null }
  const index = sectionIndex(book, href, resolved?.index)
  if (index < 0) return null
  const section = book.sections?.[index]
  const base = section?.id || href.split('#')[0] || ''
  const take = (doc: Document, release?: () => void) => {
    const found = locateNote(doc, href, resolved?.anchor)
    const note = found ? extractFootnote(doc, href, base, kind, found) : null
    if (!note) return null
    const loaded: LoadedNote = { ...note, place: placeFor(view, found, index) }
    if (release) loaded.release = release
    return loaded
  }
  const open = view.renderer?.getContents?.()?.find((c: { index?: number; doc?: Document }) => c.index === index && c.doc)
  if (open?.doc) return take(open.doc)
  if (typeof section?.load === 'function') {
    let url = ''
    try { url = await section.load() } catch { return null }
    if (typeof url === 'string' && url) {
      try {
        const html = await fetch(url).then(r => r.text())
        const doc = new DOMParser().parseFromString(html, 'text/html')
        const note = take(doc, () => { try { section.unload?.() } catch { /* 这一章已经卸过 */ } })
        if (!note) {
          section.unload?.()
          return null
        }
        return note
      } catch {
        try { section.unload?.() } catch { /* 这一章已经卸过 */ }
        return null
      }
    }
  }
  if (typeof section?.createDocument === 'function') {
    const doc = await section.createDocument()
    return take(doc)
  }
  return null
}

function locateNote(doc: Document, href: string, anchor?: (doc: Document) => unknown): Element | null {
  const id = fragmentId(href)
  if (id) {
    const byId = findById(doc, id)
    if (byId) return byId
  }
  if (!anchor) return null
  try {
    const located = anchor(doc)
    return located instanceof Element ? located : null
  } catch {
    return null
  }
}

export function anchorRect(el: Element): AnchorRect {
  const r = el.getBoundingClientRect()
  const frame = el.ownerDocument?.defaultView?.frameElement?.getBoundingClientRect()
  const x = frame?.left ?? 0
  const y = frame?.top ?? 0
  return { left: r.left + x, top: r.top + y, right: r.right + x, bottom: r.bottom + y }
}

/** 上标还在屏幕上才继续显示弹层 (翻页、滚走之后收起) */
export function anchorOnScreen(el: Element): AnchorRect | null {
  if (!el.isConnected) return null
  const rect = anchorRect(el)
  if (rect.right - rect.left < 1 || rect.bottom - rect.top < 1) return null
  const view = el.ownerDocument?.defaultView ?? window
  if (rect.bottom < 8 || rect.top > view.innerHeight - 8 || rect.right < 0 || rect.left > view.innerWidth) return null
  return rect
}
