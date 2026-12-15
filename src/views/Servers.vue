<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { Plus, RefreshCw, Copy, Server, Pencil, Trash2, X, KeyRound, Network, RotateCw, Link2, Save, TriangleAlert } from 'lucide-vue-next'
import { role, api, snapshot, toast, copy, duration } from '../store'
import ConfirmDialog from '../components/ConfirmDialog.vue'

interface Machine {
  id:string; name:string; host:string; expires:string; day:number; quota:number
  used:number; hasSource:boolean; count:number; busy:boolean; error?:string; sourceError?:string
  seen?:string; synced?:string
  sample?:{latency:number;allowRestart:boolean;cpu:number|null; memory:number; uptime:number; device:string; services:Record<string,string>}
  lastAction?:{service:string; action:string; at:string; ok:boolean}
}
interface Result {issued?:string;origin?:string;secret?:string;allowRestart?:boolean;servers:Machine[];count:number}
const data=ref<Result>({servers:[],count:0})
const failure=ref(''), saving=ref(false), issue=ref(''), loading=ref(true)
const editor=ref<HTMLDialogElement>()
const empty=()=>({id:'',name:'',host:'',secret:'',only:false,expires:'',quota:0,day:0,usedGiB:'' as string|number,source:'',removeSource:false,hasSource:false})
const form=ref(empty())
const confirm=ref<{title:string;message:string;payload:Record<string,string>}>()
const remote=ref('')
const current=computed(()=>data.value.servers.find(s=>s.id===remote.value))
const fmt=(s?:string)=>s?new Date(s).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—'
const fraction=(s:Machine)=>s.quota?Math.round(s.used/1024**3/s.quota*100):0
const days=(s:Machine)=>s.expires?Math.round((Date.parse(s.expires)-Date.parse(new Date().toISOString().slice(0,10)))/86400000):Infinity
const expiry=(s:Machine)=>days(s)<0?'已过期':days(s)===0?'今天到期':days(s)<=7?days(s)+' 天后到期':s.expires||'—'
const warnings=computed(()=>data.value.servers.filter(s=>days(s)<=7 || fraction(s)>=90 || s.error || s.sourceError))
const filter=ref('all')
const visible=computed(()=>data.value.servers.filter(s=>filter.value==='all'||(filter.value==='attention'?warnings.value.includes(s):s.seen&&!s.error)))
const online=computed(()=>data.value.servers.filter(s=>s.seen&&!s.error).length)
const secret=ref(''),permission=ref(false)
const panelUrl=computed(()=>data.value.origin||window.location.origin)
const labels:Record<string,string>={xray:'Xray',hy2:'Hysteria 2',cloudflare:'Cloudflare',subscription:'订阅',mtproto:'Telegram'}
function issueKey(){
  if(data.value.issued)confirm.value={title:'更换密钥？',message:'旧密钥立即失效，管理面板需要重新填写。',payload:{op:'issue'}}
  else change({op:'issue'})
}
const post=(body:unknown)=>({method:'POST',body:JSON.stringify(body)})
let timer:ReturnType<typeof setInterval>
let serial=0
async function read(){
  if(saving.value)return
  const id=++serial
  try {
    const next=await api<Result>('/servers')
    if(id===serial){ data.value=next; failure.value='' }
  }catch(e){failure.value=(e as Error).message}
  finally{loading.value=false}
}
onMounted(()=>{read();timer=setInterval(()=>{if(!document.hidden)read()},15000)})
onUnmounted(()=>clearInterval(timer))
function edit(s?:Machine){
  form.value=s?{...empty(),id:s.id,name:s.name,host:s.host,only:!s.host,expires:s.expires,quota:s.quota,day:s.day,hasSource:s.hasSource}:empty()
  issue.value=''
  editor.value?.showModal()
}
async function change(payload:Record<string,unknown>){
  if(saving.value)return
  saving.value=true
  serial++
  issue.value=''
  try{
    const result=await api<Result>('/servers',post({...payload,allowRestart:permission.value}))
    secret.value=result.secret||''
    delete result.secret
    data.value=result
    form.value.secret=''
    failure.value=''
    editor.value?.close()
    if(payload.op==='remove')remote.value=''
    toast(payload.op==='control'?'远端已接收重启任务':payload.op==='save'?'已保存':'已更新')
  }catch(e){
    if(editor.value?.open)issue.value=(e as Error).message
    else failure.value=(e as Error).message
  }finally{saving.value=false}
}
function save(){
  const f=form.value
  change({...f,host:f.only?'':f.host,source:f.only?f.source:'',secret:f.only?'':f.secret,op:'save',usedGiB:f.usedGiB===''?undefined:f.usedGiB})
}
function control(s:Machine,service:string,action:string){
  confirm.value={title:'重启 '+labels[service]+'？',message:s.name+' · '+s.host+'。此操作只发往该服务器，现有连接可能中断。',payload:{op:'control',id:s.id,service,action}}
}
async function act(){
  const input=confirm.value?.payload
  confirm.value=undefined
  if(input?.op==='rotate')await share(true)
  else if(input)await change(input)
}
async function share(rotate=false){
  try{
    const res=await api<{path:string}>('/servers',post({op:rotate?'rotate':'link'}))
    await copy(new URL(res.path,window.location.origin).href)
  }catch(e){toast((e as Error).message)}
}
</script>
<template>
  <div class="page servers">
    <p role="alert" class="field-error" v-if="failure">{{failure}} <button class="text-link" @click="read">重试</button></p>
    <section v-if="role==='user'" class="access">
      <header class="bar"><h1><KeyRound :size="20"/>本机授权</h1><span :class="{ok:data.issued}">{{data.issued?'已授权':'未授权'}}</span></header>
      <div class="bar"><b>面板地址</b><span>{{panelUrl}}</span><button class="text-link" @click="copy(panelUrl)"><Copy :size="15"/>复制</button></div>
      <div class="bar"><b>当前权限</b>{{!data.issued?'仅本机管理':data.allowRestart?'读取指标与节点、重启服务':'只读指标与节点'}}</div>
      <div class="bar" v-if="data.issued"><b>最近签发</b>{{fmt(data.issued)}}<button class="text-link bad" :disabled="saving" @click="confirm={title:'撤销授权？',message:'管理面板将无法继续同步本机。已导出的节点仍可使用。',payload:{op:'revoke'}}">撤销密钥</button></div>
      <div v-if="secret" class="bar"><b>密钥仅显示一次</b><button class="text-link" @click="copy(secret)"><Copy :size="16"/>复制密钥</button><button class="icon-button" aria-label="隐藏密钥" @click="secret=''"><X :size="16"/></button><code>{{secret}}</code></div>
      <div class="bar"><label class="check"><input type="checkbox" v-model="permission"/> 新密钥允许重启 Xray 和 Hysteria 2</label>
      <button class="button primary" :disabled="saving||!!failure" @click="issueKey"><KeyRound :size="16"/>{{data.issued?'更换密钥':'生成密钥'}}</button></div>
    </section>
    <template v-else>
    <header class="bar"><h1>服务器</h1><button class="button primary" :disabled="!!failure && !data.servers.length" @click="edit()"><Plus :size="16"/>接入服务器</button></header>
    <div class="summary">
      <button @click="filter='all'" :aria-pressed="filter==='all'"><Server :size="18"/>全部 <strong>{{ data.servers.length }}</strong></button>
      <button @click="filter='online'" :aria-pressed="filter==='online'"><Network :size="18"/>在线 <strong class="ok">{{ online }}</strong></button>
      <button @click="filter='attention'" :aria-pressed="filter==='attention'"><TriangleAlert :size="18"/>需关注 <strong :class="{warn:warnings.length}">{{ warnings.length }}</strong></button>
    </div>
    <section class="bar merged glass-specular">
      <Link2 :size="18"/><h2>聚合订阅</h2><span>{{data.count}} 个节点</span>
      <button class="text-link" :disabled="!data.count" @click="share()"><Copy :size="16"/>复制链接</button>
      <button class="text-link" :disabled="!data.count" @click="confirm={title:'更换聚合链接？',message:'旧链接会立即失效，已导入的客户端需要重新订阅。',payload:{op:'rotate'}}"><RotateCw :size="15"/>更换链接</button>
    </section>
    <div v-if="loading" class="server-loading" role="status" aria-label="正在读取服务器"></div>
    <p v-else-if="!data.servers.length" class="empty-state">暂无远程服务器</p>
    <p v-else-if="!visible.length" class="empty-state">当前筛选下没有服务器</p>
    <div v-else class="records">
      <div class="record labels"><span>名称 / 地址</span><span title="管理面板到用户面板的 HTTPS 请求耗时">状态 / 延迟</span><span>CPU / 内存</span><span>已用 / 额度</span><span>到期日</span><span>订阅</span><span>操作</span></div>
      <article v-for="s in visible" :key="s.id">
        <div class="record scroll-reveal">
          <button class="host-name" :aria-expanded="remote===s.id" @click="remote=remote===s.id?'':s.id"><span class="machine-icon"><component :is="s.host?Server:Link2" :size="17"/></span>{{s.name}}<small>{{s.host?s.host.slice(8):'通用订阅'}}</small></button>
          <span :class="s.error?'bad':s.seen?'ok':''">{{s.busy?'同步中':!s.host?'仅订阅':s.error?'采集失败':s.seen?'在线':'待采集'}}<small>{{s.error?'上次 '+fmt(s.seen):s.sample?s.sample.latency+' ms':''}}</small></span>
          <span><small class="mobile-label">CPU / 内存</small>{{s.sample?.cpu==null?'—':s.sample.cpu+'%'}} / {{s.sample?s.sample.memory+'%':'—'}}</span>
          <span :class="{warn:fraction(s)>=90}"><small class="mobile-label">已用 / 额度</small>{{s.host?Number((s.used/1024**3).toFixed(2))+' GiB':'—'}} / {{s.quota?s.quota+' GiB':'—'}}<progress v-if="s.quota" max="100" :value="fraction(s)"/></span>
          <span :class="{warn:days(s)<=7}"><small class="mobile-label">到期日</small>{{expiry(s)}}</span>
          <span :class="{warn:s.sourceError}">{{s.hasSource?s.count+' 个节点':'未设置'}}<small>{{s.sourceError||''}}</small></span>
          <div class="actions5">
            <button class="text-link" @click="remote=remote===s.id?'':s.id">{{remote===s.id?'收起':'管理'}}</button>
            <button class="icon-button" :disabled="s.busy||saving" aria-label="同步" title="同步指标和订阅" @click="change({op:'refresh',id:s.id})"><RefreshCw :size="15"/></button>
            <button class="icon-button" :disabled="s.busy||saving" aria-label="编辑" title="编辑" @click="edit(s)"><Pencil :size="15"/></button>
          </div>
        </div>
        <section v-if="current?.id===s.id" class="detail">
          <div class="bar"><b>{{s.name}}</b><button class="text-link bad" :disabled="saving||s.busy" @click="confirm={title:'移除 '+s.name+'？',message:'将删除本机记录和聚合订阅中的对应节点，远端服务保持运行。',payload:{op:'remove',id:s.id}}"><Trash2 :size="14"/>移除</button></div>
          <p v-if="s.error" class="bad">{{s.error}}</p>
          <p v-if="s.hasSource">订阅同步 {{fmt(s.synced)}}　{{s.sourceError}}</p>
          <template v-if="s.sample">
            <p>{{s.sample.device}} · 运行 {{duration(s.sample.uptime)}} · {{s.day?'每月 '+s.day+' 日重置':'累计计量'}}</p>
            <div class="bar unit" v-for="(state,service) in s.sample.services" :key="service">
              <b>{{labels[service]}}</b><span>{{s.error?'未知':state==='running'?'运行中':state==='stopped'?'未运行':state==='missing'?'未安装':state==='disabled'?'未启用':'未知'}}</span>
              <button v-if="s.sample.allowRestart && ['xray','hy2'].includes(service) && state==='running'" class="text-link" :disabled="!!s.error||saving||s.busy" @click="control(s,String(service),'restart')"><RotateCw :size="15"/>重启</button>
            </div>
          </template>
          <small v-if="s.lastAction">{{fmt(s.lastAction.at)}} · 重启 {{s.lastAction.service}} · {{s.lastAction.ok?'已提交':'失败'}}</small>
        </section>
      </article>
    </div>
    </template>
    <dialog @close="form.secret='';form.source=''" ref="editor" class="preferences server-editor" aria-label="服务器信息">
      <form @submit.prevent="save">
        <header class="bar"><h2>{{form.id?'编辑服务器':'添加服务器'}}</h2><button type="button" class="icon-button" aria-label="关闭" @click="editor?.close()"><X :size="18"/></button></header>
        <div v-if="!form.id" class="switch"><button type="button" :aria-pressed="!form.only" @click="form.only=false">用户面板</button><button type="button" :aria-pressed="form.only" @click="form.only=true">仅订阅</button></div>
        <template v-if="!form.only">
          <label>面板地址<input v-model.trim="form.host" type="url" required placeholder="https://panel.example.org"/></label>
          <label>接入密钥<input type="password" v-model.trim="form.secret" autocomplete="new-password" :required="!form.id" :placeholder="form.id?'留空保留原密钥':'xc_…'"/></label>
        </template>
        <label v-else>通用订阅地址<input type="url" v-model.trim="form.source" :required="!form.id" :placeholder="form.id?'留空保留原地址':'https://…'" autocomplete="off"/></label>
        <label>名称<input v-model.trim="form.name" :required="form.only" maxlength="48" :placeholder="form.only?'例如 东京 B':'默认使用域名'"/></label>
        <details :open="!!form.id"><summary>到期日与流量设置</summary>
        <div class="pair"><label>到期日<input type="date" v-model="form.expires"/></label><label v-if="!form.only">流量额度 (GiB)<input type="number" min="0" step="any" v-model.number="form.quota"/></label></div>
        <div v-if="!form.only" class="pair"><label>校准已用量 (GiB)<input type="number" min="0" step="any" v-model.number="form.usedGiB" placeholder="保留当前值"/></label><label>计量周期<select v-model.number="form.day"><option :value="0">累计</option><option v-for="n in 28" :key="n" :value="n">每月 {{n}} 日</option></select></label></div>
        </details>
        <p v-if="issue" role="alert" class="field-error">{{issue}}</p>
        <button class="button primary" :disabled="saving"><Save :size="16"/>{{saving?'保存并同步中…':'保存并同步'}}</button>
      </form>
    </dialog>
    <ConfirmDialog :open="!!confirm" :title="confirm?.title||''" :message="confirm?.message||''" :danger="true" @close="confirm=undefined" @confirm="act"/>
  </div>
</template>
<style scoped>
.summary{display:flex;gap:28px;border-bottom:1px solid var(--border);margin-bottom:18px}
.summary button{border:none;border-bottom:2px solid transparent;padding:12px 0;display:flex;gap:9px;align-items:center;background:transparent;color:var(--muted)}
.summary button[aria-pressed=true]{border-color:var(--green);color:var(--text)}
.summary strong{font-size:18px;font-variant-numeric:tabular-nums}
@media(max-width:540px){.summary{gap:0;justify-content:space-between}.summary button{font-size:13px;gap:5px}.summary button svg{display:none}}

.bar,.actions5{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.bar{padding-block:16px}
.bar h1,.bar h2,.bar b{margin-right:auto}
.switch,.switch button,.machine,.check{display:flex;align-items:center;gap:7px}
.switch{padding:4px;background:var(--surface-2);border-radius:8px;gap:2px}
.switch button{border:none;background:none;padding:9px 15px;border-radius:6px;color:var(--muted);font-size:14px}
.switch button[aria-pressed=true]{color:var(--text);background:var(--surface);box-shadow:0 1px 4px #0002;font-weight:600}
.top,.access .bar{justify-content:space-between;border-bottom:1px solid var(--border)}
.machine{font-size:13px;color:var(--muted)}
.access{max-width:700px;margin:24px auto}
.access span,.access code{overflow-wrap:anywhere;min-width:0}
.access code{padding:12px;background:var(--surface-2);width:100%}
.check input{width:16px;height:16px;accent-color:var(--green)}
h1 small{display:inline;color:var(--muted);font-size:16px}
.server-editor label,.server-editor input,.server-editor select{display:block;width:100%;min-width:0}
.server-editor .switch,summary,.server-editor details{margin-bottom:15px}
summary{cursor:pointer;color:var(--text-secondary)}
.record{font-variant-numeric:tabular-nums}
.record small{margin-top:4px}
.merged{background:var(--surface);padding:12px 16px;border-radius:8px;gap:16px}
.merged h2{margin-right:0}.merged span{margin-right:auto}
.servers h1{display:flex;align-items:center;gap:8px}
h1 .attention{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;margin-left:10px}
.warn progress{accent-color:var(--amber)}
.record progress{appearance:none;border:0;background:var(--surface-3);border-radius:4px;overflow:hidden}
progress::-webkit-progress-bar{background:var(--surface-3)}
progress::-webkit-progress-value{background:var(--green)}
.warn progress::-webkit-progress-value{background:var(--amber)}
.record{display:grid;grid-template-columns:1.35fr 1fr .95fr 1.35fr 1fr .9fr 130px;align-items:center;gap:12px;padding:16px 4px;border-bottom:1px solid var(--border);font-size:13px}
.record>*{min-width:0;overflow-wrap:anywhere}
.labels,small,.detail p,.merged span{font-size:12px;color:var(--muted)}
small,progress{display:block}
progress{width:100%;height:5px;accent-color:var(--green);margin-top:7px}
.host-name{background:none;border:0;font-weight:600;text-align:left;padding:0;font-size:14px;color:var(--text)}
.machine-icon{float:left;display:grid;place-items:center;width:34px;height:36px;margin:4px 10px 0 0;border-radius:10px;background:var(--surface-2);color:var(--text-secondary);border:1px solid var(--border)}
.host-name:hover,.ok{color:var(--green)}
.warn{color:var(--amber)}.bad{color:var(--red)}
.actions5{gap:5px}
.detail{background:var(--surface);padding:0 20px 14px}
.unit{padding:5px 0;border-bottom:1px solid var(--border-subtle)}
.mobile-label{display:none}
.server-editor{width:min(500px,95%);max-height:92dvh;overflow:auto}
.server-editor label{margin-bottom:12px}
.server-editor input,.server-editor select{margin-top:4px}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(max-width:940px){
 .merged{gap:10px;padding:12px 10px}.merged h2{font-size:14px}.merged>svg{display:none}
 .top{padding-top:0}.record{gap:8px}.servers h1{flex-wrap:wrap}.servers h1 .attention{margin-left:0}
 .machine{display:none}.record{grid-template-columns:1fr 1fr}.record>*:nth-child(even){text-align:right}.actions5{justify-content:flex-end}
 .labels{display:none}
 .mobile-label{display:block}
 .actions5{grid-column:1/-1}
 .unit{gap:5px}
 .bar h1{font-size:19px}
}
</style>
