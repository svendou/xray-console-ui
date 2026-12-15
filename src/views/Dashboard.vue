<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, Server, RefreshCw, Pause, Download, Upload } from 'lucide-vue-next'
import { snapshot, connected, healthy, duration, time, bytes, serverLatency, measureServerLatency } from '../store'
import Fleet from '../components/Fleet.vue'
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
const paused = ref(false), frozen = ref<typeof snapshot.value>(), testing = ref(false)
const data = computed(() => paused.value ? frozen.value : snapshot.value)
const enabled = computed(() => snapshot.value?.services.filter(s => !['missing', 'disabled'].includes(s.state)).length || 0)
function togglePause() { if (!paused.value) frozen.value = JSON.parse(JSON.stringify(snapshot.value)); paused.value = !paused.value }
async function testLatency() { if (testing.value) return; testing.value = true; try { await measureServerLatency() } finally { testing.value = false } }

</script>
<template>
  <div v-if="snapshot" class="page dashboard-page">
    <header class="host-header">
      <div><h1>{{ snapshot.hostname }}</h1>
        <p>{{ snapshot.settings.server || snapshot.publicAddress }} · {{ snapshot.platform }} · 已运行 {{ duration(snapshot.uptime) }}</p>
      </div>
      <RouterLink to="/services" class="health-state" :class="{ok:connected && healthy===enabled && enabled}">
        <span class="status-dot"/>{{ !connected ? '连接中断' : !snapshot.installed ? '未部署' : healthy===enabled && enabled ? '运行正常' : '服务异常' }}
      </RouterLink>
    </header>
    <Fleet/>
    <template v-if="snapshot.installed">
      <section class="throughput mask-scene-b">
        <div class="counters">
          <div><small><Download :size="15"/>下行</small><b>{{ bytes(data!.traffic.downRate,1) }}/s</b></div>
          <div><small><Upload :size="15"/>上行</small><b>{{ bytes(data!.traffic.upRate,1) }}/s</b></div>
          <div><small>今日流量</small><b>{{ bytes(data!.traffic.todayRx + data!.traffic.todayTx) }}</b></div>
          <button class="icon-button" :title="paused?'继续采样显示':'暂停采样显示'" :aria-label="paused?'继续':'暂停'" @click="togglePause"><component :is="paused?RefreshCw:Pause" :size="16"/></button>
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

      </section>

      <div class="system-line">
        <RouterLink to="/settings">CPU {{ snapshot.cpu }}%　内存 {{ snapshot.memory }}%</RouterLink>
        <RouterLink to="/services">运行服务 {{ healthy }} / {{ enabled }}</RouterLink>
        <button class="text-link" :disabled="testing" @click="testLatency">{{ testing?'检测中':serverLatency?.average!=null?'面板延迟 '+serverLatency.average+' ms':'检测面板延迟' }}<RefreshCw :size="13"/></button>
      </div>
    </template>
    <div v-else class="first-run">
      <Server :size="32"/><h2>首次部署</h2>
      <RouterLink to="/install" class="button primary"><Plus :size="16"/>配置节点</RouterLink>
    </div>
  </div>
</template>
