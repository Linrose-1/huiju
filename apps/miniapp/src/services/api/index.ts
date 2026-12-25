import { useSessionStore } from '@/stores/session'
import { API_BASE_URL, NETWORK_DEBUG } from './environment'
import type { SpecialInviteCode, SpecialInviteList, SpecialInviteVerified } from './types'
import type { FellowList, ConnectionPath } from './types'
import type { MemberSocial, FriendRequest, CircleInbox, CircleComment } from './types'
import type { CommunityAccess, CommunityRoster, CommunityRosterMember, ApplicationOrganizationList, ApplicationOrganizationDetail, MembershipApplicationState, MembershipApplicationSubmitInput, MembershipApplicationSubmitResult } from './types'
import type { Leaderboard, LeaderboardPeriod, LeaderboardKind } from './types'
import type { AdvertisingPublicAdList, AdvertisingIntroduction, AdvertisingBackground } from './types'
import type { ActivityCreateInput, ActivityList, ActivitySearchResult, ActivityQuestionHistory, WechatQr } from './types'
import type { CirclePost, CircleList, CircleWriteInput, CircleIntentList, CircleImage, Attendance, CommentList, ReviewList, FeedbackContext, ReviewStats, AiActivityDraftResult, DraftConversation, DraftReplyContext } from './types'
import type { PublicationReview, PublicationReviewList } from './types'
import type { Member, Activity, Session, Registration, RegistrationInput, RegistrationPrefill, ActivityWriteInput, ManagedActivity, ReadingList, ReadingStats, ProfileDetails, ProfileDetailsInput, CardSettings, MemberCard, ManagedActivityList, RegistrationList, PublicRoster, OrganizerRoster, NotificationList } from './types'
export class ApiError extends Error {
  constructor(public code: string, message: string, public status = 0) { super(message) }
}
export function errorMessage(error: unknown): string { return error instanceof Error ? error.message : '暂时无法完成，请稍后重试' }
async function optionalReviewRoute<T>(task: Promise<T>): Promise<T | null> {
  try { return await task }
  catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'SERVICE_UNAVAILABLE') return null
    throw error
  }
}
const safeMessages: Record<string, string> = {
  AI_GENERATION_IN_PROGRESS: '正在生成草稿，请等待本次生成完成',
  AI_GENERATION_EXPIRED: '本次生成已超时，请手动重试',
  AI_BUSY: '生成请求较多，请稍后手动重试',
  CONTENT_REJECTED: '内容未通过安全检测，请修改后重试',
  CONTENT_REVIEW_PENDING: '图片正在进行安全检测，请稍后重试',
  CONTENT_CHECK_UNAVAILABLE: '内容安全检测暂不可用，请稍后重试'
}
export type { ActivityCounts } from './types'
export type ListQuery = { offset?: number; limit?: number; status?: string }
function listQuery(query: ListQuery = {}) {
  return `offset=${query.offset ?? 0}&limit=${query.limit ?? 20}${query.status ? `&status=${encodeURIComponent(query.status)}` : ''}`
}
async function request<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', data?: object, auth: boolean | 'none' = false, timeout = 15000): Promise<T> {
  const session = useSessionStore()
  if (session.token && Date.parse(session.expiresAt) <= Date.now()) session.clear()
  if (auth === true && !session.token) throw new ApiError('SESSION_REQUIRED', '登录已失效，请重新登录', 401)
  const epoch = session.epoch
  const token = session.token
  return new Promise((resolve, reject) => {
    uni.request({ url: API_BASE_URL + path, method, data, timeout,
      header: { 'Content-Type': 'application/json', ...(token && auth !== 'none' ? { Authorization: `Bearer ${token}` } : {}) },
      success(response) {
        if ((epoch !== session.epoch || token !== session.token) && (auth === true || method !== 'GET' || (auth === false && !!token))) {
          if (auth === false && method === 'GET') { request<T>(path, method, data, 'none').then(resolve, reject); return }
          reject(new ApiError('STALE_REQUEST', '身份已变更，请重新操作')); return
        }
        const body = response.data as { code?: string; message?: string }
        if (response.statusCode === 401) {
          session.clear()
          if (auth === false && token) { request<T>(path, method, data, false).then(resolve, reject); return }
        }
        if (response.statusCode >= 200 && response.statusCode < 300) resolve((response.statusCode === 204 ? null : response.data) as T)
        else reject(new ApiError(body.code || 'REQUEST_FAILED', safeMessages[body.code || ''] || (typeof body.message === 'string' ? body.message : '请求未能完成，请稍后重试'), response.statusCode))
      }, fail(error) {
        if (NETWORK_DEBUG) console.warn('[API_NETWORK_FAILURE]', {
          apiBase: API_BASE_URL,
          method,
          message: (error.errMsg || 'request:fail').replace(/https?:\/\/\S+/g, '[URL]').slice(0, 240),
        })
        reject(new ApiError('NETWORK_ERROR', '网络连接失败，请检查网络后重试'))
      }
    })
  })
}
let refreshing: { token: string; epoch: number; promise: Promise<Member | null> } | null = null
export function refreshMember(): Promise<Member | null> {
  const session = useSessionStore()
  if (!session.token) return Promise.resolve(null)
  if (refreshing?.token === session.token && refreshing.epoch === session.epoch) return refreshing.promise
  const token = session.token
  const epoch = session.epoch
  const promise = request<Member>('/auth/session', 'GET', undefined, true).then(member => {
    if (token !== session.token || epoch !== session.epoch) throw new ApiError('STALE_REQUEST', '身份已变更，请重新操作')
    session.member = member
    return member
  }).finally(() => { if (refreshing?.promise === promise) refreshing = null })
  refreshing = { token, epoch, promise }
  return promise
}
async function memberMutation(path: string, method: 'POST', body: object) {
  const member = await request<Member>(path, method, body, true)
  useSessionStore().member = member
  return member
}
export const api = {
  chairs: (id: string, offset: number) => request<{ items: import('./types').Chair[]; hasMore: boolean }>('/office/communities/' + id + '/chairs?offset=' + offset, 'GET', undefined, true),
  changeChair: (id: string, body: import('./types').ChairInput) => request('/office/communities/' + id + '/chairs','POST',body,true),
  handovers: (offset: number) => request<{ items: import('./types').Handover[]; hasMore: boolean }>('/office/handovers?offset=' + offset,'GET',undefined,true),
  replyHandover: (id: string, body: import('./types').HandoverReply) => request('/office/communities/' + id + '/handovers','POST',body,true),
  discover: (q: string, offset = 0, limit = 20) => request<import('./types').Discovery>('/admissions/discover?offset='+offset+'&limit='+limit+'&q='+encodeURIComponent(q),'GET',undefined,'none'),
  myRequests: (offset = 0, limit = 20) => request<import('./types').MyRequests>('/admissions/mine?offset='+offset+'&limit='+limit,'GET',undefined,true),
  previewJoin: (key: string) => request<import('./types').Admission>('/admissions/preview/'+encodeURIComponent(key),'GET',undefined,true),
  confirmJoin: (key: string, version: number) => request<import('./types').Admission>('/admissions/confirm/'+encodeURIComponent(key),'POST',{version,confirmed:true},true),
  inviteGroup: (id: string, qr = false) => request<import('./types').Invitation>('/admissions/'+id+(qr?'/code':'/invite'),'POST',{},true),
  leaveGroup: (id: string, version: number) => request('/admissions/'+id+'/leave','POST',{version,confirmed:true},true),
  joinQueue: (id: string, offset: number, target?: string) => request<import('./types').JoinQueue>('/admissions/'+encodeURIComponent(id)+'/queue?offset='+offset+(target?'&target='+encodeURIComponent(target):''),'GET',undefined,true),
  decideJoin: (group: string, id: string, approve: boolean) => request('/admissions/'+group+'/queue','POST',{id,approve},true),
  spaces: (offset = 0, keyword = '', limit = 20) => request<import('./types').OfficeTypes['SpaceListDto']>(
    '/office/spaces?offset='+offset+'&limit='+limit+(keyword.trim() ? '&q='+encodeURIComponent(keyword.trim()) : ''),'GET',undefined,true),
  space: (id: string) => request<import('./types').Space>('/office/spaces/'+encodeURIComponent(id),'GET',undefined,true),
  spaceRoster: (id: string, offset = 0) => request<import('./types').SpaceRoster>('/office/spaces/'+encodeURIComponent(id)+'/roster?offset='+offset,'GET',undefined,true),
  policy: (id: string) => request<import('./types').Policy>('/office/communities/'+id+'/policy','GET',undefined,true),
  savePolicy: (id: string, input: import('./types').Policy) => request<import('./types').Policy>('/office/communities/'+id+'/policy','POST',{...input,confirmed:true},true),
  officeAccess: (id:string) => request<import('./types').OfficeTypes['OfficeRightsDto']>('/office/communities/'+encodeURIComponent(id)+'/access' ,'GET',undefined,true),
  candidate: (id:string,number:string) => request<import('./types').OfficeTypes['DelegateDto']>('/office/communities/'+encodeURIComponent(id)+'/candidate?number='+encodeURIComponent(number) ,'GET',undefined,true),
  delegateCandidates: (id:string,search:string,offset=0) => request<import('./types').OfficeTypes['DelegateCandidatesPage']>(
    '/office/communities/'+encodeURIComponent(id)+'/candidates?limit=20&offset='+offset+(search?'&search='+encodeURIComponent(search):''),'GET',undefined,true),
  delegates: (id:string,offset:number) => request<import('./types').OfficeTypes['DelegatePage']>('/office/communities/'+encodeURIComponent(id)+'/delegates?offset='+encodeURIComponent(offset) ,'GET',undefined,true),
  grantHistory: (id:string,offset:number) => request<import('./types').OfficeTypes['GrantHistory']>('/office/communities/'+encodeURIComponent(id)+'/history?offset='+encodeURIComponent(offset) ,'GET',undefined,true),
  changeDelegate: (id:string,body:import('./types').OfficeTypes['DelegateChange']) => request<import('./types').OfficeTypes['OkDto']>('/office/communities/'+encodeURIComponent(id)+'/delegates' ,'POST',body,true),
  subscription: (id:string,body:import('./types').OfficeTypes['PlanRequest']) => request<import('./types').OfficeTypes['Subscription']>('/office/communities/'+encodeURIComponent(id)+'/subscription','POST',body,true),
  board: (id:string,body:import('./types').OfficeTypes['BoardInput']) => request<import('./types').OfficeTypes['BoardResult']>('/office/communities/'+encodeURIComponent(id)+'/board','POST',body,true),
  officeWork: (id:string,body:import('./types').OfficeTypes['WorkInput']) => request<import('./types').OfficeTypes['WorkPage']>('/office/communities/'+encodeURIComponent(id)+'/work' ,'POST',body,true),
  officeAct: (id:string,body:import('./types').OfficeTypes['WorkAction']) => request<import('./types').OfficeTypes['OkDto']>('/office/communities/'+encodeURIComponent(id)+'/act' ,'POST',body,true),
  officeProof: (id:string,body:import('./types').OfficeTypes['ProofInput']) => request<import('./types').OfficeTypes['WorkImage']>('/office/communities/'+encodeURIComponent(id)+'/proof' ,'POST',body,true),
  officeFee: (id:string,body:import('./types').OfficeTypes['OfficeFeeInput']) => request<import('./types').OfficeTypes['OkDto']>('/office/communities/'+encodeURIComponent(id)+'/fee' ,'POST',body,true),
  titleCatalog: (id:string,offset:number) => request<import('./types').OfficeTypes['TitlePage']>('/office/communities/'+encodeURIComponent(id)+'/titles?offset='+encodeURIComponent(offset) ,'GET',undefined,true),
  titleRoster: (id:string,offset:number,memberId?:string) => request<import('./types').OfficeTypes['TitleMembersPage']>('/office/communities/'+encodeURIComponent(id)+'/title-members?offset='+encodeURIComponent(offset)+(memberId?'&memberId='+encodeURIComponent(memberId):'') ,'GET',undefined,true),
  titleAssign: (id:string,body:import('./types').OfficeTypes['Appointment']) => request<import('./types').OfficeTypes['OkDto']>('/office/communities/'+encodeURIComponent(id)+'/title-members' ,'POST',body,true),
  personalTitles: (offset:number,id?:string,mode?:'simple'|'full') => request<import('./types').OfficeTypes['PersonalTitlesPage']>(
    '/member-titles/'+(id?'card/'+encodeURIComponent(id):'mine')+'?limit=10&offset='+offset+(mode?'&mode='+mode:''),'GET',undefined,true),
  setFavorite: (communityId:string) => request('/member-titles/favorite','POST',{communityId},true),
  offices: (offset = 0) => request<import('./types').OfficeList>('/office/communities?limit=20&offset=' + offset, 'GET', undefined, true),
  officePassword: (password: string) => request('/office/password', 'POST', { password }, true),
  officePreview: (scene: string) => request<import('./types').OfficeChallenge>('/office/preview', 'POST', { scene }, true),
  officeConfirm: (scene: string, accept: boolean) => request('/office/confirm', 'POST', { scene, accept }, true),
  openings: (offset = 0, limit = 20) => request<import('./types').OpeningList>('/community-openings?offset=' + offset + '&limit=' + limit, 'GET', undefined, true),
  submitOpening: (input: import('./types').OpeningInput) => request<{ ok: boolean }>('/community-openings', 'POST', input, true),
  communityAccess: () => request<CommunityAccess>('/communities/xuejia/me', 'GET', undefined, true),
  applicationOrganizations: (query: ListQuery = {}) => request<ApplicationOrganizationList>(`/membership-application/organizations?${listQuery(query)}`, 'GET', undefined, true),
  applicationOrganization: (communityId: string) => request<ApplicationOrganizationDetail>(`/membership-application/organizations/${encodeURIComponent(communityId)}`, 'GET', undefined, true),
  membershipApplication: (communityId: string) => request<MembershipApplicationState>(`/membership-application/organizations/${encodeURIComponent(communityId)}/application`, 'GET', undefined, true),
  submitMembershipApplication: (communityId: string, input: MembershipApplicationSubmitInput = {}) => request<MembershipApplicationSubmitResult>(`/membership-application/organizations/${encodeURIComponent(communityId)}/application`, 'POST', input, true),
  communityMembers: (offset: number) => request<CommunityRoster>(`/communities/xuejia/members?offset=${offset}&limit=20`, 'GET', undefined, true),
  setCommunityMembership: (memberId: string, isRegistered: boolean) => request<CommunityRosterMember>(`/communities/xuejia/members/${encodeURIComponent(memberId)}`, 'PUT', { isRegistered }, true),
  myActivitySummary: () => request<import('./types').MyActivitySummary>('/members/me/activity-summary', 'GET', undefined, true),
  activityPoster: (id: string) => request<import('./types').ActivityPoster>(`/activities/${encodeURIComponent(id)}/poster`, 'GET', undefined, true),
  generatePosterCopy: (id: string) => request<import('./types').PosterDraft>(`/organizer/activities/${encodeURIComponent(id)}/poster-draft`, 'POST', {}, true, 100000),
  savePosterCopy: (id: string, input: import('./types').PosterCopyInput) => request<import('./types').ActivityPoster>(`/organizer/activities/${encodeURIComponent(id)}/poster`, 'PUT', input, true),
  activityPosterCode: (id: string) => request<import('./types').PosterCode>(`/activities/${encodeURIComponent(id)}/poster-code`, 'POST', {}, true, 30000),
  resolveActivityPoster: (scene: string) => request<import('./types').PosterDestination>(`/activity-posters/resolve/${encodeURIComponent(scene)}`, 'GET', undefined, 'none'),
  fellows: (query: ListQuery = {}) => request<FellowList>(`/members/me/fellows?${listQuery(query)}`, 'GET', undefined, true),
  leaderboard: (period: LeaderboardPeriod, kind: LeaderboardKind) =>
    request<Leaderboard>(`/members/me/leaderboard?period=${period}&kind=${kind}`, 'GET', undefined, true),
  connectionPath: (id: string, cursor = 0) => request<ConnectionPath>(`/members/${encodeURIComponent(id)}/connection-path?cursor=${cursor}&limit=20`, 'GET', undefined, true),
  advertising: (placement: 'activity' | 'circle' | 'assistant', offset = 0) => request<AdvertisingPublicAdList>(`/advertising/ads?placement=${placement}&offset=${offset}&limit=20`, 'GET', undefined, 'none'),
  advertisingIntroduction: (id: string) => request<AdvertisingIntroduction>('/advertising/introductions/' + encodeURIComponent(id), 'GET', undefined, 'none'),
  advertisingBackground: () => request<AdvertisingBackground>('/advertising/background', 'GET', undefined, 'none'),
  platformContent: () => request<import('./types').PlatformContent>('/platform/content'),
  platformBrand: () => request<import('./types').PlatformBrand>('/platform/brand', 'GET', undefined, 'none'),
  platformAppearance: () => request<import('./types').PlatformAppearance>('/platform/appearance', 'GET', undefined, 'none'),
  savePlatformContent: (input: { activityText: string; assistantText: string }) => request<import('./types').PlatformContent>('/platform/content', 'POST', input, true),
  legalDocuments: () => request<import('./types').LegalDocuments>('/platform/legal', 'GET', undefined, 'none'),
  acceptLegal: (consent: { termsVersion: string; privacyVersion: string }) => request<{ ok: boolean }>('/platform/legal/accept', 'POST', consent, true),
  searchActivities: (input: { requestId: string; messages: string[] }) => request<ActivitySearchResult>('/ai/activity-searches', 'POST', input, true, 100000),
  moreActivitySearch: (id: string, cursor: string) => request<ActivitySearchResult>(`/ai/activity-searches/${encodeURIComponent(id)}?cursor=${encodeURIComponent(cursor)}`, 'GET', undefined, true),
  searchImpressions: (id: string, activityIds: string[]) => request<{ ok: boolean }>(`/ai/activity-searches/${encodeURIComponent(id)}/impressions`, 'POST', { activityIds }, true),
  searchView: (id: string, activityId: string) => request<{ sourceToken: string | null }>(`/ai/activity-searches/${encodeURIComponent(id)}/views`, 'POST', { activityId }, true),
  circlePosts: (query: { communityId?: string; offset?: number; category?: string; following?: boolean } = {}, mine = false) => request<CircleList>(`/circle/${mine ? 'mine' : 'posts'}?offset=${query.offset ?? 0}&limit=20&category=${encodeURIComponent(query.category || 'all')}${query.following ? '&following=true' : ''}${query.communityId ? '&communityId='+encodeURIComponent(query.communityId) : ''}`, 'GET', undefined, !!(mine || query.following || query.communityId)),
  circleInbox: (offset = 0, limit = 20) => request<CircleInbox>(`/circle/inbox?offset=${offset}&limit=${limit}`, 'GET', undefined, true),
  readCircleInbox: (id: string) => request<{ ok: boolean }>(`/circle/inbox/${encodeURIComponent(id)}/read`, 'POST', {}, true),
  circleComments: (id: string, offset = 0, commentId = '') => request<{ items: CircleComment[]; hasMore: boolean; nextOffset: number }>(`/circle/posts/${encodeURIComponent(id)}/comments?offset=${offset}&limit=20${commentId ? '&commentId='+encodeURIComponent(commentId) : ''}`, 'GET'),
  createCircleComment: (id: string, input: { body: string; parentId?: string; requestId: string }) => request<CircleComment>(`/circle/posts/${encodeURIComponent(id)}/comments`, 'POST', input, true),
  circlePost: (id: string, manage = false) => request<CirclePost>(`/circle/posts/${encodeURIComponent(id)}${manage ? '/manage' : ''}`, 'GET', undefined, manage ? true : false),
  recordCircleView: (id: string, eventId: string) => request<{ ok: boolean }>(`/circle/posts/${encodeURIComponent(id)}/views`, 'POST', { eventId }, true),
  circleReaders: (id: string, offset = 0, limit = 20) => request<import('./types').CircleReadersList>(`/circle/posts/${encodeURIComponent(id)}/readers?offset=${offset}&limit=${limit}`),
  saveCirclePost: async (input: CircleWriteInput, id = '') =>
    (!id && input.imageIds.length ? await optionalReviewRoute(request<PublicationReview>('/circle/posts/publish-for-review', 'POST', input, true)) : null)
      ?? request<CirclePost>(`/circle/posts${id ? '/' + encodeURIComponent(id) + '/edit' : ''}`, 'POST', input, true),
  endCirclePost: (id: string) => request<{ ok: boolean }>(`/circle/posts/${encodeURIComponent(id)}/end`, 'POST', {}, true),
  circleIntents: (id: string, offset = 0, intentId = '') => request<CircleIntentList & { nextOffset?: number }>(`/circle/posts/${encodeURIComponent(id)}/intents?offset=${offset}&limit=20${intentId ? '&intentId='+encodeURIComponent(intentId) : ''}`, 'GET', undefined, true),
  submitCircleIntent: (id: string, phone: string, requestId: string) => request<{ ok: boolean }>(`/circle/posts/${encodeURIComponent(id)}/intents`, 'POST', { phone, requestId }, true),
  uploadCircleImage: async (base64: string, mimeType: 'image/png' | 'image/jpeg', forReview = false) =>
    (forReview ? await optionalReviewRoute(request<CircleImage>('/circle/images/for-review', 'POST', { base64, mimeType }, true)) : null)
      ?? request<CircleImage>('/circle/images', 'POST', { base64, mimeType }, true),
  interpretActivityReply: (answer: string, field: DraftReplyContext['field'], date?: string, period?: DraftReplyContext['period'], conversation?: DraftConversation) =>
    request<AiActivityDraftResult>('/ai/activity-drafts', 'POST', { idea: answer, reply: { field, date, period }, conversation }, true, 100000),
  generateActivityDraft: (idea: string, conversation?: DraftConversation) => request<AiActivityDraftResult>('/ai/activity-drafts', 'POST', { idea, conversation }, true, 100000),
  markAttendance: (id: string, registrationId: string) => request<Attendance>(`/activities/${encodeURIComponent(id)}/registrations/${encodeURIComponent(registrationId)}/attendance`, 'POST', {}, true),
  feedbackComments: (id: string, offset = 0, mine = false) => request<CommentList>(`/activities/${encodeURIComponent(id)}/comments${mine ? '/mine' : ''}?offset=${offset}`, 'GET', undefined, mine ? true : 'none'),
  feedbackReviews: (id: string, offset = 0) => request<ReviewList>(`/activities/${encodeURIComponent(id)}/reviews?offset=${offset}`, 'GET', undefined, 'none'),
  feedbackContext: (id: string) => request<FeedbackContext>(`/activities/${encodeURIComponent(id)}/feedback-context`, 'GET', undefined, useSessionStore().token ? true : 'none'),
  reviewStats: (id: string) => request<ReviewStats>(`/activities/${encodeURIComponent(id)}/reviews/stats`, 'GET', undefined, true),
  createComment: (id: string, content: string) => request<{ok: boolean}>(`/activities/${encodeURIComponent(id)}/comments`, 'POST', { content }, true),
  editComment: (id: string, content: string) => request<{ok: boolean}>(`/comments/${encodeURIComponent(id)}/edit`, 'POST', { content }, true),
  deleteComment: (id: string) => request<{ok: boolean}>(`/comments/${encodeURIComponent(id)}/delete`, 'POST', {}, true),
  createReview: (id: string, content: string, score: number) => request<{ok: boolean}>(`/activities/${encodeURIComponent(id)}/reviews`, 'POST', { content, score }, true),
  editReview: (id: string, content: string, score: number) => request<{ok: boolean}>(`/reviews/${encodeURIComponent(id)}/edit`, 'POST', { content, score }, true),
  deleteReview: (id: string) => request<{ok: boolean}>(`/reviews/${encodeURIComponent(id)}/delete`, 'POST', {}, true),
  uploadWechatQr: (base64: string, mimeType: 'image/png' | 'image/jpeg') => request<WechatQr>('/members/me/wechat-qr', 'POST', { base64, mimeType }, true),
  removeWechatQr: () => request<WechatQr>('/members/me/wechat-qr', 'DELETE', undefined, true),
  profileDetails: () => request<ProfileDetails>('/members/me/profile-details', 'GET', undefined, true),
  saveProfileDetails: (input: ProfileDetailsInput) => request<ProfileDetails>('/members/me/profile-details', 'POST', input, true),
  cardSettings: (mode?: 'full') => request<CardSettings>('/members/me/card-settings'+(mode ? '?mode='+mode : ''), 'GET', undefined, true),
  saveCardSettings: (input: CardSettings) => request<CardSettings>('/members/me/card-settings', 'POST', input, true),
  memberCard: (id: string, mode?: 'simple' | 'full') => request<MemberCard>(`/members/${encodeURIComponent(id)}/card${mode ? '?mode='+mode : ''}`, 'GET', undefined, true),
  memberSocial: (id: string) => request<MemberSocial>(`/members/${encodeURIComponent(id)}/social`, 'GET', undefined, true),
  followMember: (id: string, following: boolean) => request<MemberSocial>(`/members/${encodeURIComponent(id)}/follow`, 'POST', { following }, true),
  requestMemberFriend: (id: string) => request<MemberSocial>(`/members/${encodeURIComponent(id)}/friend-request`, 'POST', {}, true),
  friendRequests: (offset = 0, requestId = '') => request<{ items: FriendRequest[]; hasMore: boolean; nextOffset?: number }>(`/members/me/friend-requests?offset=${offset}&limit=20${requestId ? '&requestId='+encodeURIComponent(requestId) : ''}`, 'GET', undefined, true),
  readFriendRequest: (id: string) => request<{ ok: boolean }>(`/members/me/friend-requests/${encodeURIComponent(id)}/read`, 'POST', {}, true),
  respondFriendRequest: (id: string, accept: boolean) => request<{ ok: boolean }>(`/members/me/friend-requests/${encodeURIComponent(id)}/respond`, 'POST', { accept }, true),
  recordView: (id: string, input: {eventId: string; visitorId: string}) => request<{ok: boolean}>(`/activities/${encodeURIComponent(id)}/views`, 'POST', input, useSessionStore().token ? true : 'none'),
  activityReaders: (id: string, offset = 0) => request<ReadingList>(`/activities/${encodeURIComponent(id)}/readers?offset=${offset}`, 'GET', undefined, 'none'),
  activityViewStats: (id: string) => request<ReadingStats>(`/activities/${encodeURIComponent(id)}/view-stats`, 'GET', undefined, true),
  uploadCover: async (base64: string, mimeType: 'image/png' | 'image/jpeg', forReview = false) =>
    (forReview ? await optionalReviewRoute(request<{coverUrl: string}>('/media/covers/for-review', 'POST', { base64, mimeType }, true)) : null)
      ?? request<{coverUrl: string}>('/media/covers', 'POST', { base64, mimeType }, true),
  createActivity: (input: ActivityCreateInput) => request<ManagedActivity>('/activities', 'POST', input, true),
  updateActivity: (id: string, input: ActivityWriteInput) => request<ManagedActivity>(`/activities/${encodeURIComponent(id)}/edit`, 'POST', input, true),
  publishActivity: (id: string) => request<ManagedActivity>(`/activities/${encodeURIComponent(id)}/publish`, 'POST', {}, true),
  publishActivityForReview: (id: string) => optionalReviewRoute(request<PublicationReview>(`/activities/${encodeURIComponent(id)}/publish-for-review`, 'POST', {}, true)),
  publicationReview: (id: string) => request<PublicationReview>(`/publication-reviews/${encodeURIComponent(id)}`, 'GET', undefined, true),
  publicationReviews: (offset = 0, limit = 20) =>
    optionalReviewRoute(request<PublicationReviewList>(`/publication-reviews?${listQuery({ offset, limit })}`, 'GET', undefined, true)),
  replacePublicationImage: (id: string, index: number, reference: string) => request<PublicationReview>(`/publication-reviews/${encodeURIComponent(id)}/replace`, 'POST', { index, reference }, true),
  retryPublicationReview: (id: string) => request<PublicationReview>(`/publication-reviews/${encodeURIComponent(id)}/retry`, 'POST', {}, true),
  managedActivity: (id: string) => request<ManagedActivity>(`/activities/${encodeURIComponent(id)}/manage`, 'GET', undefined, true),
  organizedActivities: (query: ListQuery = {}) => request<ManagedActivityList>(`/members/me/activities?${listQuery(query)}`, 'GET', undefined, true),
  organizerRoster: (id: string, query: ListQuery & { registrationId?: string } = {}) => request<OrganizerRoster>(`/activities/${encodeURIComponent(id)}/registrations/manage?${listQuery(query)}${query.registrationId ? '&registrationId=' + encodeURIComponent(query.registrationId) : ''}`, 'GET', undefined, true),
  specialInviteCodes: (id: string, query: ListQuery = {}) => request<SpecialInviteList>(`/activities/${encodeURIComponent(id)}/special-invite-codes?${listQuery(query)}`, 'GET', undefined, true),
  createSpecialInvite: (id: string, phone: string) => request<SpecialInviteCode>(`/activities/${encodeURIComponent(id)}/special-invite-codes`, 'POST', { phone }, true),
  verifySpecialInvite: (id: string, code: string) => request<SpecialInviteVerified>(`/activities/${encodeURIComponent(id)}/special-invite-codes/verify`, 'POST', { code }, true),
  cancelActivity: (id: string, reason: string) => request<ManagedActivity>(`/activities/${encodeURIComponent(id)}/cancel`, 'POST', { reason }, true),
  notifications: (query: ListQuery = {}) => request<NotificationList>(`/members/me/notifications?${listQuery(query)}`, 'GET', undefined, true),
  readNotification: (id: string) => request<{ok: boolean}>(`/members/me/notifications/${encodeURIComponent(id)}/read`, 'POST', {}, true),
  login: (code: string, inviteCode: string | undefined, consent: { termsVersion: string; privacyVersion: string }) => request<Session>('/auth/wechat/session', 'POST', { code, ...(inviteCode ? { inviteCode } : {}), ...consent }, 'none'),
  identify: (code: string, inviteCode?: string) => request<Session>('/auth/wechat/identify', 'POST', { code, ...(inviteCode ? { inviteCode } : {}) }, 'none'),
  logout: () => request<{ ok: boolean }>('/auth/session', 'DELETE', undefined, true),
  phone: (code: string) => memberMutation('/members/me/phone', 'POST', { code }),
  profile: (displayName: string) => memberMutation('/members/me/profile', 'POST', { displayName }),
  avatar: (base64: string, mimeType: 'image/png' | 'image/jpeg') => memberMutation('/members/me/avatar', 'POST', { base64, mimeType }),
  activities: (query: { communityId?: string; offset?: number; sort?: 'latest' | 'upcoming'; q?: string } = {}) => {
    const params = [`offset=${query.offset ?? 0}`]
    if (query.communityId) params.push('communityId=' + encodeURIComponent(query.communityId))
    if (query.sort) params.push(`sort=${query.sort}`)
    if (query.q) params.push(`q=${encodeURIComponent(query.q)}`)
    return request<ActivityList>(`/activities?${params.join('&')}`, 'GET', undefined, !!query.communityId)
  },
  activity: (id: string) => request<Activity>(`/activities/${encodeURIComponent(id)}`),
  roster: (id: string, query: ListQuery = {}) => request<PublicRoster>(`/activities/${encodeURIComponent(id)}/registrations?${listQuery(query)}`),
  register: (id: string, input: RegistrationInput) => request<Registration>(`/activities/${encodeURIComponent(id)}/registrations`, 'POST', input, true),
  registrationPrefill: (id: string) => request<RegistrationPrefill>(`/activities/${encodeURIComponent(id)}/registrations/prefill`, 'GET', undefined, true),
  activityQuestionHistory: (offset = 0) => request<ActivityQuestionHistory>(`/members/me/activity-question-history?offset=${offset}&limit=20`, 'GET', undefined, true),
  myRegistration: async (id: string) => {
    const registration = await request<Registration | null>(`/activities/${encodeURIComponent(id)}/registrations/me`, 'GET', undefined, true)
    if (!registration) throw new ApiError('REGISTRATION_NOT_FOUND', '尚未报名此活动', 404)
    return registration
  },
  editRegistration: (id: string, answers: RegistrationInput['answers']) => request<Registration>(`/activities/${encodeURIComponent(id)}/registrations/me/answers`, 'POST', { answers }, true),
  cancel: (id: string) => request<Registration>(`/activities/${encodeURIComponent(id)}/registrations/me/cancel`, 'POST', {}, true),
  registrations: (query: ListQuery = {}) => request<RegistrationList>(`/members/me/registrations?${listQuery(query)}`, 'GET', undefined, true)
}
