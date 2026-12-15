<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronDown, Activity, Gauge, Globe2, RefreshCw, Server, Timer } from 'lucide-vue-next'
import { snapshot, toast, carrierLatencyByNode, measureCarrierLatency } from '../store'
import StatusBadge from './StatusBadge.vue'

const icons: Record<string, string> = { reality: 'xray', cloudflare: 'cloudflare', hy2: 'hy2' }
const testingNodes = ref<Record<string, boolean>>({})
const carrierRows = (nodeId: string) => ['mobile', 'unicom', 'telecom'].map((id, index) => carrierLatencyByNode.value[nodeId]?.find(item => item.id === id) || ({ id, label: ['移动参考线路', '联通参考线路', '电信参考线路'][index], state: 'unconfigured', latencyMs: null, measuredAt: null, source: '点击更新检测' }))
const connectionState = (nodeId: string) => {
  if (testingNodes.value[nodeId]) return '检测中'
  if (!carrierLatencyByNode.value[nodeId]) return '尚未检测'
  const rows = carrierRows(nodeId)
  if (rows.some(item => item.state === 'healthy')) return '正常'
  if (rows.some(item => item.state === 'error')) return '检测失败'
  return rows.some(item => item.state === 'failed') ? '异常' : '暂无探针'
}
const busy = computed(() => Object.values(testingNodes.value).some(Boolean))
async function checkAll() {
  const nodes = snapshot.value?.nodeStats || []
  await Promise.all(nodes.map(n => testConnection(n.id, true)))
  toast(nodes.filter(n => connectionState(n.id) === '正常').length+' / '+nodes.length+' 个节点检测正常')
}
async function testConnection(nodeId: string, quiet=false) {
  if (testingNodes.value[nodeId]) return
  testingNodes.value = { ...testingNodes.value, [nodeId]: true }
  try { await measureCarrierLatency(nodeId, quiet) } finally { testingNodes.value = { ...testingNodes.value, [nodeId]: false } }
}
</script>
<template>
  <section class="panel node-stats-panel" aria-labelledby="node-stats-title">
    <div class="panel-title node-stats-heading"><div><h2 id="node-stats-title">节点状态</h2></div><button class="button small secondary all-check" :disabled="busy" @click="checkAll"><RefreshCw :size="14" :class="{spin:busy}"/>{{ busy ? '检测中' : '检测全部' }}</button></div>
    <div class="node-card-grid">
      <details v-for="node in snapshot?.nodeStats" :key="node.id" class="node-line"><summary>
        <div class="node-stat-top"><div class="node-stat-identity"><span class="service-icon" :class="icons[node.id]"><Globe2 :size="19" /></span><div><strong>{{ node.name }}</strong><small>{{ node.protocol }}</small></div></div><StatusBadge :state="node.state" /></div>
        <div class="node-stat-endpoint mono">{{ node.endpoint }}</div>
        <span class="node-result" :data-state="connectionState(node.id)"><Timer :size="14"/>{{ connectionState(node.id) }}</span><ChevronDown class="expand-symbol" :size="16"/></summary>
        <div class="carrier-latencies" aria-label="三网参考延迟"><div class="carrier-latency-head"><span>三网参考线路</span><button class="text-link" :disabled="testingNodes[node.id]" :aria-label="`更新${node.name}的三网参考线路`" @click="testConnection(node.id)"><RefreshCw :size="12" :class="{ spin: testingNodes[node.id] }" />{{ testingNodes[node.id] ? '更新中' : '更新' }}</button></div><div v-for="carrier in carrierRows(node.id)" :key="carrier.id" class="carrier-latency-row"><span class="carrier-mark" :class="carrier.id" /> <span>{{ carrier.label.replace('参考线路', '') }}</span><strong :class="carrier.state">{{ carrier.latencyMs == null ? carrier.source : `${carrier.latencyMs} ms` }}</strong></div></div>
      </details>
    </div>

  </section>
</template>
