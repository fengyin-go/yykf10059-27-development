import type { EntryRow } from '@/data/types'

// 历史装配记录：证明「采样当时」测点装在哪台设备上，可能迟到，不参与现场判定的即时裁决。
export const MODULE = 'assembly'
export const ENTITY = '历史装配记录'
export const NAME = '历史装配记录'
export const OPERATION_TERM = '归档装配'
export const FIELDS = [
  '测点编号',
  '采样设备编号',
  '装配开始',
  '装配结束',
  '数据来源',
  '登记编号',
  '负责人',
  '生效版本',
  '附注',
]
export const REQUIRED_FIELDS = ['测点编号', '采样设备编号']
export const STATUS_ORDER = ['草稿', '待核对', '已归档', '已撤回']
export const ACTION_RULES: Record<string, string> = {
  归档装配: '已归档',
  提交核对: '待核对',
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
