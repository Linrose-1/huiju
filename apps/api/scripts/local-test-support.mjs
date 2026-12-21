import { URL } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// Imported only by the explicit local test runner, never by the production app.
export const localCode = 'huiju-local-test'
export const localAppId = 'huiju-local-test-v1'
export const localActors = [
  { key: 'owner', openId: 'local-member-1', phone: '19900000001', displayName: '林舟（测试）' },
  { key: 'planner', openId: 'local-member-2', phone: '19900000002', displayName: '许知夏（测试）' },
  { key: 'operator', openId: 'local-member-3', phone: '19900000003', displayName: '陈嘉木（测试）' },
  { key: 'provider', openId: 'local-member-4', phone: '19900000004', displayName: '苏雨禾（测试）' },
  { key: 'member', openId: 'local-member-5', phone: '19900000005', displayName: '周明远（测试）' },
  { key: 'peer', openId: 'local-member-6', phone: '19900000006', displayName: '叶青（测试）' },
  { key: 'visitor', openId: 'local-member-7', phone: '19900000007', displayName: '未完善资料（测试）' }
]

// Only registration suites opt into the disposable self-use server. Keep the normal local target unchanged.
export function registrationTestTarget(env,args) {
  if(!args.includes('--self-use-test')) return {databaseUrl:assertLocalTestTarget(env,args),databaseName:'huiju_isolated_test'}
  const target=new URL(env.TEST_DATABASE_URL || 'invalid:')
  if(env.NODE_ENV!=='development' || target.protocol!=='mysql:' || target.username!=='selftest' ||
    target.host!=='127.0.0.1:3328' || target.pathname!=='/yjd_self_11_test' || target.search || target.hash) {
    throw new Error('Registration suite requires a dedicated self-use test database')
  }
  return {databaseUrl:target.href,databaseName:'yjd_self_11_test'}
}

export function assertLocalTestTarget(env, args) {
  if (env.NODE_ENV !== 'development' || !args.includes('--local-test')) {
    throw new Error('Local test requires NODE_ENV=development and --local-test')
  }
  return isolatedTestDatabaseUrl(env)
}

export function isolatedTestDatabaseUrl(env) {
  const target = new URL(env.TEST_DATABASE_URL || 'invalid:')
  if (target.protocol !== 'mysql:' || target.hostname !== '127.0.0.1'
    || (target.port && target.port !== '3306') || target.pathname !== '/huiju_isolated_test' || target.search) {
    throw new Error('TEST_DATABASE_URL must point to 127.0.0.1:3306/huiju_isolated_test')
  }
  return target.href
}

export function useIsolatedTestMedia(env) {
  for (const purpose of ['ADVERTISING', 'AVATAR', 'CIRCLE', 'COMMUNITY_PAYMENT_QR', 'COVER', 'MEMBER_QR']) {
    env[`LOCAL_${purpose}_DIRECTORY`] = join(tmpdir(), 'huiju-isolated-test-media', purpose.toLowerCase())
  }
}

export function localWechat(fail) {
  function check(code) {
    const actor = localActors.find(actor => code === `${localCode}:${actor.key}`
      || (code === localCode && actor.key === 'owner'))
    if (!actor) fail('INVALID_INPUT', '请使用本地测试入口')
    return actor
  }
  return {
    async exchange(code) {
      const actor = check(code)
      return { appId: localAppId, openId: actor.openId, unionId: null }
    },
    async phone(code) {
      return check(code).phone
    }
  }
}

export function localIdentityClass(IdentityService, tokenHash) {
  return class LocalIdentityService extends IdentityService {
    // Tokens from this process cannot authenticate with the normal API, or vice versa.
    sessionHash(token) { return tokenHash(`${localAppId}:${token}`) }
  }
}
