<script setup lang="ts">
/** 划线想法按章节折叠: 章节多或条数多时默认只展开正在读的那一章, 其余收成可点的目录 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { ChapterGroup } from '../composables/useNotesTools'
import type { AnnotationRec } from '../storage'
import { t } from '../i18n'

defineSlots<{
  item(props: { item: AnnotationRec }): unknown
}>()

const props = defineProps<{
  groups: ChapterGroup[]
  /** 正在读的章节名, 与分组标题一致时默认展开 */
  currentChapter?: string
}>()

/** 少于此数的章节, 条数也不多时全部展开, 短列表不用多点一次 */
const COLLAPSE_CHAPTERS = 4
const COLLAPSE_ITEMS = 40

const root = ref<HTMLElement>()
/** null: 还没手动展开或收起, 跟着默认规则走 */
const userSet = ref<Set<string> | null>(null)

const named = computed(() => props.groups.filter(g => g.chapter))
const total = computed(() => props.groups.reduce((n, g) => n + g.items.length, 0))
const collapseByDefault = computed(() => named.value.length >= COLLAPSE_CHAPTERS || total.value > COLLAPSE_ITEMS)

const compact = (s: string) => s.replace(/\s+/g, '')

function isCurrent(chapter: string) {
  return !!props.currentChapter && compact(chapter) === compact(props.currentChapter)
}

function defaultOpen(chapter: string) {
  if (!collapseByDefault.value) return true
  return isCurrent(chapter)
}

function isOpen(chapter: string) {
  if (userSet.value) return userSet.value.has(chapter)
  return defaultOpen(chapter)
}

const allExpanded = computed(() => named.value.length > 0 && named.value.every(g => isOpen(g.chapter)))
const showToggleAll = computed(() => named.value.length >= 2 && (collapseByDefault.value || !allExpanded.value))

function toggle(chapter: string) {
  const next = new Set(named.value.map(g => g.chapter).filter(c => isOpen(c)))
  if (next.has(chapter)) next.delete(chapter)
  else next.add(chapter)
  userSet.value = next
}

function toggleAll() {
  userSet.value = allExpanded.value ? new Set() : new Set(named.value.map(g => g.chapter))
}

function scrollCurrentIntoView() {
  const row = root.value?.querySelector<HTMLElement>('.anno-chapter-row.current')
  const scroller = root.value?.parentElement
  if (!row || !scroller) return
  const scrollerRect = scroller.getBoundingClientRect()
  const rowRect = row.getBoundingClientRect()
  if (rowRect.top >= scrollerRect.top && rowRect.bottom <= scrollerRect.bottom) return
  scroller.scrollTop += rowRect.top - scrollerRect.top
}

async function followCurrent() {
  if (userSet.value) return
  await nextTick()
  scrollCurrentIntoView()
}

watch(
  () => [props.currentChapter ?? '', props.groups.map(g => `${g.chapter}:${g.items.length}`).join('|')],
  followCurrent,
)
onMounted(followCurrent)
</script>

<template>
  <div ref="root" class="anno-tree">
    <button v-if="showToggleAll" type="button" class="anno-tree-all" @click="toggleAll">
      {{ allExpanded ? t('notes.collapseAll') : t('notes.expandAll') }}
    </button>
    <template v-for="(g, i) in groups" :key="g.chapter ? g.chapter + '\0' + i : (g.items[0]?.id ?? i)">
      <template v-if="g.chapter">
        <button
          type="button"
          class="anno-chapter-row"
          :class="{ current: isCurrent(g.chapter) }"
          :aria-expanded="isOpen(g.chapter)"
          :aria-label="t(isOpen(g.chapter) ? 'notes.collapseChapter' : 'notes.expandChapter', { chapter: g.chapter, n: g.items.length })"
          :title="g.chapter"
          @click="toggle(g.chapter)"
        >
          <svg class="anno-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9.3 6.3a1 1 0 0 1 1.4 0l5 5a1 1 0 0 1 0 1.4l-5 5a1 1 0 0 1-1.4-1.4L13.58 12 9.3 7.7a1 1 0 0 1 0-1.4z"/></svg>
          <span class="anno-chapter">{{ g.chapter }}</span>
          <span class="anno-count">{{ g.items.length }}</span>
        </button>
        <div v-if="isOpen(g.chapter)" class="anno-branch">
          <template v-for="a in g.items" :key="a.id">
            <slot name="item" :item="a" />
          </template>
        </div>
      </template>
      <template v-else>
        <template v-for="a in g.items" :key="a.id">
          <slot name="item" :item="a" />
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.anno-tree-all {
  display: block;
  margin: 0 0 var(--space-1) auto;
  border: none;
  background: none;
  color: var(--brand);
  font-size: var(--fs-caption);
  font-weight: var(--fw-medium);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  cursor: pointer;
}
.anno-tree-all:hover {
  background: var(--brand-light);
}
.anno-chapter-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: var(--control-h);
  margin-top: var(--space-1);
  padding: var(--space-1) var(--space-2);
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  text-align: left;
  cursor: pointer;
  color: var(--text-2);
}
.anno-chapter-row:first-child,
.anno-tree-all + .anno-chapter-row {
  margin-top: 0;
}
.anno-chapter-row:hover {
  background: var(--bg);
  color: var(--text);
}
.anno-chapter-row.current {
  background: var(--brand-light);
}
.anno-chapter-row.current:hover {
  background: var(--brand-light);
}
.anno-chapter-row:focus-visible {
  outline: none;
  box-shadow: var(--ring);
}
.anno-chevron {
  flex-shrink: 0;
  color: var(--text-3);
  transition: transform var(--dur-fast) var(--ease);
}
.anno-chapter-row[aria-expanded='true'] .anno-chevron {
  transform: rotate(90deg);
}
.anno-chapter-row.current .anno-chevron,
.anno-chapter-row.current .anno-chapter,
.anno-chapter-row.current .anno-count {
  color: var(--brand);
}
.anno-chapter {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-small);
  font-weight: var(--fw-medium);
  line-height: 1.4;
}
.anno-count {
  flex-shrink: 0;
  min-width: 1.5em;
  padding: 0 var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--bg);
  color: var(--text-3);
  font-size: var(--fs-caption);
  font-weight: var(--fw-medium);
  line-height: 1.6;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.anno-chapter-row.current .anno-count {
  background: color-mix(in srgb, var(--brand) 14%, var(--card));
}
.anno-branch {
  margin: 0 0 var(--space-2) var(--space-4);
  padding-left: var(--space-2);
  border-left: 1px solid var(--border);
}
@media (prefers-reduced-motion: reduce) {
  .anno-chevron { transition: none; }
}
</style>
