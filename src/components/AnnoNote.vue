<script setup lang="ts">
/** 划线想法里的想法: 超过三行收起, 右下角可展开 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'

const props = defineProps<{
  note: string
  /** 电子书笔记带想法图标; 论文批注只有正文 */
  icon?: boolean
}>()

const textEl = ref<HTMLElement>()
const expanded = ref(false)
const overflow = ref(false)
let observer: ResizeObserver | undefined

function measure() {
  const el = textEl.value
  if (!el || expanded.value) return
  overflow.value = el.scrollHeight > el.clientHeight + 1
}

function toggle() {
  expanded.value = !expanded.value
  if (!expanded.value) nextTick(measure)
}

onMounted(() => {
  measure()
  const el = textEl.value
  if (el && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => measure())
    observer.observe(el)
  }
})
onBeforeUnmount(() => observer?.disconnect())

watch(() => props.note, async () => {
  expanded.value = false
  await nextTick()
  measure()
})
</script>

<template>
  <div class="anno-note" :class="{ 'is-open': expanded }">
    <svg v-if="icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-4.3 3.4A1 1 0 0 1 4 19.6V6a2 2 0 0 1 1-2zm1 2v11.5L9.3 15H19V6H6zm2 2.5h8a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2zm0 3h5a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2z"/></svg>
    <span class="anno-note-body">
      <span ref="textEl" class="anno-note-text" :class="{ clamp: !expanded }">{{ note }}</span>
      <button
        v-if="overflow || expanded"
        type="button"
        class="anno-note-more"
        :aria-expanded="expanded"
        @click.stop="toggle"
      >{{ expanded ? t('notes.collapseNote') : t('notes.expandNote') }}</button>
    </span>
  </div>
</template>

<style scoped>
.anno-note {
  position: relative;
}
.anno-note svg {
  flex-shrink: 0;
  margin-top: 0.1em;
}
.anno-note-body {
  position: relative;
  display: block;
  min-width: 0;
  flex: 1;
}
.anno-note-text.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.anno-note-more {
  position: absolute;
  right: 0;
  bottom: 0;
  z-index: 1;
  margin: 0;
  border: none;
  background: var(--bg);
  color: var(--brand);
  font-size: var(--fs-caption);
  font-weight: var(--fw-medium);
  line-height: 1.4;
  padding: 0 var(--space-1);
  cursor: pointer;
}
.anno-note-more::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  right: 100%;
  width: 1em;
  background: linear-gradient(90deg, transparent, var(--bg));
  pointer-events: none;
}
.anno-note.is-open .anno-note-body {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.anno-note.is-open .anno-note-text {
  align-self: stretch;
}
.anno-note.is-open .anno-note-more {
  position: static;
  margin-top: var(--space-1);
}
.anno-note.is-open .anno-note-more::before {
  content: none;
}
</style>
