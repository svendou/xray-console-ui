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
interface Result {needsHttps?:boolean;issued?:string;origin?:string;secret?:string;allowRestart?:boolean;servers:Machine[];count:number}
const data=ref<Result>({servers:[],count:0})
const failure=ref(''), saving=ref(false), issue=ref(''), loading=ref(true)
const editor=ref<HTMLDialogElement>()
const empty=()=>({id:'',name:'',host:'',secret:'',only:true,expires:'',quota:0,day:0,usedGiB:'' as string|number,source:'',removeSource:false,hasSource:false})
const form=ref(empty())
const confirm=ref<{title:string;message:string;payload:Record<string,string>}>()
const fmt=(s?:string)=>s?new Date(s).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—'
const secret=ref(''),permission=ref(false)
const panelUrl=computed(()=>data.value.origin||window.location.origin)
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
    <section v-if="data.needsHttps" class="setup">
      <h1>{{role==='admin'?'订阅管理':'本机授权'}}</h1>
      <h2>尚未启用 HTTPS</h2>
      <p>请先为面板域名配置 HTTPS 反向代理，再更新 /etc/xray-console-ui/panel.env 并重启面板。</p>
      <pre>PANEL_ORIGIN=https://panel.example.com
PANEL_ALLOW_INSECURE_HTTP=0</pre>
      <a class="text-link" href="https://github.com/svendou/xray-console-ui#面板-https" target="_blank" rel="noopener">配置示例</a>
    </section>
    <section v-else-if="role==='user'" class="access">
      <header class="bar"><h1><KeyRound :size="20"/>本机授权</h1><span :class="{ok:data.issued}">{{data.issued?'已授权':'未授权'}}</span></header>
      <div class="bar"><b>面板地址</b><span>{{panelUrl}}</span><button class="text-link" @click="copy(panelUrl)"><Copy :size="15"/>复制</button></div>
      <div class="bar"><b>当前权限</b>{{!data.issued?'仅本机管理':data.allowRestart?'读取指标与节点、重启服务':'只读指标与节点'}}</div>
      <div class="bar" v-if="data.issued"><b>最近签发</b>{{fmt(data.issued)}}<button class="text-link bad" :disabled="saving" @click="confirm={title:'撤销授权？',message:'管理面板将无法继续同步本机。已导出的节点仍可使用。',payload:{op:'revoke'}}">撤销密钥</button></div>
      <div v-if="secret" class="bar"><b>密钥仅显示一次</b><button class="text-link" @click="copy(secret)"><Copy :size="16"/>复制密钥</button><button class="icon-button" aria-label="隐藏密钥" @click="secret=''"><X :size="16"/></button><code>{{secret}}</code></div>
      <div class="bar"><label class="check"><input type="checkbox" v-model="permission"/> 新密钥允许重启 Xray 和 Hysteria 2</label>
      <button class="button primary" :disabled="saving||!!failure" @click="issueKey"><KeyRound :size="16"/>{{data.issued?'更换密钥':'生成密钥'}}</button></div>
    </section>
    <template v-else>
    <header class="bar"><h1>订阅管理</h1><button class="button primary" :disabled="loading || !!failure" @click="edit()"><Plus :size="16"/>添加订阅</button></header>
    <section class="bar merged glass-specular">
      <Link2 :size="18"/><h2>聚合订阅</h2><span>{{data.count}} 个节点</span>
      <button class="text-link" :disabled="!data.count" @click="share()"><Copy :size="16"/>复制链接</button>
      <button class="text-link" :disabled="!data.count" @click="confirm={title:'更换聚合链接？',message:'旧链接会立即失效，已导入的客户端需要重新订阅。',payload:{op:'rotate'}}"><RotateCw :size="15"/>更换链接</button>
    </section>
    <div v-if="loading" class="server-loading" role="status" aria-label="正在读取服务器"></div>
    <p v-else-if="!data.servers.length" class="empty-state">暂无订阅来源</p>
    <div v-else class="sources">
      <article class="source" v-for="s in data.servers" :key="s.id">
        <div><b>{{s.name}}</b><small>{{s.host || '通用订阅'}}</small></div>
        <span>{{s.count}} 个节点</span>
        <span :class="{warn:s.error||s.sourceError}">{{s.busy?'同步中':s.error||s.sourceError||'已同步'}}<small>{{fmt(s.synced)}}</small></span>
        <div class="actions5">
          <button class="icon-button" :disabled="saving||s.busy" aria-label="同步" title="同步" @click="change({op:'refresh',id:s.id})"><RefreshCw :size="16"/></button>
          <button class="icon-button" :disabled="saving||s.busy" aria-label="编辑" title="编辑" @click="edit(s)"><Pencil :size="16"/></button>
          <button class="icon-button" :disabled="saving||s.busy" aria-label="移除" title="移除" @click="confirm={title:'移除 '+s.name+'？',message:'该来源的节点将从聚合订阅中移除。',payload:{op:'remove',id:s.id}}"><Trash2 :size="16"/></button>
        </div>
      </article>
    </div>
    </template>
    <dialog @close="form.secret='';form.source=''" ref="editor" class="preferences server-editor" aria-label="订阅来源">
      <form @submit.prevent="save">
        <header class="bar"><h2>{{form.id?'编辑订阅':'添加订阅'}}</h2><button type="button" class="icon-button" aria-label="关闭" @click="editor?.close()"><X :size="18"/></button></header>
        <div v-if="!form.id" class="switch"><button type="button" :aria-pressed="form.only" @click="form.only=true">订阅地址</button><button type="button" :aria-pressed="!form.only" @click="form.only=false">用户面板</button></div>
        <template v-if="!form.only">
          <label>面板地址<input v-model.trim="form.host" type="url" required placeholder="https://panel.example.org"/></label>
          <label>接入密钥<input type="password" v-model.trim="form.secret" autocomplete="new-password" :required="!form.id" :placeholder="form.id?'留空保留原密钥':'xc_…'"/></label>
        </template>
        <label v-else>通用订阅地址<input type="url" v-model.trim="form.source" :required="!form.id" :placeholder="form.id?'留空保留原地址':'https://…'" autocomplete="off"/></label>
        <label>名称<input v-model.trim="form.name" :required="form.only" maxlength="48" :placeholder="form.only?'例如 东京 B':'默认使用域名'"/></label>

        <p v-if="issue" role="alert" class="field-error">{{issue}}</p>
        <button class="button primary" :disabled="saving"><Save :size="16"/>{{saving?'保存并同步中…':'保存并同步'}}</button>
      </form>
    </dialog>
    <ConfirmDialog :open="!!confirm" :title="confirm?.title||''" :message="confirm?.message||''" :danger="true" @close="confirm=undefined" @confirm="act"/>
  </div>
</template>
<style scoped>
.servers{max-width:920px;margin:auto;width:100%}
.setup{line-height:2;overflow-wrap:anywhere}
.setup h2{margin:28px 0 8px}
.setup pre{white-space:pre-wrap;margin:12px 0;padding:14px;background:var(--surface)}
.source{display:grid;grid-template-columns:2fr 1fr 1.5fr auto;align-items:center;gap:16px;padding:18px 8px;border-bottom:1px solid var(--border)}
.source>*{min-width:0;overflow-wrap:anywhere}
@media(max-width:700px){.source{grid-template-columns:1fr auto}.source>*:nth-child(even){text-align:right}}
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
