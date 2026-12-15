<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search, Sun, Moon, Monitor, LayoutDashboard, Layers, Cable, ScrollText, Settings2, Rocket, ArrowUpRight, ChevronRight, LogOut, Menu, X, Radio, LoaderCircle, ShieldCheck, BookOpen, Eye, EyeOff } from 'lucide-vue-next'
import { snapshot, initialize, authenticated, loading, connected, error, notice, activeJob, api, connect, disconnect, time, demoLogin } from './store'
import type { Snapshot } from './types'
import packageInfo from '../package.json'
const route = useRoute()
const appVersion = `v${packageInfo.version}`
const menuOpen = ref(false), username = ref('admin'), password = ref(''), loginError = ref(''), signingIn = ref(false), reveal = ref(false), helpOpen = ref(false)
watch(demoLogin, demo => { password.value = demo ? '12345' : '' })
const nav = [
  { path: '/', label: '运行总览', icon: LayoutDashboard },
  { path: '/install', label: '安装与部署', icon: Rocket },
  { path: '/services', label: '服务管理', icon: Layers },
  { path: '/settings', label: '连接设置', icon: Settings2 },
  { path: '/nodes', label: '节点与订阅', icon: Cable },
  { path: '/logs', label: '任务与日志', icon: ScrollText },
]
const router = useRouter()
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
const compact = ref(false)
const search = ref<HTMLDialogElement>()
const query = ref('')
const results = computed(() => {
  const term = query.value.trim().toLowerCase()
  const pages = nav.filter(item => item.label.includes(term) || item.path.includes(term))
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
  if (authenticated.value && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
    e.preventDefault()
    openSearch()
  }
}
function scroll() { compact.value = window.scrollY > 32 }
function reflect(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const pane = (e.target as Element).closest<HTMLElement>('.sidebar,.topbar,.login-panel,.telemetry,dialog')
  if (!pane) return
  const r = pane.getBoundingClientRect()
  pane.style.setProperty('--light-angle', (110 + (e.clientX - r.left) / r.width * 36) + 'deg')
  pane.style.setProperty('--light-stop', (16 + (e.clientY - r.top) / r.height * 65) + '%')
}
onMounted(() => {
  window.addEventListener('pointermove', reflect, { passive: true })
  system.addEventListener('change', applyTheme)
  window.addEventListener('keydown', keys)
  window.addEventListener('scroll', scroll, { passive: true })
})
onUnmounted(() => {
  window.removeEventListener('pointermove', reflect)
  system.removeEventListener('change', applyTheme)
  window.removeEventListener('keydown', keys)
  window.removeEventListener('scroll', scroll)
})
async function login() {
  signingIn.value = true; loginError.value = ''
  try {
    await api('/login', { method: 'POST', body: JSON.stringify({ username: username.value, password: password.value }) })
    password.value = ''; snapshot.value = await api<Snapshot>('/snapshot'); authenticated.value = true; connect()
  } catch (e) { loginError.value = (e as Error).message }
  finally { signingIn.value = false }
}
async function logout() {
  await api('/logout', { method: 'POST', body: '{}' }); disconnect(); snapshot.value = undefined; authenticated.value = false
}
onMounted(initialize)
onUnmounted(disconnect)
function focusContent() { document.getElementById('main-content')?.focus() }
</script>
<template>
  <div class="ambient-mesh" aria-hidden="true"></div>
  <div v-if="loading" class="boot-screen"><LoaderCircle class="spin" :size="28" /><p>正在连接管理台…</p></div>
  <main v-else-if="!authenticated" class="login-screen">
    <div class="login-shell">
      <svg class="signal-wave" aria-hidden="true" viewBox="0 0 1440 720" preserveAspectRatio="none">
        <path v-for="i in 54" :key="i" :d="`M-10 ${280+i*4} C300 ${-160+i*15} 330 ${850-i*4} 710 365 S1150 ${-160+i*14} 1450 ${370-i*2}`" fill="none" stroke="currentColor" stroke-width="1" />
      </svg>
      <div class="login-panel">
        <div class="wordmark"><img src="/favicon.svg" width="38" height="38" alt="">Xray Console</div>
        <h2>登录管理台</h2><p class="login-subtitle">使用服务器管理员账号继续。</p>
        <form @submit.prevent="login"><label for="username">管理账号</label><input id="username" v-model="username" autocomplete="username" required autofocus /><label for="password" class="login-password-label">管理密码</label><div class="password-input"><input id="password" v-model="password" :type="reveal ? 'text' : 'password'" autocomplete="current-password" required /><button type="button" class="icon-button" :aria-label="reveal ? '隐藏密码' : '显示密码'" @click="reveal = !reveal"><component :is="reveal ? EyeOff : Eye" :size="19" /></button></div>
          <p v-if="loginError || error" class="field-error" role="alert">{{ loginError || error }}</p>
          <button class="button primary" :disabled="signingIn"><LoaderCircle v-if="signingIn" class="spin" :size="17" />{{ signingIn ? '正在登录…' : '进入管理台' }}<ChevronRight v-if="!signingIn" :size="18" /></button>
        </form><span class="login-foot"><ShieldCheck :size="15" />仅供服务器所有者访问</span>
      </div>
    </div>
  </main>
  <div v-else class="app-shell">
    <a class="skip-link" href="#main-content" @click.prevent="focusContent">跳到主要内容</a>
    <button v-if="menuOpen" class="sidebar-scrim" aria-label="关闭导航" @click="menuOpen = false" />
    <aside class="sidebar" :class="{ 'is-open': menuOpen }">
      <RouterLink to="/" class="brand" aria-label="Xray Console UI 首页" @click="menuOpen = false"><img src="/favicon.svg" width="31" height="31" alt="" /><span>Xray Console</span></RouterLink>
      <p class="nav-label">工作空间</p>
      <nav aria-label="主要导航"><RouterLink v-for="item in nav" :key="item.path" :to="item.path" class="nav-item" :class="{ active: route.path === item.path }" @click="menuOpen = false"><component :is="item.icon" :size="19" /><span>{{ item.label }}</span><span v-if="item.path === '/logs' && activeJob" class="nav-live" /></RouterLink></nav>
      <div class="sidebar-bottom">
        <div class="theme-select" role="group" aria-label="主题">
          <button v-for="t in themes" :key="t.id" :title="t.label" :aria-label="t.label" :aria-pressed="theme === t.id" @click="theme = t.id"><component :is="t.icon" :size="17" /></button>
        </div>
        <button class="nav-item help-button" @click="helpOpen = !helpOpen"><BookOpen :size="18" /><span>使用帮助</span><ArrowUpRight :size="15" /></button>
        <div class="profile"><span class="avatar">A</span><span><strong>Administrator</strong><small>服务器管理员</small></span><button class="icon-button" title="退出登录" aria-label="退出登录" @click="logout"><LogOut :size="17" /></button></div>
      </div>
    </aside>
    <div class="main-shell">
      <header class="topbar" :class="{compact}">
        <div class="breadcrumb">
          <button class="icon-button mobile-menu" aria-label="打开导航" :aria-expanded="menuOpen" @click="menuOpen = true"><Menu :size="21" /></button>
          <span>{{ snapshot?.hostname }}</span><ChevronRight :size="14" /><strong>{{ route.meta.title }}</strong>
        </div>
        <div class="topbar-right">
          <RouterLink v-if="snapshot?.demo" class="demo-flag" title="模拟数据，操作不会修改真实环境" to="/settings"><Radio :size="14"/>演示模式</RouterLink>
          <span class="live-label" :class="{ disconnected: !connected }"><span class="status-dot" />{{ connected ? '实时连接' : '连接中断' }}</span>
          <button class="finder" title="搜索页面或任务" aria-label="搜索页面或任务" @click="openSearch"><Search :size="16"/><span>搜索</span></button>
        </div>
      </header>
      <dialog class="palette" ref="search" aria-label="搜索页面或任务" @click.self="search?.close()">
        <div><button class="icon-button palette-close" aria-label="关闭搜索" @click="search?.close()"><X :size="18"/></button><input autofocus v-model="query" type="search" placeholder="搜索页面或任务" aria-label="搜索页面或任务" @keydown.enter.prevent="results[0] && (router.push(results[0].path), search?.close())" />
        <RouterLink v-for="item in results" :key="item.path" :to="item.path" class="nav-item" @click="search?.close()"><component :is="item.icon" :size="18"/>{{ item.label }}</RouterLink>
        <p v-if="!results.length">未找到匹配页面</p></div>
      </dialog>
      <nav class="dock" aria-label="快捷导航">
        <RouterLink v-for="i in [0,4,2,5,3]" :key="i" :to="nav[i].path"><component :is="nav[i].icon" :size="19"/>{{ ['总览','','服务','设置','节点','日志'][i] }}</RouterLink>
      </nav>
      <div v-if="error" class="connection-banner" role="alert">{{ error }}<span v-if="snapshot">最后更新 {{ time(snapshot.updatedAt) }}</span></div>
      <main id="main-content" class="main-content" tabindex="-1"><RouterView v-if="snapshot" /><div v-else class="empty-state"><LoaderCircle class="spin" /><p>正在读取服务器状态…</p><button class="button secondary" @click="initialize">重新连接</button></div></main>
      <footer class="page-footer"><span>Xray Console UI <span class="footer-dot">·</span> {{ appVersion }}</span><span v-if="snapshot">最后同步 {{ time(snapshot.updatedAt) }}<span class="status-dot" :class="connected ? 'green' : 'amber'" /></span></footer>
    </div>
    <RouterLink v-if="activeJob && route.path !== '/logs'" to="/logs" class="active-task"><LoaderCircle :size="18" class="spin" /><div><strong>{{ activeJob.label }}</strong><small>{{ activeJob.logs.at(-1) || '任务准备中…' }}</small></div><span>查看进度</span><ChevronRight :size="17" /></RouterLink>
    <div v-if="helpOpen" class="help-popover"><div class="panel-title"><h2>开始使用 Xray Console UI</h2><button class="icon-button" aria-label="关闭使用帮助" @click="helpOpen = false"><X :size="18" /></button></div><ol><li>在「安装与部署」填写服务器公网地址和端口。</li><li>点击开始部署，在「任务与日志」查看执行结果。</li><li>在「节点与订阅」复制地址，导入代理客户端。</li></ol><p>真实后台需部署在目标 Linux 服务器。完整步骤见项目 README.md。</p><RouterLink to="/install" class="button primary" @click="helpOpen = false">前往安装向导<ChevronRight :size="16" /></RouterLink></div>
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
