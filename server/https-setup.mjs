import http from 'node:http'
import https from 'node:https'
import { randomBytes, X509Certificate } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'

export function domainName(raw) {
  const name = String(raw || '').trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'')
  if (name.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name))
    throw Error('请输入完整域名，例如 panel.example.com')
  return name
}

async function issue(domain, accountKey, challenges) {
  const {default:acme} = await import('./acme.cjs')
  accountKey ||= (await acme.crypto.createPrivateEcdsaKey()).toString()
  const client = new acme.Client({directoryUrl:acme.directory.letsencrypt.production,accountKey})
  const [key,csr] = await acme.crypto.createCsr({commonName:domain})
  const cert = await client.auto({
    csr,termsOfServiceAgreed:true,challengePriority:['http-01'],skipChallengeVerification:true,
    challengeCreateFn:async (_,challenge,value)=>{
      if(challenge.type!=='http-01') throw Error('HTTP-01 required')
      challenges.set('/.well-known/acme-challenge/'+challenge.token,value)
    },
    challengeRemoveFn:async (_,challenge)=>{challenges.delete('/.well-known/acme-challenge/'+challenge.token)}
  })
  return {domain,key:key.toString(),cert,accountKey}
}

async function bind(server,port,host) {
  server.listen(port,host)
  await once(server,'listening')
}

export function createHttps({dir,handler,activate,issuer=issue,webPort=80,tlsPort=443,host}) {
  const file=join(dir,'panel-tls.json')
  let active, pending, tls, challengeServer, cleanup, busy=false, timer
  let status={state:'idle'}
  function save(record) {
    writeFileSync(file+'.tmp',JSON.stringify(record),{mode:0o600})
    renameSync(file+'.tmp',file)
  }
  function discard() {
    clearTimeout(cleanup)
    pending=undefined
    if(!active){tls?.close();tls?.closeAllConnections();tls=undefined;status={state:'idle'}}
  }
  function commit(record) {
    save(record)
    active=record
    clearTimeout(cleanup)
    pending=undefined
    status={state:'active',url:'https://'+record.domain}
    activate(status.url)
  }
  function serve(req,res) {
    if(active)return handler(req,res)
    if(!pending || req.method!=='GET' || req.url!==pending.path || req.headers.host!==pending.record.domain) {
      res.writeHead(404);res.end();return
    }
    try {
      commit(pending.record)
      res.writeHead(303,{Location:'/','Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
    }catch{res.writeHead(500)}
    res.end()
  }
  async function request(domain) {
    if(busy)throw Error('证书申请正在进行')
    busy=true
    const challenges=new Map()
    let port=tlsPort
    try {
      if(!active){
        discard()
        tls=https.createServer(serve)
        await bind(tls,tlsPort,host)
      }
      port=webPort
      challengeServer=http.createServer((req,res)=>{
        const answer=challenges.get(req.url)
        res.writeHead(answer?200:404,{'Content-Type':'text/plain'})
        res.end(answer||'')
      })
      await bind(challengeServer,webPort,host)
      status={state:'issuing',domain}
      const record=await issuer(domain,active?.accountKey,challenges)
      if(!new X509Certificate(record.cert).checkHost(domain))throw Error('domain mismatch')
      tls.setSecureContext(record)
      if(active){save(record);active=record;status={state:'active',url:'https://'+domain}}
      else {
        pending={record,path:'/activate/'+randomBytes(24).toString('hex')}
        status={state:'ready',url:'https://'+domain+pending.path}
        cleanup=setTimeout(discard,600000)
        cleanup.unref()
      }
    }catch(e){
      if(!active)discard()
      status={state:'failed',error:e.code==='EADDRINUSE' ? '端口 '+port+' 已被占用，请使用现有反向代理或释放端口。':'证书申请失败，请检查域名解析、80 端口和服务器外网连接。'}
      if(active)console.error('HTTPS 证书续期失败',e.code||e.name)
    }finally{
      challengeServer?.close()
      challengeServer?.closeAllConnections()
      busy=false
    }
  }
  function renew(){
    if(!busy && active && Date.parse(new X509Certificate(active.cert).validTo)-Date.now()<30*86400000)
      void request(active.domain)
  }
  async function restore(){
    if(existsSync(file)){
      const record=JSON.parse(readFileSync(file,'utf8'))
      tls=https.createServer(record,serve)
      await bind(tls,tlsPort,host)
      active=record
      status={state:'active',url:'https://'+record.domain}
      activate(status.url)
      renew()
    }
    timer=setInterval(renew,12*3600000)
    timer.unref()
  }
  return {
    restore,
    status:()=>busy?{state:'issuing'}:status,
    start(raw){
      if(active || busy)throw Error('HTTPS 已启用或正在申请')
      void request(domainName(raw))
    },
    close(){clearInterval(timer);clearTimeout(cleanup);challengeServer?.close();tls?.close();tls?.closeAllConnections()}
  }
}
