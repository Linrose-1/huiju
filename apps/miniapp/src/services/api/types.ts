import type { components, paths } from '../../../../../packages/api-client/src/generated'
export type Chair = components['schemas']['ChairDto']
export type ChairInput = components['schemas']['ChairInput']
export type Handover = components['schemas']['HandoverDto']
export type HandoverReply = components['schemas']['HandoverReply']
export type Admission = components['schemas']['AdmissionDto']
export type Discovery = components['schemas']['DiscoveryDto']
export type MyRequests = components['schemas']['MyRequestsDto']
export type Invitation = components['schemas']['InvitationDto']
export type JoinQueue = components['schemas']['JoinQueueDto']
export type Space = components['schemas']['SpaceDto']
export type SpaceRoster = components['schemas']['SpaceRosterDto']
export type Policy = components['schemas']['PolicyDto']
export type OfficeTypes = components['schemas']
export type OfficeList = components['schemas']['OfficeListDto']
export type OfficeChallenge = components['schemas']['OfficeChallengeDto']
export type OpeningList = components['schemas']['OpeningListDto']
export type OpeningInput = components['schemas']['OpeningInput']
export type PlatformContent = components['schemas']['ContentDto']
export type PlatformBrand = components['schemas']['PublicBrandDto']
export type PlatformAppearance = paths['/api/v1/platform/appearance']['get']['responses'][200]['content']['application/json']
export type LegalDocuments = components['schemas']['LegalDto']
export type ActivitySearchResult = components['schemas']['ActivitySearchResultDto']
export type ActivityRecommendation = components['schemas']['ActivityRecommendationDto']
export type Member = components['schemas']['MemberDto']
export type Session = components['schemas']['SessionDto']
export type CommonQuestionField = 'name' | 'company' | 'position'
type QuestionWithCommonField<T> = T & { commonField?: CommonQuestionField | null }
export type Activity = Omit<components['schemas']['ActivityDto'], 'questions'> & {
  questions: QuestionWithCommonField<components['schemas']['ActivityDto']['questions'][number]>[]
}
export type ActivityList = components['schemas']['ActivityListDto']
export type Registration = components['schemas']['RegistrationDto']
export type MyActivitySummary = components['schemas']['MyActivitySummaryDto']
export type CommunityAccess = components['schemas']['CommunityAccessDto']
export type CommunityRoster = components['schemas']['CommunityRosterDto']
export type CommunityRosterMember = components['schemas']['CommunityRosterMemberDto']
export type ApplicationOrganization = components['schemas']['ApplicationOrganizationDto']
export type ApplicationOrganizationList = components['schemas']['ApplicationOrganizationListDto']
export type MembershipFee = components['schemas']['MembershipFeeDto']
export type ApplicationOrganizationDetail = components['schemas']['ApplicationOrganizationDetailDto']
export type MembershipApplicationStatus = 'pending_review' | 'approved'
export type MembershipApplicationMode = 'free' | 'paid'
export interface MembershipApplicationRecord {
  id: string
  communityId: string
  communityName: string
  mode?: MembershipApplicationMode
  status: MembershipApplicationStatus
  amountCents?: number
}
export interface MembershipApplicationState {
  application: MembershipApplicationRecord | null
  rejection?: components['schemas']['MembershipRejectionDto']
}
export type MembershipApplicationSubmitInput = { reapplyAfterId?: string } & (
  | { mimeType?: undefined; base64?: undefined }
  | {
    mimeType: 'image/png' | 'image/jpeg'
    base64: string
  }
)
export interface MembershipApplicationSubmitResult {
  application: MembershipApplicationRecord
}
export type MyRegistration = components['schemas']['MyRegistrationDto']
export type RegistrationInput = components['schemas']['RegistrationInput']
export type RegistrationPrefill = components['schemas']['RegistrationPrefillDto']
export type SpecialInviteCode = components['schemas']['SpecialInviteCodeDto']
export type SpecialInviteList = components['schemas']['SpecialInviteListDto']
export type SpecialInviteVerified = components['schemas']['SpecialInviteVerifiedDto']
export type FellowSummary = components['schemas']['FellowSummaryDto']
export type FellowList = components['schemas']['FellowListDto']
export type Leaderboard = components['schemas']['LeaderboardDto']
export type LeaderboardPeriod = 'month' | 'all'
export type LeaderboardKind = 'attendance' | 'organized'
export type ConnectionPath = components['schemas']['ConnectionPathDto']
export type ConnectionNode = components['schemas']['ConnectionNodeDto']
export type ConnectionEdge = components['schemas']['ConnectionEdgeDto']
export type PublicMember = components['schemas']['PublicMemberDto']
export type ActivityWriteInput = Omit<components['schemas']['ActivityWriteInput'], 'questions'> & {
  questions: QuestionWithCommonField<components['schemas']['ActivityWriteInput']['questions'][number]>[]
}
export type ActivityCreateInput = Omit<components['schemas']['ActivityCreateInput'], 'questions'> & {
  questions: QuestionWithCommonField<components['schemas']['ActivityCreateInput']['questions'][number]>[]
}
export type ManagedActivity = Omit<components['schemas']['ManagedActivityDto'], 'questions'> & {
  questions: QuestionWithCommonField<components['schemas']['ManagedActivityDto']['questions'][number]>[]
}
export type OrganizerRegistration = components['schemas']['OrganizerRegistrationDto']
export type ActivityNotification = components['schemas']['NotificationDto']
export type ReadingList = components['schemas']['ReadingListDto']
export type ReadingStats = components['schemas']['ReadingStatsDto']

export type ProfileDetails = components['schemas']['ProfileDetailsDto']
export type ProfileDetailsInput = components['schemas']['ProfileDetailsInput']
export type CardSettings = components['schemas']['CardSettingsDto']
export type MemberCard = components['schemas']['MemberCardDto']
export type Attendance = components['schemas']['AttendanceDto']
export type Comment = components['schemas']['CommentDto']
export type Review = components['schemas']['ReviewDto']
export type CommentList = components['schemas']['CommentListDto']
export type ReviewList = components['schemas']['ReviewListDto']
export type FeedbackContext = components['schemas']['FeedbackContextDto']
export type ReviewStats = components['schemas']['ReviewStatsDto']
export type AiActivityDraft = components['schemas']['ActivityDraftDto']
export type DraftReplyContext = components['schemas']['DraftReplyContext']
export type DraftConversation = NonNullable<components['schemas']['ActivityDraftInput']['conversation']>
export type AiActivityDraftResult = components['schemas']['ActivityDraftResultDto']

export type ActivityCounts = components['schemas']['ActivityCountsDto']
export type ManagedActivityList = components['schemas']['ManagedActivityListDto']
export type RegistrationList = components['schemas']['RegistrationListDto']
export type PublicRoster = components['schemas']['PublicRosterDto']
export type OrganizerRoster = components['schemas']['OrganizerRosterDto']
export type NotificationList = components['schemas']['NotificationListDto']

export type CirclePost = components['schemas']['CirclePostDto']
export type CircleReadersList = components['schemas']['CircleReadersListDto']
export type CircleList = components['schemas']['CircleListDto']
export type CircleWriteInput = components['schemas']['CircleWriteInput']
export type CircleIntentList = components['schemas']['CircleIntentListDto']
export type CircleIntent = components['schemas']['CircleIntentDto']
export type MemberSocial = components['schemas']['SocialStateDto']
export type FriendRequest = components['schemas']['FriendRequestDto']
export type CircleInbox = components['schemas']['CircleInboxDto']
export type CircleInboxItem = components['schemas']['CircleInboxItemDto']
export type CircleComment = components['schemas']['CircleCommentDto']
export type CircleImage = components['schemas']['CircleImageDto']

export type PublicationReview = components['schemas']['PublicationReviewDto']
export type PublicationReviewList = components['schemas']['PublicationReviewListDto']

export type ActivityQuestionHistoryItem = components['schemas']['ActivityQuestionHistoryItemDto']
export type ActivityQuestionHistory = components['schemas']['ActivityQuestionHistoryDto']

export type WechatQr = components['schemas']['WechatQrDto']

export type AdvertisingPublicAdList = components['schemas']['AdvertisingPublicAdListDto']
export type AdvertisingIntroduction = components['schemas']['AdvertisingPublicIntroductionDto']
export type AdvertisingBackground = components['schemas']['AdvertisingPublicBackgroundDto']

export type ActivityPoster = components['schemas']['ActivityPosterDto']
export type PosterDraft = components['schemas']['PosterDraftDto']
export type PosterCopyInput = components['schemas']['PosterCopyInput']
export type PosterCode = components['schemas']['PosterCodeDto']
export type PosterDestination = components['schemas']['PosterTargetDto']
