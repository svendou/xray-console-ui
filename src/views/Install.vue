<script setup lang="ts">
import { useRoute } from 'vue-router'
import { reactive, ref, computed, watch } from 'vue'
import { Server, Globe2, RefreshCw, ArrowRight, ChevronDown, Rocket, Download, RotateCw } from 'lucide-vue-next'
import { snapshot, activeJob, run, api, toast } from '../store'
import type { ServiceUpdateResult, ServiceUpdate } from '../types'
import StatusBadge from '../components/StatusBadge.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'

const s = snapshot.value!.settings
const form = reactive({ server: s.server || snapshot.value?.publicAddress || '', realityPort: s.reality_port, publicPort: s.public_port, hy2Port: s.hy2_port, hy2PublicPort: s.hy2_public_port, subscriptionPort: s.subscription_port, subscriptionPublicPort: s.subscription_public_port, outputDir: s.output_dir || '', cfEntry: s.cf_entry, tunnelProtocol: s.tunnel_protocol, hy2: s.hy2_enabled })
const cf = computed(() => snapshot.value?.services.find(item => item.id === 'cloudflare'))
const advanced = ref(useRoute().query.ports === '1')
const sending = ref(false)
type ComponentId = 'xray' | 'hy2' | 'cloudflare'
const checking = reactive<Partial<Record<ComponentId,boolean>>>({})
const versions = reactive<Partial<Record<ComponentId,ServiceUpdate>>>({})
const service = (id: ComponentId) => snapshot.value?.services.find(s => s.id === id)
function updateLabel(id: ComponentId) {
  if (checking[id]) return '检查中'
  const info = versions[id]
  if (info?.available && info.latest) return '更新 '+info.latest
  return info?.latest ? '已是最新' : '检查更新'
}
const problem = ref('')
const taskId = ref('')
const task = computed(() => snapshot.value?.jobs.find(j => j.id === taskId.value) || activeJob.value)
const busy = computed(() => sending.value || !!activeJob.value)
const entryChanged = computed(() => form.cfEntry.trim() !== snapshot.value?.settings.cf_entry)
const titles = {
  install: snapshot.value?.installed ? '更新部署' : '开始部署',
  'restart-tunnel': '重建隧道',
  'set-entry': '保存入口',
  'update-cloudflare': '更新 cloudflared',
  'update-xray': '更新 Xray',
  'update-hy2': '更新 Hysteria 2',
}
type Action = keyof typeof titles
const pending = ref<Action>()
const message = computed(() => {
  switch (pending.value) {
    case 'install': return `将在 ${snapshot.value?.hostname} 部署，客户端地址 ${form.server}。REALITY 公网端口 ${form.publicPort}，订阅端口 ${form.subscriptionPublicPort}，Hy2 ${form.hy2 ? form.hy2PublicPort : '关闭'}。相关服务会重启，连接可能中断。`
    case 'restart-tunnel': return '将启动核心与订阅服务，重启 Cloudflare 隧道并重新导出节点。临时域名可能变化，完成后请重新导入 HTTPS 订阅。'
    case 'set-entry': return `仅保存入口 ${form.cfEntry} 并重新导出节点。其他表单改动不会提交。请在客户端刷新订阅。`
    case 'update-xray':
    case 'update-hy2':
    case 'update-cloudflare': return `检测到版本 ${versions[pending.value.slice(7) as ComponentId]?.latest}。将按已保存配置执行完整安装流程，更新至最新版本并重启相关服务。临时域名可能变化。`
    default: return ''
  }
})
watch(() => snapshot.value?.settings.cf_entry, (entry, old) => {
  if (entry && form.cfEntry === old) form.cfEntry = entry
})
async function checkVersion(id: ComponentId) {
  if (versions[id]?.available && versions[id]?.latest) { pending.value = `update-${id}`; return }
  checking[id] = true
  try {
    versions[id] = (await api<ServiceUpdateResult>('/service-updates?service='+id)).services[id]
    if (!versions[id]?.latest) toast('暂时无法获取版本，请稍后重试')
  } catch (err) { toast((err as Error).message) }
  finally { checking[id] = false }
}
function review(action: Action) {
  problem.value = ''
  if (!form.cfEntry.trim() || /[\s/:;$]/.test(form.cfEntry) || (action === 'install' && (!form.server.trim() || /[\s/:;$]/.test(form.server)))) {
    problem.value = '请填写有效 IPv4 或域名，去掉协议、路径和端口。'
    return
  }
  if (action === 'install' && (form.realityPort === form.subscriptionPort || form.publicPort === form.subscriptionPublicPort ||
      [form.realityPort,form.subscriptionPort].some(n => n===48089 || n===48090))) {
    advanced.value = true
    problem.value = 'REALITY 与订阅的 TCP 端口不能重复，内部端口请避开 48089 和 48090。'
    return
  }
  pending.value = action
}
async function submit() {
  const action = pending.value
  pending.value = undefined
  if (!action || busy.value) return
  sending.value = true
  try {
    const cfEntry = form.cfEntry.trim()
    const params = action === 'install' ? { ...form, server: form.server.trim(), cfEntry } : action === 'set-entry' ? { cfEntry } : {}
    const job = await run(action, params)
    if (job) {
      taskId.value = job.id
      if (action.startsWith('update-') || action === 'install') {
        for (const id of Object.keys(versions) as ComponentId[]) delete versions[id]
      }
      window.scrollTo({top:0})
    }
  } finally { sending.value = false }
}
</script>

<template>
  <div v-if="snapshot" class="page deploy-page">
    <div class="page-heading">
      <div><h1>安装与部署</h1><p>{{ snapshot.hostname }} · {{ snapshot.platform }}</p></div>
      <RouterLink class="text-link" to="/logs">任务记录<ArrowRight :size="15"/></RouterLink>
    </div>
    <section v-if="task" class="job-strip" aria-live="polite">
      <div class="section-row"><strong>{{ task.label }}</strong><StatusBadge :state="task.state"/></div>
      <pre>{{ task.logs.slice(-4).join('\n') }}</pre>
      <RouterLink :to="{path:'/logs',query:{job:task.id}}" class="text-link">完整日志<ArrowRight :size="14"/></RouterLink>
      <RouterLink v-if="task.state==='succeeded'" class="text-link" to="/subscriptions">查看节点与订阅<ArrowRight :size="14"/></RouterLink>
    </section>
    <div class="deploy-layout">
      <form class="quick-deploy" @submit.prevent="review('install')" @invalid.capture="advanced=true">
        <h2><Server :size="18"/>快速部署</h2>
        <label for="server">客户端公网地址</label>
        <input id="server" v-model="form.server" placeholder="公网 IPv4 或域名" required maxlength="253" autocomplete="off"/>
        <div class="deploy-row component-row" v-for="id in (['xray','hy2'] as const)" :key="id">
          <strong>{{ id==='xray' ? 'Xray' : 'Hysteria 2' }}<small>{{ service(id)?.version }}</small></strong>
          <span>{{ id==='xray' ? 'TCP '+form.publicPort : 'UDP '+form.hy2PublicPort }}</span>
          <label v-if="id==='hy2'" class="hy-switch"><input v-model="form.hy2" aria-label="部署 Hysteria 2" type="checkbox" class="toggle-input"/><span class="toggle-track" aria-hidden="true"/></label>
          <button v-if="snapshot.installed && service(id) && !['missing','disabled'].includes(service(id)!.state)" type="button" class="button secondary" :disabled="busy||checking[id]" @click="checkVersion(id)">
            <component :is="versions[id]?.available?Download:RefreshCw" :size="15" :class="{spin:checking[id]}"/>{{ updateLabel(id) }}
          </button>
        </div>
        <div class="deploy-row"><strong>订阅服务</strong><span>TCP {{ form.subscriptionPublicPort }}</span></div>
        <button type="button" class="advanced-toggle" :aria-expanded="advanced" @click="advanced=!advanced">端口映射与高级配置<ChevronDown :size="17" :class="{rotated:advanced}"/></button>
        <div v-show="advanced">
        <div  class="advanced-fields"><div class="field-grid"><label>REALITY 内部 TCP<input v-model.number="form.realityPort" type="number" min="1024" max="65535" required /></label><label>REALITY 公网 TCP<input v-model.number="form.publicPort" type="number" min="1024" max="65535" required /></label><label v-if="form.hy2">Hy2 内部 UDP<input v-model.number="form.hy2Port" type="number" min="1024" max="65535" required /></label><label v-if="form.hy2">Hy2 公网 UDP<input v-model.number="form.hy2PublicPort" type="number" min="1024" max="65535" required /></label><label>订阅内部 TCP<input v-model.number="form.subscriptionPort" type="number" min="1024" max="65535" required /></label><label>订阅公网 TCP<input v-model.number="form.subscriptionPublicPort" type="number" min="1024" max="65535" required /></label><label>隧道协议<select v-model="form.tunnelProtocol"><option value="http2">HTTP/2（默认）</option><option value="quic">QUIC</option></select></label><label>节点导出目录<input v-model="form.outputDir" placeholder="留空使用默认目录" /><small>填写 Linux 绝对路径，例如 /srv/vpn-clients</small></label></div><p class="field-hint">TCP 与 UDP 可以使用同一端口号；公网端口需与你的 NAT 映射一致。</p></div>
        </div>
        <p v-if="problem" role="alert" class="field-error">{{ problem }}</p>
        <button class="button primary" :disabled="busy"><Rocket :size="17"/>{{ busy?'任务进行中':titles.install }}</button>
      </form>
      <section class="cf-tools">
        <div class="section-row"><h2><Globe2 :size="19"/>Cloudflare 隧道</h2><StatusBadge v-if="cf" :state="cf.state"/></div>
        <label for="cf-entry">CF 入口</label>
        <input id="cf-entry" v-model="form.cfEntry" placeholder="auto 或 IP / 域名" maxlength="253" required/>
        <div class="cf-actions">
          <button class="text-link" @click="form.cfEntry='auto'">跟随隧道域名</button>
          <button v-if="entryChanged && snapshot.installed" class="button small secondary" :disabled="busy" @click="review('set-entry')">仅保存入口</button>
        </div>
        <template v-if="snapshot.installed">
          <div class="deploy-row"><strong>临时域名</strong><button class="button secondary" :disabled="busy" @click="pending='restart-tunnel'"><RotateCw :size="15"/>重建隧道</button></div>
          <div class="deploy-row"><strong>cloudflared<small>{{ cf?.version }}</small></strong>
            <button class="button secondary" :disabled="busy||checking.cloudflare" @click="checkVersion('cloudflare')"><component :is="versions.cloudflare?.available?Download:RefreshCw" :size="15" :class="{spin:checking.cloudflare}"/>{{ updateLabel('cloudflare') }}</button>
          </div>
          <RouterLink to="/subscriptions" class="text-link">订阅与导出<ArrowRight :size="15"/></RouterLink>
        </template>
      </section>
    </div>
    <ConfirmDialog :open="!!pending" :title="pending ? titles[pending]+'？' : ''" :message="message+(snapshot.demo?' 当前为演示，操作仅模拟执行。':'')" :confirm-label="pending ? titles[pending] : '确认'" @close="pending=undefined" @confirm="submit"/>
  </div>
</template>
