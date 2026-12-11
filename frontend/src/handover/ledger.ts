import { listRows } from '@/data/local-store'
import { MODULE_BY_KEY } from '@/data/modules'
import { buildScenarioLedger } from './scenarioSeed'

export const materialKinds = ['简报正文', '离线摘录', '发布清单'] as const
export const receivingDesks = ['早班', '晚班', '发布值守'] as const
export type MaterialKind = typeof materialKinds[number]
export type Desk = typeof receivingDesks[number]

type Source = { module: string; row: number; title: string; state: string }
export type Material = { id: string; title: string; kind: MaterialKind; revisions: Revision[] }
export type Revision = { number: number; body: string; createdAt: string; state: '草稿' | '已核发' | '已撤回'; source?: Source }
type Handover = { id: string; materialId: string; revision: number; desk: Desk; state: '待领取' | '已领取' | '已办结' | '已退回'; createdAt: string; receipt?: Receipt }
type Receipt = { materialTitle: string; body: string; kind: MaterialKind; revision: number; source?: Source; receivedAt: string; resolution?: string }
type Event = { id: string; at: string; action: string; target: string; desk?: Desk }
export type ReceiptCheck = { id: string; title: string; revision: number; result: '相符' | '有出入'; note: string; checkedAt: string }

// ===== 张贴办理（发布目录 → 晚班张贴待办 → 接班办理办结回执）=====

export type PostingMode = 'correction-strip' | 'full-replacement'
export type OldPaperChoice = 'keep-v1' | 'replace-v1'
export type PostingState = '待张贴' | '已领取' | '已办结' | '已退回'

export type PostingCheck = {
  /** 本次办结实际采用的公告版次 */
  adoptedRevision: number
  /** 核对后的登记点，如「东桌」 */
  registrationPoint: string
  /** 旧纸处置的中文结论：留用第 N 版 / 撤下第 N 版 */
  oldPaper: string
  oldPaperChoice: OldPaperChoice
  /** 是否核对了 A4 打印件与本次回执正文 */
  printedChecked: boolean
  note: string
  checkedAt: string
}

export type PostingReceipt = { receivedAt?: string; check?: PostingCheck; resolvedAt?: string }

export type Posting = {
  id: string
  /** 同一次张贴办理的幂等键：材料 + 依据版本 + 张贴稿类型 */
  requestKey: string
  materialId: string
  materialTitle: string
  /** 张贴稿依据的已核发版本（南厅情景为第 2 版） */
  basisRevision: number
  /** 墙上已贴、被本次更正针对的旧版本（南厅情景为第 1 版） */
  wallRevision: number
  mode: PostingMode
  oldPaperChoice: OldPaperChoice
  desk: Desk
  state: PostingState
  createdAt: string
  /** 关联既有的接班交接（同材料同版本同席位） */
  handoverId?: string
  receipt?: PostingReceipt
}

export type Ledger = { version: 1; materials: Material[]; handovers: Handover[]; events: Event[]; checks: ReceiptCheck[]; postings: Posting[] }

export const POSTING_MODES: Record<PostingMode, {
  label: string
  docKind: string
  oldPaperChoice: OldPaperChoice
  oldPaperLabel: string
  instruction: string
}> = {
  'correction-strip': {
    label: '东桌更正条',
    docKind: '登记点更正条',
    oldPaperChoice: 'keep-v1',
    oldPaperLabel: '留用第 1 版，在旁边张贴东桌更正条',
    instruction: '保留公告栏上已张贴的第 1 版原件，把本更正条张贴在第 1 版旁边；更正条明确适用于第 1 版，不要求撤下原件。',
  },
  'full-replacement': {
    label: '完整换贴稿',
    docKind: '完整换贴公告',
    oldPaperChoice: 'replace-v1',
    oldPaperLabel: '撤下第 1 版，换贴完整东桌公告',
    instruction: '撤下公告栏上的第 1 版（北门登记），换贴本完整公告。本稿已载明东桌登记、16:00 结束与凭领用单取件，办理取件时无需另找旧通知。',
  },
}

const storageKey = 'inject-filter-desk:handover:v1'
const now = () => new Date().toISOString()
const id = () => globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`

function emptyLedger(): Ledger {
  return { version: 1, materials: [], handovers: [], events: [], checks: [], postings: [] }
}

export function readLedger(): Ledger {
  const data = localStorage.getItem(storageKey)
  if (!data) {
    // 首次使用：播种南厅公告（两版已核发）+ 180 张无关纸本通知的演示情景。
    const seeded = buildScenarioLedger()
    try { localStorage.setItem(storageKey, JSON.stringify(seeded)) } catch { /* 隐私模式等场景下仅本次内存有效 */ }
    return seeded
  }
  const loaded = JSON.parse(data) as Partial<Ledger>
  if (loaded.version !== 1 || !Array.isArray(loaded.materials) || !Array.isArray(loaded.handovers) || !Array.isArray(loaded.events)) {
    throw new Error('交接台账格式无法读取')
  }
  return {
    version: 1,
    materials: loaded.materials,
    handovers: loaded.handovers,
    events: loaded.events,
    checks: Array.isArray(loaded.checks) ? loaded.checks : [],
    postings: Array.isArray(loaded.postings) ? loaded.postings : [],
  }
}

/** 清空交接台账并重新播种情景数据（供「重置全部数据」使用）。 */
export function resetHandoverLedger(): Ledger {
  const seeded = buildScenarioLedger()
  localStorage.setItem(storageKey, JSON.stringify(seeded))
  return seeded
}

function update<T>(operation: (ledger: Ledger) => T): T {
  const ledger = readLedger()
  const result = operation(ledger)
  localStorage.setItem(storageKey, JSON.stringify(ledger))
  return result
}

function append(ledger: Ledger, action: string, target: string, desk?: Desk) {
  ledger.events.push({ id: id(), at: now(), action, target, desk })
}

function materialAt(ledger: Ledger, key: string) {
  const item = ledger.materials.find(r => r.id === key)
  if (!item) throw new Error('没有找到此材料')
  return item
}

function revisionAt(item: Material, number: number) {
  const revision = item.revisions.find(r => r.number === number)
  if (!revision) throw new Error('没有找到此材料版本')
  return revision
}

function handoverAt(ledger: Ledger, key: string) {
  const item = ledger.handovers.find(r => r.id === key)
  if (!item) throw new Error('没有找到此交接')
  return item
}

function postingAt(ledger: Ledger, key: string) {
  const item = ledger.postings.find(r => r.id === key)
  if (!item) throw new Error('没有找到此张贴待办')
  return item
}

export function listSourceRecords() {
  return ['filter', 'whitelist', 'sanitize', 'batch'].flatMap(module => {
    const info = MODULE_BY_KEY.get(module)
    return info ? listRows(module).map(row => ({ module, row: row.id, title: `${info.name} · ${row[info.fields[0]]}`, state: row.status })) : []
  })
}

function makeRevision(number: number, body: string, source?: Source): Revision {
  const text = body.trim()
  if (!text || text.length > 60000) throw new Error('正文须为 1 至 60000 字符')
  return { number, body: text, createdAt: now(), state: '草稿', source }
}

export function registerMaterial(title: string, kind: MaterialKind, body: string, source?: Source) {
  const label = title.trim()
  if (!label || label.length > 80) throw new Error('标题须为 1 至 80 字符')
  if (!materialKinds.includes(kind)) throw new Error('材料类别无效')
  return update(ledger => {
    const item = { id: id(), title: label, kind, revisions: [makeRevision(1, body, source)] }
    ledger.materials.push(item)
    append(ledger, '登记材料', item.id)
    return item.id
  })
}

export function reviseMaterial(key: string, body: string, source?: Source) {
  return update(ledger => {
    const item = materialAt(ledger, key)
    const number = item.revisions[item.revisions.length - 1].number + 1
    item.revisions.push(makeRevision(number, body, source))
    append(ledger, '登记修订', item.id)
  })
}

export function changeRelease(key: string, number: number, next: '已核发' | '已撤回') {
  return update(ledger => {
    const revision = revisionAt(materialAt(ledger, key), number)
    if (next === '已核发' && revision.state !== '草稿') throw new Error('只能核发草稿版本')
    if (next === '已撤回' && revision.state !== '已核发') throw new Error('只能撤回已核发版本')
    revision.state = next
    append(ledger, next === '已核发' ? '核发材料' : '撤回核发', key)
  })
}

export function dispatchMaterial(key: string, number: number, desk: Desk) {
  if (!receivingDesks.includes(desk)) throw new Error('接班席无效')
  return update(ledger => {
    const item = materialAt(ledger, key)
    const revision = revisionAt(item, number)
    if (revision.state !== '已核发') throw new Error('该版本当前未核发')
    const transfer: Handover = { id: id(), materialId: key, revision: number, desk, state: '待领取', createdAt: now() }
    ledger.handovers.push(transfer)
    append(ledger, '送交接班席', transfer.id, desk)
    return transfer.id
  })
}

function applyReceiveHandover(ledger: Ledger, handover: Handover) {
  if (handover.state !== '待领取') return
  const material = materialAt(ledger, handover.materialId)
  const revision = revisionAt(material, handover.revision)
  if (revision.state !== '已核发') throw new Error('材料已失去领取资格')
  handover.receipt = {
    materialTitle: material.title, body: revision.body, revision: revision.number,
    kind: material.kind, source: revision.source, receivedAt: now(),
  }
  handover.state = '已领取'
  append(ledger, '领取材料', handover.id, handover.desk)
}

export function receiveHandover(key: string) {
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '待领取') throw new Error('此交接已经受理')
    applyReceiveHandover(ledger, handover)
  })
}

export function resolveHandover(key: string, next: '已办结' | '已退回', explanation: string) {
  const reason = explanation.trim()
  if (!reason || reason.length > 300) throw new Error('办理说明须为 1 至 300 字符')
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '已领取' || !handover.receipt) throw new Error('只有已领取的交接可以办结或退回')
    handover.state = next
    handover.receipt.resolution = reason
    append(ledger, next === '已办结' ? '办结交接' : '退回交接', key, handover.desk)
  })
}

// ===== 发布目录公开清单 =====

export type CatalogEntry = {
  key: string
  materialId: string
  title: string
  kind: MaterialKind
  version: number
  body: string
  releasedVersions: number[]
}

/** 目录条目：每个已核发版本一条（南厅公告两版分别可查）。 */
export function catalogEntries(ledger: Ledger): CatalogEntry[] {
  return ledger.materials.flatMap(material => {
    const released = material.revisions.filter(r => r.state === '已核发')
    return released.map(revision => ({
      key: `${material.id}:${revision.number}`,
      materialId: material.id,
      title: material.title,
      kind: material.kind,
      version: revision.number,
      body: revision.body,
      releasedVersions: released.map(r => r.number),
    }))
  })
}

export function publicCatalog(ledger: Ledger) {
  return catalogEntries(ledger).map(r => ({ title: r.title, kind: r.kind, version: r.version, body: r.body }))
}

export function internalReceipt(ledger: Ledger, key: string) {
  const handover = handoverAt(ledger, key)
  if (!handover.receipt) throw new Error('尚无领取凭据')
  return { version: 1, ...handover }
}

export function recordReceiptCheck(title: string, revision: number, result: ReceiptCheck['result'], note: string) {
  const explanation = note.trim()
  if (!explanation || explanation.length > 300) throw new Error('核对说明须为 1 至 300 字符')
  return update(ledger => {
    const item = { id: id(), title, revision, result, note: explanation, checkedAt: now() }
    ledger.checks.push(item)
    append(ledger, `回执核对${result}`, item.id)
    return item.id
  })
}

// ===== 张贴待办：幂等提交、领取、带版次/登记点/旧纸结论的办结回执 =====

export function postingRequestKey(materialId: string, revision: number, mode: PostingMode) {
  return `${materialId}#v${revision}#${mode}`
}

export type SubmitPostingResult = { id: string; duplicated: boolean; posting: Posting }

/**
 * 从发布目录的张贴稿发起一次纸面更新，送交晚班张贴。
 * 同一材料、同一依据版本、同一种张贴稿类型构成同一次张贴办理：
 * 重复提交（连点、刷新后再提交）只返回已有待办，不新增记录。
 */
export function submitPosting(input: { materialId: string; revision: number; mode: PostingMode; desk?: Desk }): SubmitPostingResult {
  const desk = input.desk ?? '晚班'
  if (!receivingDesks.includes(desk)) throw new Error('接班席无效')
  if (!POSTING_MODES[input.mode]) throw new Error('张贴稿类型无效')
  return update(ledger => {
    const item = materialAt(ledger, input.materialId)
    const revision = revisionAt(item, input.revision)
    if (revision.state !== '已核发') throw new Error('只能为已核发版本发起张贴')
    const requestKey = postingRequestKey(item.id, revision.number, input.mode)
    const existing = ledger.postings.find(p => p.requestKey === requestKey)
    if (existing) return { id: existing.id, duplicated: true, posting: existing }

    const wall = item.revisions
      .filter(r => r.state === '已核发' && r.number < revision.number)
      .sort((a, b) => b.number - a.number)[0]
    const linkedHandover = [...ledger.handovers].reverse()
      .find(h => h.materialId === item.id && h.revision === revision.number && h.desk === desk)

    const posting: Posting = {
      id: id(),
      requestKey,
      materialId: item.id,
      materialTitle: item.title,
      basisRevision: revision.number,
      wallRevision: wall?.number ?? revision.number,
      mode: input.mode,
      oldPaperChoice: POSTING_MODES[input.mode].oldPaperChoice,
      desk,
      state: '待张贴',
      createdAt: now(),
      handoverId: linkedHandover?.id,
    }
    ledger.postings.push(posting)
    append(ledger, '发起张贴待办', posting.id, desk)
    return { id: posting.id, duplicated: false, posting }
  })
}

/** 晚班在接班办理领取张贴件；若关联的第 2 版交接尚待领取，一并领取以生成「本次回执」。 */
export function receivePosting(key: string) {
  return update(ledger => {
    const posting = postingAt(ledger, key)
    if (posting.state !== '待张贴') throw new Error('此张贴待办已经受理')
    posting.state = '已领取'
    posting.receipt = { ...(posting.receipt ?? {}), receivedAt: now() }
    if (posting.handoverId) {
      const handover = ledger.handovers.find(h => h.id === posting.handoverId)
      if (handover && handover.state === '待领取') applyReceiveHandover(ledger, handover)
    }
    append(ledger, '领取张贴件', key, posting.desk)
  })
}

export type PostingCheckInput = {
  adoptedRevision: number
  registrationPoint: string
  oldPaperChoice: OldPaperChoice
  printedChecked: boolean
  note?: string
}

function composePostingResolution(check: PostingCheck, posting: Posting): string {
  const modeLabel = POSTING_MODES[posting.mode].label
  const base = `张贴办结核对（${modeLabel}）：实际采用第${check.adoptedRevision}版；登记点：${check.registrationPoint}；旧纸：${check.oldPaper}；A4 打印件与本次回执已核对一致。`
  return check.note ? `${base} 备注：${check.note}` : base
}

/** 办结张贴：回执必须落盘实际版次、登记点、旧纸留用/撤下结论；并同步办结关联交接。 */
export function completePosting(key: string, input: PostingCheckInput): Posting {
  return update(ledger => {
    const posting = postingAt(ledger, key)
    if (posting.state !== '已领取') throw new Error('只有已领取的张贴待办可以办结')
    const material = materialAt(ledger, posting.materialId)
    const adopted = revisionAt(material, input.adoptedRevision)
    if (adopted.state !== '已核发') throw new Error('实际采用的版次必须是已核发版本')
    const point = input.registrationPoint.trim()
    if (!point || point.length > 40) throw new Error('登记点须为 1 至 40 字符')
    if (!input.printedChecked) throw new Error('请先核对打印件与本次回执')
    if (input.oldPaperChoice !== 'keep-v1' && input.oldPaperChoice !== 'replace-v1') throw new Error('旧纸处理方式无效')

    const oldPaper = input.oldPaperChoice === 'keep-v1'
      ? `留用第${posting.wallRevision}版`
      : `撤下第${posting.wallRevision}版`
    const check: PostingCheck = {
      adoptedRevision: input.adoptedRevision,
      registrationPoint: point,
      oldPaper,
      oldPaperChoice: input.oldPaperChoice,
      printedChecked: true,
      note: (input.note ?? '').trim().slice(0, 300),
      checkedAt: now(),
    }
    posting.state = '已办结'
    posting.receipt = {
      ...(posting.receipt ?? {}),
      receivedAt: posting.receipt?.receivedAt ?? now(),
      check,
      resolvedAt: now(),
    }
    append(ledger, '办结张贴', posting.id, posting.desk)

    // 同步既有的接班交接：领取凭证 + 办结说明（说明中含版次/登记点/旧纸结论）。
    if (posting.handoverId) {
      const handover = ledger.handovers.find(h => h.id === posting.handoverId)
      if (handover) {
        if (handover.state === '待领取') applyReceiveHandover(ledger, handover)
        if (handover.state === '已领取' && handover.receipt) {
          handover.state = '已办结'
          handover.receipt.resolution = composePostingResolution(check, posting)
          append(ledger, '办结交接', handover.id, handover.desk)
        }
      }
    }
    return posting
  })
}

export function returnPosting(key: string, reason: string) {
  const explanation = reason.trim()
  if (!explanation || explanation.length > 300) throw new Error('退回说明须为 1 至 300 字符')
  return update(ledger => {
    const posting = postingAt(ledger, key)
    if (posting.state !== '已领取') throw new Error('只有已领取的张贴待办可以退回')
    posting.state = '已退回'
    posting.receipt = { ...(posting.receipt ?? {}), resolvedAt: now(), check: undefined }
    append(ledger, '退回张贴', key, posting.desk)
  })
}

/** 办结回执文档：供晚班下载 JSON 留档，字段与发布目录张贴稿一一对应。 */
export function postingReceiptDocument(ledger: Ledger, key: string) {
  const posting = postingAt(ledger, key)
  if (!posting.receipt?.check) throw new Error('该张贴待办尚未办结，尚无办结回执')
  const material = ledger.materials.find(m => m.id === posting.materialId)
  const basis = material?.revisions.find(r => r.number === posting.basisRevision)
  const handover = posting.handoverId ? ledger.handovers.find(h => h.id === posting.handoverId) : undefined
  const check = posting.receipt.check
  return {
    version: 1,
    type: 'posting-completion-receipt',
    generatedAt: now(),
    posting: {
      id: posting.id,
      requestKey: posting.requestKey,
      materialId: posting.materialId,
      materialTitle: posting.materialTitle,
      basisRevision: posting.basisRevision,
      wallRevision: posting.wallRevision,
      mode: posting.mode,
      modeLabel: POSTING_MODES[posting.mode].label,
      oldPaperChoice: posting.oldPaperChoice,
      desk: posting.desk,
      state: posting.state,
      createdAt: posting.createdAt,
    },
    check: {
      adoptedRevision: check.adoptedRevision,
      registrationPoint: check.registrationPoint,
      oldPaper: check.oldPaper,
      oldPaperChoice: check.oldPaperChoice,
      printedChecked: check.printedChecked,
      note: check.note,
      checkedAt: check.checkedAt,
    },
    printedDraft: basis ? { materialTitle: material?.title ?? posting.materialTitle, revision: basis.number, state: basis.state, body: basis.body } : undefined,
    handover: handover ? {
      id: handover.id,
      revision: handover.revision,
      desk: handover.desk,
      state: handover.state,
      receipt: handover.receipt ? {
        receivedAt: handover.receipt.receivedAt,
        revision: handover.receipt.revision,
        materialTitle: handover.receipt.materialTitle,
        body: handover.receipt.body,
        resolution: handover.receipt.resolution ?? '',
      } : undefined,
    } : undefined,
  }
}

export { emptyLedger }
