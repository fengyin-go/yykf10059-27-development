import type { EntryRow } from '@/data/types'

// 待查单：扫不到可核验实物、归属冲突或未核实证据转下一班时保留；空结果不等于结案。
export const MODULE = 'investigation'
export const ENTITY = '待查单'
export const NAME = '待查单'
export const OPERATION_TERM = '建待查单'
export const FIELDS = [
  '待查编号',
  '关联告警编号',
  '旧测点号',
  '建单时间',
  '建单人员',
  '待查原因',
  '接班人员',
  '登记编号',
  '负责人',
  '生效版本',
  '附注',
]
export const REQUIRED_FIELDS = ['待查编号', '关联告警编号', '待查原因']
export const STATUS_ORDER = ['草稿', '待查中', '转下一班', '已核实', '已撤回']
export const ACTION_RULES: Record<string, string> = {
  建待查单: '待查中',
  转下一班: '转下一班',
  核实关闭: '已核实',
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
