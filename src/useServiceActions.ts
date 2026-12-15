import {computed,ref} from 'vue'
import {snapshot,activeJob,api,run,toast} from './store'
import type {ServiceUpdateResult} from './types'

export function useServiceActions() {
  const confirmation = ref<{ action: string; title: string; message: string; danger?: boolean }>()
  const updateResult = ref<ServiceUpdateResult>()
  const updateChecking = ref('')
  const mtprotoServicePort = snapshot.value?.services.find(service => service.id === 'mtproto')?.port?.replace('TCP ', '')
  const mtprotoPort = ref(Number(mtprotoServicePort) || 53528)
  const mtprotoProtection = computed(() => snapshot.value?.services.find(service => service.id === 'mtproto')?.protection)
  const mtprotoService = computed(() => snapshot.value?.services.find(service => service.id === 'mtproto'))
  const updateNames: Record<string, string> = { xray: 'Xray', hy2: 'Hysteria2', cloudflare: 'Cloudflare', mtproto: 'Telegram 代理' }
  function request(action: string, version = '') {
    const preset = ({
      start: { action, title: '启动全部服务？', message: '启动已经安装的组件，并检查核心、隧道和订阅是否就绪。' },
      status: { action, title: '检查详细状态？', message: '将读取服务、端口、隧道就绪、MTProto 队列和网络诊断信息，并写入任务日志。' },
      restart: { action, title: '重启代理与订阅？', message: '代理连接可能短暂中断；运行中的 Cloudflare 隧道会保留。' },
      stop: { action, title: '停止全部服务？', message: '所有代理与订阅将停止，现有连接会中断。账号、密钥和配置文件将保留。', danger: true },
      'restart-tunnel': { action, title: '重建 Cloudflare 隧道？', message: '临时隧道域名可能变化。完成后请在节点页面重新复制 HTTPS 订阅并导入客户端。' },
      mtproto: { action, title: '安装 / 更新 Telegram 代理？', message: '将下载并安装 MTProto 组件并设置监听端口。公网端口由服务器防火墙或 NAT 映射配置。' },
      'mtproto-restart': { action, title: '单独重启 Telegram 代理？', message: '仅重启 MTProto 和健康监控，不会重启 Xray、Hy2 或 Cloudflare 隧道。' },
      'mtproto-protect': { action, title: '启用 Telegram 连接防护？', message: '为本脚本的 MTProto 端口添加新连接限速规则，不会修改 SSH 和其他端口。' },
      'mtproto-unprotect': { action, title: '移除 Telegram 连接防护？', message: '仅移除本脚本创建的 MTProto 新连接限速规则。' },
      'time-sync': { action, title: '配置自动校时？', message: '按原脚本配置 Chrony；如果宿主机无校时权限，会启用 MTProto 时间容差兼容设置。' },
      'xray-restart': { action, title: '单独重启 Xray？', message: '重启 Xray Core 会短暂中断 REALITY 和 Cloudflare 的 WebSocket 连接。' },
      'hy2-restart': { action, title: '单独重启 Hysteria2？', message: '仅重启 Hysteria2，其他服务不会重启。' },
      'update-xray': { action, title: `更新 Xray${version ? ` 到 ${version}` : ''}？`, message: '将按已保存配置运行完整安装流程，相关服务会重启。' },
      'update-hy2': { action, title: `更新 Hysteria2${version ? ` 到 ${version}` : ''}？`, message: '将更新 Hysteria2 并重启 Xray 和订阅服务，现有连接可能短暂中断。更新失败时将尝试恢复原配置。' },
      'update-cloudflare': { action, title: `更新 Cloudflared${version ? ` 到 ${version}` : ''}？`, message: '将运行完整安装流程并重启相关服务，临时域名可能变化。' },
      export: { action, title: '更新订阅？', message: '将重新读取当前隧道和节点配置，生成最新的订阅文件与节点链接。' },
    } as Record<string, { action: string; title: string; message: string; danger?: boolean }>)[action]
    confirmation.value = preset
  }
  async function execute() {
    const action = confirmation.value!.action
    const isNewMtproto = action === 'mtproto' && snapshot.value?.services.find(service => service.id === 'mtproto')?.state === 'missing'
    confirmation.value = undefined
    await run(action, isNewMtproto ? { mtprotoPort: mtprotoPort.value, mtprotoPublicPort: mtprotoPort.value } : {})
  }
  async function checkUpdates(serviceId = '') {
    if (updateChecking.value) return
    updateChecking.value = serviceId || 'all'
    try {
      const path = serviceId ? '/service-updates?service=' + encodeURIComponent(serviceId) : '/service-updates'
      const result = await api<ServiceUpdateResult>(path)
      updateResult.value = { checkedAt: result.checkedAt, services: { ...updateResult.value?.services, ...result.services } }
      toast(serviceId ? (updateNames[serviceId] || serviceId) + '版本检查完成。' : '全部服务版本检查完成。')
    } catch (error) { toast((error as Error).message) }
    finally { updateChecking.value = '' }
  }
  function updateInfo(id: string) { return updateResult.value?.services[id] }
  function updateLabel(id: string) {
    const info = updateInfo(id)
    if (updateChecking.value === 'all' || updateChecking.value === id) return '检查中…'
    if (!info) return '检查更新'
    if (info.available && info.latest) return `更新 ${info.latest}`
    return info.latest ? '已是最新' : '重试检查'
  }
  function updateDisabled(id: string, state: string) {
    const info = updateInfo(id)
    return !!activeJob.value || state === 'missing' || updateChecking.value === 'all' || updateChecking.value === id || (!!info?.latest && !info.available)
  }
  async function handleServiceUpdate(id: string, action: string) {
    const info = updateInfo(id)
    if (!info || !info.latest) { await checkUpdates(id); return }
    if (info.available) request(action, info.latest)
  }
  return { confirmation, updateResult, updateChecking, mtprotoPort, mtprotoProtection, mtprotoService, request, execute, checkUpdates, updateLabel, updateDisabled, handleServiceUpdate }
}
