import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { test } from 'node:test'
import { circleReviewOptions } from '../apps/api/scripts/circle-review-support.mjs'
const env={NODE_ENV:'development',TEST_DATABASE_URL:'mysql://test:fake@127.0.0.1:3306/huiju_isolated_test'}
test('circle review explicitly selects only the retained isolated database and two review ports',()=>{
  assert.equal(new URL(circleReviewOptions(env,['--circle-review']).url).pathname,'/huiju_isolated_test')
  assert.equal(circleReviewOptions(env,['--circle-review','--actor=visitor']).port,3017)
  assert.equal(circleReviewOptions(env,['--circle-review','--actor=author']).port,3016)
})
test('circle review refuses production, implicit use, remote targets and arbitrary actors',()=>{
  for(const [config,args] of [[{...env,NODE_ENV:'production'},['--circle-review']],[env,[]],[{...env,TEST_DATABASE_URL:'mysql://test:fake@192.0.2.1:3306/huiju_isolated_test'},['--circle-review']],[{...env,TEST_DATABASE_URL:'mysql://test:fake@127.0.0.1:3306/production'},['--circle-review']],[env,['--circle-review','--actor=other']]]) assert.throws(()=>circleReviewOptions(config,args))
})
