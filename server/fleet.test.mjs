import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Fleet, updateCounters } from './fleet.mjs'
import { sourceUrl, parseLinks, combine } from './subscriptions.mjs'
import { createPanel } from './panel.mjs'

function directory(t){
  const dir=mkdtempSync(join(tmpdir(),'fleet-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('panel grants, revocation, subscription rotation and session separation',async t=>{
  const panel=createPanel({demo:true,dataDir:directory(t)})
  await panel.ready
  await new Promise(resolve=>panel.server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>panel.server.close(resolve)))
  const url='http://127.0.0.1:'+panel.server.address().port
  const headers={origin:'http://127.0.0.1:40087','Content-Type':'application/json'}
  const post=(path,input)=>fetch(url+'/api/'+path,{method:'POST',headers,body:JSON.stringify(input)})
  const run=async input=>{
    const res=await post('servers',input)
    assert.equal(res.status,200)
    return res.json()
  }
  assert.equal((await fetch(url+'/api/servers')).status,401)
  const login=await post('login',{username:'admin',password:'12345'})
  assert.equal((await login.json()).role,'user')
  headers.cookie=login.headers.get('set-cookie').split(';')[0]
  const peer=(key,action)=>fetch(url+'/api/peer',{method:action?'POST':'GET',headers:{
    Authorization:'Bearer '+key,'Content-Type':'application/json'},body:action?JSON.stringify({action}):undefined})
  const first=await run({op:'issue'})
  assert.equal((await peer(first.secret)).status,200)
  assert.equal((await peer(first.secret,'xray-restart')).status,403)
  const next=await run({op:'issue',allowRestart:true})
  assert.equal((await peer(first.secret)).status,401)
  assert.equal((await peer(next.secret,'reboot-server')).status,403)
  const userCookie=headers.cookie
  assert.equal((await post('servers',{op:'link'})).status,403)
  const admin=await post('login',{username:'admin',password:'12345.'})
  assert.equal((await admin.json()).role,'admin')
  assert.equal((await post('servers',{op:'revoke'})).status,401)
  headers.cookie=admin.headers.get('set-cookie').split(';')[0]
  assert.equal((await (await fetch(url+'/api/session',{headers})).json()).role,'admin')
  assert.equal((await post('servers',{op:'issue'})).status,403)
  for(const path of ['snapshot','events','nodes','logs','kernel-status']) {
    assert.equal((await fetch(url+'/api/'+path,{headers})).status,403)
  }
  assert.equal((await post('jobs',{action:'restart'})).status,403)
  assert.equal((await post('servers',{op:'control'})).status,403)
  const row=await run({op:'save',host:'http://b.example.org:40087',secret:next.secret})
  assert.equal(JSON.stringify(row).includes(next.secret),false)
  assert.equal(row.count,1)
  assert.equal(row.servers[0].sample,undefined)
  const link=await run({op:'link'})
  assert.equal((await fetch(url+link.path)).status,200)
  const rotated=await run({op:'rotate'})
  assert.equal((await fetch(url+link.path)).status,404)
  await run({op:'remove',id:row.servers[0].id})
  assert.equal((await fetch(url+rotated.path)).status,404)
  const local=await post('login',{username:'admin',password:'12345'})
  headers.cookie=local.headers.get('set-cookie').split(';')[0]
  assert.notEqual(headers.cookie,userCookie)
  await run({op:'revoke'})
  assert.equal((await peer(next.secret)).status,401)
})

test('local counters, monthly rollover and reset',()=>{
  const row={day:7,used:0}
  const add=(day,rx)=>updateCounters(row,{device:'eth0',rx,tx:rx},new Date('2026-12-0'+day+'T10:00Z'))
  add(5,10);add(6,15)
  assert.equal(row.used,10)
  add(7,20)
  assert.equal(row.used,0)
  add(8,1)
  assert.equal(row.used,0)
})

test('subscription formats, deduplication and address validation',()=>{
  const link='hy2://abc@a.example.org:443'
  const links=parseLinks(Buffer.from(link+'#a\n'+link+'#b').toString('base64'))
  assert.deepEqual(combine([{name:'B',links}]),[link+'#B%20%C2%B7%20a'])
  assert.equal(sourceUrl('http://203.0.113.10:40087').protocol,'http:')
  for(const url of ['ftp://a.example.org','http://127.0.0.1','https://127.0.0.1','https://10.0.0.1'])assert.throws(()=>sourceUrl(url))
})

test('failed authorization clears cached nodes and changing host requires new key',async t=>{
  let denied=false
  const fleet=new Fleet(directory(t),{probe:async()=>{
    if(denied)throw Object.assign(Error(),{status:401})
    return {sample:{device:'eth0',rx:0,tx:0},links:['hy2://abc@a.example.org:443']}
  }})
  t.after(()=>fleet.close())
  const saved=await fleet.perform({op:'save',host:'https://a.example.org',secret:'xc_'+'1'.repeat(64)})
  const id=saved.servers[0].id
  await assert.rejects(fleet.perform({op:'save',id,host:'https://b.example.org'}))
  denied=true
  assert.equal((await fleet.perform({op:'refresh',id})).count,0)
})
