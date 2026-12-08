import { isolatedTestDatabaseUrl } from './local-test-support.mjs'
export function circleReviewOptions(env,args) {
  if(env.NODE_ENV !== 'development' || !args.includes('--circle-review')) throw new Error('Circle review requires explicit development --circle-review')
  const url=isolatedTestDatabaseUrl(env)
  const actor=args.find(x=>x.startsWith('--actor='))?.slice(8) || 'author'
  if(!['author','visitor'].includes(actor)) throw new Error('Review actor must be author or visitor')
  return {url,actor,port:actor==='author'?3016:3017}
}
