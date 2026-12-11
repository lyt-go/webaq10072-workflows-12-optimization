<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { catalogEntries, materialKinds, type CatalogEntry } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const PAGE_SIZE = 20

const { ledger, notice, error, run } = useLedger()
const router = useRouter()

const kind = ref('全部')
const keyword = ref('')
const page = ref(1)
const selectedKey = ref('')
const activeVersion = ref<number | null>(null)

const entries = computed<CatalogEntry[]>(() => catalogEntries(ledger.value))

const filtered = computed(() => {
  const kw = keyword.value.trim()
  return entries.value.filter((item) => {
    const kindOk = kind.value === '全部' || item.kind === kind.value
    if (!kindOk) return false
    if (!kw) return true
    return item.title.includes(kw)
      || item.body.includes(kw)
      || item.kind.includes(kw)
      || String(item.version) === kw
  })
})

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const paged = computed(() => filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))

watch([kind, keyword], () => { page.value = 1 })
watch(pageCount, (count) => { if (page.value > count) page.value = count })

const selected = computed(() => entries.value.find(item => item.key === selectedKey.value) ?? null)
const selectedMaterial = computed(() => ledger.value.materials.find(m => m.id === selected.value?.materialId) ?? null)
const activeRevision = computed(() => {
  const material = selectedMaterial.value
  const entry = selected.value
  if (!material || !entry) return null
  const number = activeVersion.value ?? entry.version
  return material.revisions.find(r => r.number === number && r.state === '已核发') ?? null
})

function openEntry(item: CatalogEntry) {
  selectedKey.value = item.key
  activeVersion.value = item.version
}

function chooseVersion(number: number) {
  activeVersion.value = number
}

function openDraft(mode: 'correction-strip' | 'full-replacement') {
  const revision = activeRevision.value
  const item = selected.value
  if (!item || !revision) return
  router.push({
    name: 'posting-draft',
    params: { materialId: item.materialId },
    query: { version: String(revision.number), mode },
  })
}

function goPage(next: number) {
  page.value = Math.min(pageCount.value, Math.max(1, next))
}

async function exportCatalog() {
  const { downloadJson } = await import('@/handover/download')
  const materials = filtered.value.map(item => ({ title: item.title, kind: item.kind, version: item.version, body: item.body }))
  run(() => downloadJson('released-materials.json', { version: 1, materials }), `已生成公开清单（${materials.length} 条）`)
}
</script>

<template>
  <section class="page handover-page catalog-page" data-testid="catalog-page">
    <header class="page-head">
      <div>
        <h2>发布目录</h2>
        <p class="page-desc">查阅已核发的公告版本，打开张贴稿打印 A4，并把看中的公告送交晚班张贴。列表只挂载摘要行，正文在详情中单张查阅。</p>
      </div>
      <button class="btn" type="button" data-testid="export-catalog" @click="exportCatalog">下载公开清单</button>
    </header>

    <div class="catalog-filters">
      <label class="catalog-filter">
        <span>材料类别</span>
        <select v-model="kind" data-testid="category-select">
          <option>全部</option>
          <option v-for="name in materialKinds" :key="name">{{ name }}</option>
        </select>
      </label>
      <label class="catalog-filter catalog-search">
        <span>查找公告</span>
        <input v-model="keyword" type="search" placeholder="如：南厅、东桌、领用单" data-testid="catalog-search" />
      </label>
      <p class="catalog-count" data-testid="catalog-count">共 {{ filtered.length }} 条已核发版本 · 第 {{ page }} / {{ pageCount }} 页（每页 {{ PAGE_SIZE }} 条）</p>
    </div>

    <ul class="catalog-list" aria-label="已核发公告列表" data-testid="catalog-list">
      <li
        v-for="item in paged"
        :key="item.key"
        class="catalog-row"
        :class="{ 'is-selected': selectedKey === item.key }"
        :data-testid="'catalog-row'"
        :data-material-id="item.materialId"
        :data-version="item.version"
      >
        <button type="button" class="catalog-row-main" @click="openEntry(item)" :aria-pressed="selectedKey === item.key">
          <span class="catalog-row-title">{{ item.title }}</span>
          <span class="catalog-row-meta">{{ item.kind }} · 第 {{ item.version }} 版 · 已核发</span>
        </button>
        <button type="button" class="btn catalog-row-open" @click="openEntry(item)">查阅正文</button>
      </li>
      <li v-if="!paged.length" class="catalog-empty">没有匹配的已核发公告，可更换类别或关键词。</li>
    </ul>

    <nav class="catalog-pager" aria-label="目录分页" data-testid="catalog-pager">
      <button type="button" class="btn" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
      <span class="catalog-pager-info">{{ page }} / {{ pageCount }}</span>
      <button type="button" class="btn" :disabled="page >= pageCount" @click="goPage(page + 1)">下一页</button>
    </nav>

    <section v-if="selected && activeRevision" class="handover-card catalog-detail" data-testid="catalog-detail" aria-label="公告正文详情">
      <header class="catalog-detail-head">
        <div>
          <h3>{{ selected.title }} · 第 {{ activeRevision.number }} 版</h3>
          <p class="page-desc">{{ selected.kind }} · 状态：{{ activeRevision.state }} · 两个已核发版本分别可查</p>
        </div>
      </header>

      <div v-if="selected.releasedVersions.length > 1" class="version-tabs" role="tablist" aria-label="版本切换">
        <button
          v-for="number in selected.releasedVersions"
          :key="number"
          type="button"
          class="version-tab"
          :class="{ active: activeRevision.number === number }"
          role="tab"
          :aria-selected="activeRevision.number === number"
          :data-testid="'version-tab'"
          @click="chooseVersion(number)"
        >第 {{ number }} 版{{ number === selected.releasedVersions[selected.releasedVersions.length - 1] ? '（最新核发）' : '' }}</button>
      </div>

      <article class="notice-body-card" data-testid="notice-body-card">
        <p class="handover-body" data-testid="notice-body">{{ activeRevision.body }}</p>
      </article>

      <div class="draft-entry">
        <h4>打开张贴稿（Chrome 打印为 A4 PDF，仅一页）</h4>
        <p class="page-desc">第 {{ activeRevision.number }} 版的张贴稿提供两种纸面做法：更正条保留墙上第 1 版；完整换贴稿撤换旧纸。</p>
        <div class="draft-entry-actions">
          <button type="button" class="btn primary" data-testid="open-correction-strip" @click="openDraft('correction-strip')">
            打开更正条张贴稿（保留第 1 版）
          </button>
          <button type="button" class="btn" data-testid="open-full-replacement" @click="openDraft('full-replacement')">
            打开完整换贴稿（撤换第 1 版）
          </button>
        </div>
      </div>
    </section>

    <p v-if="notice" role="status" data-testid="catalog-notice">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
