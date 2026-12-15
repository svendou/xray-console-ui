import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns/promises'
import { BlockList } from 'node:net'

const internal = new BlockList()
for (const range of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.168.0.0/16','198.18.0.0/15','224.0.0.0/3']) {
  const [ip, bits] = range.split('/')
  internal.addSubnet(ip, Number(bits))
}

export function sourceUrl(raw) {
  let url
  try { url = new URL(raw) } catch { throw Error('订阅地址无效') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || raw.length > 2048 ||
      internal.check(url.hostname) || url.hostname.startsWith('[')) throw Error('请使用公网 HTTP 或 HTTPS 地址')
  return url
}

export async function requestText(raw, token, action) {
  const url = sourceUrl(raw)
  const {address} = await lookup(url.hostname,{family:4})
  if (internal.check(address)) throw Error('需要公网地址')
  const text = await new Promise((resolve,reject) => {
    const transport = url.protocol === 'http:' ? http : https
    const req = transport.request(url,{method:action?'POST':'GET',headers:token?{Authorization:'Bearer '+token,'Content-Type':'application/json'}:{},agent:false,family:4,lookup:(_host,_opts,done)=>done(null,address,4),
      signal:AbortSignal.timeout(10000)}, res => {
      if (![200,202].includes(res.statusCode)) { res.destroy(); reject(Object.assign(Error('来源请求失败'),{status:res.statusCode})); return }
      let value = ''
      res.setEncoding('utf8')
      res.on('data',chunk => {
        value += chunk
        if (value.length > 524288) res.destroy(Error('订阅过大'))
      })
      res.on('error',reject)
      res.on('end',()=>resolve(value))
    })
    req.on('error',reject)
    req.end(action?JSON.stringify({action}):undefined)
  })
  return text
}

export async function readSource(raw){
  return parseLinks(await requestText(raw))
}

export function parseLinks(text) {
  const body = text.includes('://') ? text : Buffer.from(text,'base64').toString('utf8')
  const links = body.split(/\r?\n/).map(s=>s.trim()).filter(s=>{
    if (!/^(vless|hysteria2|hy2|trojan|ss):\/\/\S+$/i.test(s) || s.length>8192) return false
    try { return Boolean(new URL(s).hostname) } catch { return false }
  })
  if (!links.length || links.length>500) throw Error('通用订阅格式无效')
  return links
}

export function combine(servers) {
  const dedup = new Map()
  for (const server of servers) {
    for (const link of server.links || []) {
      const [uri,label] = link.split('#')
      if (dedup.has(uri)) continue
      let name = label || '节点 '+(dedup.size+1)
      try { name = decodeURIComponent(name) } catch { /* retain original label */ }
      dedup.set(uri,uri+'#'+encodeURIComponent(server.name+' · '+name))
    }
  }
  return [...dedup.values()]
}
