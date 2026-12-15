<script setup lang="ts">
import { ref,computed } from 'vue'
import { RefreshCw,Pause } from 'lucide-vue-next'
import { snapshot,activeJob,time,bytes,run } from '../store'
import ConfirmDialog from './ConfirmDialog.vue'
const sync=ref(false)
const confirm = ref(false), serverConfirm = ref(false), paused = ref(false), frozen = ref<typeof snapshot.value>(), testing = ref(false)
const data = computed(() => paused.value ? frozen.value : snapshot.value)
const trafficTotal = computed(() => snapshot.value?.traffic
  ? snapshot.value.traffic.totalRx + snapshot.value.traffic.totalTx
  : 0)
const trafficUsed = computed(() => snapshot.value?.traffic
  ? Math.min(100, trafficTotal.value / snapshot.value.traffic.quotaBytes * 100)
  : 0)

const points = (field: 'cpu' | 'memory') => (data.value?.history || []).map((s, i, a) => `${44 + i / Math.max(1, a.length - 1) * 650},${182 - s[field] * 1.5}`).join(' ')

function togglePause() { if (!paused.value) frozen.value = JSON.parse(JSON.stringify(snapshot.value)); paused.value = !paused.value }
async function restart() { confirm.value = false; await run('restart') }
async function rebootServer() { serverConfirm.value = false; await run('reboot-server') }

</script>
<template>
  <section class="host-details" v-if="snapshot">
    <div class="system-line">
      <span>{{snapshot.hostname}} · {{ snapshot.cores }} 核 · {{bytes(snapshot.totalMemory)}}</span>
      <button class="button secondary small" :disabled="!!activeJob" @click="sync=true">校时 · {{snapshot.timeSync.label}}</button>
      <button class="button danger-ghost small" :disabled="!!activeJob" @click="serverConfirm=true">重启服务器</button>
    </div>
      <section class="panel resource-panel"><div class="panel-title"><div><h2>资源监测</h2><p>CPU 与内存趋势 · 每 3 秒更新</p></div><button class="button small secondary" :aria-pressed="paused" @click="togglePause"><component :is="paused ? RefreshCw : Pause" :size="13" />{{ paused ? '继续' : '暂停' }}</button></div>
        <div class="chart-legend"><span><i class="legend-dot cpu-color" />CPU <strong>{{ data?.cpu }}%</strong></span><span><i class="legend-dot memory-color" />内存 <strong>{{ data?.memory }}%</strong></span><span v-if="paused" class="paused-label">已暂停显示</span></div>
        <div class="resource-chart"><svg viewBox="0 0 720 220" role="img" :aria-label="`CPU ${data?.cpu}%，内存 ${data?.memory}%，最近 ${data?.history.length} 次采样趋势`"><defs><linearGradient id="cpu-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--blue)" stop-opacity="0.16" /><stop offset="100%" stop-color="var(--blue)" stop-opacity="0" /></linearGradient></defs><g v-for="n in [0, 25, 50, 75, 100]" :key="n"><line x1="44" x2="694" :y1="182 - n * 1.5" :y2="182 - n * 1.5" class="chart-grid" /><text x="27" :y="186 - n * 1.5" text-anchor="end">{{ n }}%</text></g><polygon v-if="data?.history.length" :points="`44,182 ${points('cpu')} 694,182`" fill="url(#cpu-fill)" /><polyline :points="points('memory')" class="chart-line memory-line" /><polyline :points="points('cpu')" class="chart-line cpu-line" /><text x="44" y="212">{{ data?.history.length ? time(data.history[0]!.time) : '等待采样' }}</text><text x="370" y="212" text-anchor="middle">最近 {{ data?.history.length || 0 }} 次采样</text><text x="694" y="212" text-anchor="end">{{ paused ? '暂停时刻' : '现在' }}</text></svg></div>
        <div class="chart-foot"><span class="status-dot green" /><span>{{ snapshot.demo ? '演示数据' : '主机资源采样' }}</span><span>{{ paused ? '显示已暂停，后台继续采样' : '采样窗口最多保留 3 分钟' }}</span></div>
      </section>
    <div class="system-line">
      <span>{{snapshot.traffic.interface}} · 累计 {{ bytes(trafficTotal) }} / {{ bytes(snapshot.traffic.quotaBytes) }} · {{trafficUsed.toFixed(1)}}%</span>
      <span>峰值 ↓ {{bytes(snapshot.traffic.peakDown)}}/s　↑ {{bytes(snapshot.traffic.peakUp)}}/s</span>
    </div>
    <ConfirmDialog :open="sync" title="配置自动校时？" message="将配置 Chrony，部分主机可能不支持系统校时。" @close="sync=false" @confirm="sync=false;run('time-sync')"/>
    <ConfirmDialog :open="serverConfirm" title="确认重启服务器？" message="服务器会立即重启，面板连接和所有代理连接会中断。重启完成后需要等待服务器和面板服务恢复。" confirm-label="确认重启服务器" :danger="true" @close="serverConfirm = false" @confirm="rebootServer" />
  </section>
</template>
