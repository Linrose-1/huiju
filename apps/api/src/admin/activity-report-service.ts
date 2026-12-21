import { effectiveAttendance,hasAttendance } from '../flow/attendance.js'
import { Injectable } from '@nestjs/common'
import ExcelJS from 'exceljs'
import { and, avg, count, countDistinct, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { activities, activityOperations, registrationQuestions } from '../database/schema/activities.js'
import { readingEvents, readingVisitors } from '../database/schema/interactions.js'
import { activityReviews } from '../database/schema/feedback.js'
import { adminAccounts, members } from '../database/schema/members.js'
import { registrationAnswers, registrations } from '../database/schema/registrations.js'
import { fail } from '../flow/common.js'
import type { AdminTransaction } from './service.js'
import type { ActivityRegistrationExportImageDataDto, ActivityRegistrationExportInput, ActivityRegistrationExportOptionsDto, ActivityRegistrationListDto, ActivityRegistrationQuery, ActivityReportDto, BasicActivitySummaryListDto } from './activity-report-dto.js'
import type { PageQuery } from '../flow/pagination.js'

const fixedExportColumns = [
  { key: 'displayName', label: '用户名称' },
  { key: 'memberNumber', label: '会员编号' },
  { key: 'contactPhone', label: '本次联系手机号' },
  { key: 'status', label: '报名状态' },
  { key: 'attended', label: '到场状态' },
  { key: 'registeredAt', label: '报名时间' },
  { key: 'cancelledAt', label: '取消时间' },
  { key: 'attendedAt', label: '到场时间' },
]
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' })

function registrationScope(id: string, status: ActivityRegistrationQuery['status']) {
  return and(eq(registrations.activityId, id), status === 'all' ? undefined : eq(registrations.status, status))
}

@Injectable()
export class ActivityReportService {
  async summary(tx: AdminTransaction, page: PageQuery): Promise<BasicActivitySummaryListDto> {
    const rows = await tx.select({
      id: activities.id, title: activities.title, startsAt: activities.startsAt, endsAt: activities.endsAt,
      lifecycle: activities.lifecycle, moderation: activities.moderation, registrationCount: activities.activeRegistrationCount,
    }).from(activities).where(ne(activities.lifecycle, 'draft'))
      .orderBy(desc(activities.createdAt), desc(activities.id)).limit(page.limit + 1).offset(page.offset)
    const pageRows = rows.slice(0, page.limit)
    const activeIds = pageRows.filter(row => row.lifecycle !== 'cancelled').map(row => row.id)
    const attendance = activeIds.length ? await tx.select({ activityId: registrations.activityId, total: count() })
      .from(registrations)
      .where(and(inArray(registrations.activityId, activeIds), effectiveAttendance))
      .groupBy(registrations.activityId) : []
    const countsByActivity = new Map(attendance.map(row => [row.activityId, row.total]))
    const items = pageRows.map(row => ({
      id: row.id, title: row.title, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(),
      status: row.lifecycle === 'cancelled' ? 'cancelled' as const : row.moderation === 'removed' ? 'removed' as const : 'published' as const,
      registrationCount: row.registrationCount,
      attendanceCount: countsByActivity.get(row.id) ?? 0,
    }))
    return { items, hasMore: rows.length > page.limit }
  }
  async history(tx: AdminTransaction, id: string, offset: number) {
    await this.activity(tx,id)
    const rows = await tx.select({ operation: activityOperations, actorName: sql<string | null>`coalesce(${adminAccounts.displayName},${members.displayName})` })
      .from(activityOperations).leftJoin(adminAccounts,eq(adminAccounts.id,activityOperations.actorAdminAccountId))
      .leftJoin(members,eq(members.id,activityOperations.actorMemberId)).where(eq(activityOperations.activityId,id))
      .orderBy(desc(activityOperations.createdAt),desc(activityOperations.id)).limit(21).offset(offset)
    return { hasMore: rows.length>20,items:rows.slice(0,20).map(({ operation:r,actorName })=>({ id:r.id,action:r.action,actorName,reason:r.reason,createdAt:r.createdAt.toISOString() })) }
  }
  private async activity(tx: AdminTransaction, id: string) {
    const [activity] = await tx.select().from(activities).where(eq(activities.id,id)).limit(1)
    if (!activity) fail('NOT_FOUND','活动不存在',404)
    return activity
  }
  async report(tx: AdminTransaction, id: string): Promise<ActivityReportDto> {
    const activity = await this.activity(tx,id)
    const [reading] = await tx.select({ views: count(), visitors: countDistinct(sql`coalesce(concat('member:',${readingVisitors.memberId}),concat('visitor:',${readingVisitors.visitorHash}))`) })
      .from(readingEvents).innerJoin(readingVisitors,eq(readingVisitors.visitorHash,readingEvents.visitorHash)).where(eq(readingEvents.activityId,id))
    const [attendance] = await tx.select({ total: count() }).from(registrations).where(and(eq(registrations.activityId,id),effectiveAttendance))
    const [reviews] = await tx.select({ total: count(), average: avg(activityReviews.score) }).from(activityReviews)
      .where(and(eq(activityReviews.activityId,id),isNull(activityReviews.deletedAt),isNull(activityReviews.hiddenAt)))
    return { id,title: activity.title,consultationContact: activity.consultationContact,views: reading!.views,visitors: reading!.visitors,
      activeRegistrations: activity.activeRegistrationCount, attendedMembers: activity.lifecycle==='cancelled' ? 0 : attendance!.total,
      conversionRate: reading!.visitors ? Math.round(activity.activeRegistrationCount/reading!.visitors*10000)/100 : null,
      reviewCount: reviews!.total, averageScore: reviews!.average===null ? null : Math.round(Number(reviews!.average)*100)/100 }
  }
  async registrations(tx: AdminTransaction,id: string,query: ActivityRegistrationQuery): Promise<ActivityRegistrationListDto> {
    const activity=await this.activity(tx,id)
    const where = registrationScope(id, query.status)
    const [total] = await tx.select({ value: count() }).from(registrations).where(where)
    const rows = await tx.select({ registration: registrations, memberNumber: members.memberNumber,displayName: members.displayName })
      .from(registrations).innerJoin(members,eq(members.id,registrations.memberId)).where(where)
      .orderBy(desc(registrations.currentRegisteredAt),desc(registrations.id)).limit(40).offset(query.offset)
    const answers = rows.length ? await tx.select({ registrationId: registrationAnswers.registrationId, questionId: registrationQuestions.id,
      prompt: registrationQuestions.prompt,type: registrationQuestions.type,answer: registrationAnswers.answer })
      .from(registrationAnswers).innerJoin(registrationQuestions,eq(registrationQuestions.id,registrationAnswers.questionId))
      .where(inArray(registrationAnswers.registrationId,rows.map(row=>row.registration.id))).orderBy(registrationQuestions.sortOrder) : []
    return { items: rows.map(({ registration: r,...member })=>({ id:r.id,memberId:r.memberId,...member,status:r.status,contactPhone:r.contactPhone,
      registeredAt:r.currentRegisteredAt.toISOString(),cancelledAt:r.cancelledAt?.toISOString()??null,attended:activity.lifecycle!=='cancelled' && hasAttendance(r),attendedAt:activity.lifecycle!=='cancelled' && hasAttendance(r)?r.attendedAt?.toISOString()??null:null,
      answers:answers.filter(answer=>answer.registrationId===r.id).map(answer=>({ questionId:answer.questionId,prompt:answer.prompt,type:answer.type,answer:answer.answer })) })),total:total!.value,hasMore:query.offset+rows.length<total!.value }
  }

  private async registrationExportContext(tx: AdminTransaction, id: string) {
    const [activity] = await tx.select({ title: activities.title }).from(activities)
      .where(and(eq(activities.id, id), ne(activities.lifecycle, 'draft'))).limit(1)
    if (!activity) fail('NOT_FOUND', '活动不存在', 404)
    const questions = await tx.select({ id: registrationQuestions.id, prompt: registrationQuestions.prompt })
      .from(registrationQuestions).where(eq(registrationQuestions.activityId, id))
      .orderBy(registrationQuestions.sortOrder, registrationQuestions.id)
    const columns = [...fixedExportColumns, ...questions.map(question => ({ key: `question:${question.id}`, label: question.prompt }))]
    return { title: activity.title, columns }
  }

  async registrationExportOptions(tx: AdminTransaction, id: string): Promise<ActivityRegistrationExportOptionsDto> {
    const { columns } = await this.registrationExportContext(tx, id)
    return { columns, imageAvailable: true }
  }

  private async prepareRegistrationExport(tx: AdminTransaction, id: string, input: ActivityRegistrationExportInput) {
    const { title: activityTitle, columns: options } = await this.registrationExportContext(tx, id)
    const labels = new Map(options.map(({ key, label }) => [key, label]))
    const headers = input.columns.map(key => {
      const label = labels.get(key)
      if (label === undefined) fail('INVALID_REGISTRATION_EXPORT_COLUMN', '所选字段不属于本场活动，请重新选择')
      return label
    })

    const title = Array.from(activityTitle.replaceAll(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim()).slice(0, 70).join('')
    return { headers, filenameStem: `${title || '活动'}-报名名单` }
  }

  private async *registrationExportRows(tx: AdminTransaction, id: string, input: ActivityRegistrationExportInput) {
    const cancelled=(await this.activity(tx,id)).lifecycle==='cancelled'
    const selected = new Set(input.columns)
    const questionIds = input.columns.filter(key => key.startsWith('question:')).map(key => key.slice('question:'.length))
    const batchSize = 200
    for (let offset = 0; ; offset += batchSize) {
      const rows = await tx.select({
        id: registrations.id,
        displayName: selected.has('displayName') ? members.displayName : sql<null>`null`,
        memberNumber: selected.has('memberNumber') ? members.memberNumber : sql<null>`null`,
        contactPhone: selected.has('contactPhone') ? registrations.contactPhone : sql<null>`null`,
        status: registrations.status, attended: registrations.attended, registeredAt: registrations.currentRegisteredAt,
        cancelledAt: registrations.cancelledAt, attendedAt: registrations.attendedAt,
      }).from(registrations).innerJoin(members, eq(members.id, registrations.memberId))
        .where(registrationScope(id, input.status))
        .orderBy(desc(registrations.currentRegisteredAt), desc(registrations.id)).limit(batchSize).offset(offset)
      const answers = rows.length && questionIds.length ? await tx.select({
        registrationId: registrationAnswers.registrationId, questionId: registrationAnswers.questionId, answer: registrationAnswers.answer,
      }).from(registrationAnswers).where(and(inArray(registrationAnswers.registrationId, rows.map(row => row.id)),
        inArray(registrationAnswers.questionId, questionIds))) : []
      const answerValues = new Map(answers.map(({ registrationId, questionId, answer }) =>
        [`${registrationId}:${questionId}`, (Array.isArray(answer) ? answer.join('、') : answer) || null]))
      for (const row of rows) {
        const fixed: Record<string, string | null> = {
          displayName: row.displayName || null, memberNumber: row.memberNumber, contactPhone: row.contactPhone,
          status: row.status === 'active' ? '有效报名' : '已取消', attended: !cancelled && hasAttendance({...row,currentRegisteredAt:row.registeredAt}) ? '已到场' : '未到场',
          registeredAt: dateFormat.format(row.registeredAt), cancelledAt: row.cancelledAt && dateFormat.format(row.cancelledAt),
          attendedAt: !cancelled && hasAttendance({...row,currentRegisteredAt:row.registeredAt}) && row.attendedAt ? dateFormat.format(row.attendedAt) : null,
        }
        yield input.columns.map(key => key.startsWith('question:')
          ? answerValues.get(`${row.id}:${key.slice('question:'.length)}`) ?? null : fixed[key] ?? null)
      }
      if (rows.length < batchSize) break
    }
  }

  async registrationExport(tx: AdminTransaction, id: string, input: ActivityRegistrationExportInput) {
    const { headers, filenameStem } = await this.prepareRegistrationExport(tx, id, input)
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('报名名单')
    sheet.addRow(headers)
    for await (const cells of this.registrationExportRows(tx, id, input)) {
      const row = sheet.addRow(cells)
      if (cells.every(value => value === null)) row.height = sheet.properties.defaultRowHeight
    }
    return { filename: `${filenameStem}.xlsx`, workbook }
  }

  async registrationExportImageData(tx: AdminTransaction, id: string, input: ActivityRegistrationExportInput): Promise<ActivityRegistrationExportImageDataDto> {
    const file = await this.prepareRegistrationExport(tx, id, input)
    const rows: ActivityRegistrationExportImageDataDto['rows'] = []
    for await (const cells of this.registrationExportRows(tx, id, input)) rows.push(cells)
    return { ...file, rows }
  }
}
