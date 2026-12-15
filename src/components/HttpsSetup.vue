<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { ShieldCheck, LoaderCircle, ArrowUpRight } from 'lucide-vue-next'
import { api } from '../store'

type Status = {state:'idle'|'issuing'|'failed'|'ready';url?:string;error?:string}
const domain=ref(/^[a-z0-9.-]+\.[a-z]+$/i.test(location.hostname)?location.hostname:'')
const agree=ref(false), busy=ref(false)
const status=ref<Status>({state:'idle'})
let timer:ReturnType<typeof setTimeout>
let closed=false
async function check(start=false, redirect=false) {
  clearTimeout(timer)
  busy.value=true
  try {
    const result=await api<Status>('/https',start?{method:'POST',body:JSON.stringify({domain:domain.value,agree:agree.value})}:{})
    if(closed)return
    status.value=result
    if(result.state==='issuing')timer=setTimeout(()=>check(false,redirect),2000)
    if(redirect && result.state==='ready' && result.url)location.assign(result.url)
  } catch(e) {status.value={state:'failed',error:(e as Error).message}}
  finally{busy.value=false}
}
onMounted(()=>check())
onUnmounted(()=>{closed=true;clearTimeout(timer)})
</script>
<template>
  <section class="tls">
    <h1><ShieldCheck :size="23"/>启用 HTTPS</h1>
    <p>域名需直接解析到本机，公网 TCP 80 和 443 端口需开放且空闲。</p>
    <form @submit.prevent="check(true,true)">
      <label for="panel-domain">面板域名</label>
      <input id="panel-domain" v-model.trim="domain" placeholder="panel.example.com" required autocomplete="off" :disabled="busy||status.state==='issuing'"/>
      <label class="consent"><input v-model="agree" type="checkbox" required/>同意 <a href="https://letsencrypt.org/repository/" target="_blank" rel="noopener noreferrer">Let’s Encrypt 服务条款</a></label>
      <p v-if="status.error" class="field-error" role="alert">{{status.error}}</p>
      <a v-if="status.url" class="button primary" :href="status.url"><ArrowUpRight :size="17"/>打开 HTTPS 面板</a>
      <button v-else class="button primary" :disabled="busy||status.state==='issuing'">
        <template v-if="status.state==='issuing'"><LoaderCircle class="spin" :size="16"/>正在申请证书…</template>
        <template v-else><ShieldCheck :size="16"/>一键启用 HTTPS</template>
      </button>
    </form>
    <a class="text-link" href="https://github.com/svendou/xray-console-ui#面板-https" target="_blank" rel="noopener noreferrer">已使用反向代理？查看配置</a>
  </section>
</template>
<style scoped>
.tls{width:min(100%,460px);margin:clamp(24px,8vh,90px) auto}
.tls h1,.consent{display:flex;align-items:center;gap:9px}
.tls p{color:var(--muted);margin:12px 0 24px}
.tls .field-error{color:var(--red)}
.tls #panel-domain{width:100%;margin:6px 0 15px}
.consent input{width:16px;height:16px;accent-color:var(--green)}
.consent a{color:var(--blue-light)}
.tls .button{width:100%;margin:22px 0 16px}
</style>
