// 上标 / 注释号: 哪些链接该弹注释, 注释正文怎么从章节里抽出来 (去掉回链和脚本)。
import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { bookHref, fragmentId, isBareMarker, isStrongMarker } from '../src/services/footnotePopup.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

test('注释号: 带括号、注、圈号算, 普通词和光秃秃的数字不算', () => {
  assert.equal(isStrongMarker('[13]'), true)
  assert.equal(isStrongMarker('〔14〕'), true)
  assert.equal(isStrongMarker('（3）'), true)
  assert.equal(isStrongMarker('【1】'), true)
  assert.equal(isStrongMarker('注2'), true)
  assert.equal(isStrongMarker('①'), true)
  assert.equal(isStrongMarker('2'), false)
  assert.equal(isStrongMarker('下一章'), false)
  assert.equal(isBareMarker('2'), true)
  assert.equal(isBareMarker('a'), true)
  assert.equal(isBareMarker('[13]'), false)
})

test('注释链接写成书内路径, 外链和脚本链不留下', () => {
  assert.equal(fragmentId('Text/c1.xhtml#n13'), 'n13')
  assert.equal(fragmentId('Text/c1.xhtml#note%2013'), 'note 13')
  assert.equal(fragmentId('Text/c1.xhtml'), null)
  assert.equal(bookHref('#n13', 'OEBPS/Text/c1.xhtml'), 'OEBPS/Text/c1.xhtml#n13')
  assert.equal(bookHref('../Text/c2.xhtml#a', 'OEBPS/Text/c1.xhtml'), 'OEBPS/Text/c2.xhtml#a')
  assert.equal(bookHref('https://example.com/a', 'OEBPS/Text/c1.xhtml'), 'https://example.com/a')
  assert.equal(bookHref('javascript:alert(1)', 'OEBPS/Text/c1.xhtml'), null)
})

let browser
let page

before(async () => {
  const bundle = await build({
    stdin: {
      contents: `import * as F from './src/services/footnotePopup.ts'\nglobalThis.F = F\n`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    write: false,
    platform: 'browser',
    logLevel: 'silent',
  })
  try {
    browser = await chromium.launch()
  } catch {
    // 本机没装 Playwright 自带的 Chromium 时, 用已经安装的 Chrome
    browser = await chromium.launch({ channel: 'chrome' })
  }
  page = await browser.newPage()
  await page.setContent('<!doctype html><title>t</title>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
})

after(async () => { await browser?.close() })

const XHTML = body => `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>${body}</body></html>`

function inspect(xml) {
  return page.evaluate(raw => {
    const doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml')
    const links = [...doc.querySelectorAll('a[href]')].map(a => ({
      href: a.getAttribute('href'),
      text: (a.textContent ?? '').trim(),
      kind: globalThis.F.footnoteRefKind(a),
    }))
    return { links }
  }, xml)
}

test('正文里的 [13] 要弹, 注释条目开头的 [13] 是回链, 普通链接照旧跳', async () => {
  const { links } = await inspect(XHTML(`
    <p>不肖子弟来办事, 荣国府内出新闻<a href="#n13"><sup>[13]</sup></a>。</p>
    <p>下一章见<a href="c2.xhtml">目录</a>。</p>
    <p id="n13"><a href="#r13">[13]</a> 脂批: 此回写荣府新闻。</p>
  `))
  assert.deepEqual(links.map(l => [l.text, l.kind]), [
    ['[13]', 'maybe'],
    ['目录', 'no'],
    ['[13]', 'no'],
  ])
})

test('标明 noteref 的上标一定弹, backlink 与段首正文注释号不误伤', async () => {
  const { links } = await inspect(XHTML(`
    <p><a href="#n1" epub:type="noteref"><sup>1</sup></a>正文从这里开始。</p>
    <p>见<a href="#n2"><sup>2</sup></a>节。</p>
    <p id="note2"><a href="#r2" epub:type="backlink">2</a> 第二条。</p>
    <p><a href="c3.xhtml">第三章</a></p>
  `))
  assert.deepEqual(links.map(l => l.kind), ['yes', 'maybe', 'no', 'no'])
})

test('抽出注释时去掉开头的回链和脚本', async () => {
  const got = await page.evaluate(raw => {
    const doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml')
    const note = globalThis.F.extractFootnote(doc, 'c1.xhtml#n13', 'OEBPS/Text/c1.xhtml', 'maybe')
    const heading = globalThis.F.extractFootnote(doc, 'c1.xhtml#c2', 'OEBPS/Text/c1.xhtml', 'maybe')
    return { note, heading }
  }, XHTML(`
    <p id="n13"><a href="#r13">[13]</a> 脂批: 此回写荣府新闻。<script>alert(1)</script></p>
    <h2 id="c2">第二章</h2>
  `))
  assert.ok(got.note)
  assert.match(got.note.html, /脂批: 此回写荣府新闻/)
  assert.doesNotMatch(got.note.html, /\[13\]/)
  assert.doesNotMatch(got.note.html, /script/i)
  assert.equal(got.heading, null)
})

test('整章那么长的目标不当成注释, 显式 noteref 的 aside 可以', async () => {
  const got = await page.evaluate(raw => {
    const doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml')
    const long = globalThis.F.extractFootnote(doc, 'c.xhtml#long', 'OEBPS/c.xhtml', 'maybe')
    const aside = globalThis.F.extractFootnote(doc, 'c.xhtml#fn1', 'OEBPS/c.xhtml', 'yes')
    return { long: long?.html ?? null, aside: aside?.html ?? null }
  }, XHTML(`
    <div id="long"><p>${'正文'.repeat(1000)}</p></div>
    <aside id="fn1" epub:type="footnote"><p>页下这一条。</p></aside>
  `))
  assert.equal(got.long, null)
  assert.match(got.aside, /页下这一条/)
})

test('Kindle 的 kindle:pos 用同章 w1/m1 对上注释, 章末 .note 里的号是回链', async () => {
  const got = await page.evaluate(raw => {
    const doc = new DOMParser().parseFromString(raw, 'text/html')
    const body = [...doc.querySelectorAll('a[href]')].find(a => a.querySelector('sup'))
    const back = doc.querySelector('p.note a[href]')
    const view = {
      book: {
        resolveHref: () => Promise.resolve({ index: 0, anchor: () => null }),
        sections: [{ id: 'part0001.html' }],
      },
      renderer: { getContents: () => [{ index: 0, doc }] },
    }
    return globalThis.F.loadFootnote(view, body.getAttribute('href'), 'maybe', body).then(n => ({
      html: n?.html ?? null,
      place: n?.place ?? null,
      bodyKind: globalThis.F.footnoteRefKind(body),
      backKind: globalThis.F.footnoteRefKind(back),
    }))
  }, `<p>销册子<a id="w1"></a><a href="kindle:pos:fid:00G4:off:000000059N"><sup>[1]</sup></a>立刻要查核。</p>
      <p class="note"><a id="m1"></a><a href="kindle:pos:fid:00G1:off:00000000M7">[1]</a> 估销册是预算册。</p>`)
  assert.equal(got.bodyKind, 'maybe')
  assert.equal(got.backKind, 'no')
  assert.deepEqual(got.place, { index: 0, id: 'm1' })
  assert.match(got.html, /估销册是预算册/)
  assert.doesNotMatch(got.html, /\[1\]/)
})

test('没有片段的链接用 resolveHref 给出的锚点抽注释', async () => {
  const html = await page.evaluate(raw => {
    const doc = new DOMParser().parseFromString(raw, 'text/html')
    const view = {
      book: {
        resolveHref: () => Promise.resolve({ index: 0, anchor: d => d.getElementById('filepos123') }),
        sections: [{ id: 'part0001.html' }],
      },
      renderer: { getContents: () => [{ index: 0, doc }] },
    }
    return globalThis.F.loadFootnote(view, 'filepos:123', 'maybe').then(n => n?.html ?? null)
  }, `<p id="filepos123"><a href="filepos:1">[2]</a> 原无“老”字。</p>`)
  assert.match(html, /原无“老”字/)
  assert.doesNotMatch(html, /\[2\]/)
})

test('已经打开的章节直接抽出注释', async () => {
  const html = await page.evaluate(raw => {
    const doc = new DOMParser().parseFromString(raw, 'text/html')
    const view = {
      book: {
        resolveHref: href => ({ index: href.includes('notes') ? 1 : 0 }),
        sections: [{ id: 'OEBPS/c.xhtml' }, { id: 'OEBPS/notes.xhtml' }],
      },
      renderer: { getContents: () => [{ index: 1, doc }] },
    }
    return globalThis.F.loadFootnote(view, 'OEBPS/notes.xhtml#n14', 'maybe').then(n => n?.html ?? null)
  }, `<p id="n14"><a href="../c.xhtml#r14">[14]</a> 水月庵中的女尼。</p>`)
  assert.match(html, /水月庵中的女尼/)
  assert.doesNotMatch(html, /\[14\]/)
})
