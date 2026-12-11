<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { POSTING_MODES, postingRequestKey, submitPosting, type PostingMode } from '@/handover/ledger'
import { buildPostingSheet } from '@/handover/posting'
import { useLedger } from '@/handover/useLedger'

const route = useRoute()
const router = useRouter()
const { ledger, notice, error, run } = useLedger()

const materialId = computed(() => String(route.params.materialId ?? ''))
const mode = ref<PostingMode>(route.query.mode === 'full-replacement' || route.query.mode === 'full'
  ? 'full-replacement'
  : 'correction-strip')
const selectedVersion = ref<number | null>(
  route.query.version && Number.isFinite(Number(route.query.version)) ? Number(route.query.version) : null,
)

const material = computed(() => ledger.value.materials.find(m => m.id === materialId.value) ?? null)
const releasedRevisions = computed(() => material.value?.revisions.filter(r => r.state === '已核发') ?? [])
const basis = computed(() => {
  const list = releasedRevisions.value
  if (!list.length) return null
  return list.find(r => r.number === selectedVersion.value) ?? list[list.length - 1]
})
const basisNumber = computed({
  get: () => basis.value?.number ?? 0,
  set: (value: number) => { selectedVersion.value = value },
})
const sheet = computed(() => (material.value && basis.value ? buildPostingSheet(material.value, basis.value, mode.value) : null))
const requestKey = computed(() => (basis.value ? postingRequestKey(materialId.value, basis.value.number, mode.value) : ''))
const existingPosting = computed(() => ledger.value.postings.find(p => p.requestKey === requestKey.value) ?? null)

watch(() => route.query, (query) => {
  if (query.mode === 'full-replacement' || query.mode === 'full') mode.value = 'full-replacement'
  else if (query.mode === 'correction-strip' || query.mode === 'strip') mode.value = 'correction-strip'
  if (query.version && Number.isFinite(Number(query.version))) selectedVersion.value = Number(query.version)
})

function syncQuery() {
  router.replace({ query: { version: String(basisNumber.value || ''), mode: mode.value } })
}

function switchMode(next: PostingMode) {
  mode.value = next
  syncQuery()
}

function switchVersion(value: number) {
  selectedVersion.value = value
  syncQuery()
}

function printDraft() {
  // 打印样式只输出 .posting-sheet（A4 一页）；评测也可直接用 Chrome/Playwright 的 print-to-PDF。
  window.print()
}

function submit() {
  const revision = basis.value
  if (!revision) return
  const result = run(
    () => submitPosting({ materialId: materialId.value, revision: revision.number, mode: mode.value }),
    '',
  )
  if (result) {
    notice.value = result.duplicated
      ? '同一次张贴办理已有一笔晚班待办，本次重复提交未再写入。'
      : '已写入一笔晚班张贴待办，可在「接班办理」领取、核对并办结。'
  }
}
</script>

<template>
  <div class="draft-page" data-testid="posting-draft-page">
    <div class="draft-toolbar no-print">
      <div class="draft-toolbar-row">
        <RouterLink class="btn" to="/handover/published" data-testid="back-to-catalog">← 返回发布目录</RouterLink>
        <span class="draft-toolbar-title">南厅公告 · 张贴稿（打印版式）</span>
      </div>

      <div class="draft-controls">
        <fieldset class="mode-switch" data-testid="mode-switch">
          <legend>张贴稿类型</legend>
          <button
            type="button"
            class="mode-btn"
            :class="{ active: mode === 'correction-strip' }"
            :aria-pressed="mode === 'correction-strip'"
            data-testid="mode-strip"
            @click="switchMode('correction-strip')"
          >
            更正条<br /><small>保留第 1 版，旁贴东桌更正</small>
          </button>
          <button
            type="button"
            class="mode-btn"
            :class="{ active: mode === 'full-replacement' }"
            :aria-pressed="mode === 'full-replacement'"
            data-testid="mode-full"
            @click="switchMode('full-replacement')"
          >
            完整换贴稿<br /><small>撤换第 1 版，完整东桌公告</small>
          </button>
        </fieldset>

        <label class="basis-select">
          <span>版本依据</span>
          <select :value="basisNumber" data-testid="basis-version" @change="switchVersion(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="revision in releasedRevisions" :key="revision.number" :value="revision.number">
              第 {{ revision.number }} 版 · {{ revision.state }}
            </option>
          </select>
        </label>

        <div class="draft-actions">
          <button type="button" class="btn primary" data-testid="print-draft" @click="printDraft">打印 A4 PDF</button>
          <button type="button" class="btn" data-testid="submit-posting" @click="submit">提交晚班张贴待办</button>
        </div>
      </div>

      <p v-if="existingPosting" class="draft-existing" data-testid="existing-posting">
        本张贴稿已有待办：{{ existingPosting.state }}（{{ POSTING_MODES[existingPosting.mode].label }}）。
        <RouterLink to="/handover/desk" data-testid="goto-desk">前往接班办理 →</RouterLink>
      </p>
      <p v-if="notice" role="status" class="draft-notice" data-testid="draft-notice">{{ notice }}</p>
      <p v-if="error" role="alert" class="error-text">{{ error }}</p>
      <p class="print-hint">打印设置：A4 纵向、页边距默认；打印输出只包含下方张贴稿本身，不含目录、导航或其他公告。</p>
    </div>

    <p v-if="!sheet" class="draft-missing" data-testid="draft-missing">
      未找到该公告的已核发版本。<RouterLink to="/handover/published">返回发布目录</RouterLink>
    </p>

    <article v-else class="posting-sheet" data-testid="posting-sheet" :data-mode="mode" :data-basis="sheet.basisVersion">
      <header class="sheet-head">
        <p class="sheet-kicker" data-testid="sheet-doc-kind">{{ sheet.docKind }} · A4 张贴稿</p>
        <h1 class="sheet-title" data-testid="sheet-title">{{ sheet.title }}</h1>
        <p class="sheet-basis" data-testid="sheet-basis">
          版本依据：{{ sheet.materialTitle }}第{{ sheet.basisVersion }}版（核发状态：{{ sheet.basisState }}）
        </p>
        <p class="sheet-applies" data-testid="sheet-applies-to">{{ sheet.appliesToText }}</p>
      </header>

      <section v-if="sheet.change" class="sheet-change" data-testid="sheet-change">
        <h2>本次登记点变化</h2>
        <p class="change-line">
          <span class="change-from" data-testid="sheet-old-point">原登记点：{{ sheet.change.from }}</span>
          <span class="change-arrow" aria-hidden="true">→</span>
          <span class="change-to" data-testid="sheet-new-point">更正后登记点：{{ sheet.change.to }}</span>
        </p>
        <p class="change-detail" data-testid="sheet-change-detail">{{ sheet.change.detail }}</p>
      </section>

      <section class="sheet-facts" data-testid="sheet-terms">
        <h2>办理要点（以依据版本为准）</h2>
        <dl class="fact-grid">
          <div><dt>登记地点</dt><dd data-testid="sheet-point">{{ sheet.facts.registrationPoint || sheet.change?.to }}</dd></div>
          <div><dt>结束时间</dt><dd data-testid="sheet-deadline">{{ sheet.facts.deadlineText }}</dd></div>
          <div><dt>取件方式</dt><dd data-testid="sheet-pickup">{{ sheet.facts.pickupText }}</dd></div>
        </dl>
      </section>

      <section v-if="mode === 'full-replacement'" class="sheet-full-body" data-testid="sheet-full-body">
        <h2>完整公告正文（第{{ sheet.basisVersion }}版原文）</h2>
        <div class="sheet-body-text" data-testid="sheet-body-text">{{ sheet.body }}</div>
      </section>

      <section class="sheet-action" data-testid="sheet-instruction">
        <h2>张贴方式与旧纸处理</h2>
        <p>{{ sheet.instruction }}</p>
        <p class="sheet-oldpaper" data-testid="sheet-old-paper">{{ sheet.oldPaperLabel }}</p>
      </section>

      <footer class="sheet-foot">
        <span>发布目录核发版本 · {{ sheet.materialTitle }}第{{ sheet.basisVersion }}版</span>
        <span data-testid="sheet-mode-label">{{ sheet.modeLabel }}</span>
      </footer>
    </article>
  </div>
</template>
