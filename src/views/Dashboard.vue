<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Ellipsis, ArrowUpRight, ArrowRight, Plus, RotateCw, Server, Cpu, MemoryStick, Clock3, Network, Activity, Check, Cable, Globe2, ShieldCheck, Layers, Terminal, RefreshCw, Pause, Download, Upload, Gauge, Timer, Zap } from 'lucide-vue-next'
import { snapshot, healthy, activeJob, duration, run, time, bytes, serverLatency, measureServerLatency } from '../store'
import StatusBadge from '../components/StatusBadge.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import NodeStatsList from '../components/NodeStatsList.vue'
const samples = computed(() => data.value?.traffic.history || [])
const maxRate = computed(() => Math.max(1, ...samples.value.flatMap(s => [s.up,s.down])) * 1.16)
const cursor = ref<number>()
function trace(field: 'up'|'down') {
  const rows = samples.value
  return rows.map((s,i) => (i ? 'L' : 'M') + i*720/Math.max(1,rows.length-1) + ' ' + (170-170*s[field]/maxRate.value)).join(' ')
}
function inspect(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  cursor.value = Math.round((e.clientX-box.left)/box.width*(samples.value.length-1))
}
const actions = ref<HTMLDetailsElement>()
const confirm = ref(false), serverConfirm = ref(false), paused = ref(false), frozen = ref<typeof snapshot.value>(), testing = ref(false)
const data = computed(() => paused.value ? frozen.value : snapshot.value)
const trafficTotal = computed(() => snapshot.value?.traffic
  ? snapshot.value.traffic.totalRx + snapshot.value.traffic.totalTx
  : 0)
const trafficUsed = computed(() => snapshot.value?.traffic
  ? Math.min(100, trafficTotal.value / snapshot.value.traffic.quotaBytes * 100)
  : 0)
const enabled = computed(() => snapshot.value?.services.filter(s => !['missing', 'disabled'].includes(s.state)).length || 0)
const points = (field: 'cpu' | 'memory') => (data.value?.history || []).map((s, i, a) => `${44 + i / Math.max(1, a.length - 1) * 650},${182 - s[field] * 1.5}`).join(' ')
const icons: Record<string, typeof Server> = { xray: Layers, cloudflare: Globe2, hy2: Activity, subscription: Cable, mtproto: ShieldCheck }
function togglePause() { if (!paused.value) frozen.value = JSON.parse(JSON.stringify(snapshot.value)); paused.value = !paused.value }
async function restart() { confirm.value = false; await run('restart') }
async function rebootServer() { serverConfirm.value = false; await run('reboot-server') }
async function testLatency() { if (testing.value) return; testing.value = true; try { await measureServerLatency() } finally { testing.value = false } }
onMounted(() => { if (!serverLatency.value) testLatency() })
</script>
<template>
  <div v-if="snapshot" class="page dashboard-page">
    <div class="page-heading"><div><h1>运行总览<RouterLink to="/services" class="heading-status" :class="healthy === enabled && enabled ? 'good' : 'warn'"><span class="status-dot" />{{ healthy === enabled && enabled ? '服务运行正常' : '服务需要关注' }}</RouterLink></h1><p>{{ snapshot.platform }} · {{ snapshot.settings.server || snapshot.publicAddress }} · 已运行 {{ duration(snapshot.uptime) }}</p></div><div class="heading-actions"><details class="actions" ref="actions" @keydown.esc="actions!.open=false" @focusout="!actions?.contains($event.relatedTarget as Node) && (actions!.open=false)">
      <summary class="button secondary" title="重启选项" aria-label="重启选项"><Ellipsis :size="18"/></summary>
      <div><button class="button secondary" :disabled="!!activeJob || !snapshot.installed" @click="actions!.open=false; confirm = true"><RotateCw :size="16" />重启服务</button><button class="button danger-ghost" :disabled="!!activeJob || !snapshot.installed" @click="actions!.open=false; serverConfirm = true"><Server :size="16" />重启服务器</button></div>
    </details><RouterLink class="button primary" to="/install"><Plus :size="18" />安装 / 更新</RouterLink></div></div>
    <div class="telemetry">
      <section class="flow">
        <div class="section-row"><h2>网络流量</h2><span>{{ snapshot.traffic.interface }} · {{ paused ? '已暂停' : '每 3 秒采样' }}</span>
          <button class="icon-button" :title="paused ? '继续' : '暂停'" :aria-label="paused ? '继续' : '暂停'" @click="togglePause"><component :is="paused ? RefreshCw : Pause" :size="16"/></button>
        </div>
        <div class="rates">
          <div><small><Download :size="14"/>下行</small><b>{{ bytes(data!.traffic.downRate,1) }}/s</b></div>
          <div><small><Upload :size="14"/>上行</small><b>{{ bytes(data!.traffic.upRate,1) }}/s</b></div>
        </div>
        <div class="wave-chart" @pointermove="inspect" @pointerleave="cursor=undefined">
          <svg viewBox="0 0 720 170" preserveAspectRatio="none" role="img" aria-label="网卡上下行速率曲线">
            <defs><linearGradient v-for="f in ['down','up']" :key="f" :id="f" x2="0" y2="1"><stop :stop-color="f==='down'?'var(--green)':'var(--teal)'" stop-opacity=".27"/><stop offset="1" stop-opacity="0" :stop-color="f==='down'?'var(--green)':'var(--teal)'"/></linearGradient></defs>
            <path v-for="i in 5" :key="i" :d="'M0 '+(i-1)*42.5+'h720'" stroke="var(--border)" stroke-dasharray="4 5"/>
            <g v-for="field in (['down','up'] as const)" :key="field">
              <path v-if="samples.length>1" :d="trace(field)+' L720 170 H0 Z'" :fill="'url(#'+field+')'"/>
              <path :d="trace(field)" :stroke="field==='down'?'var(--green)':'var(--teal)'" fill="none" stroke-width="2.3" vector-effect="non-scaling-stroke"/>
            </g>
            <path v-if="cursor!=null && samples[cursor]" :d="'M'+cursor*720/Math.max(1,samples.length-1)+' 0v170'" stroke="var(--muted)"/>
          </svg>
          <output v-if="cursor!=null && samples[cursor]">{{ time(samples[cursor].time) }} ↓ {{ bytes(samples[cursor].down) }}/s ↑ {{ bytes(samples[cursor].up) }}/s</output>
          <span v-else-if="samples.length<2">等待第二次采样</span>
        </div>
        <div class="time-axis"><span v-for="s in samples.filter((_,i,a)=>i===a.length-1 || i%Math.ceil(a.length/4)===0 && i<a.length-3)" :key="s.time">{{ time(s.time) }}</span></div>
        <div class="peaks">峰值下行 {{ bytes(snapshot.traffic.peakDown) }}/s　 上行 {{ bytes(snapshot.traffic.peakUp) }}/s</div>
      </section>
      <section class="vitals">
        <div class="section-row"><h2>主机状态</h2><RouterLink to="/settings" class="text-link">详情<ArrowUpRight :size="14"/></RouterLink></div>
        <div class="gauge-row" v-for="m in (['cpu','memory'] as const)" :key="m">
          <component :is="m==='cpu'?Cpu:MemoryStick" :size="17"/>
          {{ m==='cpu' ? 'CPU · '+snapshot.cores+' 核' : '内存 · '+bytes(snapshot.totalMemory,1) }}
          <strong>{{ snapshot[m] }}%</strong>
          <div class="meter"><span :style="{width:snapshot[m]+'%'}"/></div>
        </div>
        <RouterLink class="vital-row" to="/services"><Layers :size="16"/>运行服务<strong>{{ healthy }} / {{ enabled }}</strong></RouterLink>
        <button class="vital-row" title="重新检测当前网络到面板的延迟" @click="testLatency" :disabled="testing"><Gauge :size="16"/>面板延迟<strong>{{ testing?'检测中':serverLatency?.average!=null ? serverLatency.average+' ms':'重新检测' }}</strong><RefreshCw :size="14" :class="{spin:testing}"/></button>
        <div class="vital-row"><Network :size="16"/>累计流量<strong>{{ bytes(trafficTotal,1) }}</strong></div>
        <div class="quota-track"><span :style="{width:trafficUsed+'%'}"/></div>
        <small>额度 {{ bytes(snapshot.traffic.quotaBytes) }} · 已用 {{ trafficUsed.toFixed(1) }}%</small>
      </section>
    </div>
    <NodeStatsList />
    <div class="overview-grid">
      <section class="panel resource-panel"><div class="panel-title"><div><h2>资源监测</h2><p>CPU 与内存趋势 · 每 3 秒更新</p></div><button class="button small secondary" :aria-pressed="paused" @click="togglePause"><component :is="paused ? RefreshCw : Pause" :size="13" />{{ paused ? '继续' : '暂停' }}</button></div>
        <div class="chart-legend"><span><i class="legend-dot cpu-color" />CPU <strong>{{ data?.cpu }}%</strong></span><span><i class="legend-dot memory-color" />内存 <strong>{{ data?.memory }}%</strong></span><span v-if="paused" class="paused-label">已暂停显示</span></div>
        <div class="resource-chart"><svg viewBox="0 0 720 220" role="img" :aria-label="`CPU ${data?.cpu}%，内存 ${data?.memory}%，最近 ${data?.history.length} 次采样趋势`"><defs><linearGradient id="cpu-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--blue)" stop-opacity="0.16" /><stop offset="100%" stop-color="var(--blue)" stop-opacity="0" /></linearGradient></defs><g v-for="n in [0, 25, 50, 75, 100]" :key="n"><line x1="44" x2="694" :y1="182 - n * 1.5" :y2="182 - n * 1.5" class="chart-grid" /><text x="27" :y="186 - n * 1.5" text-anchor="end">{{ n }}%</text></g><polygon v-if="data?.history.length" :points="`44,182 ${points('cpu')} 694,182`" fill="url(#cpu-fill)" /><polyline :points="points('memory')" class="chart-line memory-line" /><polyline :points="points('cpu')" class="chart-line cpu-line" /><text x="44" y="212">{{ data?.history.length ? time(data.history[0]!.time) : '等待采样' }}</text><text x="370" y="212" text-anchor="middle">最近 {{ data?.history.length || 0 }} 次采样</text><text x="694" y="212" text-anchor="end">{{ paused ? '暂停时刻' : '现在' }}</text></svg></div>
        <div class="chart-foot"><span class="status-dot green" /><span>{{ snapshot.demo ? '演示数据' : '主机资源采样' }}</span><span>{{ paused ? '显示已暂停，后台继续采样' : '采样窗口最多保留 3 分钟' }}</span></div>
      </section>
      <section class="panel service-overview"><div class="panel-title"><div><h2>服务状态</h2><p>{{ healthy }} 个服务正在为你工作</p></div><RouterLink to="/services" class="icon-button" aria-label="查看全部服务"><ArrowUpRight :size="18" /></RouterLink></div><RouterLink v-for="service in snapshot.services" :key="service.id" to="/services" class="compact-service"><span class="service-icon" :class="service.id"><component :is="icons[service.id]" :size="19" /></span><div><strong>{{ service.name }}</strong><span>{{ service.port }}</span></div><StatusBadge :state="service.state" /></RouterLink></section>
    </div>
    <div class="overview-bottom">
      <section class="panel recent-panel"><div class="panel-title"><h2>最近任务</h2><RouterLink to="/logs" class="text-link">全部任务<ArrowRight :size="14" /></RouterLink></div><RouterLink v-for="job in snapshot.jobs.slice(0, 3)" :key="job.id" :to="{ path: '/logs', query: { job: job.id } }" class="recent-task"><span class="task-icon"><Terminal :size="18" /></span><div><strong>{{ job.label }}</strong><span>{{ new Date(job.startedAt).toLocaleString('zh-CN', { hour12: false }) }}</span></div><StatusBadge :state="job.state" /></RouterLink><div v-if="!snapshot.jobs.length" class="inline-empty">还没有任务，开始你的第一次部署吧。</div></section>
      <section class="panel subscription-shortcut"><span class="subscription-symbol"><Cable :size="25" /></span><div><h2>让所有设备，保持连接。</h2><p>获取节点链接和专属订阅，轻松接入你的客户端。</p></div><RouterLink to="/nodes" class="text-link">管理节点与订阅<ArrowUpRight :size="16" /></RouterLink></section>
    </div>
    <div class="overview-note"><ShieldCheck :size="15" />流量统计读取 {{ snapshot.traffic.interface }} 网卡总量，包含 SSH、更新等其他流量；实际节点外网可用性请在客户端验证。</div>
    <ConfirmDialog :open="serverConfirm" title="确认重启服务器？" message="服务器会立即重启，面板连接和所有代理连接会中断。重启完成后需要等待服务器和面板服务恢复。" confirm-label="确认重启服务器" :danger="true" @close="serverConfirm = false" @confirm="rebootServer" />
    <ConfirmDialog :open="confirm" title="重启代理与订阅？" message="现有代理连接可能短暂中断。运行中的 Cloudflare 隧道将被保留。" confirm-label="确认重启" @close="confirm = false" @confirm="restart" />
  </div>
</template>
