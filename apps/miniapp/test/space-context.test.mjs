import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { spaceDependency } from './space-fixture.mjs'

test('community navigation is scoped to one personal session', () => {
  const user = reactive({ member:{id:'one'}, token:'session', epoch:1 })
  const {activeSpace,selectSpace} = spaceDependency('./space-context',user)
  selectSpace({id:'a'})
  assert.equal(activeSpace.value.id,'a')
  user.epoch++
  assert.equal(activeSpace.value,undefined)
  selectSpace({id:'b'})
  user.member.id = 'two'
  assert.equal(activeSpace.value,undefined)
})
test('publication scope resets after closing a community or losing registered status', () => {
  const { choices, setGroup, choose, publication } = spaceDependency('./space-context').usePublication()
  assert.deepEqual(publication(),{})
  setGroup({id:'a', mode:'open', version:3,registered:true})
  choose({detail:{value:2}})
  assert.deepEqual(publication(),{communityId:'a',policyVersion:3,visibility:'platform'})
  setGroup({id:'a',mode:'private',version:4,registered:true})
  assert.equal(publication().visibility,'members')
  choose({detail:{value:1}})
  assert.equal(publication().visibility,'registered')
  setGroup({id:'a',mode:'private',version:4,registered:false})
  assert.equal(choices.value.length,1)
  assert.equal(publication().visibility,'members')
})
