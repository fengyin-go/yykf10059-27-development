import type { EntryRow } from '@/data/types'

// 复测凭据：同一时刻只能被一个人占用；占用期间其他人只能先交「不占凭据的结果」。
export const MODULE = 'retestcred'
export const ENTITY = '复测凭据'
export const NAME = '复测凭据'
export const OPERATION_TERM = '占用凭据'
export const FIELDS = [
  '凭据编号',
  '关联告警编号',
  '占用人员',
  '占用时间',
  '占用设备',
  '凭据状态',
  '登记编号',
  '负责人',
  '生效版本',
  '附注',
]
export const REQUIRED_FIELDS = ['凭据编号', '关联告警编号']
export const STATUS_ORDER = ['可领用', '占用中', '已核销', '已撤回']
export const ACTION_RULES: Record<string, string> = {
  占用凭据: '占用中',
  释放凭据: '可领用',
  核销凭据: '已核销',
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
