import assert from 'node:assert/strict'
import console from 'node:console'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import process from 'node:process'
import { URL } from 'node:url'
import { createConnection } from 'mysql2/promise'

const dir = new URL('../drizzle/', import.meta.url)
const { entries } = JSON.parse(await readFile(new URL('meta/_journal.json', dir), 'utf8'))
const files = new Set((await readdir(dir)).filter(name => name.endsWith('.sql')))
const ledger = []
for (const entry of entries) {
  assert.equal(entry.idx, ledger.length)
  assert.ok(!ledger.length || entry.when > ledger.at(-1).when, '迁移时间未递增')
  const file = entry.tag + '.sql'
  assert.ok(files.delete(file), '缺少迁移文件或重复登记 ' + file)
  const source = await readFile(new URL(file, dir), 'utf8')
  const lf = source.replaceAll('\r\n', '\n')
  const hashes = [source, lf, lf.replaceAll('\n', '\r\n')].map(s => createHash('sha256').update(s).digest('hex'))
  ledger.push({ ...entry, hashes })
}
console.log({ migrations: ledger.length, outsideJournal: [...files] })
if (process.argv[2] === '--target') {
  let target
  try { target = new URL(process.env.COMMUNITY_AUDIT_URL) } catch { throw new Error('需要显式配置核对库') }
  if (target.protocol !== 'mysql:' || target.host + target.pathname !== process.argv[3] ||
      !target.port || !/^\/[a-zA-Z0-9_]+$/.test(target.pathname) || target.search || target.hash) {
    throw new Error('连接目标与核对参数不一致')
  }
  const db = await createConnection(target.href)
  try {
    await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY')
    const read = async sql => (await db.query(sql))[0]
    const [info] = await read('SELECT DATABASE() db, VERSION() version')
    assert.equal(info.db, target.pathname.slice(1))
    const applied = await read('SELECT created_at, hash FROM __drizzle_migrations ORDER BY id')
    const step = ledger.find(e => e.tag === '0043_community_ownership').idx
    assert.ok(applied.length >= step && applied.length <= ledger.length, '迁移数量异常，先核对版本')
    applied.forEach((row, i) => {
      const expected = ledger[i]
      assert.ok(Number(row.created_at) === expected.when && expected.hashes.includes(row.hash),
        '迁移时间或内容不符，停止核查 ' + expected.tag)
    })
    const upgraded = applied.length > step
    const columns = await read("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND ((table_name='circle_posts' AND column_name IN ('community_id','visibility')) OR (table_name='communities' AND column_name='operating_mode') OR (table_name='activities' AND column_name='visibility') OR (table_name='community_members' AND column_name='join_confirmed_at'))")
    assert.equal(columns.length, upgraded ? 5 : 0, '结构与迁移记录不符，检查是否部分执行')
    console.log({ ...info, checked: applied.length, next: ledger[applied.length]?.tag })
    const pending = upgraded ? 'community_id IS NULL AND visibility IS NULL' : 'TRUE'
    const confirmed = upgraded ? 'm.join_confirmed_at IS NOT NULL' : 'FALSE'
    console.table(await read(`SELECT c.id, COUNT(m.member_id) numbered,
      COUNT(IF(m.is_registered=1,1,NULL)) registered,
      COUNT(IF(m.is_registered=0 AND ${confirmed},1,NULL)) ordinary,
      COUNT(IF(m.is_registered=0 AND NOT (${confirmed}),1,NULL)) unconfirmed,
      (SELECT COUNT(*) FROM activities a WHERE a.community_id=c.id) activities,
      (SELECT COUNT(*) FROM registrations r JOIN activities a ON a.id=r.activity_id WHERE a.community_id=c.id) registrations,
      (SELECT COUNT(*) FROM community_membership_applications f WHERE f.community_id=c.id AND f.is_current=1) current_applications
      ${upgraded ? ',(SELECT COUNT(*) FROM circle_posts p WHERE p.community_id=c.id) posts' : ''}
      FROM communities c LEFT JOIN community_members m ON m.community_id=c.id GROUP BY c.id ORDER BY c.id`))
    const [issues] = await read(`SELECT
      (SELECT COUNT(*) FROM circle_posts WHERE ${pending}) unassigned_posts,
      (SELECT COUNT(*) FROM activities a LEFT JOIN community_members m ON m.community_id=a.community_id AND m.member_id=a.organizer_member_id WHERE m.member_id IS NULL) organizer_without_relation,
      (SELECT COUNT(*) FROM community_membership_applications f LEFT JOIN community_members m ON m.community_id=f.community_id AND m.member_id=f.member_id WHERE f.is_current=1 AND (m.member_id IS NULL OR (f.status='approved' AND m.is_registered=0))) inconsistent_applications`)
    console.log(issues)
    if (issues.unassigned_posts) console.log('待核帖子编号示例', await read('SELECT id FROM circle_posts WHERE ' + pending + ' ORDER BY id LIMIT 20'))
  } finally {
    await db.rollback()
    await db.end()
  }
} else if (process.argv[2]) throw new Error('只支持 --target 主机:端口/库名')
