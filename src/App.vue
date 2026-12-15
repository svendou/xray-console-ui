<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Servers from './views/Servers.vue'
import { Search, Sun, Moon, Monitor, LayoutDashboard, Layers, Cable, ScrollText, Settings2, Rocket, ArrowUpRight, ChevronRight, LogOut, Menu, X, Radio, LoaderCircle, ShieldCheck, BookOpen, Eye, EyeOff } from 'lucide-vue-next'
import { role, snapshot, initialize, authenticated, loading, connected, error, notice, activeJob, api, connect, disconnect, time, demoLogin } from './store'
import type { Snapshot } from './types'
import packageInfo from '../package.json'
const route = useRoute()
const appVersion = `v${packageInfo.version}`
const menuOpen = ref(false), username = ref('admin'), password = ref(''), loginError = ref(''), signingIn = ref(false), reveal = ref(false), helpOpen = ref(false)
const nav = computed(() => [
  {path:'/',label:'概览',icon:LayoutDashboard},
  ...(role.value==='user' ? [{path:'/servers',label:'授权',icon:ShieldCheck}] : []),
  {path:'/nodes',label:'节点',icon:Layers},
  {path:'/settings',label:'系统',icon:Settings2},
  {path:'/logs',label:'活动',icon:ScrollText},
])
const nodeTabs = [
  {path:'/nodes',label:'节点列表',icon:Layers},
  {path:'/subscriptions',label:'订阅与导出',icon:Cable},
  {path:'/install',label:'安装与更新',icon:Rocket},
  {path:'/services',label:'服务管理',icon:ShieldCheck},
]
const inNodes = computed(() => nodeTabs.some(t => route.path === t.path))
const preferences = ref<HTMLDialogElement>()
watch(() => route.path, () => preferences.value?.close())
const router = useRouter()
watch([authenticated,role,()=>route.path],()=>{
  if(authenticated.value && role.value==='admin' && route.path!=='/servers') void router.replace('/servers')
})
const themes = [
  { id: 'dark', icon: Moon, label: '深钛黑' },
  { id: 'light', icon: Sun, label: '浅色玻璃' },
  { id: 'system', icon: Monitor, label: '跟随系统' },
]
const theme = ref(localStorage.getItem('console-theme') || 'dark')
const system = matchMedia('(prefers-color-scheme: light)')
function applyTheme() {
  document.documentElement.dataset.theme = theme.value === 'system' ? (system.matches ? 'light' : 'dark') : theme.value
}
applyTheme()
watch(theme, () => { localStorage.setItem('console-theme', theme.value); applyTheme() })
const search = ref<HTMLDialogElement>()
const query = ref('')
const results = computed(() => {
  const term = query.value.trim().toLowerCase()
  const pages = [...nav.value,...nodeTabs].filter(item => item.label.includes(term) || item.path.includes(term))
  const jobs = (snapshot.value?.jobs || []).filter(j => (j.label+' '+j.action).toLowerCase().includes(term))
    .map(j => ({ label: j.label+' · '+new Date(j.startedAt).toLocaleString('zh-CN'), path: '/logs?job='+j.id, icon: ScrollText }))
  return [...pages,...jobs]
})
function openSearch() {
  query.value = ''
  search.value?.showModal()
}
function keys(e: KeyboardEvent) {
  if (e.key === 'Escape') menuOpen.value = helpOpen.value = false
  if (authenticated.value && role.value==='user' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
    e.preventDefault()
    openSearch()
  }
}
onMounted(() => {
  system.addEventListener('change', applyTheme)
  window.addEventListener('keydown', keys)
})
onUnmounted(() => {
  system.removeEventListener('change', applyTheme)
  window.removeEventListener('keydown', keys)
})
async function login() {
  signingIn.value = true; loginError.value = ''
  try {
    const session = await api<{role:'admin'|'user'}>('/login', { method: 'POST', body: JSON.stringify({ username: username.value, password: password.value }) })
    role.value=session.role
    await router.replace(role.value==='admin'?'/servers':'/')
    reveal.value=false
    password.value = ''
    snapshot.value = session.role==='user' ? await api<Snapshot>('/snapshot') : undefined
    authenticated.value = true
    if(session.role==='user')connect()
  } catch (e) { loginError.value = (e as Error).message }
  finally { signingIn.value = false }
}
async function logout() {
  await api('/logout', { method: 'POST', body: '{}' }); disconnect(); snapshot.value = undefined; authenticated.value = false
}
onMounted(initialize)
onUnmounted(disconnect)
function reflect(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const panel = (event.target as Element).closest<HTMLElement>('.glass-specular')
  if (!panel) return
  const box = panel.getBoundingClientRect()
  panel.style.setProperty('--glint', (event.clientX - box.left) + 'px')
}
function focusContent() { document.getElementById('main-content')?.focus() }
</script>
<template>
  <div class="ambient-mesh parallax" :class="{inside:authenticated}" aria-hidden="true"></div>
  <div v-if="loading" class="boot-screen"><LoaderCircle class="spin" :size="28" /><p>正在连接管理台…</p></div>
  <main v-else-if="!authenticated" class="login-screen">
    <div class="login-shell lens-intro" @pointermove="reflect">

      <div class="login-panel glass-specular">
        <div class="wordmark"><img src="/favicon.svg" width="38" height="38" alt="">Xray Console</div>
        <h2>登录</h2><p v-if="demoLogin" class="login-subtitle">本地演示</p>
        <form @submit.prevent="login"><label for="username">账号</label><input id="username" v-model="username" autocomplete="username" required autofocus /><label for="password" class="login-password-label">密码</label><div class="password-input"><input id="password" v-model="password" :type="reveal ? 'text' : 'password'" autocomplete="current-password" required /><button type="button" class="icon-button" :aria-label="reveal ? '隐藏密码' : '显示密码'" @click="reveal = !reveal"><component :is="reveal ? EyeOff : Eye" :size="19" /></button></div>
          <p v-if="loginError || error" class="field-error" role="alert">{{ loginError || error }}</p>
          <button class="button primary" :disabled="signingIn"><LoaderCircle v-if="signingIn" class="spin" :size="17" />{{ signingIn ? '正在登录…' : '登录' }}<ChevronRight v-if="!signingIn" :size="18" /></button>
        </form><span class="login-foot"><ShieldCheck :size="15" />{{ appVersion }}</span>
      </div>
    </div>
  </main>
  <div v-else class="app-shell" @pointermove="reflect">
    <a class="skip-link" href="#main-content" @click.prevent="focusContent">跳到主要内容</a>
    <header class="mast">
      <div class="mast-inner glass-specular">
        <RouterLink class="signature" :to="role==='admin'?'/servers':'/'"><img width="28" height="28" src="/favicon.svg" alt=""/>Xray Console <small>{{role==='admin'?'管理面板':'用户面板'}}</small></RouterLink>
        <span v-if="role==='admin'" style="flex:1"></span><nav v-else class="workspace-tabs" aria-label="主导航">
          <RouterLink v-for="item in nav" :key="item.path" :to="item.path" :class="{current: item.path==='/nodes'?inNodes:item.path===route.path}">
            <component :is="item.icon" :size="17" />{{ item.label }}
          </RouterLink>
        </nav>
        <span v-if="demoLogin" class="demo-flag">演示</span>
        <button v-if="role==='user'" class="icon-button" aria-label="搜索" title="搜索页面和任务" @click="openSearch"><Search :size="18"/></button>
        <button class="icon-button" title="退出登录" aria-label="退出登录" @click="logout"><LogOut :size="17"/></button>
        <button class="icon-button" aria-label="偏好设置" title="偏好设置" @click="preferences?.showModal()"><Settings2 :size="19"/></button>
      </div>
    </header>
    <div class="workbench">
      <dialog ref="preferences" class="preferences" @click.self="preferences?.close()">
        <div class="panel-title"><h2>偏好设置</h2><button class="icon-button" aria-label="关闭" @click="preferences?.close()"><X :size="18"/></button></div>
        <div class="theme-select">
          <button v-for="t in themes" :key="t.id" :aria-pressed="theme===t.id" @click="theme=t.id"><component :is="t.icon" :size="16"/>{{ t.label }}</button>
        </div>
        <button class="button secondary" @click="logout"><LogOut :size="16"/>退出登录</button>
      </dialog>
      <dialog v-if="role==='user'" class="palette" ref="search" aria-label="搜索页面或任务" @click.self="search?.close()">
        <div><button class="icon-button palette-close" aria-label="关闭搜索" @click="search?.close()"><X :size="18"/></button><input autofocus v-model="query" type="search" placeholder="搜索页面或任务" aria-label="搜索页面或任务" @keydown.enter.prevent="results[0] && (router.push(results[0].path), search?.close())" />
        <RouterLink v-for="item in results" :key="item.path" :to="item.path" class="nav-item" @click="search?.close()"><component :is="item.icon" :size="18"/>{{ item.label }}</RouterLink>
        <p v-if="!results.length">未找到匹配页面</p></div>
      </dialog>
      <nav v-if="role==='user' && inNodes" class="subnav" aria-label="节点管理">
        <RouterLink v-for="tab in nodeTabs" :key="tab.path" :to="tab.path">{{ tab.label }}</RouterLink>
      </nav>
      <div v-if="error" class="connection-banner" role="alert">{{ error }}<span v-if="snapshot">最后更新 {{ time(snapshot.updatedAt) }}</span></div>
      <main id="main-content" class="studio" tabindex="-1"><Servers v-if="role==='admin'"/><RouterView v-else-if="snapshot" /><div v-else class="empty-state"><LoaderCircle class="spin" /><p>正在读取服务器状态…</p><button class="button secondary" @click="initialize">重新连接</button></div></main>
      <footer class="page-footer"><span>Xray Console UI <span class="footer-dot">·</span> {{ appVersion }}</span><span v-if="snapshot">最后同步 {{ time(snapshot.updatedAt) }}<span class="status-dot" :class="connected ? 'green' : 'amber'" /></span></footer>
    </div>
    <RouterLink v-if="activeJob && route.path !== '/logs'" to="/logs" class="active-task"><LoaderCircle :size="18" class="spin" /><div><strong>{{ activeJob.label }}</strong><small>{{ activeJob.logs.at(-1) || '任务准备中…' }}</small></div><span>查看进度</span><ChevronRight :size="17" /></RouterLink>
  </div>
  <Transition name="toast"><div v-if="notice" class="toast-message" role="status">{{ notice }}</div></Transition>
</template>
<style scoped>
.brand img,.wordmark img {aspect-ratio:1}
.active-task {overflow:hidden}
.active-task::after {
  content:""; position:absolute; bottom:0; left:0; width:45%; height:2px;
  background:linear-gradient(90deg,transparent,var(--green),transparent);
  animation:border-beam 2.4s linear infinite;
}
@keyframes border-beam {from{transform:translateX(-100%)}to{transform:translateX(230%)}}
@media(prefers-reduced-motion:reduce){.active-task::after{animation:none;width:100%}}
</style>
