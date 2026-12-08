<template>
  <section class="page retest-page" data-testid="retest-page">
    <header class="page-head">
      <div>
        <h2>复测核验（手机入口）</h2>
        <p class="page-desc">
          只有旧测点号的告警在此扫码认领实物；凭据同一时刻一人占用，未核实证据可转下一班，空结果不会结案。
        </p>
      </div>
    </header>

    <!-- 当班手机环境：模拟两部手机 / 断网续核 -->
    <div class="phone-bar">
      <label class="phone-field">
        <span>当前手机使用人</span>
        <select v-model="worker" data-testid="worker-select">
          <option value="维修员甲（B泵接班人）">维修员甲（B泵接班人）</option>
          <option value="维修员乙（A泵接班人）">维修员乙（A泵接班人）</option>
          <option value="设备班长">设备班长</option>
        </select>
      </label>
      <label class="phone-field">
        <span>网络</span>
        <button
          class="btn"
          type="button"
          :data-testid="'network-toggle'"
          @click="toggleNetwork"
        >
          {{ online ? '在线（点击模拟旧机断网）' : '离线（点击恢复网络）' }}
        </button>
      </label>
      <span class="net-dot" :class="online ? 'on' : 'off'"></span>
    </div>

    <nav class="tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="tab"
        type="button"
        :class="{ active: activeTab === tab.key }"
        :data-testid="`tab-${tab.key}`"
        @click="switchTab(tab.key)"
      >
        {{ tab.label }}
      </button>
    </nav>

    <!-- 告警列表 -->
    <div v-if="activeTab === 'alerts'" class="panel">
      <h3>旧测点告警</h3>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>告警编号</th><th>级别</th><th>旧测点号</th><th>关联设备</th>
            <th>原始测量</th><th>状态</th><th>设备待办</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in alertRows" :key="String(item.id)" :data-testid="`alert-row-${item.id}`">
            <td>{{ item.row['登记编号'] }}</td>
            <td>{{ item.row['告警级别'] }}</td>
            <td>{{ item.oldPoint }}</td>
            <td :class="{ muted: !item.linked }">
              {{ item.linked || '为空：保留告警原始测量' }}
            </td>
            <td class="reading-cell">{{ item.reading || '—' }}</td>
            <td>
              <span class="badge" :class="item.row.status === '已确认' ? 'badge-ok' : 'badge-warning'">
                {{ item.row.status }}
              </span>
            </td>
            <td>{{ item.todo }}</td>
            <td>
              <button class="link" type="button" :data-testid="`open-alert-${item.id}`" @click="openAlert(item.id)">
                告警详情/扫码
              </button>
            </td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <!-- 告警详情 + 扫码 -->
    <div v-else-if="activeTab === 'detail' && detail" class="panel">
      <button class="btn ghost back" type="button" data-testid="back-alerts" @click="activeTab = 'alerts'">
        ← 返回告警列表
      </button>
      <h3>告警详情 {{ detail.alert['登记编号'] }}</h3>
      <dl class="detail-grid">
        <dt>旧测点号</dt><dd>{{ detail.oldPoint || '—' }}</dd>
        <dt>关联设备编号</dt>
        <dd :class="{ muted: !detail.linkedEquipment }">
          {{ detail.linkedEquipment || '为空：允许保留告警原始测量，不指定设备' }}
        </dd>
        <dt>告警原始测量</dt><dd>{{ detail.originalReadingText || '未找到原始测量记录' }}</dd>
        <dt>采样时点装配设备</dt>
        <dd>
          {{ detail.originDeviceAtSampling || '装配记录未到达' }}
          <small v-for="a in detail.assemblies" :key="String(a.id)" class="assembly-note">
            （{{ a['数据来源'] }}：{{ a['装配开始'] }} ~ {{ a['装配结束'] || '至今' }} → {{ a['采样设备编号'] }}）
          </small>
        </dd>
        <dt>结案条件</dt>
        <dd :class="detail.closeable ? 'ok-text' : 'warn-text'">{{ detail.closeReason }}</dd>
      </dl>

      <div class="cred-box" data-testid="cred-box">
        <h4>复测凭据 {{ cred.credential ? cred.credential['凭据编号'] : '—' }}</h4>
        <p v-if="cred.credential && cred.credential.status === '占用中'" class="warn-text">
          占用人：{{ cred.occupiedBy }} ｜ 占用设备：{{ cred.occupantDevice || '未登记' }} ｜ 时间：{{ cred.occupantTime }}
          <small v-if="cred.occupiedBy !== worker">（另一部手机可先交不占凭据的结果）</small>
        </p>
        <p v-else class="ok-text">凭据可领用，当前无人占用</p>
        <div class="row-actions">
          <button class="btn primary" type="button" data-testid="claim-cred" @click="claim">占用凭据（本人手机）</button>
          <button class="btn" type="button" data-testid="release-cred" @click="release">释放凭据</button>
        </div>
      </div>

      <div class="scan-box">
        <h4>现场扫码 / 补扫重试</h4>
        <p v-if="resumeHint" class="warn-text" data-testid="resume-hint">{{ resumeHint }}</p>
        <div class="scan-form">
          <label class="phone-field">
            <span>实物二维码（设备编号）</span>
            <select v-model="scanForm.scannedCode" data-testid="scan-code">
              <option value="PUMP-B-02">PUMP-B-02（B泵实物）</option>
              <option value="PUMP-A-01">PUMP-A-01（A泵实物）</option>
              <option value="AB12">AB12（旧测点前缀，命中两台泵）</option>
              <option value="UNKNOWN-99">UNKNOWN-99（现场扫不到在册实物）</option>
              <option value="">（空：模拟扫码中断空结果）</option>
            </select>
          </label>
          <label class="phone-field">
            <span>复测读数</span>
            <input v-model="scanForm.reading" data-testid="scan-reading" placeholder="如 6.2 mm/s" />
          </label>
          <label class="phone-field check">
            <input type="checkbox" v-model="scanForm.useCredential" data-testid="use-credential" />
            <span>使用复测凭据签发复测编号（不勾选=只交不占凭据的结果）</span>
          </label>
        </div>
        <div class="row-actions">
          <button class="btn primary" type="button" data-testid="submit-scan" @click="submit">提交现场扫码</button>
          <button class="btn" type="button" data-testid="save-session" @click="saveSessionDraft">锁屏前暂存（续核）</button>
          <button class="btn" type="button" data-testid="resume-session" @click="resumeSession">读取本机续核草稿</button>
        </div>
      </div>

      <div v-if="lastMessage" class="result-banner" :class="lastOk ? 'ok' : 'err'" data-testid="scan-result">
        {{ lastMessage }}
      </div>

      <h4>已产生复测（同告警只保留首次复测编号）</h4>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr><th>复测编号</th><th>原采样设备</th><th>实际复测设备</th><th>读数</th><th>核定归属</th><th>状态</th><th>操作</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in detail.retests" :key="String(r.id)">
            <td>{{ r['复测编号'] }}</td>
            <td>{{ r['原采样设备编号'] || '装配记录未到' }}</td>
            <td>{{ r['实际复测设备编号'] }}</td>
            <td>{{ r['复测读数'] || '—' }}</td>
            <td>{{ r['核定归属'] }}</td>
            <td>{{ r.status }}</td>
            <td>
              <button class="link" type="button" :data-testid="`confirm-retest-${r.id}`" @click="confirmOwnership(Number(r.id))">
                核定归属
              </button>
            </td>
          </tr>
          <tr v-if="!detail.retests.length"><td colspan="7" class="empty-state">尚无复测记录</td></tr>
        </tbody>
      </table></div>

      <h4>现场证据（每次扫码留痕，未核实可转班）</h4>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>证据</th><th>设备</th><th>人员</th><th>核实结果</th><th>占凭据</th><th>复测编号</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="e in detail.evidences" :key="String(e.id)">
            <td>{{ e['证据编号'] }}</td><td>{{ e['扫描设备编号'] || '—' }}</td><td>{{ e['扫描人员'] }}</td>
            <td>{{ e['核实结果'] }}</td><td>{{ e['是否占凭据'] }}</td><td>{{ e['复测编号'] || '—' }}</td><td>{{ e.status }}</td>
          </tr>
          <tr v-if="!detail.evidences.length"><td colspan="7" class="empty-state">尚无证据</td></tr>
        </tbody>
      </table></div>

      <h4>待查单</h4>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>待查编号</th><th>原因</th><th>建单人</th><th>接班</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="inv in detail.investigations" :key="String(inv.id)">
            <td>{{ inv['待查编号'] }}</td><td>{{ inv['待查原因'] }}</td><td>{{ inv['建单人员'] }}</td>
            <td>{{ inv['接班人员'] || '—' }}</td><td>{{ inv.status }}</td>
            <td>
              <button class="link" type="button" :data-testid="`handover-${inv.id}`" @click="handover(Number(inv.id))">
                转下一班
              </button>
            </td>
          </tr>
          <tr v-if="!detail.investigations.length"><td colspan="6" class="empty-state">暂无待查单</td></tr>
        </tbody>
      </table></div>

      <div class="row-actions close-row">
        <button class="btn primary" type="button" data-testid="close-alert" @click="close">结案（校验双向设备追溯）</button>
        <button class="btn" type="button" data-testid="trace-alert" @click="trace">查追溯链</button>
      </div>
      <div v-if="traceText" class="result-banner ok" data-testid="trace-result">{{ traceText }}</div>
    </div>

    <!-- 凭据总览：两个接班人分别看占用情况 -->
    <div v-else-if="activeTab === 'credential'" class="panel">
      <h3>复测凭据占用情况</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>凭据编号</th><th>关联告警</th><th>状态</th><th>占用人</th><th>占用设备</th><th>占用时间</th><th>另一人能否先交结果</th></tr></thead>
        <tbody>
          <tr v-for="c in credentialRows" :key="String(c.id)">
            <td>{{ c['凭据编号'] }}</td><td>{{ c['关联告警编号'] }}</td>
            <td><span class="badge" :class="c.status === '占用中' ? 'badge-warning' : 'badge-ok'">{{ c.status }}</span></td>
            <td>{{ c['占用人员'] || '—' }}</td><td>{{ c['占用设备'] || '—' }}</td><td>{{ c['占用时间'] || '—' }}</td>
            <td>{{ c.status === '占用中' ? '可交不占凭据的证据，不能再签发复测编号' : '可领用后签发' }}</td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <!-- 复测台账 -->
    <div v-else-if="activeTab === 'retest'" class="panel">
      <h3>复测台账</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>复测编号</th><th>原告警</th><th>旧测点</th><th>原采样设备</th><th>实际复测设备</th><th>人员</th><th>读数</th><th>核定归属</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="r in retestRows" :key="String(r.id)">
            <td>{{ r['复测编号'] }}</td><td>{{ r['原告警编号'] }}</td><td>{{ r['旧测点号'] }}</td>
            <td>{{ r['原采样设备编号'] || '装配记录未到' }}</td><td>{{ r['实际复测设备编号'] }}</td>
            <td>{{ r['复测人员'] }}</td><td>{{ r['复测读数'] || '—' }}</td><td>{{ r['核定归属'] }}</td><td>{{ r.status }}</td>
          </tr>
          <tr v-if="!retestRows.length"><td colspan="9" class="empty-state">台账为空：尚无持凭据的首次复测</td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- 待查单 -->
    <div v-else-if="activeTab === 'investigation'" class="panel">
      <h3>待查单（空结果不等同结案）</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>待查编号</th><th>关联告警</th><th>旧测点</th><th>原因</th><th>建单人</th><th>接班</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="inv in investigationRows" :key="String(inv.id)">
            <td>{{ inv['待查编号'] }}</td><td>{{ inv['关联告警编号'] }}</td><td>{{ inv['旧测点号'] }}</td>
            <td>{{ inv['待查原因'] }}</td><td>{{ inv['建单人员'] }}</td><td>{{ inv['接班人员'] || '—' }}</td><td>{{ inv.status }}</td>
          </tr>
          <tr v-if="!investigationRows.length"><td colspan="7" class="empty-state">暂无待查单</td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- 现场证据 -->
    <div v-else-if="activeTab === 'evidence'" class="panel">
      <h3>现场证据</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>证据</th><th>告警</th><th>设备</th><th>人员</th><th>核实结果</th><th>占凭据</th><th>复测编号</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="e in evidenceRows" :key="String(e.id)">
            <td>{{ e['证据编号'] }}</td><td>{{ e['关联告警编号'] }}</td><td>{{ e['扫描设备编号'] || '—' }}</td>
            <td>{{ e['扫描人员'] }}</td><td>{{ e['核实结果'] }}</td><td>{{ e['是否占凭据'] }}</td>
            <td>{{ e['复测编号'] || '—' }}</td><td>{{ e.status }}</td>
          </tr>
          <tr v-if="!evidenceRows.length"><td colspan="8" class="empty-state">暂无证据</td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- 装配记录 -->
    <div v-else-if="activeTab === 'assembly'" class="panel">
      <h3>历史装配记录（证明采样时点，允许迟到）</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>测点</th><th>采样设备</th><th>装配开始</th><th>装配结束</th><th>来源</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="a in assemblyRows" :key="String(a.id)">
            <td>{{ a['测点编号'] }}</td><td>{{ a['采样设备编号'] }}</td><td>{{ a['装配开始'] }}</td>
            <td>{{ a['装配结束'] || '至今' }}</td><td>{{ a['数据来源'] }}</td><td>{{ a.status }}</td>
          </tr>
        </tbody>
      </table></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { listRows } from '@/data/local-store'
import type { AlertDetail, CredentialView } from '@/api/retest-service'
import {
  claimCredential,
  clearScanSession,
  closeAlert,
  confirmRetestOwnership,
  getAlertDetail,
  getCredential,
  handoverInvestigation,
  isSimulatedOnline,
  loadScanSession,
  oldPointOf,
  releaseCredential,
  saveScanSession,
  setSimulatedOnline,
  submitScan,
  traceClosure,
  equipmentTodo,
} from '@/api/retest-service'
import type { EntryRow } from '@/data/types'

const tabs = [
  { key: 'alerts', label: '旧测点告警' },
  { key: 'credential', label: '凭据占用' },
  { key: 'retest', label: '复测台账' },
  { key: 'investigation', label: '待查单' },
  { key: 'evidence', label: '现场证据' },
  { key: 'assembly', label: '装配记录' },
] as const

type TabKey = (typeof tabs)[number]['key'] | 'detail'
const activeTab = ref<TabKey>('alerts')
const worker = ref('维修员甲（B泵接班人）')
const online = ref(isSimulatedOnline())

const alertRows = ref<{ id: number; row: EntryRow; oldPoint: string; linked: string; reading: string; todo: string }[]>([])
const credentialRows = ref<EntryRow[]>([])
const retestRows = ref<EntryRow[]>([])
const investigationRows = ref<EntryRow[]>([])
const evidenceRows = ref<EntryRow[]>([])
const assemblyRows = ref<EntryRow[]>([])

const detail = ref<AlertDetail | null>(null)
const cred = ref<CredentialView>({ credential: null, occupiedBy: '', occupantDevice: '', occupantTime: '', available: false })
const scanForm = ref({ alertId: 0, scannedCode: 'PUMP-B-02', reading: '', useCredential: true })
const lastMessage = ref('')
const lastOk = ref(true)
const resumeHint = ref('')
const traceText = ref('')

function banner(ok: boolean, message: string) {
  lastOk.value = ok
  lastMessage.value = message
}

async function refreshAlertList() {
  const alerts = await listRows('alert')
  const list: typeof alertRows.value = []
  for (const row of alerts) {
    const id = Number(row.id)
    const d = await getAlertDetail(id)
    const todo = await equipmentTodo(id)
    list.push({
      id,
      row,
      oldPoint: d?.oldPoint ?? oldPointOf(row),
      linked: d?.linkedEquipment ?? '',
      reading: d?.originalReadingText ?? '',
      todo: todo.hint,
    })
  }
  alertRows.value = list
}

async function refreshTables() {
  credentialRows.value = await listRows('retestcred')
  retestRows.value = await listRows('retest')
  investigationRows.value = await listRows('investigation')
  evidenceRows.value = await listRows('evidence')
  assemblyRows.value = await listRows('assembly')
}

async function refreshDetail() {
  if (!scanForm.value.alertId) return
  detail.value = await getAlertDetail(scanForm.value.alertId)
  cred.value = await getCredential(scanForm.value.alertId)
}

async function reload() {
  await refreshAlertList()
  await refreshTables()
  await refreshDetail()
}

function switchTab(key: TabKey) {
  activeTab.value = key
  if (key !== 'detail') void refreshTables()
  if (key === 'alerts') void refreshAlertList()
}

function toggleNetwork() {
  online.value = !online.value
  setSimulatedOnline(online.value)
  banner(online.value, online.value ? '网络已恢复，可继续办理凭据与结案' : '已模拟旧机断网：本地证据仍可留存，凭据/结案需联网')
}

async function openAlert(id: number) {
  scanForm.value.alertId = id
  scanForm.value.scannedCode = 'PUMP-B-02'
  scanForm.value.reading = ''
  traceText.value = ''
  lastMessage.value = ''
  resumeHint.value = ''
  const session = loadScanSession(id)
  if (session) {
    resumeHint.value = `检测到锁屏/断网前暂存的扫码草稿（${session.savedAt}）：实物码 ${session.scannedCode || '空'}，可点「读取本机续核草稿」继续`
  }
  activeTab.value = 'detail'
  await refreshDetail()
}

async function claim() {
  const r = await claimCredential(scanForm.value.alertId, worker.value, scanForm.value.scannedCode)
  banner(r.ok, r.message)
  await refreshDetail()
  await refreshTables()
}

async function release() {
  const r = await releaseCredential(scanForm.value.alertId, worker.value)
  banner(r.ok, r.message)
  await refreshDetail()
  await refreshTables()
}

async function submit() {
  const r = await submitScan({
    alertId: scanForm.value.alertId,
    worker: worker.value,
    scannedCode: scanForm.value.scannedCode,
    reading: scanForm.value.reading,
    useCredential: scanForm.value.useCredential,
  })
  banner(r.ok, r.message)
  clearScanSession(scanForm.value.alertId)
  resumeHint.value = ''
  await reload()
}

function saveSessionDraft() {
  saveScanSession({
    alertId: scanForm.value.alertId,
    worker: worker.value,
    scannedCode: scanForm.value.scannedCode,
    reading: scanForm.value.reading,
    useCredential: scanForm.value.useCredential,
  })
  banner(true, '扫码进度已暂存在本机；锁屏或断网返回后可续核原告警')
}

function resumeSession() {
  const session = loadScanSession(scanForm.value.alertId)
  if (!session) {
    banner(false, '本机没有该告警的续核草稿')
    return
  }
  worker.value = session.worker
  scanForm.value.scannedCode = session.scannedCode
  scanForm.value.reading = session.reading
  scanForm.value.useCredential = session.useCredential
  resumeHint.value = `已恢复 ${session.savedAt} 暂存的扫码进度，可直接重试提交`
  banner(true, '续核草稿已恢复，重复提交仍只会复用首次复测编号')
}

async function confirmOwnership(retestId: number) {
  const r = await confirmRetestOwnership(retestId, worker.value)
  banner(r.ok, r.message)
  await reload()
}

async function handover(investigationId: number) {
  const nextWorker = worker.value.includes('甲') ? '维修员乙（A泵接班人）' : '维修员甲（B泵接班人）'
  const r = await handoverInvestigation(investigationId, nextWorker)
  banner(r.ok, r.message)
  await reload()
}

async function close() {
  const r = await closeAlert(scanForm.value.alertId, worker.value)
  banner(r.ok, r.message)
  await reload()
}

async function trace() {
  const r = await traceClosure(scanForm.value.alertId)
  if (!r.ok || !r.trace) {
    banner(false, r.message)
    traceText.value = ''
    return
  }
  traceText.value = Object.entries(r.trace).map(([k, v]) => `${k}: ${v}`).join(' ｜ ')
  banner(true, r.message)
}

onMounted(reload)
</script>

<style scoped>
.retest-page { max-width: 1180px; }
.phone-bar { display: flex; gap: 14px; align-items: flex-end; background: #fff; border: 1px solid var(--border); border-radius: 8px; padding: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.phone-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.phone-field select, .phone-field input { padding: 7px 10px; border: 1px solid var(--border); border-radius: 6px; font-size: 13px; min-width: 200px; }
.phone-field.check { flex-direction: row; align-items: center; }
.phone-field.check input { min-width: auto; width: auto; }
.net-dot { width: 10px; height: 10px; border-radius: 50%; }
.net-dot.on { background: #16a34a; }
.net-dot.off { background: #dc2626; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.tab { border: 1px solid var(--border); background: #fff; border-radius: 8px 8px 0 0; padding: 8px 14px; cursor: pointer; font-size: 13px; }
.tab.active { background: var(--brand); color: #fff; border-color: var(--brand); }
.panel { background: #fff; border: 1px solid var(--border); border-radius: 8px; padding: 14px; }
.panel h3 { margin: 4px 0 12px; }
.panel h4 { margin: 18px 0 8px; }
.muted { color: var(--muted); }
.ok-text { color: #15803d; }
.warn-text { color: #b45309; }
.badge { padding: 2px 8px; border-radius: 12px; font-size: 12px; }
.badge-ok { background: #dcfce7; color: #166534; }
.badge-warning { background: #fef3c7; color: #92400e; }
.detail-grid { display: grid; grid-template-columns: 160px 1fr; gap: 8px 12px; background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
.detail-grid dt { color: var(--muted); font-size: 12px; }
.detail-grid dd { margin: 0; font-size: 13px; }
.assembly-note { display: block; color: var(--muted); }
.cred-box, .scan-box { border: 1px dashed var(--border); border-radius: 8px; padding: 12px; margin-top: 14px; background: #fcfcfd; }
.scan-form { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; margin-bottom: 10px; }
.row-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.back { margin-bottom: 8px; }
.close-row { margin-top: 16px; }
.result-banner { margin-top: 12px; border-radius: 8px; padding: 10px 12px; font-size: 13px; }
.result-banner.ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #166534; }
.result-banner.err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
.reading-cell { max-width: 260px; }
</style>
