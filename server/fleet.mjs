import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { queryPanel, digest } from './remote.mjs'
import { combine, readSource, sourceUrl } from './subscriptions.mjs'

const key = () => randomBytes(32).toString('hex')
const gib = 1024 ** 3
function demoSample(row){
  const i=row.name.codePointAt(0)%5
  return {sample:{device:'eth0',rx:(row.sample?.rx||0)+1572011,tx:(row.sample?.tx||0)+981223,
    cpu:12+i*4,memory:39+i*5,uptime:(row.sample?.uptime||86400)+60,latency:42+i*23,
    allowRestart:true,services:{xray:'running',hy2:'running'}},
    links:['vless://00000000-0000-4000-8000-000000000001@'+row.id+'.example.org:443#REALITY']}
}

function period(now, day) {
  if (!day) return ''
  const month = now.getUTCMonth() - Number(now.getUTCDate() < day)
  return new Date(Date.UTC(now.getUTCFullYear(), month, day)).toISOString().slice(0,10)
}

export function updateCounters(row,sample,now=new Date()) {
  const prev = row.sample
  const same = prev?.device === sample.device
  const next = period(now,row.day)
  if (row.period !== next) row.used=0
  else if (same) row.used += Math.max(0,sample.rx-prev.rx)+Math.max(0,sample.tx-prev.tx)
  row.period = next
  row.sample=sample
  row.seen=now.toISOString()
}

function validate(data,old) {
  const raw=String(data.host||'').trim()
  const url=raw?sourceUrl(raw):null
  if(url && (url.pathname!=='/' || url.search))throw Error('请输入面板根地址')
  const host=url?.origin || ''
  const name=String(data.name||url?.hostname||'').trim()
  const changed = host!==old?.host
  const secret=host?String(data.secret||(!changed && old?.secret)||''):''
  if(host && !/^xc_[a-f0-9]{64}$/.test(secret))throw Error('请填写该用户面板生成的接入密钥')
  const expires = String(data.expires || '')
  const day = Number(data.day || 0)
  const quota = Number(data.quota || 0)
  const source=host?'':String(data.source||old?.source||'').trim()
  if(!name || name.length>48 || (!host&&!source))throw Error('请填写名称和地址')
  if (expires && (!/^\d{4}-\d\d-\d\d$/.test(expires) || !Number.isFinite(Date.parse(expires)) || new Date(expires).toISOString().slice(0,10)!==expires)) throw Error('到期日无效')
  if (!Number.isInteger(day) || day<0 || day>28 || !Number.isFinite(quota) || quota<0) throw Error('请检查重置日和流量额度')
  if (source) sourceUrl(source)
  const used = data.usedGiB == null ? (changed ? 0 : old.used) : Math.round(Number(data.usedGiB)*gib)
  if (!Number.isSafeInteger(used) || used<0) throw Error('已用量无效')
  const row = {...old,id:old?.id || randomUUID(),name,host,secret,expires,day,quota,source,used,
    period:old && day===old.day ? old.period : period(new Date(),day)}
  if (changed || data.usedGiB != null) {
    delete row.sample
    delete row.seen
    delete row.error
  }
  if (changed || secret!==old?.secret || source!==old?.source) {
    delete row.links
    delete row.synced
    delete row.sourceError
  }
  return row
}

export class Fleet {
  constructor(dir,{demo=false,probe=queryPanel,origin="",fetch=readSource}={}) {
    this.file=join(dir,'servers.json')
    this.demo=demo
    this.probe=demo?demoSample:probe
    this.origin=origin
    this.fetch=fetch
    this.running=new Map()
    this.data=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):{servers:[],token:key()}
    this.timer=setInterval(()=>this.refreshAll().catch(()=>console.error('服务器监控保存失败')),60000)
    this.timer.unref()
    if (this.data.servers.length) void this.refreshAll().catch(()=>console.error('服务器监控初始化失败'))
  }
  close(){ clearInterval(this.timer) }
  persist(){
    writeFileSync(this.file+'.tmp',JSON.stringify(this.data),{mode:0o600})
    renameSync(this.file+'.tmp',this.file)
  }
  list(){
    const servers=this.data.servers.map(({source,secret,links,...s})=>({...s,hasSource:Boolean(source || s.host),count:links?.length||0,busy:this.running.has(s.id)}))
    return {servers,origin:this.origin,issued:this.data.issued,allowRestart:this.data.allowRestart,count:combine(this.data.servers).length}
  }
  feed(path){
    if(path!=='/api/subscription/'+this.data.token) return null
    const links=combine(this.data.servers)
    return links.length?Buffer.from(links.join('\n')).toString('base64'):null
  }
  refreshAll(){
    return Promise.all(this.data.servers.map(row=>this.refresh(row,false)))
  }
  refresh(row,force=true){
    if(this.running.has(row.id))return this.running.get(row.id)
    const sample=async()=>{
      if(!row.host)return
      try{
        const {sample,links}=await this.probe(row)
        updateCounters(row,sample)
        row.links=links
        row.synced=row.seen
        row.error=''
      }catch(e){
        const denied=[401,403].includes(e.status)
        row.error=denied?'授权失效，请更新接入密钥':'同步失败，请检查面板地址与 HTTPS'
        if(denied || Date.now()-Date.parse(row.synced)>900000)delete row.links
      }
    }
    const sync=async()=>{
      if(!row.source || (!force && Date.now()-Date.parse(row.synced)<900000))return
      try{
        row.links=this.demo?['vless://00000000-0000-4000-8000-000000000001@'+row.id+'.example.org:443#REALITY']:await this.fetch(row.source)
        row.synced=new Date().toISOString()
        row.sourceError=''
      }catch{ row.sourceError=row.links?.length?'同步失败，沿用缓存':'订阅同步失败' }
    }
    const promise=Promise.all([sample(),sync()]).then(()=>this.persist()).finally(()=>this.running.delete(row.id))
    this.running.set(row.id,promise)
    return promise
  }
  async perform(input){
    const {op,id,service,action}=input
    const list=this.data.servers
    const old=list.find(s=>s.id===id)
    if(op==='issue'||op==='revoke'){
      const secret=op==='issue'?'xc_'+key():undefined
      const previous=this.data
      this.data={...previous,hash:secret?digest(secret):undefined,issued:secret?new Date().toISOString():undefined,allowRestart:Boolean(secret && input.allowRestart===true)}
      try{this.persist()}catch(e){this.data=previous;throw e}
      return {...this.list(),secret}
    }
    if(op==='rotate'||op==='link'){
      if(op==='rotate'){this.data.token=key();this.persist()}
      return {path:this.origin+'/api/subscription/'+this.data.token}
    }
    if(!old && (op!=='save'||id))throw Error('找不到服务器')
    if(old && this.running.has(id))throw Error('正在采集或执行任务，请稍后重试')
    if(op==='save'){
      if(!old && list.length>=32)throw Error('最多管理 32 台服务器')
      const row=validate(input,old)
      if(old)list[list.indexOf(old)]=row
      else list.push(row)
      this.persist()
      await this.refresh(row)
    }else if(op==='remove'){
      list.splice(list.indexOf(old),1)
      this.persist()
    }else if(op==='refresh'){
      await this.refresh(old)
    }else if(op==='control'){
      if(!old.host || !old.sample?.allowRestart || !['xray','hy2'].includes(service) || action!=='restart') throw Error('操作不可用')
      this.running.set(id,Promise.resolve())
      try{
        if(!this.demo)await this.probe(old,service+'-restart')
        old.lastAction={service,action,at:new Date().toISOString(),ok:true}
      }catch{
        old.lastAction={service,action,at:new Date().toISOString(),ok:false}
        throw Error('远程操作未确认成功，请刷新状态')
      }finally{ this.running.delete(id);this.persist() }
      await this.refresh(old,false)
    }else throw Error('操作无效')
    return this.list()
  }
}

