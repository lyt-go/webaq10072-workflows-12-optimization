import type { Ledger } from './ledger'

// 南厅领件公告的固定情景数据：
// 第 1 版：北门登记、16:00 结束、凭领用单取件（已张贴在公告栏）
// 第 2 版：仅把登记点更正为东桌（两版均已核发）
// 另含 180 张无关纸本通知，使公开目录共有 182 张已核发正文卡。
// 首次打开交接台账（localStorage 无记录）时播种，便于在干净的生产版 Chrome 中复现任务情景；
// 若评测脚本自行写入 `inject-filter-desk:handover:v1`，则以写入的数据为准，不会覆盖。

const SEED_KINDS = ['简报正文', '离线摘录', '发布清单'] as const

const SOUTH_ID = 'scenario-south-hall-pickup'
const SOUTH_TITLE = '南厅领件公告'

const southV1Body = [
  '南厅领件公告（第 1 版）',
  '一、登记地点：北门登记处（北门登记）。',
  '二、办理时间：每日 16:00 结束，请在结束前完成登记。',
  '三、取件方式：凭领用单取件，领用单在登记处核发。',
  '本版为第 1 版，已经核发。',
].join('\n')

const southV2Body = [
  '南厅领件公告（第 2 版）',
  '一、登记地点：东桌登记台（东桌登记）。本次仅将登记点由北门更正为东桌。',
  '二、办理时间：每日 16:00 结束，请在结束前完成登记，安排不变。',
  '三、取件方式：凭领用单取件，领用单在登记处核发，安排不变。',
  '本版为第 2 版，已经核发；除登记点更正为东桌外，其余内容与第 1 版一致。',
].join('\n')

const unrelatedTopics = [
  '消防演练安排', '停水检修通知', '电梯维保提示', '绿化修剪计划', '食堂本周菜单',
  '停车场引导调整', '垃圾分类宣传', '夜间噪音管控', '网络维护窗口', '门禁系统升级',
  '会议室预约规则', '快递摆放提醒', '自行车停放规范', '空调清洗计划', '灭四害消杀通知',
  '图书角开放时间', '健身器材检修', '周末值班表', '宣传栏更换安排', '访客登记流程',
]

function iso(day: number, hour = 9, minute = 0): string {
  return new Date(Date.UTC(2026, 11, day, hour - 8, minute, 0)).toISOString()
}

export function buildScenarioLedger(): Ledger {
  const materials: Ledger['materials'] = [
    {
      id: SOUTH_ID,
      title: SOUTH_TITLE,
      kind: '简报正文',
      revisions: [
        { number: 1, body: southV1Body, createdAt: iso(8, 10, 0), state: '已核发' },
        { number: 2, body: southV2Body, createdAt: iso(10, 15, 30), state: '已核发' },
      ],
    },
  ]

  for (let i = 1; i <= 180; i += 1) {
    const n = String(i).padStart(3, '0')
    const topic = unrelatedTopics[(i - 1) % unrelatedTopics.length]
    const kind = SEED_KINDS[(i - 1) % SEED_KINDS.length]
    materials.push({
      id: `scenario-paper-notice-${n}`,
      title: `纸本通知 ${n} · ${topic}`,
      kind,
      revisions: [
        {
          number: 1,
          body: [
            `纸本通知（无关事项 ${n}）：${topic}。`,
            `该通知为公告栏中的普通纸本通知，编号 ${n}，与领件登记无关。`,
            '请相关人员按通知内容知悉并办理本通知所载事项即可。',
          ].join('\n'),
          createdAt: iso(1 + (i % 10), 8 + (i % 9), (i * 7) % 60),
          state: '已核发',
        },
      ],
    })
  }

  const handoverId = 'scenario-handover-south-v2-night'
  const events: Ledger['events'] = [
    { id: 'scenario-event-1', at: iso(8, 10, 5), action: '登记材料', target: SOUTH_ID },
    { id: 'scenario-event-2', at: iso(8, 10, 10), action: '核发材料', target: SOUTH_ID },
    { id: 'scenario-event-3', at: iso(10, 15, 35), action: '登记修订', target: SOUTH_ID },
    { id: 'scenario-event-4', at: iso(10, 15, 40), action: '核发材料', target: SOUTH_ID },
    { id: 'scenario-event-5', at: iso(11, 8, 30), action: '送交接班席', target: handoverId, desk: '晚班' },
  ]

  return {
    version: 1,
    materials,
    handovers: [
      {
        id: handoverId,
        materialId: SOUTH_ID,
        revision: 2,
        desk: '晚班',
        state: '待领取',
        createdAt: iso(11, 8, 30),
      },
    ],
    events,
    checks: [],
    postings: [],
  }
}

export const scenarioStorageKey = 'inject-filter-desk:handover:v1'
