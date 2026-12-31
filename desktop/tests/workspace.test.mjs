import test from 'node:test'
import assert from 'node:assert/strict'
import { environment, parseCatalog, linkSpace, removeSpace, sessionKey, orderedSpaces } from '../src/qq/workspace-model.ts'

test('absolute Windows, WSL and reserved remote paths', () => {
  for (const path of ['D:\\Code\\文档', 'C:/']) assert.equal(environment(path), 'Windows')
  for (const path of ['\\\\wsl$\\Ubuntu\\home', '\\\\wsl.localhost\\Debian\\srv', '/home/me']) assert.equal(environment(path), 'WSL')
  for (const path of ['bare','C:relative','//share','ssh://other','']) assert.equal(environment(path), undefined)
})

test('association is external, scoped, and deletion preserves origin through reload', () => {
  const catalog = parseCatalog(null)
  for (const id of ['a','b']) catalog.spaces.push({ id, path: 'D:\\'+id, environment: 'Windows', name:id, used:1, pinned:id==='a' })
  const key = sessionKey('local','parent','thread')
  linkSpace(catalog,key,'a',true)
  linkSpace(catalog,key,'b')
  const loaded = parseCatalog(JSON.stringify(catalog))
  assert.equal(loaded.links[sessionKey('remote','parent','thread')],undefined)
  assert.deepEqual(loaded.links[key], {from:'a',current:'b'})
  assert.equal(orderedSpaces(loaded)[0].id,'a')
  removeSpace(loaded,'b')
  assert.deepEqual(loaded.links[key], {from:'a',current:null})
  assert.throws(()=>linkSpace(loaded,key,'b'))
  linkSpace(loaded,key,'a')
  linkSpace(loaded,key,null)
  removeSpace(loaded,'a')
  assert.deepEqual(parseCatalog(JSON.stringify(loaded)).links[key], {from:'a',current:null})
  assert.throws(()=>parseCatalog('{"version":2}'))
})
