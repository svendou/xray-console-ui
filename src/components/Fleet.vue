<script setup lang="ts">
import { computed, watch, ref } from 'vue'
import { Cloud, RefreshCw, Shield, Zap, Copy, QrCode, ChevronRight, Send, X, Plus, Link2, RotateCw, SlidersHorizontal, ScrollText, Download } from 'lucide-vue-next'
import { snapshot, carrierLatencyByNode, measureCarrierLatency, probing, api, activeJob, copy, toast } from '../store'
import { useServiceActions } from '../useServiceActions'
import StatusBadge from './StatusBadge.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import QRCode from 'qrcode'

interface Links {
  subscription:string
  mihomo:string
  telegram:string
  nodes:{name:string;value:string}[]
}
const links = ref<Links>()
const failure = ref(false)
const format = ref<'mihomo'|'subscription'>('mihomo')
const formatUrl = computed(() => links.value?.[format.value] || '')
const actions = useServiceActions()
const {confirmation,request,execute,updateLabel,updateDisabled,handleServiceUpdate,mtprotoPort,mtprotoService} = actions
const addDialog = ref<HTMLDialogElement>()
const latest = computed(() => snapshot.value?.jobs[0])
async function commitAction() {
  await execute()
  addDialog.value?.close()
}
const drawer = ref<HTMLDialogElement>()
const code = ref<HTMLDialogElement>()
const qr = ref('')
const qrTitle = ref('')
const selected = ref('')
const ids:Record<string,string> = {reality:'xray',hy2:'hy2',cloudflare:'cloudflare',mtproto:'mtproto'}
const names:Record<string,string> = {reality:'REALITY',cloudflare:'CF',hy2:'Hy2'}
const service = computed(() => snapshot.value?.services.find(s => s.id===ids[selected.value]))
const item = computed(() => rows.value.find(n => n.id===selected.value))
const link = (id:string) => id==='mtproto' ? links.value?.telegram : links.value?.nodes.find(n => n.name===names[id])?.value
let generation = 0
async function load() {
  const current = ++generation
  links.value = undefined
  failure.value = false
  if (!snapshot.value?.installed) return
  try {
    const result = await api<Links>('/nodes')
    if (current === generation) links.value = result
  } catch { if (current === generation) failure.value = true }
}
watch(() => snapshot.value?.jobs.find(j => j.state==='succeeded')?.id, load, {immediate:true})
function open(id:string) {
  selected.value = id
  drawer.value?.showModal()
}
async function show(value:string, title:string) {
  try {
    qr.value = await QRCode.toDataURL(value,{width:300,margin:4})
    qrTitle.value = title
    code.value?.showModal()
  } catch { toast('二维码生成失败，请直接复制链接') }
}
const icons: Record<string, typeof Shield> = { reality: Shield, cloudflare: Cloud, hy2: Zap, mtproto: Send }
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

const rows = computed(() => {
  const mt = snapshot.value?.services.find(s => s.id==='mtproto')
  const list = nodes.value.map(n => ({id:n.id, name:n.name, protocol:n.protocol, endpoint:n.endpoint, state:n.state}))
  if (mt && mt.state!=='missing') list.push({id:'mtproto', name:'Telegram', protocol:'MTProto', endpoint:mt.port, state:mt.state})
  return list
})
const restart:Record<string,string> = {xray:'xray-restart',hy2:'hy2-restart',cloudflare:'restart-tunnel',mtproto:'mtproto-restart'}
</script>
<template>
  <section class="fleet">
    <header>
      <h2>节点 <span>{{ rows.length }}</span></h2>
      <button v-if="snapshot?.installed" class="text-link" :disabled="busy" @click="refresh()"><RefreshCw :size="14" :class="{spin:busy}"/>{{busy?'检测中':'检测延迟'}}</button>
      <button v-if="snapshot?.installed" class="button secondary small" @click="addDialog?.showModal()"><Plus :size="15"/>添加节点</button>
      <RouterLink v-else to="/install" class="button primary"><Plus :size="16"/>首次配置</RouterLink>
    </header>
    <div v-if="failure" role="alert">读取链接失败 <button class="text-link" @click="load">重试</button></div>
    <div v-if="snapshot?.installed" class="matrix">
      <div class="matrix-row column-labels">
        <span>名称</span><span>服务</span>
        <span v-for="[key,label] in networks" :key="key">{{label}}</span>
        <span>操作</span>
      </div>
      <article class="matrix-row" v-for="n in rows" :key="n.id">
        <button class="identity" @click="open(n.id)" :title="n.endpoint">
          <component :is="icons[n.id] || Cloud" :size="18" :class="n.id"/>
          <strong>{{ n.name }}</strong>
        </button>
        <StatusBadge :state="n.state"/>
        <div v-for="r in readings(n.id)" :key="r.key" class="sample" :class="r.state">
          <small>{{r.label}}</small>{{n.id==='mtproto'?'—':r.text}}
        </div>
        <div class="row-actions">
          <button v-if="link(n.id)" class="icon-button" :aria-label="'复制 '+n.name" title="复制链接" @click="copy(link(n.id)!)"><Copy :size="16"/></button>
          <button v-if="link(n.id)" class="icon-button" :aria-label="n.name+' 二维码'" title="二维码" @click="show(link(n.id)!,n.name)"><QrCode :size="17"/></button>
          <button class="icon-button" title="管理节点" :aria-label="'管理 '+n.name" @click="open(n.id)"><ChevronRight :size="18"/></button>
        </div>
      </article>
    </div>
    <div v-if="snapshot?.installed" class="share-bar">
      <RouterLink to="/subscriptions"><Link2 :size="17"/>订阅</RouterLink>
      <select aria-label="订阅格式" v-model="format"><option value="mihomo">Clash / Mihomo</option><option value="subscription">通用订阅</option></select>
      <template v-if="formatUrl">
        <button class="text-link" @click="copy(formatUrl)"><Copy :size="15"/>复制订阅</button>
        <button class="icon-button" aria-label="订阅二维码" title="订阅二维码" @click="show(formatUrl,'订阅')"><QrCode :size="18"/></button>
      </template>
      <RouterLink v-else to="/subscriptions">查看导出</RouterLink>
    </div>
    <dialog ref="addDialog" class="preferences" @click.self="addDialog?.close()" aria-label="添加节点">
      <header><h2>添加节点</h2><button class="icon-button" aria-label="关闭" @click="addDialog?.close()"><X :size="18"/></button></header>
      <RouterLink class="button secondary" to="/install"><Plus :size="16"/>REALITY · Cloudflare · Hysteria 2</RouterLink>
      <template v-if="snapshot?.installed && mtprotoService?.state==='missing'">
        <label class="tg-port">Telegram · TCP 端口<input v-model.number="mtprotoPort" type="number" min="1024" max="65535"/></label>
        <button class="button primary" :disabled="!!activeJob || !Number.isInteger(mtprotoPort) || mtprotoPort<1024 || mtprotoPort>65535" @click="request('mtproto')"><Send :size="15"/>安装 Telegram</button>
      </template>
    </dialog>
    <dialog ref="drawer" class="inspector" @close="selected=''" @click.self="drawer?.close()" aria-label="节点详情">
      <section v-if="item && service">
        <header><h2>{{item.name}}</h2><StatusBadge :state="service.state"/><button class="icon-button" aria-label="关闭详情" @click="drawer?.close()"><X :size="19"/></button></header>
        <dl>
          <dt>协议</dt><dd>{{item.protocol}}</dd>
          <dt>{{item.id==='mtproto'?'监听端口':'连接地址'}}</dt><dd>{{item.endpoint}}</dd>
          <dt>版本</dt><dd>{{service.version}}</dd>
        </dl>
        <div v-if="link(item.id)" class="row-actions">
          <button class="button secondary" @click="copy(link(item.id)!)"><Copy :size="16"/>复制链接</button>
          <button class="button secondary" @click="show(link(item.id)!,item.name)"><QrCode :size="16"/>二维码</button>
        </div>
        <RouterLink v-else to="/subscriptions">查看导出</RouterLink>
        <div v-if="item.id!=='mtproto'" class="probe-row">
          <span v-for="r in readings(item.id)" :key="r.key"><small>{{r.label}}</small>{{r.text}}</span>
          <button class="icon-button" aria-label="重新检测" :disabled="probing[item.id]" @click="measureCarrierLatency(item.id,item.endpoint,true)"><RefreshCw :class="{spin:probing[item.id]}" :size="16"/></button>
        </div>
        <div class="drawer-tools">
          <RouterLink v-if="latest && (latest.state==='running' || latest.action.includes(service.id) || (item.id==='cloudflare' && latest.action==='restart-tunnel'))" :to="{path:'/logs',query:{job:latest.id}}"><StatusBadge :state="latest.state"/>{{latest.label}}</RouterLink>
          <button :disabled="updateDisabled(service.id,service.state) || service.state==='disabled'" @click="handleServiceUpdate(service.id,service.id==='mtproto'?'mtproto':'update-'+service.id)"><Download/>{{updateLabel(service.id)}}</button>
          <RouterLink :to="service.id==='cloudflare'?'/install':service.id==='mtproto'?'/services':'/install?ports=1'"><SlidersHorizontal/>{{service.id==='cloudflare'?'隧道与入口':service.id==='mtproto'?'代理与防护':'端口映射'}}</RouterLink>
          <RouterLink to="/logs?tab=service"><ScrollText/>服务日志</RouterLink>
          <button :disabled="!!activeJob || ['missing','disabled'].includes(service.state)" @click="request(restart[service.id])"><RotateCw/>{{service.id==='cloudflare'?'重建隧道':'重启 '+service.name}}</button>
        </div>
      </section>
    </dialog>
    <dialog ref="code" class="code-view" @click.self="code?.close()" @close="qr=''" aria-label="二维码">
      <header><h2>{{qrTitle}}</h2><button class="icon-button" aria-label="关闭二维码" @click="code?.close()"><X :size="19"/></button></header>
      <img v-if="qr" :src="qr" width="300" height="300" alt="连接二维码"/>
    </dialog>
    <ConfirmDialog :open="!!confirmation" :title="confirmation?.title || ''" :message="confirmation?.message || ''" :danger="confirmation?.danger" @close="confirmation=undefined" @confirm="commitAction"/>
  </section>
</template>
