import os from 'node:os'
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { nodeStats, nodeDefinitions } from './node-stats.mjs'

const exec = promisify(execFile)
let publicAddress = '', publicAddressStarted = false
let mtprotoVersionCache = '—', mtprotoVersionCheckedAt = 0
export const defaults = {
  server: '', reality_port: 43526, public_port: 43526, hy2_port: 43526, hy2_public_port: 43526,
  subscription_port: 43518, subscription_public_port: 43518, output_dir: '', cf_entry: 'cdns.doon.eu.org', hy2_enabled: true, tunnel_protocol: 'http2',
}
const definitions = [
  ['xray', 'Xray Core', 'VLESS · REALITY / WebSocket', 'personal-vpn-stack', 'xray_version'],
  ['cloudflare', 'Cloudflare Tunnel', '加密隧道 · WebSocket 入口', 'personal-vpn-stack-cloudflare', 'cloudflared_version'],
  ['hy2', 'Hysteria 2', 'UDP · 高速直连', 'personal-vpn-stack-hy2', 'hy2_version'],
  ['subscription', 'Subscription', '通用 / Mihomo 订阅', 'personal-vpn-stack-subscription', ''],
  ['mtproto', 'Telegram Proxy', 'MTProto · Telegram 专用', 'personal-vpn-stack-mtproto', ''],
]
export function readText(path) { try { return readFileSync(path, 'utf8').trim() } catch (e) { if (e.code === 'ENOENT') return ''; throw e } }
export function readSettings() {
  const value = readText('/etc/personal-vpn-stack/settings.json')
  return value ? { ...defaults, ...JSON.parse(value) } : { ...defaults }
}
export function detectPublicAddress(demo = false) {
  if (demo) return '203.0.113.24'
  if (!publicAddressStarted) {
    publicAddressStarted = true
    void (async () => {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 5000)
      try {
        const response = await fetch('https://api.ipify.org?format=json', { signal: controller.signal })
        if (!response.ok) return
        const value = await response.json()
        if (typeof value.ip === 'string' && value.ip.length <= 64) publicAddress = value.ip
      } catch { /* public IP detection is optional */
      } finally { clearTimeout(timeout) }
    })()
  }
  return publicAddress
}
function portFor(id, settings, mt) {
  return ({ xray: `TCP ${settings.reality_port}`, cloudflare: `${settings.tunnel_protocol.toUpperCase()}`, hy2: `UDP ${settings.hy2_port}`, subscription: `TCP ${settings.subscription_port}`, mtproto: mt ? `TCP ${mt.port}` : '—' })[id]
}
let mtprotoProtectionCache = { key: '', at: 0, value: null }
function mtprotoProtection(mt, demo = false) {
  if (!mt) return { state: 'missing', label: '未安装', detail: '安装 Telegram 代理后可启用' }
  if (demo) return { state: 'enabled', label: '已启用', detail: '每秒 25 个新连接，突发上限 100' }
  const key = String(mt.port)
  if (mtprotoProtectionCache.key === key && Date.now() - mtprotoProtectionCache.at < 5000) return mtprotoProtectionCache.value
  const script = '/usr/local/lib/personal-vpn-stack/mtproto-firewall.sh'
  let value
  if (!existsSync(script)) {
    value = { state: 'missing', label: '未安装', detail: '可在下方安装连接防护' }
  } else {
    const check = args => {
      execFileSync('iptables', args, { stdio: 'ignore', timeout: 1000 })
    }
    try {
      check(['-C', 'INPUT', '-p', 'tcp', '--dport', key, '--syn', '-j', 'PERSONAL_MTPROTO'])
      check(['-C', 'PERSONAL_MTPROTO', '-m', 'limit', '--limit', '25/second', '--limit-burst', '100', '-j', 'RETURN'])
      check(['-C', 'PERSONAL_MTPROTO', '-j', 'DROP'])
      value = { state: 'enabled', label: '已启用', detail: '每秒 25 个新连接，突发上限 100' }
    } catch {
      value = { state: 'installed', label: '已安装但未生效', detail: '防护脚本存在，但当前规则未完整加载' }
    }
  }
  mtprotoProtectionCache = { key, at: Date.now(), value }
  return value
}
export function timeSyncStatus(demo = false) {
  if (demo) return { state: 'synced', label: '已配置', detail: 'Chrony 自动校时已启用' }
  const fallback = '/var/lib/personal-vpn-stack/mtproto-time-skewness'
  if (existsSync(fallback)) return { state: 'fallback', label: '已配置兼容模式', detail: '宿主机时间由服务商维护，MTProto 使用 30 秒时间容差' }
  for (const unit of ['chrony.service', 'chronyd.service']) {
    try {
      execFileSync('systemctl', ['is-active', '--quiet', unit], { stdio: 'ignore', timeout: 1000 })
      try {
        const tracking = execFileSync('chronyc', ['tracking'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] })
        if (/Leap status\s*:\s*Normal/i.test(tracking)) return { state: 'synced', label: '已配置', detail: 'Chrony 自动校时已启用并同步正常' }
      } catch { /* service is active but sync status is not readable */ }
      return { state: 'configured', label: '已配置', detail: 'Chrony 已启用，正在等待同步状态' }
    } catch { /* try the next distribution unit */ }
  }
  return { state: 'missing', label: '未配置', detail: '点击下方按钮配置自动校时' }
}
function mtprotoVersion() {
  if (Date.now() - mtprotoVersionCheckedAt < 30000) return mtprotoVersionCache
  mtprotoVersionCheckedAt = Date.now()
  try {
    const output = execFileSync('/usr/local/lib/personal-vpn-stack/mtg', ['--version'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] })
    const match = output.match(/\d+\.\d+\.\d+/)
    mtprotoVersionCache = match ? `v${match[0]}` : '版本未知'
  } catch { mtprotoVersionCache = '—' }
  return mtprotoVersionCache
}
export function servicesFor(settings, states, mt, demo = false) {
  return definitions.map(([id, name, description, , version]) => {
    const service = { id, name, description, state: states[id] ?? 'missing', port: portFor(id, settings, mt), version: id === 'mtproto' ? (mt?.version || (demo ? 'v2.3.0' : mtprotoVersion())) : (settings[version] || (id === 'subscription' ? 'Python 3' : '—')) }
    if (id === 'mtproto') service.protection = mtprotoProtection(mt, demo)
    return service
  })
}
function releaseVersion(value) {
  const match = String(value || '').match(/\d+(?:\.\d+)+/)
  return match ? match[0].split('.').map(Number) : []
}
function newerVersion(latest, current) {
  const next = releaseVersion(latest), installed = releaseVersion(current)
  if (!next.length || !installed.length) return false
  for (let index = 0; index < Math.max(next.length, installed.length); index += 1) {
    const left = next[index] || 0, right = installed[index] || 0
    if (left !== right) return left > right
  }
  return false
}
function displayRelease(value) { return value ? String(value).replace(/^app\//, '') : null }
async function latestRelease(repo, signal) {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'xray-console-ui' }, signal })
    if (!response.ok) return null
    const value = await response.json()
    return typeof value.tag_name === 'string' ? value.tag_name : null
  } catch { return null }
}
export async function checkServiceUpdates(services, demo = false, only = '') {
  const current = Object.fromEntries((services || []).map(service => [service.id, service.version]))
  const repos = { xray: 'XTLS/Xray-core', hy2: 'apernet/hysteria', cloudflare: 'cloudflare/cloudflared', mtproto: '9seconds/mtg' }
  const ids = only && Object.hasOwn(repos, only) ? [only] : only === 'subscription' ? ['subscription'] : [...Object.keys(repos), 'subscription']
  const checkedAt = new Date().toISOString()
  if (demo) {
    const all = {
      xray: { current: current.xray || '—', latest: 'v26.12.0', available: true, source: '演示数据' },
      hy2: { current: current.hy2 || '—', latest: 'v2.14.0', available: true, source: '演示数据' },
      cloudflare: { current: current.cloudflare || '—', latest: '2026.12.0', available: true, source: '演示数据' },
      mtproto: { current: current.mtproto || 'v2.3.0', latest: 'v2.3.0', available: false, source: '演示数据' },
      subscription: { current: current.subscription || 'Python 3', latest: null, available: false, source: '订阅内容可手动更新' },
    }
    return { checkedAt, services: Object.fromEntries(ids.map(id => [id, all[id]])) }
  }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10000)
  const tags = {}
  await Promise.all(ids.filter(id => repos[id]).map(async id => { tags[id] = await latestRelease(repos[id], controller.signal) }))
  clearTimeout(timeout)
  const source = Object.values(tags).some(Boolean) ? 'GitHub Releases' : '暂时无法连接 GitHub'
  const result = {}
  for (const id of ids) {
    if (id === 'subscription') {
      result[id] = { current: current[id] || 'Python 3', latest: null, available: false, source: '订阅内容可手动更新' }
      continue
    }
    const latest = displayRelease(tags[id])
    result[id] = { current: current[id] || '—', latest, available: newerVersion(latest, current[id]), source }
  }
  return { checkedAt, services: result }
}
export async function realServices(settings) {
  const openrc = existsSync('/sbin/openrc') && !existsSync('/run/systemd/system')
  const states = {}
  await Promise.all(definitions.map(async ([id, , , unit]) => {
    if (!existsSync(openrc ? `/etc/init.d/${unit}` : `/etc/systemd/system/${unit}.service`)) { states[id] = 'missing'; return }
    try {
      if (openrc) { await exec('rc-service', [unit, 'status'], { timeout: 2000 }); states[id] = 'running' }
      else {
        const { stdout } = await exec('systemctl', ['show', `${unit}.service`, '--property=ActiveState', '--value'], { timeout: 2000 })
        states[id] = stdout.trim() === 'active' ? 'running' : 'stopped'
      }
    } catch (error) { states[id] = openrc && [1, 3].includes(error.code) ? 'stopped' : 'unknown' }
    if (id === 'hy2' && !settings.hy2_enabled) states[id] = 'disabled'
  }))
  const mtText = readText('/etc/personal-vpn-stack/mtproto.json')
  return servicesFor(settings, states, mtText ? JSON.parse(mtText) : null, false)
}
export function executeScript(script) {
  const children = new Set()
  const signalChild = (child, signal) => {
    if (process.platform !== 'win32') {
      try { process.kill(-child.pid, signal); return } catch { /* fall back to the direct child */ }
    }
    child.kill(signal)
  }
  const run = (args, append) => new Promise(resolve => {
    const env = { ...process.env, PERSONAL_VPN_INTERACTIVE: '0', TERM: 'dumb' }
    if (args[0] === 'uninstall') env.PERSONAL_VPN_CONFIRM = '1'
    delete env.PANEL_PASSWORD
    const child = spawn('sh', [script, ...args], { shell: false, env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    const taskTimeout = setTimeout(() => {
      append('部署脚本运行超过 30 分钟，正在终止。请检查软件源、网络和系统服务后重试。')
      signalChild(child, 'SIGTERM')
    }, 30 * 60 * 1000)
    taskTimeout.unref()
    children.add(child)
    for (const output of [child.stdout, child.stderr]) createInterface({ input: output }).on('line', append)
    child.on('error', e => { append(`无法启动安装脚本：${e.message}`); resolve(1) })
    child.on('close', code => { clearTimeout(taskTimeout); children.delete(child); resolve(code ?? 1) })
  })
  run.stop = () => {
    for (const child of children) {
      signalChild(child, 'SIGTERM')
      const forceKill = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) signalChild(child, 'SIGKILL') }, 3000)
      forceKill.unref()
    }
  }
  return run
}
export function cpuTimes() {
  return os.cpus().reduce((result, cpu) => ({ idle: result.idle + cpu.times.idle, total: result.total + Object.values(cpu.times).reduce((a, b) => a + b, 0) }), { idle: 0, total: 0 })
}
export function nodeExports(demo) {
  if (demo) return {
    subscription: 'https://example.trycloudflare.com/demo-subscription-token',
    mihomo: 'https://example.trycloudflare.com/demo-subscription-token?format=clash',
    direct: 'http://203.0.113.24:43518/demo-subscription-token',
    nodes: [
      { name: 'REALITY', protocol: 'VLESS / REALITY', value: 'vless://00000000-0000-4000-8000-000000000001@203.0.113.24:43526?encryption=none&security=reality&sni=www.cloudflare.com&fp=chrome&type=tcp&flow=xtls-rprx-vision&pbk=DEMO#Xray-REALITY' },
      { name: 'CF', protocol: 'VLESS / WebSocket', value: 'vless://00000000-0000-4000-8000-000000000001@cdns.doon.eu.org:443?encryption=none&security=tls&type=ws&host=example.trycloudflare.com&path=%2Fdemo#Xray-CF' },
      { name: 'Hy2', protocol: 'Hysteria 2 / UDP', value: 'hysteria2://demo-password@203.0.113.24:43526?sni=www.cloudflare.com#Xray-Hy2' },
    ],
    telegram: 'tg://proxy?server=203.0.113.24&port=53528&secret=demo',
  }
  const settings = readSettings()
  const directory = settings.output_dir || '/var/lib/personal-vpn-stack/clients'
  const nodes = ['REALITY', 'CF', 'Hy2'].map(name => ({ name, protocol: { REALITY: 'VLESS / REALITY', CF: 'VLESS / WebSocket', Hy2: 'Hysteria 2 / UDP' }[name], value: readText(join(directory, `${name}-node.txt`)) })).filter(n => n.value)
  const mt = readText('/etc/personal-vpn-stack/mtproto.json')
  const config = mt ? JSON.parse(mt) : null
  return { subscription: readText(join(directory, 'subscription-url.txt')), mihomo: readText(join(directory, 'subscription-clash-url.txt')), direct: readText(join(directory, 'subscription-direct-url.txt')), nodes,
    telegram: config ? `tg://proxy?server=${encodeURIComponent(settings.server)}&port=${config.public_port}&secret=${encodeURIComponent(config.secret)}` : '' }
}
export async function serviceLogs() {
  if (existsSync('/run/systemd/system')) {
    const units = definitions.flatMap(([, , , unit]) => ['-u', `${unit}.service`])
    const { stdout } = await exec('journalctl', [...units, '-n', '150', '--no-pager', '-o', 'short-iso'], { timeout: 5000, maxBuffer: 256 * 1024 })
    const cloudflare = readText('/run/personal-vpn-stack/cloudflare.log').split('\n').filter(Boolean).slice(-60).map(line => `[cloudflare] ${line}`)
    return [...stdout.split('\n').filter(Boolean).slice(-150), ...cloudflare].slice(-150)
  }
  return definitions.flatMap(([id]) => {
    const file = id === 'xray' ? 'xray' : id
    return readText(`/run/personal-vpn-stack/${file}.log`).split('\n').filter(Boolean).slice(-30).map(line => `[${id}] ${line}`)
  }).slice(-150)
}
function distributionInfo() {
  const osRelease = readText('/etc/os-release')
  const distro = (osRelease.match(/^ID=(.*)$/m)?.[1] || '').replace(/^"|"$/g, '').toLowerCase()
  const like = (osRelease.match(/^ID_LIKE=(.*)$/m)?.[1] || '').replace(/^"|"$/g, '').toLowerCase()
  return { distro, like }
}
function isBbrV3Supported() {
  const { distro, like } = distributionInfo()
  return distro === 'debian' || distro === 'ubuntu' || like.includes('debian')
}
function managedKernelProfile() {
  try {
    const packages = execFileSync('dpkg-query', ['-W', '-f=${binary:Package}\n'], { encoding: 'utf8', timeout: 3000 }).split('\n').filter(Boolean)
    const kernels = packages.map(value => value.split(':')[0]).filter(value => /linux-image-.*-joeyblog-bbrv3(?:-max)?$/.test(value))
    const runningPackage = `linux-image-${os.release()}`
    const active = runningPackage.endsWith('-max') ? '' : runningPackage
    const activeMax = runningPackage.endsWith('-max') ? runningPackage : ''
    return { installed: kernels.length > 0, standardInstalled: kernels.some(value => /-joeyblog-bbrv3$/.test(value)), maxInstalled: kernels.some(value => value.endsWith('-max')), profile: kernels.some(value => value.endsWith('-max')) ? 'max' : kernels.length ? 'standard' : null, active: Boolean(active && kernels.includes(active)) || Boolean(activeMax && kernels.includes(activeMax)), activeProfile: activeMax && kernels.includes(activeMax) ? 'max' : active && kernels.includes(active) ? 'standard' : null }
  } catch { return { installed: false, standardInstalled: false, maxInstalled: false, profile: null, active: false, activeProfile: null } }
}
function optimizationStatus() {
  const config = readText('/etc/sysctl.d/99-joeyblog.conf')
  const value = key => readText(`/proc/sys/${key.replaceAll('.', '/')}`)
  const current = { congestion: value('net.ipv4.tcp_congestion_control'), qdisc: value('net.core.default_qdisc'), wmem: value('net.ipv4.tcp_wmem'), rmem: value('net.ipv4.tcp_rmem'), limit: value('net.ipv4.tcp_limit_output_bytes'), idle: value('net.ipv4.tcp_slow_start_after_idle'), backlog: value('net.core.netdev_max_backlog'), optmem: value('net.core.optmem_max'), somaxconn: value('net.core.somaxconn'), notsent: value('net.ipv4.tcp_notsent_lowat'), autocorking: value('net.ipv4.tcp_autocorking'), metrics: value('net.ipv4.tcp_no_metrics_save'), mtu: value('net.ipv4.tcp_mtu_probing'), fastopen: value('net.ipv4.tcp_fastopen'), scaling: value('net.ipv4.tcp_window_scaling'), moderate: value('net.ipv4.tcp_moderate_rcvbuf'), ecn: value('net.ipv4.tcp_ecn') }
  const ipv6Disabled = readText('/proc/sys/net/ipv6/conf/all/disable_ipv6') === '1'
  const smartConfigured = config.includes('net.ipv4.tcp_limit_output_bytes = 4194304') && config.includes('net.ipv4.tcp_slow_start_after_idle = 0')
  const apacConfigured = config.includes('net.ipv4.tcp_wmem = 4096 16384 12582912') && config.includes('net.ipv4.tcp_rmem = 4096 131072 33554432')
  const crazyConfigured = config.includes('net.core.netdev_max_backlog = 1000000') && config.includes('net.ipv4.tcp_limit_output_bytes = 268435456')
  const smartActive = current.congestion === 'bbr' && current.qdisc === 'fq' && current.wmem === '4096 65536 33554432' && current.rmem === '4096 87380 33554432' && current.limit === '4194304' && current.idle === '0'
  const apacActive = current.wmem === '4096 16384 12582912' && current.rmem === '4096 131072 33554432' && current.limit === '4194304' && current.idle === '0'
  const crazyActive = current.congestion === 'bbr' && current.qdisc === 'fq' && current.wmem === '4096 1048576 1073741824' && current.rmem === '4096 1048576 1073741824' && current.limit === '268435456' && current.idle === '0' && current.backlog === '1000000'
  return { smartActive, smartConfigured, apacActive, apacConfigured, crazyActive, crazyConfigured, ipv6Disabled }
}
export async function kernelCongestion() {
  const current = readText('/proc/sys/net/ipv4/tcp_congestion_control') || 'unknown'
  const allowed = readText('/proc/sys/net/ipv4/tcp_allowed_congestion_control').split(/\s+/).filter(Boolean)
  const qdisc = readText('/proc/sys/net/core/default_qdisc') || 'unknown'
  const { distro } = distributionInfo()
  const bbrV3Supported = isBbrV3Supported()
  const profile = managedKernelProfile()
  const optimizations = optimizationStatus()
  return { current, allowed, qdisc, bbr: allowed.includes('bbr'), qdiscSupported: qdisc !== 'unknown', bbrV3Supported, bbrV3Installed: profile.installed, bbrV3StandardInstalled: profile.standardInstalled, bbrV3MaxInstalled: profile.maxInstalled, bbrV3Profile: profile.profile, bbrV3Active: profile.active, bbrV3ActiveProfile: profile.activeProfile, smartOptimization: optimizations.smartActive, smartOptimizationConfigured: optimizations.smartConfigured, apacTuning: optimizations.apacActive, apacTuningConfigured: optimizations.apacConfigured, crazyMode: optimizations.crazyActive, crazyModeConfigured: optimizations.crazyConfigured, ipv6Disabled: optimizations.ipv6Disabled, distro, source: 'kernel' }
}
export function rebootServer(append) {
  append('[system] 已提交服务器重启，面板连接会暂时中断。')
  const command = existsSync('/run/systemd/system') ? 'systemctl' : 'reboot'
  const args = command === 'systemctl' ? ['reboot'] : []
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.unref()
  return 0
}
export async function restartManagedService(id, append) {
  const unit = ({ xray: 'personal-vpn-stack', hy2: 'personal-vpn-stack-hy2' })[id]
  if (!unit) throw new Error('服务标识无效。')
  if (existsSync('/run/systemd/system')) await exec('systemctl', ['restart', `${unit}.service`], { timeout: 15000 })
  else if (existsSync('/sbin/openrc')) await exec('rc-service', [unit, 'restart'], { timeout: 15000 })
  else throw new Error('未找到 systemd 或 OpenRC。')
  append(`[service] 已单独重启 ${id === 'xray' ? 'Xray' : 'Hysteria2'}。`)
  return 0
}
export async function setKernelQdisc(qdisc, append) {
  if (!['fq', 'fq_codel', 'fq_pie', 'cake'].includes(qdisc)) throw new Error('队列调度算法无效。')
  if (!readText('/proc/sys/net/core/default_qdisc')) throw new Error('当前内核不支持 default_qdisc，已跳过队列调度。')
  await setKernelCongestion('bbr', append)
  await exec('sysctl', ['-w', `net.core.default_qdisc=${qdisc}`], { timeout: 5000 })
  append(`[kernel] 已切换队列调度：${qdisc}`)
  return 0
}
export async function setKernelCongestion(algorithm, append) {
  if (typeof algorithm !== 'string' || !/^[a-z0-9_+-]{1,32}$/.test(algorithm)) throw new Error('拥塞控制名称无效。')
  let allowed = readText('/proc/sys/net/ipv4/tcp_allowed_congestion_control').split(/\s+/).filter(Boolean)
  if (!allowed.includes(algorithm) && ['bbr', 'bbr2'].includes(algorithm)) {
    for (const module of [`tcp_${algorithm}`, algorithm]) {
      try { await exec('modprobe', [module], { timeout: 5000 }) } catch { /* try the next module name */ }
      allowed = readText('/proc/sys/net/ipv4/tcp_allowed_congestion_control').split(/\s+/).filter(Boolean)
      if (allowed.includes(algorithm)) break
    }
  }
  if (!allowed.includes(algorithm)) throw new Error(`内核未提供 ${algorithm}，请先安装对应模块或第三方内核。`)
  await exec('sysctl', ['-w', `net.ipv4.tcp_congestion_control=${algorithm}`], { timeout: 5000 })
  append(`[kernel] 已切换 TCP 拥塞控制：${algorithm}`)
  return 0
}
const BBR_V3_SCRIPT_URL = 'https://raw.githubusercontent.com/byJoey/Actions-bbr-v3/ba71703857be869e9c653e84c184c67e823899bd/install.sh'
async function executePinnedBbrScript(input, label, append) {
  append(`[bbr] 正在下载 ${label}脚本。`)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20000)
  let response
  try {
    response = await fetch(BBR_V3_SCRIPT_URL, { signal: controller.signal })
  } finally {
    clearTimeout(timeout)
  }
  if (!response.ok) throw new Error(`BBR V3 安装脚本下载失败（HTTP ${response.status}）。`)
  let source = await response.text()
  if (input.startsWith('10\n')) {
    const marker = 'if run_speedtest_measurement; then'
    if (!source.includes(marker)) throw new Error('BBR V3 脚本缺少非交互测速入口。')
    source = source.replace(marker, `if ! run_speedtest_measurement || ! is_positive_number "$SPEEDTEST_UPLOAD" || ! is_positive_number "$SPEEDTEST_DOWNLOAD"; then
        echo "测速失败，已取消智能优化。" >&2
        exit 1
    fi
    if is_positive_number "$SPEEDTEST_UPLOAD"; then`)
  }
  if (!source.includes('select_kernel_profile') || !source.includes('install_latest_version')) throw new Error('下载到的 BBR V3 脚本版本不受支持。')
  const directory = mkdtempSync(join(tmpdir(), 'xray-bbr-v3-'))
  const scriptPath = join(directory, 'install.sh')
  writeFileSync(scriptPath, source, { mode: 0o700 })
  try {
    return await new Promise(resolve => {
      const child = spawn('bash', [scriptPath], {
        shell: false,
        env: { ...process.env, BBRV3_SKIP_QUICK_COMMAND: '1', BBRV3_PANEL_MODE: input.startsWith('10\n') ? '1' : '0', TERM: 'xterm' },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      const filterMenuNoise = line => /^\s*(?:[1-9]|1[0-4])[.)]\s/.test(line) && /(启用 BBR \+|亚太机器 TCP|卸载 BBR 内核|BBR v3 智能|BBR v3 疯批|清空网络|禁用 IPv6|恢复 IPv6|安装或更新 BBR|指定版本安装|检查 BBR)/.test(line)
      const appendOutput = line => { if (!filterMenuNoise(line)) append(line) }
      if (input === '1\n1\n') append('[bbr] 已选择 BBR V3 标准版，不会自动启用 FQ。')
      if (input === '1\n2\n') append('[bbr] 已选择 BBR V3 Max，不会自动启用 FQ。')
      if (input.startsWith('10\n')) append('[bbr] 已选择 BBR V3 智能优化，使用实测带宽和面板提供的 RTT。')
      child.stdin.end(input)
      for (const output of [child.stdout, child.stderr]) createInterface({ input: output }).on('line', appendOutput)
      child.on('error', error => { append(`[bbr] 无法启动安装脚本：${error.message}`); resolve(1) })
      child.on('close', code => resolve(code ?? 1))
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
export function executeBbrV3(profile, append) {
  if (!['standard', 'max'].includes(profile)) throw new Error('BBR V3 版本无效。')
  if (!isBbrV3Supported()) throw new Error('当前系统不是 Debian/Ubuntu 系列，不能安装 BBR V3 内核。')
  return executePinnedBbrScript(`1\n${profile === 'max' ? '2' : '1'}\n`, `BBR V3 ${profile === 'max' ? 'Max' : '标准版'}安装`, append)
}
export function executeBbrMenu(menu, append) {
  if (!['8', '9', '11', '12', '13', '14'].includes(menu)) throw new Error('BBR 脚本菜单无效。')
  if (!isBbrV3Supported()) throw new Error('当前系统不是 Debian/Ubuntu 系列，不能执行 BBR V3 脚本菜单。')
  return executePinnedBbrScript(`${menu}\n${menu === '13' ? 'y\n' : ''}`, `BBR 脚本菜单 ${menu} `, append)
}
export function executeBbrSmart(region, rttMs, append) {
  if (!['asia', 'overseas'].includes(region) || !Number.isInteger(rttMs) || rttMs < 1 || rttMs > 5000) throw new Error('智能优化参数无效。')
  if (!isBbrV3Supported()) throw new Error('当前系统不是 Debian/Ubuntu 系列，不能执行 BBR V3 智能优化。')
  return executePinnedBbrScript(`10\n${region === 'overseas' ? '2' : '1'}\n${rttMs}\n`, `BBR V3 智能优化（${rttMs} ms）`, append)
}
export { nodeStats, nodeDefinitions }
