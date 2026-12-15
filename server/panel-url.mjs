import { networkInterfaces } from 'node:os'
import { isIPv4, isIPv6 } from 'node:net'
import { parseEnv } from 'node:util'
import { dirname, resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

async function publicIPv4() {
  for (const endpoint of ['https://api.ipify.org', 'https://checkip.amazonaws.com']) {
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(5000) })
      const ip = (await res.text()).trim()
      if (res.ok && isIPv4(ip) && ip !== '0.0.0.0') return ip
    } catch { /* Try the next provider before falling back to a local interface. */ }
  }
}

export async function panelUrl({ PANEL_ORIGIN: origin, PANEL_HOST: host = '127.0.0.1', PANEL_PORT: port = 40087 }, lookup = publicIPv4, interfaces = networkInterfaces()) {
  if (origin) return new URL(origin).origin
  if (host === '0.0.0.0' || host === '::') {
    const local = Object.values(interfaces).flat().filter(i => !i.internal && isIPv4(i.address)).map(i => i.address)
    let ip
    try { ip = await lookup() } catch { /* Offline installation can use a local address. */ }
    if (isIPv4(ip) && ip !== '0.0.0.0') host = ip
    else {
      host = local[0] || '127.0.0.1'
      console.warn('公网 IP 获取失败，以下为本机网卡地址。')
    }
  }
  return `http://${isIPv6(host) ? '[' + host + ']' : host}:${port}`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = parseEnv(readFileSync(process.argv[2], 'utf8'))
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const cert = resolve(root, config.PANEL_DATA_DIR || '.panel-data/live', 'panel-tls.json')
  if ((!config.PANEL_ORIGIN?.startsWith('https://') || config.PANEL_ALLOW_INSECURE_HTTP === '1') && existsSync(cert)) {
    config.PANEL_ORIGIN = 'https://' + JSON.parse(readFileSync(cert,'utf8')).domain
  }
  console.log(await panelUrl(config))
}
