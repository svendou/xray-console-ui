import { test } from 'node:test'
import assert from 'node:assert/strict'
import { panelUrl } from './panel-url.mjs'

test('panel link uses the public address and configured port', async () => {
  const env = { PANEL_HOST: '0.0.0.0' }
  const lookup = async () => '203.0.113.42'
  assert.equal(await panelUrl(env, lookup), 'http://203.0.113.42:40087')
  assert.equal(await panelUrl({ ...env, PANEL_PORT: '42300' }, lookup), 'http://203.0.113.42:42300')
  assert.equal(await panelUrl({ ...env, PANEL_ORIGIN: 'https://panel.example.com' }), 'https://panel.example.com')
  assert.equal(await panelUrl({ PANEL_HOST: '::1' }), 'http://[::1]:40087')
  assert.equal(await panelUrl(env, async () => { throw Error() }, { eth0: [{address:'10.0.0.2'}] }), 'http://10.0.0.2:40087')
})
