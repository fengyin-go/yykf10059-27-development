# 巡检随手记

巡检员在厂区离线记录设备检查、隐患拍照和读数抄表，回到办公区后核对本机留存的巡检日志。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 巡检区域 | `area` | 巡检区域 | 区域编号、区域名称、所属厂区 |
| 巡检路线 | `route` | 巡检路线 | 路线名称、起始点位、终点点位 |
| 设备清册 | `equipment` | 设备 | 设备编号、设备名称、型号规格 |
| 签到记录 | `checkin` | 签到记录 | 签到时间、签到位点、巡检人员 |
| 读数抄表 | `reading` | 读数记录 | 抄表时间、仪表编号、当前读数 |
| 缺陷登记 | `defect` | 缺陷记录 | 发现时间、缺陷部位、严重等级 |
| 现场拍照 | `photo` | 照片索引 | 拍摄时间、拍摄对象、所在区域 |
| 温度记录 | `temp` | 温度记录 | 测量时间、测点位置、温度数值 |
| 振动检测 | `vibration` | 振动检测 | 检测时间、测点编号、振动值 |
| 润滑记录 | `lubrication` | 润滑记录 | 润滑时间、润滑点号、油脂型号 |
| 清洁记录 | `clean` | 清洁记录 | 清洁时间、清洁对象、清洁方式 |
| 备件核对 | `spare` | 备件核对 | 核对时间、备件编号、账面数量 |
| 工具借还 | `tool` | 工具借还 | 工具编号、借出时间、借出人员 |
| 随手笔记 | `note` | 随手笔记 | 记录时间、记录地点、简要描述 |
| 离线草稿 | `draft` | 离线草稿 | 草稿标题、创建时间、关联区域 |
| 日志复核 | `review` | 日志复核 | 记录编号、复核人员、复核意见 |
| 巡检日报 | `report` | 巡检日报 | 日报日期、巡检区域、异常项数 |
| 班次交接 | `handover` | 班次交接 | 交出人员、接班人员、未完成项 |
| 告警推送 | `alert` | 告警推送 | 告警级别、告警内容、涉及设备 |
| 历史装配记录 | `assembly` | 历史装配记录 | 测点编号、采样设备编号、装配起止 |
| 复测凭据 | `retestcred` | 复测凭据 | 凭据编号、关联告警、占用人员/设备 |
| 复测台账 | `retest` | 复测记录 | 复测编号、旧测点号、原采样/实际复测设备 |
| 待查单 | `investigation` | 待查单 | 待查编号、关联告警、待查原因、接班人员 |
| 现场证据 | `evidence` | 现场证据 | 证据编号、扫描设备、核实结果、是否占凭据 |
| 巡检汇总 | `bundle` | 巡检汇总 | 汇总日期、覆盖区域、完成率 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `patrol-notes:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。

## 旧测点告警复测核验（手机入口 `/retest`）

维修员拿到只有旧测点号（如 `AB12-V07`）、关联设备编号为空的告警时，在「复测核验」页扫码认领实物，规则：

- **两份事实分开存**：现场扫码只证明人到过该设备、实物在该设备上；历史装配记录（`assembly`，允许迟到）只证明采样当时测点装在哪台设备。二者可同时为真，未核实归属前不给任一设备结清告警。
- **复测凭据唯一占用**：一张凭据同一时刻只能一人占用，其他接班人可先交「不占凭据的结果」；凭据占用页对两部手机可见占用人、设备与时间。
- **复测编号幂等**：只有持凭据的首次核验签发复测编号并写入复测台账（`retest`）；重复扫码、补扫重试、换扫另一台泵都复用首次编号，不再给第二台发复测。
- **空结果不结案**：扫不到在册实物、空扫描或 AB12 前缀命中多台泵时，匹配必给原因，自动保留待查单（`investigation`）与未核实证据（`evidence`），可转下一班继续查。
- **中断续核**：锁屏/断网前可暂存本机扫码草稿，返回后读取续核原告警；离线时凭据占用与结案被拦截，不占凭据的证据仍可留存。
- **结案可追溯**：只有复测已核定且原采样设备与实际复测设备一致才允许结案，告警写入双向设备字段，可由复测编号查回原采样设备、实际复测设备与原始测量。

场景测试（Node 本地存储回退，覆盖凭据占用、幂等复测、冲突不结案、断网续核、转班与双向追溯）：

```bash
cd frontend
node_modules/.bin/esbuild scripts-test/retest.scenario.ts --bundle --platform=node --format=esm --alias:@=./src --outfile=scripts-test/out.mjs
node scripts-test/out.mjs
```
