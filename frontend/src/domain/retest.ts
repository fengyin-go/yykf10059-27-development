import type { EntryRow } from '@/data/types'

// 复测台账：只有持凭据、扫到可核验实物的首次提交才生成复测编号；重复提交复用同一编号。
export const MODULE = 'retest'
export const ENTITY = '复测记录'
export const NAME = '复测台账'
export const OPERATION_TERM = '登记复测'
export const FIELDS = [
  '复测编号',
  '原告警编号',
  '旧测点号',
  '原采样设备编号',
  '实际复测设备编号',
  '复测时间',
  '复测人员',
  '复测读数',
  '核定归属',
  '登记编号',
  '负责人',
  '生效版本',
  '附注',
]
export const REQUIRED_FIELDS = ['复测编号', '原告警编号', '实际复测设备编号']
export const STATUS_ORDER = ['草稿', '待核定', '已核定', '已撤回']
export const ACTION_RULES: Record<string, string> = {
  登记复测: '待核定',
  核定归属: '已核定',
  撤回记录: '已撤回',
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}台账`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
