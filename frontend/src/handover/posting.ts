import { POSTING_MODES, type Material, type PostingMode, type Revision } from './ledger'

// 从公告正文里容错提取登记点 / 结束时间 / 取件凭证，
// 既适配带字段标签的规范正文，也适配「北门登记、16:00 结束、凭领用单取件」这类自然写法。

const PLACE_TOKENS = [
  '东桌登记台', '北门登记处', '东桌', '北门', '南门', '西门', '东门',
  '北厅', '南厅', '东厅', '西厅', '前台', '服务台', '登记台', '登记处', '大厅',
]

// 长词优先，避免「北门登记处」被截成「北门」之类的问题（返回短名即可）。
const PLACE_PATTERN = new RegExp(`(${PLACE_TOKENS.slice().sort((a, b) => b.length - a.length).join('|')})`, 'g')

function pickPlace(text: string): string {
  let best: { token: string; distance: number } | null = null
  const regPositions: number[] = []
  for (const match of text.matchAll(/登记/g)) {
    if (match.index !== undefined) regPositions.push(match.index)
  }
  for (const match of text.matchAll(PLACE_PATTERN)) {
    const token = match[1]
    const index = match.index ?? 0
    let distance = Infinity
    for (const pos of regPositions) distance = Math.min(distance, Math.abs(pos - index))
    // 与「登记」紧邻（前后 12 字符内）的地点词最可信；否则保留首个命中。
    if (!best || (distance <= 12 && distance < best.distance)) best = { token, distance }
  }
  if (best && best.distance <= 12) return best.token
  const first = text.match(PLACE_PATTERN)
  return first?.[1] ?? ''
}

/** 从一段正文中提取「当前登记点」，优先识别更正句式与字段标签。 */
function extractRegistrationPoint(text: string): string {
  // 1) 更正句式：登记点由 A 更正为 B / 登记点更正为 B（捕获在括号/标点前截止，避免带入「原北门登记」）
  const placeClass = '[^\\s，,。；;（）()]{1,12}'
  const correctWithFrom = text.match(new RegExp(`登记(?:地点|点|处)?[^。\\n；;]{0,10}?由\\s*(${placeClass}?)\\s*(?:更正|改)为\\s*(${placeClass})`))
  if (correctWithFrom) return pickPlace(correctWithFrom[2]) || correctWithFrom[2].slice(0, 12)
  const correctPlain = text.match(new RegExp(`登记(?:地点|点|处)?[^。\\n；;]{0,10}?(?:更正|改)为\\s*(${placeClass})`))
  if (correctPlain) return pickPlace(correctPlain[1]) || correctPlain[1].slice(0, 12)

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  // 2) 字段标签行：登记地点：xxx / 登记点:xxx / 登记处：xxx
  const labelLine = lines.find(l => /登记(?:地点|点|处)?\s*[：:]/.test(l))
  if (labelLine) {
    const captured = labelLine.split(/[：:]/).slice(1).join('：')
    const place = pickPlace(captured)
    if (place) return place
    return captured.replace(/[（(].*?[)）]/g, '').slice(0, 12).trim()
  }
  // 3) 「北门登记」「在东桌登记」这类紧邻写法
  const adjacent = text.match(new RegExp(`(?:在|于|到|去)?\\s*(${PLACE_TOKENS.slice().sort((a, b) => b.length - a.length).join('|')})\\s*登记`))
  if (adjacent) return adjacent[1]
  // 4) 兜底：与「登记」最近的地点词
  return pickPlace(text)
}

export type NoticeFacts = {
  /** 登记点短名，如「东桌」「北门」 */
  registrationPoint: string
  /** 结束时间，如「16:00」 */
  deadline: string
  /** 取件凭证，如「领用单」 */
  pickup: string
  deadlineText: string
  pickupText: string
}

export function extractNoticeFacts(body: string): NoticeFacts {
  const text = body.replace(/\r\n/g, '\n')

  const registrationPoint = extractRegistrationPoint(text)

  // 结束时间：优先「16:00 结束」，否则取正文中的时间
  let deadline = ''
  const endMatch = text.match(/(\d{1,2}[:：]\d{2})\s*(?:结束|截止|停止|关门)/)
  if (endMatch) deadline = endMatch[1].replace('：', ':')
  if (!deadline) {
    const timeMatch = text.match(/(\d{1,2}[:：]\d{2})/)
    if (timeMatch) deadline = timeMatch[1].replace('：', ':')
  }
  const deadlineText = deadline ? `每日 ${deadline} 结束` : '按公告载明时间结束'

  // 取件凭证：凭领用单取件 / 凭 xx 领取
  let pickup = ''
  const pickupMatch = text.match(/凭\s*([^\s，,。；;）)]{1,20}?)\s*(?:取件|领取|领件)/)
  if (pickupMatch) pickup = pickupMatch[1].replace(/[（(].*?[)）]/g, '').trim()
  if (!pickup) pickup = '领用单'
  const pickupText = `凭${pickup}取件`

  return { registrationPoint, deadline, pickup, deadlineText, pickupText }
}

export type SheetChange = { from: string; to: string; detail: string }

export type PostingSheetModel = {
  mode: PostingMode
  modeLabel: string
  docKind: string
  title: string
  materialTitle: string
  basisVersion: number
  wallVersion: number
  basisState: string
  body: string
  facts: NoticeFacts
  wallFacts: NoticeFacts | null
  change: SheetChange | null
  appliesToText: string
  instruction: string
  oldPaperLabel: string
  requestKeyText: string
}

/**
 * 依据目录中的已核发版本构造张贴稿 A4 版面模型。
 * strip（更正条）：突出登记点变化、适用的旧版次与旧纸留用；
 * full（完整换贴稿）：完整呈现新版正文与旧纸撤换说明。
 */
export function buildPostingSheet(material: Material, basis: Revision, mode: PostingMode): PostingSheetModel {
  const meta = POSTING_MODES[mode]
  const releasedBefore = material.revisions
    .filter(r => r.state === '已核发' && r.number < basis.number)
    .sort((a, b) => b.number - a.number)
  const wall = releasedBefore[0] ?? null
  const facts = extractNoticeFacts(basis.body)
  const wallFacts = wall ? extractNoticeFacts(wall.body) : null

  let change: SheetChange | null = null
  if (wallFacts && wallFacts.registrationPoint && facts.registrationPoint && wallFacts.registrationPoint !== facts.registrationPoint) {
    change = {
      from: wallFacts.registrationPoint,
      to: facts.registrationPoint,
      detail: `第${basis.number}版仅将登记点由「${wallFacts.registrationPoint}」更正为「${facts.registrationPoint}」，16:00 结束与凭领用单取件等其余安排不变。`,
    }
  } else if (facts.registrationPoint) {
    change = {
      from: wallFacts?.registrationPoint ?? '原登记点',
      to: facts.registrationPoint,
      detail: `本次张贴以第${basis.number}版为准，登记点为「${facts.registrationPoint}」，其余事项按公告载明内容执行。`,
    }
  }

  const title = mode === 'correction-strip'
    ? `${material.title} · 登记点更正条`
    : `${material.title} · 完整换贴稿`

  const appliesToText = mode === 'correction-strip'
    ? (wall
      ? `本${meta.docKind}明确适用于公告栏已张贴的《${material.title}》第${wall.number}版（${wallFacts?.registrationPoint ? `原登记点：${wallFacts.registrationPoint}` : '墙上原件'}），与原件配套张贴，不替换原件。`
      : `本${meta.docKind}依据《${material.title}》第${basis.number}版（已核发）制作。`)
    : (wall
      ? `本${meta.docKind}依据《${material.title}》第${basis.number}版（已核发）制作，用于整体替换公告栏已张贴的第${wall.number}版（${wallFacts?.registrationPoint ? `原登记点：${wallFacts.registrationPoint}` : '旧纸'}）。`
      : `本${meta.docKind}依据《${material.title}》第${basis.number}版（已核发）制作。`)

  return {
    mode,
    modeLabel: meta.label,
    docKind: meta.docKind,
    title,
    materialTitle: material.title,
    basisVersion: basis.number,
    wallVersion: wall?.number ?? basis.number,
    basisState: basis.state,
    body: basis.body,
    facts,
    wallFacts,
    change,
    appliesToText,
    instruction: meta.instruction,
    oldPaperLabel: meta.oldPaperLabel,
    requestKeyText: `${material.id}#v${basis.number}#${mode}`,
  }
}
