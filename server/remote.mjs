import { requestText, parseLinks } from './subscriptions.mjs'
import { createHash, timingSafeEqual } from 'node:crypto'

export const digest = token => createHash('sha256').update(token).digest('hex')
export function authorized(hash, header=''){
  return Boolean(hash && /^Bearer xc_[a-f0-9]{64}$/.test(header) &&
    timingSafeEqual(Buffer.from(hash),Buffer.from(digest(header.slice(7)))))
}

export function exportPanel(current, nodes, allowRestart){
  const {traffic, cpu, memory, uptime, services}=current
  return {device:traffic.interface,rx:traffic.totalRx,tx:traffic.totalTx,cpu,memory,
    uptime:Math.round(uptime),allowRestart,
    services:Object.fromEntries(services.map(s=>[s.id,s.state])),
    links:nodes.map(n=>n.value)}
}

export async function queryPanel(row,action){
  const start=performance.now()
  const result=JSON.parse(await requestText(row.host+'/api/peer',row.secret,action))
  if(action){
    if(!result.accepted)throw Error('远端未接受任务')
    return
  }
  const {rx,tx,cpu,memory,uptime,device,services,links,allowRestart}=result
  if(![rx,tx,uptime,cpu,memory].every(n=>Number.isSafeInteger(n)&&n>=0) ||
    cpu>100 || memory>100 || typeof device!=='string' || !Array.isArray(links))throw Error('指标无效')
  const states={}
  for(const id of ['xray','hy2','cloudflare','subscription','mtproto']){
    states[id]=['running','stopped','missing','disabled'].includes(services?.[id])?services[id]:'unknown'
  }
  return {sample:{rx,tx,cpu,memory,uptime,device,services:states,allowRestart:allowRestart===true,
    latency:Math.round(performance.now()-start)},links:links.length?parseLinks(links.join('\n')):[]}
}

