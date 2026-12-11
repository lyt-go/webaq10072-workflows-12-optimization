<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  completePosting,
  internalReceipt,
  postingReceiptDocument,
  receiveHandover,
  receivePosting,
  receivingDesks,
  resolveHandover,
  type Desk,
  type OldPaperChoice,
  type Posting,
} from '@/handover/ledger'
import { extractNoticeFacts } from '@/handover/posting'
import { downloadJson } from '@/handover/download'
import { useLedger } from '@/handover/useLedger'

const { ledger, notice, error, run } = useLedger()
const desk = ref<Desk>('早班')
const selected = ref('')
const explanation = ref('')
const selectedPostingId = ref('')

const transfers = computed(() => ledger.value.handovers.filter(r => r.desk === desk.value))
const active = computed(() => transfers.value.find(r => r.id === selected.value))
const title = (key: string) => ledger.value.materials.find(r => r.id === key)?.title ?? '已归档材料'

const postings = computed<Posting[]>(() => ledger.value.postings.filter(p => p.desk === desk.value))
const activePosting = computed(() => postings.value.find(p => p.id === selectedPostingId.value) ?? null)
const linkedHandover = computed(() => {
  const posting = activePosting.value
  if (!posting) return null
  return ledger.value.handovers.find(h => h.id === posting.handoverId)
    ?? ledger.value.handovers.find(h => h.materialId === posting.materialId && h.revision === posting.basisRevision && h.desk === posting.desk)
    ?? null
})
const linkedReceiptBody = computed(() => linkedHandover.value?.receipt?.body ?? '')
const doneCheck = computed(() => activePosting.value?.receipt?.check ?? null)

const checkForm = reactive({
  adoptedRevision: 0,
  registrationPoint: '',
  oldPaperChoice: 'keep-v1' as OldPaperChoice,
  printedChecked: true,
  note: '',
})

const pointOptions = computed<string[]>(() => {
  const posting = activePosting.value
  if (!posting) return []
  const material = ledger.value.materials.find(m => m.id === posting.materialId)
  const points = material ? material.revisions.map(r => extractNoticeFacts(r.body).registrationPoint).filter(Boolean) : []
  return [...new Set(points)]
})

function resetSelection() {
  selected.value = ''
  explanation.value = ''
  selectedPostingId.value = ''
}

function openPosting(posting: Posting) {
  selectedPostingId.value = posting.id
  const material = ledger.value.materials.find(m => m.id === posting.materialId)
  const basis = material?.revisions.find(r => r.number === posting.basisRevision)
  checkForm.adoptedRevision = posting.basisRevision
  checkForm.registrationPoint = (basis ? extractNoticeFacts(basis.body).registrationPoint : '') || '东桌'
  checkForm.oldPaperChoice = posting.oldPaperChoice
  checkForm.printedChecked = true
  checkForm.note = ''
}

function resolve(next: '已办结' | '已退回') {
  if (run(() => { resolveHandover(selected.value, next, explanation.value); return true }, '办理结果已登记')) explanation.value = ''
}

function receivePostingItem() {
  if (!activePosting.value) return
  run(() => receivePosting(activePosting.value!.id), '已领取张贴件，并核对到第 2 版交接回执')
}

function completePostingItem() {
  const posting = activePosting.value
  if (!posting) return
  const payload = {
    adoptedRevision: checkForm.adoptedRevision,
    registrationPoint: checkForm.registrationPoint,
    oldPaperChoice: checkForm.oldPaperChoice,
    printedChecked: checkForm.printedChecked,
    note: checkForm.note,
  }
  if (run(() => completePosting(posting.id, payload), '张贴已办结：版次、登记点与旧纸处理已写入回执')) {
    checkForm.note = ''
  }
}

async function exportReceipt() {
  const { downloadJson: download } = await import('@/handover/download')
  run(() => download('handover-receipt.json', internalReceipt(ledger.value, selected.value)), '内部回执已生成')
}

function exportPostingReceipt() {
  const posting = activePosting.value
  if (!posting) return
  run(() => downloadJson(`posting-receipt-${posting.id.slice(0, 8)}.json`, postingReceiptDocument(ledger.value, posting.id)), '办结回执已生成')
}

const oldPaperSummary = (posting: Posting) => {
  const check = posting.receipt?.check
  if (check) return check.oldPaper
  return posting.oldPaperChoice === 'keep-v1'
    ? `拟留用第 ${posting.wallRevision} 版（旁贴更正条）`
    : `拟撤下第 ${posting.wallRevision} 版（换贴完整稿）`
}

const linkedPostingForActive = computed<Posting | null>(() => {
  const handover = active.value
  if (!handover) return null
  return postings.value.find(p => p.handoverId === handover.id)
    ?? postings.value.find(p => p.materialId === handover.materialId && p.basisRevision === handover.revision && p.desk === handover.desk && p.state !== '已退回')
    ?? null
})

function openLinkedPosting() {
  const posting = linkedPostingForActive.value
  if (!posting) return
  openPosting(posting)
  document.querySelector('[data-testid=posting-panel]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head">
      <div><h2>接班办理</h2><p class="page-desc">领取已核发材料与晚班张贴件，核对 A4 打印稿和本次回执，再办结张贴；回执记录实际版次、登记点与旧纸留用/撤下。</p></div>
    </header>
    <label>值守席 <select v-model="desk" data-testid="desk-select" @change="resetSelection"><option v-for="name in receivingDesks" :key="name">{{ name }}</option></select></label>

    <section class="posting-panel" aria-label="张贴待办" data-testid="posting-panel">
      <h3>张贴待办（{{ desk }}）</h3>
      <ul class="handover-list posting-list" data-testid="posting-list">
        <li v-for="posting in postings" :key="posting.id">
          <button
            type="button"
            class="btn"
            :class="{ 'btn-selected': selectedPostingId === posting.id }"
            :data-testid="'posting-item'"
            :data-posting-id="posting.id"
            @click="openPosting(posting)"
          >
            {{ posting.materialTitle }} · 依据第 {{ posting.basisRevision }} 版 · {{ posting.mode === 'correction-strip' ? '更正条' : '完整换贴稿' }}
          </button>
          <span class="state-tag" :data-state="posting.state">{{ posting.state }}</span>
          <span class="posting-oldpaper">{{ oldPaperSummary(posting) }}</span>
        </li>
        <li v-if="!postings.length" class="empty-inline">这个席位暂无张贴待办（可在发布目录打开张贴稿并提交）。</li>
      </ul>

      <article v-if="activePosting" class="handover-card posting-detail" data-testid="posting-detail">
        <h3>{{ activePosting.materialTitle }} · 张贴办理 · {{ activePosting.state }}</h3>
        <p class="posting-meta-line">
          张贴稿：{{ activePosting.mode === 'correction-strip' ? '东桌更正条（适用于第 ' + activePosting.wallRevision + ' 版）' : '完整换贴稿（第 ' + activePosting.basisRevision + ' 版）' }} ·
          依据版本：第 {{ activePosting.basisRevision }} 版（已核发） ·
          旧纸：{{ oldPaperSummary(activePosting) }}
        </p>

        <div v-if="activePosting.state === '待张贴'">
          <button type="button" class="btn primary" data-testid="receive-posting" @click="receivePostingItem">领取张贴件（含第 {{ activePosting.basisRevision }} 版回执）</button>
        </div>

        <template v-if="activePosting.receipt?.receivedAt || activePosting.state !== '待张贴'">
          <div v-if="linkedReceiptBody" class="posting-receipt-body">
            <h4>本次回执实收正文（第 {{ linkedHandover?.revision ?? activePosting.basisRevision }} 版）</h4>
            <p class="handover-body" data-testid="linked-receipt-body">{{ linkedReceiptBody }}</p>
          </div>

          <div v-if="activePosting.state === '已领取'" class="posting-check-form handover-form" data-testid="posting-check-form">
            <h4>核对打印件与本次回执后办结</h4>
            <label>
              实际采用版次
              <select v-model.number="checkForm.adoptedRevision" data-testid="check-version">
                <option v-for="revision in (ledger.materials.find(m => m.id === activePosting!.materialId)?.revisions ?? []).filter(r => r.state === '已核发')" :key="revision.number" :value="revision.number">
                  第 {{ revision.number }} 版 · {{ revision.state }}
                </option>
              </select>
            </label>
            <label>
              核对登记点
              <input v-model="checkForm.registrationPoint" list="registration-point-options" maxlength="40" data-testid="check-point" />
              <datalist id="registration-point-options">
                <option v-for="point in pointOptions" :key="point" :value="point" />
              </datalist>
            </label>
            <fieldset class="oldpaper-choice" data-testid="oldpaper-choice">
              <legend>墙上旧纸处理（按实际张贴方式核对）</legend>
              <label><input type="radio" v-model="checkForm.oldPaperChoice" value="keep-v1" data-testid="old-keep" />
                留用第 {{ activePosting.wallRevision }} 版，在旁边贴明确适用第 {{ activePosting.wallRevision }} 版的东桌更正条</label>
              <label><input type="radio" v-model="checkForm.oldPaperChoice" value="replace-v1" data-testid="old-replace" />
                撤下第 {{ activePosting.wallRevision }} 版，换贴完整东桌公告（保留 16:00 与凭领用单取件说明）</label>
            </fieldset>
            <label class="printed-check">
              <input type="checkbox" v-model="checkForm.printedChecked" data-testid="printed-checked" />
              已核对 A4 打印稿与本次回执：登记点变化、版次依据和办理要点一致
            </label>
            <label>核对备注（可选） <input v-model="checkForm.note" maxlength="300" data-testid="check-note" /></label>
            <div class="form-actions">
              <button type="button" class="btn primary" data-testid="complete-posting" @click="completePostingItem">办结张贴</button>
            </div>
          </div>

          <div v-if="doneCheck" class="posting-done" data-testid="posting-done">
            <h4>办结回执核对结论</h4>
            <dl class="receipt-fields">
              <div><dt>实际采用版次</dt><dd data-testid="receipt-version">第 {{ doneCheck.adoptedRevision }} 版</dd></div>
              <div><dt>登记点</dt><dd data-testid="receipt-point">{{ doneCheck.registrationPoint }}</dd></div>
              <div><dt>旧纸处理</dt><dd data-testid="receipt-oldpaper">{{ doneCheck.oldPaper }}</dd></div>
              <div><dt>打印件核对</dt><dd>{{ doneCheck.printedChecked ? '已核对一致' : '未核对' }}</dd></div>
              <div v-if="doneCheck.note"><dt>备注</dt><dd>{{ doneCheck.note }}</dd></div>
              <div><dt>办结时间</dt><dd><time>{{ new Date(doneCheck.checkedAt).toLocaleString() }}</time></dd></div>
            </dl>
            <button type="button" class="btn" data-testid="download-posting-receipt" @click="exportPostingReceipt">下载办结回执 JSON</button>
          </div>
          <p v-if="activePosting.state === '已退回'" class="error-text">该张贴待办已退回。</p>
        </template>
      </article>
    </section>

    <section class="handover-section" aria-label="既有交接">
      <h3>既有接班交接</h3>
      <ul class="handover-list">
        <li v-for="item in transfers" :key="item.id">
          <button class="btn" :class="{ 'btn-selected': selected === item.id }" @click="selected = item.id; explanation = ''">{{ title(item.materialId) }} · 第 {{ item.revision }} 版</button>
          <span class="state-tag" :data-state="item.state">{{ item.state }}</span>
        </li>
        <li v-if="!transfers.length">这个席位暂无交接</li>
      </ul>
      <section v-if="active" class="handover-card" aria-label="本次交接">
        <h3>{{ title(active.materialId) }} · {{ active.state }}</h3>
        <button v-if="active.state === '待领取'" class="btn primary" data-testid="receive-handover" @click="run(() => receiveHandover(selected), '已领取材料')">领取材料</button>
        <template v-if="active.receipt">
          <h4>第 {{ active.receipt.revision }} 版实收正文</h4>
          <p class="handover-body" data-testid="handover-receipt-body">{{ active.receipt.body }}</p>
          <p v-if="active.receipt.source">来源 {{ active.receipt.source.title }} · {{ active.receipt.source.state }}</p>
          <p v-if="active.receipt.resolution" class="resolution-line" data-testid="handover-resolution">办理说明 {{ active.receipt.resolution }}</p>
          <button class="btn" data-testid="download-handover-receipt" @click="exportReceipt">下载内部回执</button>
        </template>
        <p v-if="linkedPostingForActive && active.state === '已领取'" class="posting-link-hint" data-testid="handover-linked-posting">
          本次交接对应同一次张贴办理：{{ linkedPostingForActive.materialTitle }} · 依据第 {{ linkedPostingForActive.basisRevision }} 版 ·
          {{ linkedPostingForActive.mode === 'correction-strip' ? '更正条（留用第 ' + linkedPostingForActive.wallRevision + ' 版）' : '完整换贴稿（撤换第 ' + linkedPostingForActive.wallRevision + ' 版）' }}。
          请核对 A4 打印件与回执后，在上方张贴待办中
          <button type="button" class="link" data-testid="goto-posting-from-handover" @click="openLinkedPosting">打开张贴核对并办结</button>
          ，办结回执会记录实际版次、登记点和旧纸留用/撤下。
        </p>
        <div v-if="active.state === '已领取'" class="handover-form">
          <label>办理说明 <input v-model="explanation" maxlength="300" placeholder="如已通过张贴待办核对办结，可直接在上方张贴待办中办结" /></label>
          <div><button class="btn primary" @click="resolve('已办结')">办结交接</button><button class="btn" @click="resolve('已退回')">退回交接</button></div>
        </div>
      </section>
    </section>

    <p v-if="notice" role="status" data-testid="desk-notice">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text" data-testid="desk-error">{{ error }}</p>
  </section>
</template>
