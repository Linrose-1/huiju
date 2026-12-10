import { fail } from '../common/errors.js'
import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import type { AdminTransaction } from '../admin/service.js'
import type { FlowDatabase } from '../database/service.js'
import { legalConsents, platformLegalReleases as releases, platformLegalState as state } from '../database/schema/platform.js'
import type { ConsentInput, LegalDraftInput, LegalDto, LegalPublishInput } from './dto.js'
import type { PageQuery } from '../flow/pagination.js'
import { normalizeLegalBody, presentLegalDocument } from './legal-rich-text.js'

export const LEGAL_VERSION = 'development-2026-10-04'
export const legalDocuments: LegalDto = {
  development: true,
  terms: { version: LEGAL_VERSION, title: '用户协议（开发占位）', body: '当前仅供开发验收，非正式用户协议。运营主体、联系方式及正式协议正文待补充和审核。正式上线前必须替换此占位内容。' },
  privacy: { version: LEGAL_VERSION, title: '隐私政策（开发占位）', body: '当前仅供开发验收，非正式隐私政策。运营主体、联系方式、个人信息处理说明及正式正文待补充和审核。正式上线前必须替换此占位内容。' },
}
type Reader = FlowDatabase['db'] | AdminTransaction
type Publisher = { id: string; displayName: string }
const main = eq(state.id, 'main')
const versionOf = (revision: number) => revision === 0 ? LEGAL_VERSION : `v${revision}`
const notReady = () => fail('LEGAL_NOT_PUBLISHED', '正式协议尚未发布，请稍后再试', 503)
const requireConsent = () => fail('LEGAL_CONSENT_REQUIRED', '请阅读并同意当前版本的用户协议和隐私政策', 403)
const changed = () => fail('LEGAL_VERSION_CONFLICT', '协议或草稿已更新，请重新读取后核对', 409)

async function readRevision(db: Reader, lock: boolean) {
  const query = db.select({ revision: state.revision }).from(state).where(main).limit(1)
  const [row] = lock ? await query.for('share') : await query
  if (!row || (row.revision === 0 && process.env.NODE_ENV === 'production')) return notReady()
  return row.revision
}
async function readDocuments(db: Reader, revision: number, lock = false) {
  if (!revision) return legalDocuments
  const query = db.select({ terms: releases.termsBody, privacy: releases.privacyBody }).from(releases)
    .where(eq(releases.revision, revision)).limit(1)
  const [row] = lock ? await query.for('share') : await query
  if (!row) return notReady()
  const version = versionOf(revision)
  return { development: false, terms: presentLegalDocument(version, '用户协议', row.terms), privacy: presentLegalDocument(version, '隐私政策', row.privacy) }
}
export async function publicLegal(db: Reader) {
  return readDocuments(db, await readRevision(db, false))
}
function presentDraft(draft: typeof state.$inferSelect['draft']) {
  if (!draft) return null
  const { draftVersion, termsBody, privacyBody, editorName, editedAt } = draft
  return { draftVersion, termsBody, privacyBody, editorName, editedAt }
}
async function adminState(tx: AdminTransaction, lock: boolean) {
  const query = tx.select().from(state).where(main).limit(1)
  const [row] = lock ? await query.for('update') : await query
  if (!row) return notReady()
  return row
}
export async function adminLegal(tx: AdminTransaction) {
  const row = await adminState(tx, false)
  return { ...await readDocuments(tx, row.revision), draft: presentDraft(row.draft) }
}
export async function saveLegalDraft(tx: AdminTransaction, input: LegalDraftInput, actor: Publisher) {
  const row = await adminState(tx, true)
  if (input.baseVersion !== versionOf(row.revision) || input.draftVersion !== (row.draft?.draftVersion ?? null)) return changed()
  const draft = { draftVersion: randomUUID(), termsBody: normalizeLegalBody(input.termsBody), privacyBody: normalizeLegalBody(input.privacyBody),
    editorId: actor.id, editorName: actor.displayName, editedAt: new Date().toISOString() }
  await tx.update(state).set({ draft }).where(main)
  return { ...await readDocuments(tx, row.revision, true), draft: presentDraft(draft) }
}
export async function publishLegal(tx: AdminTransaction, input: LegalPublishInput, actor: Publisher) {
  const row = await adminState(tx, true)
  const draft = row.draft
  if (input.baseVersion !== versionOf(row.revision) || !draft || input.draftVersion !== draft.draftVersion) return changed()
  const version = versionOf(row.revision)
  const terms = presentLegalDocument(version, '用户协议', draft.termsBody)
  const privacy = presentLegalDocument(version, '隐私政策', draft.privacyBody)
  if ([terms.body, privacy.body].some(body => body === legalDocuments.terms.body || body === legalDocuments.privacy.body)) {
    fail('LEGAL_PLACEHOLDER', '请将两份开发占位正文都替换为正式内容', 400)
  }
  const current = await readDocuments(tx, row.revision, true)
  if ((current.terms.richBody ?? current.terms.body) === draft.termsBody && (current.privacy.richBody ?? current.privacy.body) === draft.privacyBody) {
    fail('LEGAL_UNCHANGED', '正文与当前版本一致，无需发布', 400)
  }
  const revision = row.revision + 1
  await tx.insert(releases).values({ revision, termsBody: draft.termsBody, privacyBody: draft.privacyBody,
    editorId: draft.editorId, editorName: draft.editorName, publisherId: actor.id, publisherName: actor.displayName })
  await tx.update(state).set({ revision, draft: null }).where(main)
  return { ...await readDocuments(tx, revision, true), draft: null }
}
export async function legalHistory(tx: AdminTransaction, query: PageQuery) {
  const rows = await tx.select().from(releases).orderBy(desc(releases.revision)).offset(query.offset).limit(query.limit + 1)
  return { items: rows.slice(0, query.limit).map(row => ({ version: versionOf(row.revision), termsBody: row.termsBody,
    privacyBody: row.privacyBody, editorName: row.editorName, publisherName: row.publisherName, publishedAt: row.publishedAt.toISOString() })),
  hasMore: rows.length > query.limit }
}
export function checkConsentInput(consent?: ConsentInput): asserts consent is ConsentInput {
  if (!consent || !consent.termsVersion || consent.termsVersion !== consent.privacyVersion) requireConsent()
}
export async function requireLegalConsent(db: Reader, consent: ConsentInput, lock = false) {
  if (consent.termsVersion !== versionOf(await readRevision(db, lock)) || consent.privacyVersion !== consent.termsVersion) requireConsent()
}
export async function requireMemberConsent(db: Reader, memberId: string, lock: boolean) {
  const version = versionOf(await readRevision(db, lock))
  const [agreed] = await db.select({ id: legalConsents.id }).from(legalConsents)
    .where(and(eq(legalConsents.memberId, memberId), eq(legalConsents.termsVersion, version), eq(legalConsents.privacyVersion, version))).limit(1)
  if (!agreed) requireConsent()
}
export async function recordLegalConsent(tx: AdminTransaction, memberId: string, consent: ConsentInput) {
  await requireLegalConsent(tx, consent, true)
  await tx.insert(legalConsents).values({ id: randomUUID(), memberId, ...consent })
}
