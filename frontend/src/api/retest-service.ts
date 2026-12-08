import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

// ── 旧测点告警的现场复测核验流程 ──
// 事实分层：
//   1) 现场扫码只证明「证明人到过该设备、设备上有该测点实物」；
//   2) 历史装配记录只证明「采样当时测点装在哪台设备」，允许迟到；
//   3) 两份事实可能指向不同设备且同时为真，未核实归属前不得给任一设备结清告警。
// 凭据规则：一张复测凭据同一时刻只能一人占用；只有持凭据的首次核验才签发复测编号，
//   重复扫码复用同一编号；不持凭据的接班人可以先交不占凭据的证据。

const ALERT_MODULE = 'alert'
const EQUIPMENT_MODULE = 'equipment'
const ASSEMBLY_MODULE = 'assembly'
const CRED_MODULE = 'retestcred'
const RETEST_MODULE = 'retest'
const INVESTIGATION_MODULE = 'investigation'
const EVIDENCE_MODULE = 'evidence'
const VIBRATION_MODULE = 'vibration'

// 告警详情页扩展字段（不改动告警模块既有字段约定）
const FIELD_ORIGIN_DEVICE = '原采样设备编号'
const FIELD_RETEST_DEVICE = '实际复测设备编号'
const FIELD_RETEST_NO = '已关联复测编号'
const FIELD_OLD_POINT = '旧测点号'

const NETWORK_KEY = 'patrol-notes:retest-network'
const SESSION_KEY = 'patrol-notes:retest-session'

export type MatchVerdict = 'none' | 'unique' | 'multiple'

export type EquipmentMatch = {
  verdict: MatchVerdict
  candidates: EntryRow[]
  reason: string
}

export type AlertDetail = {
  alert: EntryRow
  oldPoint: string
  linkedEquipment: string
  originalReading: EntryRow | null
  originalReadingText: string
  assemblies: EntryRow[]
  originDeviceAtSampling: string
  retests: EntryRow[]
  evidences: EntryRow[]
  investigations: EntryRow[]
  closeable: boolean
  closeReason: string
}

export type CredentialView = {
  credential: EntryRow | null
  occupiedBy: string
  occupantDevice: string
  occupantTime: string
  available: boolean
}

export type ScanInput = {
  alertId: number
  worker: string
  scannedCode: string
  reading?: string
  useCredential: boolean
}

export type ScanOutcome = ActionResult & {
  evidenceId?: number
  retestNo?: string
  investigationNo?: string
  verdict?: MatchVerdict
  candidates?: string[]
}

function nowText(): string {
  return new Date().toLocaleString('zh-CN', { hour12: false })
}

function nextId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1
}

function codeOf(row: EntryRow): string {
  return String(row['设备编号'] ?? '').trim()
}

export function oldPointOf(alert: EntryRow): string {
  const direct = String(alert[FIELD_OLD_POINT] ?? '').trim()
  if (direct) return direct
  const note = String(alert['附注'] ?? '')
  const matched = note.match(/旧测点号=([A-Za-z0-9-]+)/)
  return matched ? matched[1] : ''
}

// ── 设备号匹配：空设备、唯一命中、AB12 前缀多设备歧义分别说明原因 ──
export async function matchEquipment(scannedCode: string): Promise<EquipmentMatch> {
  const code = scannedCode.trim()
  const equipments = await listRows(EQUIPMENT_MODULE)
  if (!code) {
    return { verdict: 'none', candidates: [], reason: '扫描内容为空，无法匹配设备清册' }
  }
  const exact = equipments.filter((e) => codeOf(e) === code)
  if (exact.length === 1) {
    return { verdict: 'unique', candidates: exact, reason: `实物码 ${code} 与设备清册唯一匹配` }
  }
  if (exact.length > 1) {
    return {
      verdict: 'multiple',
      candidates: exact,
      reason: `实物码 ${code} 在设备清册中存在 ${exact.length} 条同号记录，无法唯一核定`,
    }
  }
  const prefix = equipments.filter((e) => codeOf(e).startsWith(code) || code.startsWith(codeOf(e).slice(0, 4)))
  if (prefix.length === 1) {
    return {
      verdict: 'unique',
      candidates: prefix,
      reason: `未扫到完整设备码，按前缀 ${code} 唯一匹配到 ${codeOf(prefix[0])}`,
    }
  }
  if (prefix.length > 1) {
    return {
      verdict: 'multiple',
      candidates: prefix,
      reason: `旧测点前缀 ${code} 同时命中 ${prefix.length} 台设备（${prefix
        .map(codeOf)
        .join('、')}），必须分别实物核验，不能代指其中一台`,
    }
  }
  // 旧测点号（如 AB12 前缀）不直接是设备码：经历史装配记录反查该测点装过的实物设备
  const assemblies = await listRows(ASSEMBLY_MODULE)
  const relatedCodes = [
    ...new Set(
      assemblies
        .filter((r) => String(r['测点编号'] ?? '').startsWith(code))
        .map((r) => String(r['采样设备编号'] ?? '').trim())
        .filter(Boolean),
    ),
  ]
  const related = equipments.filter((e) => relatedCodes.includes(codeOf(e)))
  if (related.length > 1) {
    return {
      verdict: 'multiple',
      candidates: related,
      reason: `旧测点前缀 ${code} 经装配记录关联到 ${related.length} 台设备（${related
        .map(codeOf)
        .join('、')}），两台泵要分别实物核验，不能随意指定一台签完`,
    }
  }
  if (related.length === 1) {
    return {
      verdict: 'unique',
      candidates: related,
      reason: `旧测点前缀 ${code} 经装配记录唯一关联到 ${codeOf(related[0])}，仍需现场扫码确认实物`,
    }
  }
  return { verdict: 'none', candidates: [], reason: `设备清册与装配记录中都找不到测点前缀 ${code} 对应的实物，匹配失败` }
}

async function findAlert(alertId: number): Promise<EntryRow | null> {
  const alerts = await listRows(ALERT_MODULE)
  return alerts.find((a) => Number(a.id) === alertId) ?? null
}

async function saveAlert(alert: EntryRow): Promise<void> {
  const alerts = await listRows(ALERT_MODULE)
  const index = alerts.findIndex((a) => Number(a.id) === alert.id)
  if (index >= 0) {
    const next = [...alerts]
    next[index] = alert
    await saveRows(ALERT_MODULE, next)
  }
}

// ── 采样时点装配设备：取覆盖采样日的已归档装配记录，记录允许迟到 ──
async function samplingDateOf(oldPoint: string): Promise<string> {
  const vibrations = await listRows(VIBRATION_MODULE)
  const reading = vibrations.find((v) => String(v['测点编号'] ?? '').trim() === oldPoint)
  return String(reading?.['检测时间'] ?? '').slice(0, 10)
}

async function originDeviceFor(oldPoint: string): Promise<{ device: string; assemblies: EntryRow[]; samplingDate: string }> {
  const assemblies = (await listRows(ASSEMBLY_MODULE)).filter(
    (r) => String(r['测点编号'] ?? '').trim() === oldPoint && r.status === '已归档',
  )
  const samplingDate = await samplingDateOf(oldPoint)
  const sampled = assemblies.find((r) => {
    const start = String(r['装配开始'] ?? '').slice(0, 10)
    const end = String(r['装配结束'] ?? '').slice(0, 10)
    return start <= samplingDate && (end === '' || end >= samplingDate)
  })
  return { device: sampled ? String(sampled['采样设备编号'] ?? '') : '', assemblies, samplingDate }
}

// ── 告警详情：关联设备为空时保留原始测量，并给出结案条件说明 ──
export async function getAlertDetail(alertId: number): Promise<AlertDetail | null> {
  const alert = await findAlert(alertId)
  if (!alert) return null
  const oldPoint = oldPointOf(alert)
  const linkedEquipment = String(alert['涉及设备'] ?? '').trim()

  const vibrations = await listRows(VIBRATION_MODULE)
  const originalReading =
    vibrations.find((v) => String(v['测点编号'] ?? '').trim() === oldPoint) ?? null
  const originalReadingText = originalReading
    ? `原始测量 ${String(originalReading['登记编号'])}：${String(
        originalReading['测点编号'],
      )} 读数 ${String(originalReading['振动值'])}mm/s（${String(originalReading['检测时间'])}）`
    : ''

  const { device: originDevice, assemblies } = await originDeviceFor(oldPoint)
  const retests = (await listRows(RETEST_MODULE)).filter(
    (r) => String(r['原告警编号'] ?? '') === String(alert['登记编号'] ?? ''),
  )
  const evidences = (await listRows(EVIDENCE_MODULE)).filter(
    (r) => String(r['关联告警编号'] ?? '') === String(alert['登记编号'] ?? ''),
  )
  const investigations = (await listRows(INVESTIGATION_MODULE)).filter(
    (r) => String(r['关联告警编号'] ?? '') === String(alert['登记编号'] ?? ''),
  )

  const { closeable, closeReason } = evaluateClosure(alert, retests, originDevice)
  return {
    alert,
    oldPoint,
    linkedEquipment,
    originalReading,
    originalReadingText,
    assemblies,
    originDeviceAtSampling: originDevice,
    retests,
    evidences,
    investigations,
    closeable,
    closeReason,
  }
}

function evaluateClosure(
  alert: EntryRow,
  retests: EntryRow[],
  originDevice: string,
): { closeable: boolean; closeReason: string } {
  if (alert.status === '已确认') return { closeable: true, closeReason: '告警已结案' }
  if (retests.length === 0) {
    return { closeable: false, closeReason: '没有复测记录，未核实的旧测点不能结案' }
  }
  // 存在归属冲突或未核定复测时，无论核定与否都不得结案
  const conflict = retests.find((r) => String(r['核定归属'] ?? '').includes('归属冲突'))
  if (conflict) {
    const actual = String(conflict['实际复测设备编号'] ?? '')
    const origin = String(conflict['原采样设备编号'] ?? '')
    return {
      closeable: false,
      closeReason: `实际复测设备 ${actual} 与原采样设备 ${origin || '未认定'} 不一致，归属冲突未消除，不能给任一设备结清告警`,
    }
  }
  const confirmed = retests.find((r) => r.status === '已核定')
  if (!confirmed) {
    return { closeable: false, closeReason: '复测尚未核定归属，不能结案' }
  }
  const actual = String(confirmed['实际复测设备编号'] ?? '').trim()
  if (!originDevice) {
    return { closeable: false, closeReason: '缺少采样时点装配设备，原采样设备无法认定，暂不能结案' }
  }
  if (actual !== originDevice) {
    return {
      closeable: false,
      closeReason: `实际复测设备 ${actual} 与原采样设备 ${originDevice} 不一致，归属冲突未消除，不能给任一设备结清告警`,
    }
  }
  return { closeable: true, closeReason: `原采样设备与实际复测设备均为 ${actual}，可结案并保留双向追溯` }
}

// ── 凭据视图：任一手机都能看到谁在占用 ──
export async function getCredential(alertId: number): Promise<CredentialView> {
  const alert = await findAlert(alertId)
  const credentials = await listRows(CRED_MODULE)
  const credential = alert
    ? credentials.find((c) => String(c['关联告警编号'] ?? '') === String(alert['登记编号'] ?? '')) ?? null
    : null
  const occupiedBy = credential ? String(credential['占用人员'] ?? '') : ''
  return {
    credential,
    occupiedBy,
    occupantDevice: credential ? String(credential['占用设备'] ?? '') : '',
    occupantTime: credential ? String(credential['占用时间'] ?? '') : '',
    available: !!credential && credential.status === '可领用',
  }
}

function isOnline(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true
  return window.localStorage.getItem(NETWORK_KEY) !== 'offline'
}

export function setSimulatedOnline(online: boolean): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(NETWORK_KEY, online ? 'online' : 'offline')
  }
}

export function isSimulatedOnline(): boolean {
  return isOnline()
}

// ── 占用凭据：仅可领用状态可占用；占用者本人可重复进入（续核） ──
export async function claimCredential(alertId: number, worker: string, device = ''): Promise<ActionResult> {
  if (!isOnline()) {
    return { ok: false, message: '当前处于离线（旧机断网）状态，凭据占用需要联网后再办，可先交不占凭据的结果' }
  }
  const view = await getCredential(alertId)
  if (!view.credential) return { ok: false, message: '该告警没有可执行复测凭据' }
  if (view.credential.status === '占用中') {
    if (view.occupiedBy === worker) {
      return { ok: true, message: `凭据仍由你（${worker}）占用，可继续续核原告警` }
    }
    return {
      ok: false,
      message: `凭据已被 ${view.occupiedBy} 于 ${view.occupantTime} 占用（设备 ${view.occupantDevice || '未登记'}），你只能先提交不占凭据的结果`,
    }
  }
  const rows = await listRows(CRED_MODULE)
  const index = rows.findIndex((r) => Number(r.id) === view.credential!.id)
  const updated: EntryRow = {
    ...rows[index],
    status: '占用中',
    pending: true,
    凭据状态: '占用中',
    占用人员: worker,
    占用时间: nowText(),
    占用设备: device,
  }
  const next = [...rows]
  next[index] = updated
  await saveRows(CRED_MODULE, next)
  return { ok: true, message: `凭据 ${String(updated['凭据编号'])} 已由 ${worker} 占用` }
}

export async function releaseCredential(alertId: number, worker: string): Promise<ActionResult> {
  if (!isOnline()) return { ok: false, message: '离线状态不能释放凭据，恢复网络后再释放' }
  const view = await getCredential(alertId)
  if (!view.credential) return { ok: false, message: '该告警没有复测凭据' }
  if (view.credential.status !== '占用中') return { ok: true, message: '凭据当前未被占用' }
  if (view.occupiedBy !== worker) {
    return { ok: false, message: `只有占用人 ${view.occupiedBy} 能释放这张凭据` }
  }
  const rows = await listRows(CRED_MODULE)
  const index = rows.findIndex((r) => Number(r.id) === view.credential!.id)
  const updated: EntryRow = {
    ...rows[index],
    status: '可领用',
    pending: true,
    凭据状态: '可领用',
    占用人员: '',
    占用时间: '',
    占用设备: '',
  }
  const next = [...rows]
  next[index] = updated
  await saveRows(CRED_MODULE, next)
  return { ok: true, message: '凭据已释放，其他接班人可领用' }
}

async function appendEvidence(params: {
  alertNo: string
  oldPoint: string
  worker: string
  scannedCode: string
  verdict: MatchVerdict
  deviceCode: string
  resultText: string
  useCredential: boolean
  retestNo: string
  note: string
  accepted: boolean
}): Promise<number> {
  const rows = await listRows(EVIDENCE_MODULE)
  const id = nextId(rows)
  const row: EntryRow = {
    id,
    status: params.accepted ? '已采信' : '待核实',
    pending: !params.accepted,
    abnormal: params.verdict !== 'unique',
    证据编号: `EVD-${String(id).padStart(4, '0')}`,
    关联告警编号: params.alertNo,
    旧测点号: params.oldPoint,
    扫描设备编号: params.deviceCode || params.scannedCode,
    扫描时间: nowText(),
    扫描人员: params.worker,
    核实结果: params.resultText,
    是否占凭据: params.useCredential ? '是' : '否',
    复测编号: params.retestNo,
    登记编号: `EVD-${String(id).padStart(4, '0')}`,
    负责人: params.worker,
    生效版本: 'v1.0',
    附注: params.note,
  }
  await saveRows(EVIDENCE_MODULE, [...rows, row])
  return id
}

async function openInvestigation(params: {
  alertNo: string
  oldPoint: string
  worker: string
  reason: string
}): Promise<string> {
  const rows = await listRows(INVESTIGATION_MODULE)
  const existing = rows.find(
    (r) =>
      String(r['关联告警编号'] ?? '') === params.alertNo &&
      ['待查中', '转下一班'].includes(String(r.status)),
  )
  if (existing) return String(existing['待查编号'])
  const id = nextId(rows)
  const no = `INV-${String(id).padStart(4, '0')}`
  const row: EntryRow = {
    id,
    status: '待查中',
    pending: true,
    abnormal: true,
    待查编号: no,
    关联告警编号: params.alertNo,
    旧测点号: params.oldPoint,
    建单时间: nowText(),
    建单人员: params.worker,
    待查原因: params.reason,
    接班人员: '',
    登记编号: no,
    负责人: params.worker,
    生效版本: 'v1.0',
    附注: '空结果或未核实证据保留待查，不等同结案',
  }
  await saveRows(INVESTIGATION_MODULE, [...rows, row])
  return no
}

// ── 现场扫码提交（含补扫重试）：幂等签发复测编号，失败必给原因且保留待查 ──
export async function submitScan(input: ScanInput): Promise<ScanOutcome> {
  const alert = await findAlert(input.alertId)
  if (!alert) return { ok: false, message: '告警不存在' }
  const alertNo = String(alert['登记编号'] ?? '')
  const oldPoint = oldPointOf(alert)
  const worker = input.worker.trim() || '未署名维修员'
  const match = await matchEquipment(input.scannedCode)
  const { device: originDevice } = await originDeviceFor(oldPoint)

  // 匹配失败：留证据 + 待查单，空结果绝不结案
  if (match.verdict !== 'unique') {
    const evidenceId = await appendEvidence({
      alertNo,
      oldPoint,
      worker,
      scannedCode: input.scannedCode,
      verdict: match.verdict,
      deviceCode: '',
      resultText: `未核实：${match.reason}`,
      useCredential: false,
      retestNo: '',
      note: '扫码未取得可核验实物，允许重试；本证据转待查',
      accepted: false,
    })
    const investigationNo = await openInvestigation({
      alertNo,
      oldPoint,
      worker,
      reason: match.reason,
    })
    return {
      ok: false,
      message: `${match.reason}；已保留待查单 ${investigationNo}，空结果不会结案，可继续补扫`,
      evidenceId,
      investigationNo,
      verdict: match.verdict,
      candidates: match.candidates.map(codeOf),
    }
  }

  const device = match.candidates[0]
  const deviceCode = codeOf(device)
  const existingRetests = (await listRows(RETEST_MODULE)).filter(
    (r) => String(r['原告警编号'] ?? '') === alertNo,
  )

  // 想用凭据但凭据在别人手里：证据照留，不签发复测编号
  if (input.useCredential) {
    const view = await getCredential(input.alertId)
    if (!view.credential) {
      return { ok: false, message: '该告警没有可执行复测凭据，可先提交不占凭据的结果' }
    }
    if (view.credential.status !== '占用中' || view.occupiedBy !== worker) {
      const evidenceId = await appendEvidence({
        alertNo,
        oldPoint,
        worker,
        scannedCode: input.scannedCode,
        verdict: 'unique',
        deviceCode,
        resultText: `已扫到实物 ${deviceCode}，但未取得凭据占用权`,
        useCredential: false,
        retestNo: '',
        note: view.occupiedBy
          ? `凭据由 ${view.occupiedBy} 占用，先交不占凭据的结果`
          : '凭据尚未领用',
        accepted: true,
      })
      return {
        ok: false,
        message: view.occupiedBy
          ? `凭据正由 ${view.occupiedBy} 占用，本次只留存不占凭据的证据，未签发复测编号`
          : '凭据处于可领用状态，请先占用凭据再签发复测编号',
        evidenceId,
        verdict: 'unique',
        candidates: [deviceCode],
      }
    }
  }

  // 已有复测编号：重复提交只复用首次编号，追加证据，绝不给第二台再发复测
  if (existingRetests.length > 0) {
    const first = existingRetests[0]
    const retestNo = String(first['复测编号'])
    const evidenceId = await appendEvidence({
      alertNo,
      oldPoint,
      worker,
      scannedCode: input.scannedCode,
      verdict: 'unique',
      deviceCode,
      resultText: `实物核验通过：${match.reason}`,
      useCredential: input.useCredential,
      retestNo,
      note: `重复扫码复用首次复测编号 ${retestNo}，不再另发复测`,
      accepted: true,
    })
    return {
      ok: true,
      message: `该告警已存在复测编号 ${retestNo}，本次扫码只追加证据，不重复签发`,
      evidenceId,
      retestNo,
      verdict: 'unique',
      candidates: [deviceCode],
    }
  }

  // 不持凭据：只能先交不占凭据的结果
  if (!input.useCredential) {
    const evidenceId = await appendEvidence({
      alertNo,
      oldPoint,
      worker,
      scannedCode: input.scannedCode,
      verdict: 'unique',
      deviceCode,
      resultText: `实物核验通过：${match.reason}；未占用凭据，待持凭据签发`,
      useCredential: false,
      retestNo: '',
      note: '不占凭据的结果，可离线留存',
      accepted: true,
    })
    return {
      ok: true,
      message: `已留存 ${deviceCode} 的不占凭据证据；当前没有可执行复测凭据动作，待凭据占用人签发复测编号`,
      evidenceId,
      verdict: 'unique',
      candidates: [deviceCode],
    }
  }

  // 首次持凭据核验：签发唯一复测编号，写入复测台账
  const retestRows = await listRows(RETEST_MODULE)
  const retestId = nextId(retestRows)
  const retestNo = `RT-${new Date().getFullYear()}-${String(retestId).padStart(4, '0')}`
  const conflict = originDevice !== '' && originDevice !== deviceCode
  const retestRow: EntryRow = {
    id: retestId,
    status: '待核定',
    pending: true,
    abnormal: conflict,
    复测编号: retestNo,
    原告警编号: alertNo,
    旧测点号: oldPoint,
    原采样设备编号: originDevice,
    实际复测设备编号: deviceCode,
    复测时间: nowText(),
    复测人员: worker,
    复测读数: input.reading?.trim() ?? '',
    核定归属: conflict ? `归属冲突：采样于${originDevice}，实测于${deviceCode}` : `核定归属 ${deviceCode}`,
    登记编号: retestNo,
    负责人: worker,
    生效版本: 'v1.0',
    附注: conflict
      ? '扫描证明人到过实测设备，装配记录证明采样时装在原设备，两份事实并存，未核实前不得结案'
      : '实物核定归属已写入复测台账',
  }
  await saveRows(RETEST_MODULE, [...retestRows, retestRow])

  const evidenceId = await appendEvidence({
    alertNo,
    oldPoint,
    worker,
    scannedCode: input.scannedCode,
    verdict: 'unique',
    deviceCode,
    resultText: `实物核验通过并签发复测编号：${match.reason}`,
    useCredential: true,
    retestNo,
    note: conflict ? '与采样装配设备不一致，证据与装配记录同时保留' : '首次持凭据复测',
    accepted: true,
  })

  if (conflict) {
    const investigationNo = await openInvestigation({
      alertNo,
      oldPoint,
      worker,
      reason: `归属冲突：扫码核验设备 ${deviceCode}，采样装配设备 ${originDevice}，两台 AB12 泵需分别核验`,
    })
    return {
      ok: true,
      message: `已签发复测编号 ${retestNo}（实测 ${deviceCode}）；与原采样设备 ${originDevice} 冲突，待查单 ${investigationNo} 已保留，不能据此结清任一设备`,
      evidenceId,
      retestNo,
      investigationNo,
      verdict: 'unique',
      candidates: [deviceCode],
    }
  }

  return {
    ok: true,
    message: `已签发复测编号 ${retestNo}，实物核定归属 ${deviceCode} 已写入复测台账`,
    evidenceId,
    retestNo,
    verdict: 'unique',
    candidates: [deviceCode],
  }
}

// ── 核定归属：班长把实物核定结果确认进台账 ──
export async function confirmRetestOwnership(retestId: number, worker: string): Promise<ActionResult> {
  const rows = await listRows(RETEST_MODULE)
  const index = rows.findIndex((r) => Number(r.id) === retestId)
  if (index < 0) return { ok: false, message: '复测记录不存在' }
  const target = rows[index]
  if (String(target['核定归属'] ?? '').includes('归属冲突')) {
    return { ok: false, message: '该复测存在归属冲突，需两台设备分别核验并消除冲突后才能核定' }
  }
  const updated: EntryRow = {
    ...target,
    status: '已核定',
    pending: false,
    负责人: worker,
    附注: `${String(target['附注'] ?? '')}；${worker} 已核定归属`.trim(),
  }
  const next = [...rows]
  next[index] = updated
  await saveRows(RETEST_MODULE, next)
  return { ok: true, message: `复测 ${String(target['复测编号'])} 归属已核定` }
}

// ── 结案：只有核定通过且原采样/实测设备一致才允许，结案保留双向设备追溯 ──
export async function closeAlert(alertId: number, worker: string): Promise<ActionResult> {
  if (!isOnline()) return { ok: false, message: '离线状态不能结案，恢复网络后再办' }
  const detail = await getAlertDetail(alertId)
  if (!detail) return { ok: false, message: '告警不存在' }
  if (!detail.closeable) return { ok: false, message: detail.closeReason }
  const confirmed = detail.retests.find((r) => r.status === '已核定')
  if (!confirmed) return { ok: false, message: '缺少已核定复测记录' }
  const actual = String(confirmed['实际复测设备编号'] ?? '')
  const origin = String(confirmed['原采样设备编号'] ?? '')
  const updated: EntryRow = {
    ...detail.alert,
    status: '已确认',
    pending: false,
    abnormal: false,
    涉及设备: actual,
    [FIELD_ORIGIN_DEVICE]: origin,
    [FIELD_RETEST_DEVICE]: actual,
    [FIELD_RETEST_NO]: String(confirmed['复测编号'] ?? ''),
    附注: `${String(detail.alert['附注'] ?? '')}；${worker} 结案：原采样设备 ${origin}，实际复测设备 ${actual}`.trim(),
  }
  await saveAlert(updated)
  return { ok: true, message: `告警已结案，可从复测编号 ${String(confirmed['复测编号'])} 查回原采样设备 ${origin} 与实际复测设备 ${actual}` }
}

// ── 结案追溯：从告警/复测编号查回原采样设备与实际复测设备 ──
export async function traceClosure(alertId: number): Promise<ActionResult & { trace?: Record<string, string> }> {
  const detail = await getAlertDetail(alertId)
  if (!detail) return { ok: false, message: '告警不存在' }
  const confirmed = detail.retests.find((r) => r.status === '已核定')
  if (!confirmed || detail.alert.status !== '已确认') {
    return { ok: false, message: detail.closeReason }
  }
  return {
    ok: true,
    message: '追溯链完整',
    trace: {
      告警编号: String(detail.alert['登记编号']),
      旧测点号: detail.oldPoint,
      原采样设备编号: String(confirmed['原采样设备编号']),
      实际复测设备编号: String(confirmed['实际复测设备编号']),
      复测编号: String(confirmed['复测编号']),
      原始测量: detail.originalReadingText,
    },
  }
}

// ── 待查单转下一班：未核实证据随单保留 ──
export async function handoverInvestigation(investigationId: number, nextWorker: string): Promise<ActionResult> {
  const rows = await listRows(INVESTIGATION_MODULE)
  const index = rows.findIndex((r) => Number(r.id) === investigationId)
  if (index < 0) return { ok: false, message: '待查单不存在' }
  const target = rows[index]
  if (!['待查中', '转下一班'].includes(String(target.status))) {
    return { ok: false, message: `待查单当前状态「${String(target.status)}」，无需转班` }
  }
  const updated: EntryRow = {
    ...target,
    status: '转下一班',
    接班人员: nextWorker.trim() || '未指定接班人',
    附注: `${String(target['附注'] ?? '')}；转班给 ${nextWorker || '未指定接班人'}，未核实证据继续查`.trim(),
  }
  const next = [...rows]
  next[index] = updated
  await saveRows(INVESTIGATION_MODULE, next)

  // 未核实证据随单转下一班，不会被清空
  const evidenceRows = await listRows(EVIDENCE_MODULE)
  const alertNo = String(target['关联告警编号'] ?? '')
  const updatedEvidence = evidenceRows.map((e) =>
    String(e['关联告警编号'] ?? '') === alertNo && ['待核实'].includes(String(e.status))
      ? { ...e, status: '未核实', 附注: `${String(e['附注'] ?? '')}；随待查单转下一班`.trim() }
      : e,
  )
  await saveRows(EVIDENCE_MODULE, updatedEvidence)
  return { ok: true, message: `待查单 ${String(target['待查编号'])} 已转交 ${updated['接班人员']}，未核实证据保留` }
}

// ── 锁屏/断网打断后的续核：本机草稿会话按告警保存，返回可续扫 ──
export type ScanSession = {
  alertId: number
  worker: string
  scannedCode: string
  reading: string
  useCredential: boolean
  savedAt: string
}

export function saveScanSession(session: Omit<ScanSession, 'savedAt'>): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  const all = loadAllSessions()
  all[session.alertId] = { ...session, savedAt: nowText() }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(all))
}

export function loadScanSession(alertId: number): ScanSession | null {
  return loadAllSessions()[alertId] ?? null
}

export function clearScanSession(alertId: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  const all = loadAllSessions()
  delete all[alertId]
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(all))
}

function loadAllSessions(): Record<number, ScanSession> {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    return JSON.parse(window.localStorage.getItem(SESSION_KEY) || '{}') as Record<number, ScanSession>
  } catch {
    return {}
  }
}

// ── 设备待办：随可领的设备号更新，未核实时不带设备号 ──
export async function equipmentTodo(alertId: number): Promise<{ devices: string[]; hint: string }> {
  const detail = await getAlertDetail(alertId)
  if (!detail) return { devices: [], hint: '告警不存在' }
  const scanned = new Set<string>()
  for (const e of detail.evidences) {
    const code = String(e['扫描设备编号'] ?? '').trim()
    if (code && e.status === '已采信') scanned.add(code)
  }
  for (const r of detail.retests) {
    const code = String(r['实际复测设备编号'] ?? '').trim()
    if (code) scanned.add(code)
  }
  if (scanned.size === 0) {
    return { devices: [], hint: '尚无经实物核验的设备号，待办保留旧测点号，不指定设备' }
  }
  return { devices: [...scanned], hint: `设备待办已随核验到的设备号更新：${[...scanned].join('、')}` }
}
