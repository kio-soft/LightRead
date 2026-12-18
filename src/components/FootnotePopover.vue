<script setup lang="ts">
/**
 * 注释弹层: 贴着上标 (放不下就翻到上方)。手机上改成底部抽屉, 由阅读页的遮罩点外面收起。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import { MQ, useMediaQuery } from '../composables/useMediaQuery'
import type { AnchorRect } from '../services/footnotePopup'

const props = defineProps<{
  label: string
  html: string
  rect: AnchorRect
  canGoto?: boolean
}>()
const emit = defineEmits<{ close: []; navigate: [href: string]; goto: [] }>()

const el = ref<HTMLElement | null>(null)
const pos = ref<{ left: number; top: number } | null>(null)
const phone = useMediaQuery(MQ.phone)

const boxStyle = computed(() => {
  if (phone.value) return undefined
  if (!pos.value) return { visibility: 'hidden' as const }
  return { left: `${pos.value.left}px`, top: `${pos.value.top}px` }
})

function place() {
  if (phone.value) {
    pos.value = null
    return
  }
  const box = el.value
  if (!box) return
  const w = box.offsetWidth
  const h = box.offsetHeight
  const vw = window.innerWidth
  const vh = window.innerHeight
  const gap = 8
  let left = (props.rect.left + props.rect.right) / 2 - w / 2
  left = Math.min(Math.max(16, left), Math.max(16, vw - w - 16))
  let top = props.rect.bottom + gap
  if (top + h > vh - 16) top = Math.max(16, props.rect.top - h - gap)
  pos.value = { left, top }
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  e.preventDefault()
  emit('close')
}

/** 桌面点到弹层和正文以外 (工具栏) 就收起; 正文里的点击由阅读页处理, 才能接着点另一条注释 */
function onPointerDown(e: PointerEvent) {
  if (phone.value) return
  const target = e.target
  if (!(target instanceof Node) || el.value?.contains(target)) return
  if (target instanceof Element && target.closest('foliate-view, iframe, .fn-pop')) return
  emit('close')
}

function onBodyClick(e: MouseEvent) {
  const raw = e.target
  const node = raw instanceof Element ? raw : raw instanceof Node ? raw.parentElement : null
  const a = node?.closest?.('a[href]')
  if (!a) return
  const href = a.getAttribute('href')
  if (!href) return
  e.preventDefault()
  if (/^https?:/i.test(href)) {
    window.open(href, '_blank', 'noopener')
    return
  }
  emit('navigate', href)
}

function fitGlyphs() {
  const root = el.value
  if (!root) return
  for (const img of root.querySelectorAll('img')) {
    const mark = () => {
      const w = img.naturalWidth
      const h = img.naturalHeight
      if (w > 0 && h > 0 && h <= 160 && w <= h * 1.6) img.classList.add('fn-glyph')
      place()
    }
    if (img.complete) mark()
    else img.addEventListener('load', mark, { once: true })
  }
}

watch(() => [props.rect.left, props.rect.top, props.rect.bottom, props.rect.right, props.html, phone.value], () => {
  nextTick(() => {
    fitGlyphs()
    place()
  })
})

onMounted(async () => {
  await nextTick()
  fitGlyphs()
  place()
  el.value?.focus({ preventScroll: true })
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', place)
  window.addEventListener('pointerdown', onPointerDown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', place)
  window.removeEventListener('pointerdown', onPointerDown, true)
})
</script>

<template>
  <div
    ref="el"
    class="fn-pop card"
    :class="{ 'fn-sheet': phone }"
    role="dialog"
    :aria-label="t('reader.footnote')"
    tabindex="-1"
    :style="boxStyle"
  >
    <header class="fn-head">
      <span class="fn-label">{{ label || t('reader.footnote') }}</span>
      <span class="fn-actions">
        <button v-if="canGoto" type="button" class="btn btn-ghost btn-sm btn-icon" :aria-label="t('reader.footnoteGoto')" :title="t('reader.footnoteGoto')" @click="emit('goto')">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 12L12 4M7 4h5v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <button type="button" class="btn btn-ghost btn-sm btn-icon" :aria-label="t('common.close')" :title="t('common.close')" @click="emit('close')">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
        </button>
      </span>
    </header>
    <div class="fn-body" @click="onBodyClick" v-html="html" />
  </div>
</template>

<style scoped>
.fn-pop {
  position: fixed;
  z-index: 50;
  width: min(22rem, calc(100vw - var(--space-8)));
  padding: var(--space-3) var(--space-4) var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  outline: none;
}
.fn-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
.fn-actions {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex: none;
}
.fn-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-small);
  font-weight: var(--fw-medium);
  color: var(--text-2);
}
.fn-body {
  overflow: auto;
  max-height: min(40vh, 16rem);
  border-top: 1px solid var(--border);
  padding-top: var(--space-3);
  font-size: var(--fs-body);
  line-height: var(--lh-relaxed);
  color: var(--text);
  overflow-wrap: anywhere;
}
.fn-body :deep(p) {
  margin: 0 0 var(--space-2);
}
.fn-body :deep(p:last-child) {
  margin-bottom: 0;
}
.fn-body :deep(a) {
  color: var(--brand);
}
/* 生僻字在书里是 1em 高的字图, 去掉书内样式后按原图像素会撑满弹层 */
.fn-body :deep(img) {
  max-width: 100%;
  height: auto;
  vertical-align: middle;
}
.fn-body :deep(img.inline),
.fn-body :deep(img.inline1),
.fn-body :deep(img.fn-glyph) {
  height: 1em;
  width: auto;
  margin-bottom: -0.1em;
  vertical-align: baseline;
}
.fn-sheet {
  left: 0;
  right: 0;
  top: auto;
  bottom: 0;
  width: 100%;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  padding-bottom: calc(var(--space-4) + var(--lr-safe-bottom));
}
.fn-sheet .fn-body {
  max-height: min(50vh, 20rem);
}
</style>
