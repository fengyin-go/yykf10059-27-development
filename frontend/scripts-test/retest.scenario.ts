/* 复测核验端到端场景测试（Node + 本地存储回退），不进入 src 构建。 */
const mem = new Map<string, string>()
const store = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as { window?: unknown }).window = { localStorage: store }
;(globalThis as { localStorage?: unknown }).localStorage = store

import { listRows, saveRows } from '@/data/local-store'
import { runAction } from '@/api/local-service'
import {
  claimCredential,
  clearScanSession,
  closeAlert,
  confirmRetestOwnership,
  equipmentTodo,
  getAlertDetail,
  getCredential,
  handoverInvestigation,
  loadScanSession,
  matchEquipment,
  releaseCredential,
  saveScanSession,
  setSimulatedOnline,
  submitScan,
  traceClosure,
} from '@/api/retest-service'

let failures = 0
function check(name: string, cond: boolean, extra = '') {
  if (cond) {
    console.log(`PASS  ${name}`)
  } else {
    failures++
    console.error(`FAIL  ${name} ${extra}`)
  }
}

const ALERT_ID = 1001
const 甲 = '维修员甲（B泵接班人）'
const 乙 = '维修员乙（A泵接班人）'

async function main() {
  // S1 关联设备为空时保留原始测量
  const detail0 = await getAlertDetail(ALERT_ID)
  check('S1a 告警关联设备编号为空', detail0!.linkedEquipment === '')
  check('S1b 保留告警原始测量记录', detail0!.originalReading !== null && detail0!.originalReadingText.includes('11.6'))
  check('S1c 旧测点号解析为 AB12-V07', detail0!.oldPoint === 'AB12-V07')
  check('S1d 迟到装配记录证明采样时在 A 泵', detail0!.originDeviceAtSampling === 'PUMP-A-01')
  check('S1e 初始不可结案', detail0!.closeable === false)

  // S2 设备匹配：唯一 / 多设备歧义 / 空 / 不存在
  const mB = await matchEquipment('PUMP-B-02')
  check('S2a B泵实物码唯一匹配', mB.verdict === 'unique' && mB.candidates[0]['设备编号'] === 'PUMP-B-02')
  const mAB = await matchEquipment('AB12')
  check('S2b AB12 前缀命中两台泵需分别核验', mAB.verdict === 'multiple' && mAB.candidates.length === 2, mAB.reason)
  check('S2c 匹配失败说明原因', mAB.reason.includes('AB12'))
  const mEmpty = await matchEquipment('')
  check('S2d 空扫描给出失败原因', mEmpty.verdict === 'none' && mEmpty.reason.includes('为空'))
  const mUnknown = await matchEquipment('UNKNOWN-99')
  check('S2e 不在册实物码匹配失败', mUnknown.verdict === 'none' && mUnknown.reason.includes('找不到'))

  // S3 凭据唯一占用
  const claimA = await claimCredential(ALERT_ID, 甲)
  check('S3a 甲占用凭据成功', claimA.ok && (await getCredential(ALERT_ID)).occupiedBy === 甲)
  const claimB = await claimCredential(ALERT_ID, 乙)
  check('S3b 乙不能重复占用且看到占用人', !claimB.ok && claimB.message.includes(甲))
  const claimAAgain = await claimCredential(ALERT_ID, 甲)
  check('S3c 占用人本人可续核', claimAAgain.ok)

  // S4 乙先交不占凭据的结果
  const r4 = await submitScan({ alertId: ALERT_ID, worker: 乙, scannedCode: 'PUMP-B-02', useCredential: false })
  const retestsAfter4 = await listRows('retest')
  check('S4a 不持凭据可提交结果', r4.ok)
  check('S4b 不持凭据不签发复测编号', retestsAfter4.length === 0)
  const evid4 = (await listRows('evidence')).at(-1)!
  check('S4c 证据标记为不占凭据', evid4['是否占凭据'] === '否' && evid4.status === '已采信')

  // S5 甲持凭据在 B 泵首次复测 → 唯一复测编号 + 归属冲突
  const r5 = await submitScan({ alertId: ALERT_ID, worker: 甲, scannedCode: 'PUMP-B-02', reading: '6.2', useCredential: true })
  const retests5 = await listRows('retest')
  check('S5a 首次持凭据签发复测编号', r5.ok && !!r5.retestNo && retests5.length === 1)
  const rt = retests5[0]
  check('S5b 实际复测设备为 B 泵', rt['实际复测设备编号'] === 'PUMP-B-02')
  check('S5c 原采样设备取迟到装配记录为 A 泵', rt['原采样设备编号'] === 'PUMP-A-01')
  check('S5d 两份事实并存记为归属冲突', String(rt['核定归属']).includes('归属冲突'))
  check('S5e 冲突自动开待查单', !!r5.investigationNo && r5.message.includes('不能据此结清'))
  const detail5 = await getAlertDetail(ALERT_ID)
  check('S5f 冲突未消除不可结案', detail5.closeable === false && detail5.closeReason.includes('不一致'))

  // S6 不能因扫到 B 就宣告 A 已复测/结案
  const close6 = await closeAlert(ALERT_ID, 甲)
  check('S6 冲突状态结案被拒绝', !close6.ok && close6.message.includes('不能给任一设备结清'))
  const alert6 = (await listRows('alert')).find((a) => Number(a.id) === ALERT_ID)!
  check('S6b 告警仍处于待确认未结案', alert6.status === '待确认')
  const genericConfirm = await runAction('alert', ALERT_ID, '确认告警')
  check('S6c 通用工作台不能绕过复测直接结案', !genericConfirm.ok && genericConfirm.message.includes('复测核验'))

  // S7 重复扫码幂等：换扫 A 泵也只复用首次复测编号
  const before = (await listRows('retest')).length
  const r7 = await submitScan({ alertId: ALERT_ID, worker: 甲, scannedCode: 'PUMP-A-01', useCredential: true })
  const after = (await listRows('retest')).length
  check('S7a 重复提交复用首次复测编号', r7.ok && r7.retestNo === rt['复测编号'])
  check('S7b 不再给第二台设备发复测', before === after && after === 1)

  // S8 锁屏打断续核
  saveScanSession({ alertId: ALERT_ID, worker: 甲, scannedCode: 'PUMP-B-02', reading: '6.2', useCredential: true })
  const session = loadScanSession(ALERT_ID)
  check('S8a 本机草稿可恢复续核', session !== null && session!.scannedCode === 'PUMP-B-02')
  clearScanSession(ALERT_ID)
  check('S8b 提交后清除续核草稿', loadScanSession(ALERT_ID) === null)

  // S9 空结果不等同结案
  const r9 = await submitScan({ alertId: ALERT_ID, worker: 甲, scannedCode: '', useCredential: true })
  check('S9a 空扫描被拒并保留待查单', !r9.ok && !!r9.investigationNo)
  check('S9b 空结果未产生复测', (await listRows('retest')).length === 1)
  const inv = await listRows('investigation')
  check('S9c 待查单持续保留（同一告警复用一张）', inv.length === 1 && ['待查中', '转下一班'].includes(String(inv[0].status)))

  // S10 未核实证据转下一班
  const r10 = await handoverInvestigation(Number(inv[0].id), 乙)
  check('S10a 待查单可转下一班', r10.ok && (await listRows('investigation'))[0].status === '转下一班')
  const evUnverified = (await listRows('evidence')).filter((e) => e.status === '未核实')
  check('S10b 未核实证据随单保留', evUnverified.length >= 1)

  // S11 旧机断网：凭据动作受限，不占凭据结果仍可交，结案受限
  setSimulatedOnline(false)
  const claimOffline = await claimCredential(ALERT_ID, 乙)
  check('S11a 离线不能占用凭据', !claimOffline.ok && claimOffline.message.includes('离线'))
  const r11 = await submitScan({ alertId: ALERT_ID, worker: 乙, scannedCode: 'PUMP-A-01', useCredential: false })
  check('S11b 离线可交不占凭据结果', r11.ok && r11.evidenceId !== undefined)
  const closeOffline = await closeAlert(ALERT_ID, 甲)
  check('S11c 离线不能结案', !closeOffline.ok)
  setSimulatedOnline(true)
  const releaseOther = await releaseCredential(ALERT_ID, 乙)
  check('S11d 非占用人不能释放凭据', !releaseOther.ok)

  // S12 设备待办随可核验设备号更新
  const todo = await equipmentTodo(ALERT_ID)
  check('S12 待办包含两台已核验设备号', todo.devices.includes('PUMP-A-01') && todo.devices.includes('PUMP-B-02'))

  // S13 可结案路径：构造一致的采样/实测设备，验证双向追溯
  const assemblies = await listRows('assembly')
  const fixed = assemblies.map((a) => {
    if (a['采样设备编号'] === 'PUMP-A-01') return { ...a, 装配开始: '2026-11-19' } // A 泵装配晚于采样日，不再覆盖
    return { ...a, 装配开始: '2026-11-01' } // B 泵装配覆盖采样日 11-18
  })
  await saveRows('assembly', fixed)
  const detail13pre = await getAlertDetail(ALERT_ID)
  check('S13a 装配修正后采样设备认定为 B 泵', detail13pre.originDeviceAtSampling === 'PUMP-B-02')
  const retestRows = await listRows('retest')
  const idx = retestRows.findIndex((r) => r.id === rt.id)
  retestRows[idx] = {
    ...retestRows[idx],
    原采样设备编号: 'PUMP-B-02',
    核定归属: '核定归属 PUMP-B-02',
    abnormal: false,
  }
  await saveRows('retest', retestRows)
  const detail13 = await getAlertDetail(ALERT_ID)
  check('S13a2 冲突标记已消除，等待核定', detail13.originDeviceAtSampling === 'PUMP-B-02' && detail13.closeable === false && detail13.closeReason.includes('尚未核定'))
  const c13 = await confirmRetestOwnership(Number(rt.id), '设备班长')
  check('S13b 班长核定归属', c13.ok && (await listRows('retest'))[0].status === '已核定')
  const detail13b = await getAlertDetail(ALERT_ID)
  check('S13b2 核定后满足结案条件', detail13b.closeable === true)
  const closed = await closeAlert(ALERT_ID, '设备班长')
  check('S13c 一致后允许结案', closed.ok && closed.message.includes('查回'))
  const traced = await traceClosure(ALERT_ID)
  check('S13d 结案可查回原采样与实际复测设备', traced.ok && traced.trace!['原采样设备编号'] === 'PUMP-B-02' && traced.trace!['实际复测设备编号'] === 'PUMP-B-02' && traced.trace!['复测编号'] === rt['复测编号'])
  const alertClosed = (await listRows('alert')).find((a) => Number(a.id) === ALERT_ID)!
  check('S13e 告警写入双向设备字段', alertClosed['涉及设备'] === 'PUMP-B-02' && alertClosed['原采样设备编号'] === 'PUMP-B-02' && alertClosed['实际复测设备编号'] === 'PUMP-B-02')

  console.log(failures === 0 ? '\n全部场景通过' : `\n${failures} 项失败`)
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
