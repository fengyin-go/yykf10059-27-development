import type { EntryRow } from '@/data/types'

// 现场证据：每次扫码、每次补扫都留痕，未核实的证据随待查单转下一班，不会因空结果被清掉。
export const MODULE = 'evidence'
export const ENTITY = '现场证据'
export const NAME = '现场证据'
export const OPERATION_TERM = '留存证据'
export const FIELDS = [
  '证据编号',
  '关联告警编号',
  '旧测点号',
  '扫描设备编号',
  '扫描时间',
  '扫描人员',
  '核实结果',
  '是否占凭据',
  '复测编号',
  '登记编号',
  '负责人',
  '生效版本',
  '附注',
]
export const REQUIRED_FIELDS = ['证据编号', '关联告警编号', '核实结果']
export const STATUS_ORDER = ['草稿', '待核实', '已采信', '未核实', '已撤回']
export const ACTION_RULES: Record<string, string> = {
  留存证据: '待核实',
  采信证据: '已采信',
  转下一班: '未核实',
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
