import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import https from 'node:https'
import { createHttps, domainName } from './https-setup.mjs'

const host='127.0.0.1'
async function finish(service) {
  for(let n=0;n<100 && service.status().state==='issuing';n++)await delay(10)
  return service.status()
}
test('only domain names are accepted',()=>{
  assert.equal(domainName('https://Test.example.org/'),'test.example.org')
  for(const raw of ['127.0.0.1','localhost','a.example.com:123','example.org/path','*.example.org'])assert.throws(()=>domainName(raw))
})
test('HTTPS activation, port conflicts, restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'panelcert-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const ssl=process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl'
  const domain='panel.example.org'
  execFileSync(ssl,['req','-new','-x509','-newkey','rsa:2048','-nodes','-subj','/CN='+domain,'-addext','subjectAltName=DNS:'+domain,'-days','60','-keyout','key','-out','cert'],{cwd:dir,stdio:'pipe'})
  const cert=readFileSync(join(dir,'cert'),'utf8')
  const key=readFileSync(join(dir,'key'),'utf8')
  const holder=createServer().listen(0,host)
  await once(holder,'listening')
  const tlsPort=holder.address().port
  let origin
  const options={dir,host,tlsPort,webPort:0,issuer:async()=>({domain,cert,key}),activate:url=>{origin=url},handler:(_,r)=>r.end('ok')}
  let service=createHttps(options)
  t.after(()=>{service.close();holder.close()})
  service.start(domain)
  assert.match((await finish(service)).error,/占用/)
  holder.close()
  await once(holder,'close')
  service.start(domain)
  const ready=await finish(service)
  assert.equal(ready.state,'ready')
  const get=path=>new Promise((resolve,reject)=>{
    https.get({hostname:host,servername:domain,headers:{Host:domain},port:tlsPort,path,ca:cert,agent:false},res=>{
      res.resume()
      resolve(res.statusCode)
    }).on('error',reject)
  })
  assert.equal(await get('/'),404)
  assert.equal(origin,undefined)
  assert.equal(await get(new URL(ready.url).pathname),303)
  assert.equal(origin,'https://'+domain)
  service.close()
  service=createHttps(options)
  await service.restore()
  assert.equal(await get('/'),200)
})
