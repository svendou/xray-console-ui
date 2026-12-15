<script setup lang="ts">
import { computed, watch } from 'vue'
import { Cloud, RefreshCw, Shield, Zap } from 'lucide-vue-next'
import { snapshot, carrierLatencyByNode, measureCarrierLatency, probing } from '../store'
import StatusBadge from './StatusBadge.vue'

const icons: Record<string, typeof Shield> = { reality: Shield, cloudflare: Cloud, hy2: Zap }
const networks = [['mobile','移动'],['unicom','联通'],['telecom','电信']] as const
const nodes = computed(() => snapshot.value?.nodeStats ?? [])
const busy = computed(() => nodes.value.some(n => probing.value[n.id]))
const targets = computed(() => nodes.value.map(n => [n.id,n.endpoint].join('|')).join(';'))
function refresh(force = true) {
  for (const node of nodes.value) void measureCarrierLatency(node.id, node.endpoint, force)
}
watch(targets, () => refresh(false), { immediate: true })
function readings(id: string) {
  return networks.map(([key, label]) => {
    const result = carrierLatencyByNode.value[id]?.find(row => row.id === key)
    const text = result?.latencyMs != null ? result.latencyMs+' ms' :
      result?.source || (probing.value[id] ? '检测中' : '未检测')
    return { key, label, text, state:result?.state }
  })
}
</script>
<template>
  <section class="latency" aria-labelledby="node-stats-title">
    <header>
      <h2 id="node-stats-title">节点状态</h2>
      <button class="text-link" :disabled="busy" @click="refresh()"><RefreshCw :size="14" :class="{spin:busy}"/>{{ busy ? '检测中' : '检测全部' }}</button>
    </header>
    <div class="line columns" aria-hidden="true">
      <span>节点</span><span>服务</span><span>连接地址</span>
      <span v-for="[key,label] in networks" :key="key">{{ label }}</span>
    </div>
    <div v-for="node in nodes" :key="node.id" class="line reading" :aria-busy="!!probing[node.id]">
      <div class="identity">
        <component :is="icons[node.id] || Cloud" :size="19" :class="node.id"/>
        <div><strong>{{ node.name }}</strong><small>{{ node.protocol }}</small></div>
      </div>
      <StatusBadge :state="node.state"/>
      <span class="endpoint">{{ node.endpoint }}</span>
      <span v-for="r in readings(node.id)" :key="r.key" class="sample" :class="r.state" :aria-label="r.label+' '+r.text"><small>{{ r.label }}</small>{{ r.text }}</span>
      <button class="icon-button" :title="'重新检测 '+node.name" :aria-label="'重新检测 '+node.name" :disabled="!!probing[node.id]" @click="measureCarrierLatency(node.id,node.endpoint,true)">
        <RefreshCw :size="15" :class="{spin:probing[node.id]}"/>
      </button>
    </div>
  </section>
</template>
<style scoped>
.latency{margin:24px 0 30px;container-type:inline-size}
header,.identity{display:flex;align-items:center;gap:12px}
header{justify-content:space-between;margin-bottom:8px}
header button,.icon-button{min-height:44px;min-width:44px}
.line{display:grid;grid-template-columns:minmax(150px,1.2fr) 82px minmax(130px,1.5fr) repeat(3,minmax(78px,.64fr)) 44px;align-items:center;gap:10px;padding:12px 10px;border-bottom:1px solid var(--border)}
.columns{color:var(--muted);font-size:12px;padding-block:8px}
.reading{background:color-mix(in srgb,var(--surface) 42%,transparent);backdrop-filter:blur(15px)}
.reading:hover{background:var(--glass)}
.identity strong{font-weight:550}
small,.endpoint{display:block;font-size:12px;color:var(--muted);overflow-wrap:anywhere}
.endpoint{color:var(--text-secondary);font-size:13px}
.sample{font-size:13px;font-variant-numeric:tabular-nums}
.sample small{display:none}
.reality{color:var(--green)}.cloudflare,.error{color:var(--amber)}.hy2{color:var(--teal)}.failed{color:var(--red)}
@container(max-width:760px){
 .columns{display:none}
 .reading{grid-template-columns:1fr 1fr 1fr 44px;gap:6px;padding:14px 8px}
 .identity{grid-column:1/3;gap:8px}
 .endpoint{grid-column:1/-1;margin-bottom:6px}
 .sample small{display:block}
 .icon-button{grid-column:4;grid-row:1}
}
</style>
