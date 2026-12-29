<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { activeSpace, usePublication } from '@/services/space-context'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage } from '@/services/api'
import type { ActivityWriteInput, CommonQuestionField, ManagedActivity, ActivityQuestionHistoryItem } from '@/services/api/types'
import { loginPage, navigate, requireProfile, routes } from '@/services/navigation'
import { API_BASE_URL, mediaUrl } from '@/services/api/environment'
import { feeDisclaimer, activityTimeRangeWeekday, audienceOptions, audienceText, registrationScopeOptions, registrationScopeText, type RegistrationScope, type AudienceType } from '@/services/presentation'
import { useSessionStore } from '@/stores/session'
import { chooseActivityImagePath, chooseActivityImagePaths, readActivityImage, chooseActivityLocation } from '@/services/wechat'
import ActivityCoverCropper from '@/components/business/ActivityCoverCropper.vue'
import ActivityImageGallery from '@/components/business/ActivityImageGallery.vue'
import { activityImages, imageSlotsPayload } from '@/services/activity-images'
import { usePendingImageReview, useStagedCoverPreview } from '@/services/pending-image-review'
import ActivityRichEditor from '@/components/business/ActivityRichEditor.vue'
import { activityRichTextNodes } from '@/services/activity-rich-text'
import type { ActivityRichValue } from '@/services/activity-rich-text'
import { takeActivityDraft } from '@/services/ai-draft'
import { newRequestId } from '@/services/circle'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
import type { AiActivityDraft } from '@/services/api/types'
import RequestState from '@/components/base/RequestState.vue'
import PageReturn from '@/components/base/PageReturn.vue'
import GatherMembershipNote from '@/components/business/GatherMembershipNote.vue'

type QuestionType = 'short_text' | 'long_text' | 'single' | 'multiple'
type DraftQuestion = { key: number; id?: string; prompt: string; type: QuestionType; commonField?: CommonQuestionField | null; required: boolean; requirementConfirmed?: boolean; options: string; publicToParticipants?: boolean }
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
const questionTypes: QuestionType[] = ['short_text', 'long_text', 'single', 'multiple']
const questionLabels = ['简答', '长文本', '单选', '多选']
const id = ref(''), loading = ref(true), busy = ref(false), error = ref(''), submitError = ref('')
const { group, choices, selectedIndex, choose, setGroup, publication } = usePublication()
const membershipRequired = ref(false)
const showForm = computed(() => !loading.value && !error.value && !membershipRequired.value)
const repeatOf = ref('')
const aiDraftApplied = ref(false)
const aiDraftMissing = ref(false)
let fromAi = false, fromShare = false
const optionalOnly = ref(false)
let onAiDraftSaved: ((activityId: string) => void) | undefined
const source = ref<ManagedActivity | null>(null)
const coverUrl = ref(''), coverSourceUrl = ref(''), coverError = ref('')
const extraImages = ref<string[]>(Array(8).fill('')), uploadingIndex = ref(-1)
const { pending: pendingImage, run: runImageUpload } = usePendingImageReview()
const cropper = ref<InstanceType<typeof ActivityCoverCropper> | null>(null)
const imageSlots = computed(() => [coverUrl.value, ...extraImages.value])
const previewImages = computed(() => imageSlots.value.filter(Boolean))
const coverPreview = useStagedCoverPreview(() => [...imageSlots.value, coverSourceUrl.value].filter(Boolean))
const displayedPreviewImages = computed(() => previewImages.value.map(url => coverPreview.display(url)).filter(Boolean))
const uploadSelectedCover = (base64: string, mimeType: 'image/png' | 'image/jpeg') =>
  api.uploadCover(base64, mimeType, source.value?.lifecycle !== 'published')
const descriptionDelta = ref<ActivityRichValue['delta']>(null)
const richValid = ref(true), locationError = ref(''), selectingLocation = ref(false)
const registrationNotice = ref('')
const locationCoordinates = ref<{ latitude: number; longitude: number } | null>(null)
const organizationFields = [
  { key: 'hostOrganization', label: '主办单位' },
  { key: 'organizingOrganization', label: '承办单位' },
  { key: 'sponsorOrganization', label: '赞助单位' },
] as const
const form = reactive({ registrationScope: 'all' as RegistrationScope, audienceTypes: [] as AudienceType[], audienceOther: '', title: '', description: '', location: '', consultationContact: '', hostOrganization: '', organizingOrganization: '', sponsorOrganization: '', startDate: '', startTime: '', endDate: '', endTime: '', deadlineDate: '', deadlineTime: '', capacity: '', feeType: 'free', amount: '' })
const previewAudience = computed(() => audienceText(form.audienceTypes, form.audienceOther))
function toggleAudience(type: AudienceType) {
  if (busy.value || !editable.value || started.value) return
  if (form.audienceTypes.includes(type)) {
    form.audienceTypes = form.audienceTypes.filter(item => item !== type)
    if (type === 'other') form.audienceOther = ''
  } else {
    form.audienceTypes.push(type)
  }
}
const previewOrganizations = computed(() => organizationFields.filter(field => form[field.key].trim()))
watch(() => form.location, () => { locationCoordinates.value = null }, { flush: 'sync' })
const customDeadline = ref(false), questions = ref<DraftQuestion[]>([])
let sequence = 0, initialized = false, formOwner = ''
let generation = 0, disposed = false
const session = useSessionStore()
const started = computed(() => source.value?.lifecycle === 'published' && Date.parse(source.value.startsAt) <= Date.now())
const locked = computed(() => !!source.value?.hasRegistrationEver || started.value)
const editable = computed(() => !source.value || (source.value.lifecycle !== 'cancelled' && source.value.moderation === 'normal' && (source.value.lifecycle === 'draft' || Date.parse(source.value.endsAt) > Date.now())))
const step = ref(0)
const reviewed = ref(false)
const previewTime = computed(() => {
  const start = timestamp(form.startDate, form.startTime), end = timestamp(form.endDate, form.endTime)
  return start && end ? activityTimeRangeWeekday(start, end) : '请补充活动时间'
})
const previewQuestionTypes = computed(() => [...new Set(questions.value.map(q => questionLabels[questionTypes.indexOf(q.type)]))].join('、'))
watch([form, questions, coverUrl, coverSourceUrl, extraImages, descriptionDelta, registrationNotice, locationCoordinates], () => { reviewed.value = false }, { deep: true, flush: 'sync' })
const capacityLimited = ref(false)
const editingQuestion = ref<DraftQuestion | null>(null)
const optionRows = computed(() => editingQuestion.value?.options ? editingQuestion.value.options.split('\n') : ['', ''])
function writeOption(index: number, event: globalThis.Event) {
  if (!editingQuestion.value) return
  const rows = [...optionRows.value]
  rows[index] = (event as globalThis.CustomEvent<{ value: string }>).detail.value
  editingQuestion.value.options = rows.join('\n')
}
function addOption() {
  if (editingQuestion.value && optionRows.value.length < 100) {
    editingQuestion.value.options = [...optionRows.value, ''].join('\n')
  }
}
const questionError = ref('')
const commonQuestions = ['姓名或昵称', '性别', '公司或组织', '职位']
const commonFieldPrompts: Record<CommonQuestionField, string> = {
  name: '姓名或昵称',
  company: '公司或组织',
  position: '职位',
}
const commonQuestionFields: Partial<Record<string, CommonQuestionField>> = {
  '姓名或昵称': 'name',
  '公司或组织': 'company',
  '职位': 'position',
}
function parseCommonField(value: unknown, type: QuestionType): CommonQuestionField | null {
  if (type !== 'short_text') return null
  return value === 'name' || value === 'company' || value === 'position' ? value : null
}
let editingCommonPrompt = '', updatingPreset = false
watch(
  () => editingQuestion.value ? [editingQuestion.value.prompt, editingQuestion.value.type] as const : null,
  (next) => {
    const current = editingQuestion.value
    if (updatingPreset || !current || !next || !current.commonField) return
    if (next[1] !== 'short_text' || next[0].trim() !== editingCommonPrompt) {
      current.commonField = null
      editingCommonPrompt = ''
    }
  },
  { flush: 'sync' },
)
const historyOpen = ref(false), historyItems = ref<ActivityQuestionHistoryItem[]>([])
const historyLoading = ref(false), historyError = ref(''), historyHasMore = ref(false)
let historyGeneration = 0, historyOffset = 0
function clearQuestionHistory() {
  historyGeneration++; historyOpen.value = false; historyItems.value = []
  historyLoading.value = false; historyError.value = ''; historyHasMore.value = false; historyOffset = 0
}
async function loadQuestionHistory(more = false) {
  if (!editingQuestion.value || busy.value || questionLocked(editingQuestion.value) || !editable.value || historyLoading.value || (more && (!historyHasMore.value || !!historyError.value))) return
  if (!more) { clearQuestionHistory(); historyOpen.value = true }
  const current = historyGeneration, token = session.token, epoch = session.epoch
  const active = () => !disposed && historyOpen.value && !!editingQuestion.value && current === historyGeneration && token === session.token && epoch === session.epoch
  historyLoading.value = true; historyError.value = ''
  try {
    const result = await api.activityQuestionHistory(historyOffset)
    if (!active()) return
    historyOffset += result.items.length
    const known = new Set(historyItems.value.map(item => JSON.stringify([item.prompt, item.type, item.options])))
    historyItems.value.push(...result.items.filter(item => {
      const key = JSON.stringify([item.prompt, item.type, item.options])
      if (known.has(key)) return false
      known.add(key); return true
    }))
    historyHasMore.value = result.hasMore
  } catch (e) { if (active()) historyError.value = errorMessage(e) }
  finally { if (active()) historyLoading.value = false }
}
function showQuestionHistory() { if (!historyOpen.value) void loadQuestionHistory() }
function retryQuestionHistory() { historyError.value = ''; void loadQuestionHistory(historyOffset > 0) }
function selectCommonQuestion(prompt: string) {
  if (!editingQuestion.value || busy.value || questionLocked(editingQuestion.value) || !editable.value) return
  const commonField = commonQuestionFields[prompt] ?? null
  editingCommonPrompt = commonField ? prompt : ''
  updatingPreset = true
  try {
    Object.assign(editingQuestion.value, { prompt, type: 'short_text' as QuestionType, options: '', publicToParticipants: false, commonField })
  } finally {
    updatingPreset = false
  }
  questionError.value = ''; clearQuestionHistory()
}
function selectQuestionTemplate(item: ActivityQuestionHistoryItem) {
  if (!editingQuestion.value || busy.value || questionLocked(editingQuestion.value) || !editable.value) return
  // Preserve this activity's identity and required setting; copy only reusable configuration.
  editingCommonPrompt = ''
  updatingPreset = true
  try {
    Object.assign(editingQuestion.value, { prompt: item.prompt, type: item.type, options: (item.options || []).join('\n'), publicToParticipants: false, commonField: null })
  } finally {
    updatingPreset = false
  }
  questionError.value = ''; clearQuestionHistory()
}
function closeQuestion() { editingQuestion.value = null; editingCommonPrompt = ''; clearQuestionHistory() }

const dragIndex = ref(-1), dragOffset = ref(0)
let dragStartY = 0, dragRowHeight = 1, suppressSortMenu = false
watch(() => form.capacity, value => { if (value || step.value === 0) capacityLimited.value = !!value }, { flush: 'sync' })
const locationFocus = ref(false)
const dateField = ref<'start' | 'end' | 'deadline' | null>(null)
const pickerDate = ref(''), pickerTime = ref('')
const target = computed(() => routes.editor + (id.value ? '?id=' + encodeURIComponent(id.value) : repeatOf.value ? '?repeatOf=' + encodeURIComponent(repeatOf.value) : fromAi ? '?aiDraft=1' + (optionalOnly.value ? '&optionalOnly=1' : '') : ''))

// Only a new, manually created activity uses the device draft.
function manualDraftKey() {
  return !fromAi && !repeatOf.value && !id.value && formOwner && formOwner === session.member?.id
    ? 'manual-activity:v1:' + API_BASE_URL + ':' + formOwner + (group.value ? ':' + group.value.id : '') : ''
}
function draftSnapshot() {
  return { form: { ...form }, step: step.value, questions: questions.value, editingQuestion: editingQuestion.value,
    descriptionDelta: descriptionDelta.value, richValid: richValid.value, registrationNotice: registrationNotice.value,
    coverUrl: coverUrl.value, coverSourceUrl: coverSourceUrl.value, extraImages: extraImages.value,
    locationCoordinates: locationCoordinates.value, customDeadline: customDeadline.value, capacityLimited: capacityLimited.value }
}
let initialDraft = '', savedDraft = ''
function serializeManualDraft(draft: ReturnType<typeof draftSnapshot>) {
  // 浏览步骤本身不算填写，只有实际编辑过的草稿才记录停留位置。
  if (draft.step !== 0 && JSON.stringify({ ...draft, step: 0 }) === initialDraft) return initialDraft
  return JSON.stringify(draft)
}
let pendingCreate: { requestId: string; originalInput: string; edited: boolean } | undefined
let saveTimer: ReturnType<typeof globalThis.setTimeout> | undefined
const restoredDraft = ref(false)
function flushManualDraft() {
  globalThis.clearTimeout(saveTimer)
  const key = manualDraftKey()
  if (!initialized || !key || disposed) return
  const serialized = serializeManualDraft(draftSnapshot())
  if (serialized === savedDraft) return
  try {
    if (serialized === initialDraft) uni.removeStorageSync(key)
    else uni.setStorageSync(key, serialized)
    savedDraft = serialized
  } catch {
    uni.showToast({ title: '本机草稿保存失败', icon: 'none' })
  }
}
watch(draftSnapshot, () => {
  globalThis.clearTimeout(saveTimer)
  if (initialized && manualDraftKey()) saveTimer = globalThis.setTimeout(flushManualDraft, 350)
}, { deep: true })
let restorePrompt: { key: string; choice: Promise<boolean> } | undefined
async function restoreManualDraft(key: string, request: number) {
  initialDraft = savedDraft = JSON.stringify(draftSnapshot())
  try {
    const raw = uni.getStorageSync(key)
    if (!raw) return
    const draft: ReturnType<typeof draftSnapshot> = JSON.parse(raw)
    if (!draft.form || !Array.isArray(draft.questions) || !Array.isArray(draft.extraImages)) return
    if (serializeManualDraft(draft) === initialDraft) return
    if (restorePrompt?.key !== key) {
      const choice = new Promise<boolean>(resolve => uni.showModal({
        title: '恢复上次的草稿？',
        content: '恢复后可继续编辑。选择重新填写后，新输入的内容将替换旧草稿。',
        confirmText: '恢复草稿', cancelText: '重新填写',
        success: result => resolve(!!result.confirm), fail: () => resolve(false)
      }))
      restorePrompt = { key, choice }
    }
    const confirmed = await restorePrompt.choice
    if (disposed || request !== generation || manualDraftKey() !== key) return
    restorePrompt = undefined
    if (!confirmed) return
    Object.assign(form, draft.form)
    questions.value = draft.questions.map(question => ({ ...question, commonField: parseCommonField(question.commonField, question.type) }))
    editingQuestion.value = draft.editingQuestion ? { ...draft.editingQuestion, commonField: parseCommonField(draft.editingQuestion.commonField, draft.editingQuestion.type) } : null
    editingCommonPrompt = editingQuestion.value?.commonField ? editingQuestion.value.prompt.trim() : ''
    sequence = Math.max(sequence, editingQuestion.value?.key || 0, ...questions.value.map(q => q.key))
    coverUrl.value = draft.coverUrl
    coverSourceUrl.value = draft.coverSourceUrl
    extraImages.value = draft.extraImages
    descriptionDelta.value = draft.descriptionDelta
    richValid.value = draft.richValid
    registrationNotice.value = draft.registrationNotice
    locationCoordinates.value = draft.locationCoordinates
    customDeadline.value = draft.customDeadline
    capacityLimited.value = draft.capacityLimited
    step.value = draft.step
    savedDraft = JSON.stringify(draftSnapshot())
    restoredDraft.value = true
  } catch {
    uni.showToast({ title: '本机草稿读取失败', icon: 'none' })
  }
}
function dateParts(value: string) {
  const date = new Date(Date.parse(value) + 8 * 60 * 60 * 1000), pad = (n: number) => String(n).padStart(2, '0')
  return { date: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`, time: `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}` }
}
function reset() {
  pendingCreate = undefined
  restorePrompt = undefined
  membershipRequired.value = false
  submitError.value = ''
  globalThis.clearTimeout(saveTimer)
  restoredDraft.value = false
  onAiDraftSaved = undefined
  locationCoordinates.value = null
  descriptionDelta.value = null
  registrationNotice.value = ''
  richValid.value = true
  locationError.value = ''
  selectingLocation.value = false
  coverUrl.value = ''; coverSourceUrl.value = ''
  extraImages.value = Array(8).fill(''); uploadingIndex.value = -1; cropper.value?.cancel()
  pendingImage.value = undefined
  coverError.value = ''
  step.value = 0
  reviewed.value = false
  dateField.value = null
  closeQuestion()
  dragIndex.value = -1
  dragOffset.value = 0
  capacityLimited.value = false
  Object.assign(form, { registrationScope: 'all', audienceTypes: [], audienceOther: '', title: '', description: '', location: '', consultationContact: '', startDate: '', startTime: '', endDate: '', endTime: '', deadlineDate: '', deadlineTime: '', capacity: '', feeType: 'free', amount: '' })
  for (const { key } of organizationFields) form[key] = ''
  questions.value = []
  customDeadline.value = false
  source.value = null
  initialized = false
  aiDraftApplied.value = false
  aiDraftMissing.value = false
}
type AiEditorDraft = AiActivityDraft & { imageUrls?: string[]; coverUrl?: string | null; coverSourceUrl?: string | null; latitude?: number | null; longitude?: number | null }
function applyAiDraft(draft: AiEditorDraft) {
  descriptionDelta.value = null
  const start = draft.startsAt ? dateParts(draft.startsAt) : { date: '', time: '' }
  const end = draft.endsAt ? dateParts(draft.endsAt) : { date: '', time: '' }
  const deadline = draft.registrationDeadline ? dateParts(draft.registrationDeadline) : { date: '', time: '' }
  Object.assign(form, {
    title: draft.title || '', description: draft.description || '', location: draft.location || '',
    startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time,
    deadlineDate: deadline.date, deadlineTime: deadline.time,
    capacity: draft.capacity ? String(draft.capacity) : '', feeType: draft.feeType || '',
    amount: draft.feeAmountCents ? (draft.feeAmountCents / 100).toFixed(2) : ''
  })
  const images = activityImages(draft)
  coverUrl.value = images[0] || ''
  coverSourceUrl.value = draft.coverSourceUrl || ''
  extraImages.value = Array.from({ length: 8 }, (_, index) => images[index + 1] || '')
  locationCoordinates.value = draft.latitude != null && draft.longitude != null ? { latitude:draft.latitude, longitude:draft.longitude } : null
  capacityLimited.value = draft.capacity !== null
  customDeadline.value = draft.registrationDeadline !== null
  questions.value = draft.questions.map(question => ({
    key: ++sequence, prompt: question.prompt, type: question.type || 'short_text', commonField: null,
    publicToParticipants: false, required: question.required ?? false, options: (question.options || []).join('\n')
  }))
  aiDraftApplied.value = true
}
async function load() {
  if (busy.value || disposed) return
  const request = ++generation
  loading.value = true
  error.value = ''
  membershipRequired.value = false
  try {
    const ready = await requireProfile(target.value)
    if (request !== generation || disposed) return
    if (!ready) { error.value = '请登录并完善资料后继续'; return }
    const token = session.token, epoch = session.epoch
    const owner = useSessionStore().member?.id || ''
    if (formOwner && formOwner !== owner) { reset(); setGroup() }
    formOwner = owner
    const copying = !id.value && !!repeatOf.value
    const readId = id.value || (copying && !initialized ? repeatOf.value : '')
    const activity = readId ? await api.managedActivity(readId) : null
    if (request !== generation || disposed || token !== session.token || epoch !== session.epoch) return
    if (copying || !activity || activity.lifecycle === 'draft') {
      const spaceId = activity?.communityId || (copying || id.value || fromAi || initialized ? group.value?.id : activeSpace.value?.id)
      const scope = spaceId && spaceId !== 'xuejia' ? await api.space(spaceId) : undefined
      const access = scope ? { isRegistered:scope.registered } : await api.communityAccess()
      if (request === generation && !disposed) setGroup(scope)
      if (request !== generation || disposed || token !== session.token || epoch !== session.epoch) return
      if (!access.isRegistered) { membershipRequired.value = true; return }
    }
    if (activity) {
      if (request !== generation || disposed || token !== session.token || epoch !== session.epoch) return
      source.value = copying ? null : activity
      if (!initialized) {
        descriptionDelta.value = activity.descriptionDelta || null
        registrationNotice.value = copying ? '' : activity.registrationNotice || ''
        const images = activityImages(activity)
        coverUrl.value = images[0] || ''
        coverSourceUrl.value = activity.coverSourceUrl || ''
        extraImages.value = Array.from({ length: 8 }, (_, index) => images[index + 1] || '')
        const blankTime = { date: '', time: '' }
        const start = copying ? blankTime : dateParts(activity.startsAt), end = copying ? blankTime : dateParts(activity.endsAt), deadline = copying ? blankTime : dateParts(activity.registrationDeadline)
        Object.assign(form, { title: activity.title, description: activity.description, location: activity.location, consultationContact: activity.consultationContact, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time, deadlineDate: deadline.date, deadlineTime: deadline.time, capacity: activity.capacity ? String(activity.capacity) : '', feeType: activity.feeType, amount: activity.feeAmountCents ? (activity.feeAmountCents / 100).toFixed(2) : '' })
        form.registrationScope = activity.registrationScope ?? 'all'
        if (!copying) {
          form.audienceTypes = [...(activity.audienceTypes ?? [])]
          form.audienceOther = activity.audienceOther ?? ''
          for (const { key } of organizationFields) form[key] = activity[key] ?? ''
        }
        locationCoordinates.value = activity.locationLatitude != null && activity.locationLongitude != null ? { latitude: activity.locationLatitude, longitude: activity.locationLongitude } : null
        customDeadline.value = !copying && activity.registrationDeadline !== activity.startsAt
      }
      // 首个报名后，以服务端已锁定的问题和金额为准，防止保留的草稿覆盖它们。
      if (!initialized || activity.hasRegistrationEver) {
        const currentQuestions = questions.value
        const refreshed = activity.questions.map(question => ({ key: ++sequence, id: copying ? undefined : question.id, prompt: question.prompt, type: question.type as QuestionType, commonField: parseCommonField(question.commonField, question.type as QuestionType), publicToParticipants: question.publicToParticipants ?? false, required: question.required, options: (question.options || []).join('\n') }))
        questions.value = initialized ? [...currentQuestions.map(question => question.id ? refreshed.find(item => item.id === question.id) : question).filter((question): question is DraftQuestion => !!question), ...refreshed.filter(question => !currentQuestions.some(item => item.id === question.id))] : refreshed
        form.feeType = activity.feeType
        form.amount = activity.feeAmountCents ? (activity.feeAmountCents / 100).toFixed(2) : ''
      }
    }
    if (!initialized && fromAi && (!id.value || optionalOnly.value)) {
      const draft = takeActivityDraft(owner, epoch)
      if (draft) {
        if (!id.value) {
          applyAiDraft(draft.draft)
          form.consultationContact = draft.consultationContact
        }
        onAiDraftSaved = draft.onSaved
      } else if (!id.value) { aiDraftMissing.value = true; optionalOnly.value = false }
    }
    const key = manualDraftKey()
    if (!initialized && key) {
      await restoreManualDraft(key, request)
      if (disposed || request !== generation) return
    }
    const focusCredits = fromShare && !initialized
    initialized = true
    if (focusCredits) {
      loading.value = false
      await nextTick()
      if (!disposed && request === generation) uni.pageScrollTo({ selector: '#poster-credits', duration: 0 })
    }
  } catch (e) { if (request === generation && !disposed) error.value = errorMessage(e) }
  finally { if (request === generation && !disposed) loading.value = false }
}
function timestamp(date: string, time: string, original?: string): string | null {
  if (original) {
    const previous = dateParts(original)
    if (previous.date === date && previous.time === time) return original
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const [year, month, day] = date.split('-').map(Number), [hour, minute] = time.split(':').map(Number)
  const result = new Date(Date.UTC(year, month - 1, day, hour, minute) - 8 * 60 * 60 * 1000)
  if (!Number.isFinite(result.getTime())) return null
  const parsed = dateParts(result.toISOString())
  return parsed.date === date && parsed.time === time ? result.toISOString() : null
}
class ActivityFieldError extends Error {
  constructor(message: string, readonly anchor: string, readonly step = 0) { super(message) }
}

function payload(): ActivityWriteInput {
  if (source.value?.lifecycle === 'published' && Date.parse(source.value.startsAt) <= Date.now()) {
    if (!form.consultationContact.trim()) throw new ActivityFieldError('请填写咨询联系方式', 'activity-contact')
    const activity = source.value
    return { registrationScope: activity.registrationScope ?? 'all', title: activity.title, description: activity.description, descriptionDelta: activity.descriptionDelta, registrationNotice: activity.registrationNotice, coverUrl: activity.coverUrl, coverSourceUrl: activity.coverSourceUrl || null, imageUrls: activityImages(activity), location: activity.location, locationLatitude: activity.locationLatitude ?? null, locationLongitude: activity.locationLongitude ?? null, consultationContact: form.consultationContact.trim(), startsAt: activity.startsAt, endsAt: activity.endsAt, registrationDeadline: activity.registrationDeadline, capacity: activity.capacity, feeType: activity.feeType as 'free' | 'paid', feeAmountCents: activity.feeAmountCents, questions: activity.questions.map(question => ({ ...question, commonField: parseCommonField(question.commonField, question.type as QuestionType), type: question.type as QuestionType, publicToParticipants: !!questions.value.find(item => item.id === question.id)?.publicToParticipants })) }
  }
  const amount = form.amount.trim(), feeAmountCents = form.feeType === 'paid' ? Math.round(Number(amount) * 100) : null
  if (!form.feeType) throw new ActivityFieldError('请选择免费活动或收费活动', 'activity-fee')
  if (form.feeType === 'paid' && (!/^\d+(\.\d{1,2})?$/.test(amount) || !feeAmountCents || feeAmountCents > 4294967295)) throw new ActivityFieldError('收费金额须大于 0，最多保留两位小数', 'activity-fee')
  if (!form.title.trim()) throw new ActivityFieldError('请填写活动标题', 'activity-title')
  let imageUrls: string[]
  try { imageUrls = imageSlotsPayload(imageSlots.value) }
  catch (cause) { throw new ActivityFieldError(errorMessage(cause), 'activity-images') }
  if (!form.description.trim()) throw new ActivityFieldError('请填写活动介绍', 'activity-description')
  if (!richValid.value || form.description.length > 10000) throw new ActivityFieldError('活动介绍格式无效或超过 10000 字，请调整后保存', 'activity-description')
  const startsAt = timestamp(form.startDate, form.startTime, source.value?.startsAt), endsAt = timestamp(form.endDate, form.endTime, source.value?.endsAt)
  if (!startsAt) throw new ActivityFieldError('请选择活动开始日期和时间', 'activity-time')
  if (!id.value && Date.parse(startsAt) <= Date.now()) throw new ActivityFieldError('活动开始时间应晚于当前时间', 'activity-time')
  if (!endsAt) throw new ActivityFieldError('请选择活动结束日期和时间', 'activity-time')
  if (Date.parse(endsAt) <= Date.parse(startsAt)) throw new ActivityFieldError('结束时间应晚于开始时间', 'activity-time')
  if (!form.location.trim()) throw new ActivityFieldError('请填写活动地点', 'activity-location')
  const audienceOther = form.audienceTypes.includes('other') ? form.audienceOther.trim() : null
  if (audienceOther === '') throw new ActivityFieldError('请填写其他聚会人员，或取消选择「其他」', 'activity-audience')
  if (audienceOther && [...audienceOther].length > 60) throw new ActivityFieldError('其他聚会人员最多 60 字', 'activity-audience')
  const capacity = form.capacity.trim() ? Number(form.capacity) : null
  if (capacityLimited.value && capacity === null) throw new ActivityFieldError('请填写人数上限，或选择不限制人数', 'activity-capacity', 1)
  if (capacity !== null && (!/^\d+$/.test(form.capacity.trim()) || !Number.isInteger(capacity) || capacity < 1 || capacity > 4294967295)) throw new ActivityFieldError('人数上限请填写有效的正整数，或留空表示不限', 'activity-capacity', 1)
  const registrationDeadline = customDeadline.value ? timestamp(form.deadlineDate, form.deadlineTime, source.value?.registrationDeadline) : null
  if (customDeadline.value && !registrationDeadline) throw new ActivityFieldError('请选择完整的报名截止日期、时间', 'activity-deadline', 1)
  if (registrationDeadline && Date.parse(registrationDeadline) > Date.parse(startsAt)) throw new ActivityFieldError('报名截止时间不能晚于活动开始时间', 'activity-deadline', 1)
  if (registrationDeadline && !id.value && Date.parse(registrationDeadline) <= Date.now()) throw new ActivityFieldError('报名截止时间应晚于当前时间', 'activity-deadline', 1)
  if (!form.consultationContact.trim()) throw new ActivityFieldError('请填写咨询联系方式', 'activity-contact')
  for (const { key, label } of organizationFields) {
    if ([...form[key].trim()].length > 60) throw new ActivityFieldError(label + '最多 60 字', 'poster-credits')
  }
  const seenCommonFields = new Set<CommonQuestionField>()
  const items = questions.value.map((question, index) => {
    const prompt = question.prompt.trim()
    if (!prompt) throw new ActivityFieldError(`请填写第 ${index + 1} 项的填写项名称`, 'activity-question-' + question.key, 1)
    const commonField = parseCommonField(question.commonField, question.type)
    if (commonField) {
      if (seenCommonFields.has(commonField)) throw new ActivityFieldError(`每场活动最多设置一项「${commonFieldPrompts[commonField]}」常用填写项`, 'activity-question-' + question.key, 1)
      seenCommonFields.add(commonField)
    }
    const options = question.type === 'single' || question.type === 'multiple' ? question.options.split('\n').map(item => item.trim()).filter(Boolean) : null
    if (options && (options.length < 1 || options.length > 100 || options.some(option => option.length > 200) || new Set(options).size !== options.length)) throw new ActivityFieldError(`第 ${index + 1} 题需填写 1–100 个不同选项，每项不超过 200 字`, 'activity-question-' + question.key, 1)
    return { ...(question.id ? { id: question.id } : {}), type: question.type, commonField, prompt, required: question.required, options, publicToParticipants: !!question.publicToParticipants && !privateContactQuestion(prompt) }
  })
  if (registrationNotice.value.length > 500) throw new ActivityFieldError('报名须知最多 500 字', 'activity-registration-notice', 1)
  return { title: form.title.trim(), description: form.description.trim(), descriptionDelta: descriptionDelta.value, registrationNotice: registrationNotice.value.trim() || null, location: form.location.trim(), locationLatitude: locationCoordinates.value?.latitude ?? null, locationLongitude: locationCoordinates.value?.longitude ?? null, consultationContact: form.consultationContact.trim(),
    registrationScope: form.registrationScope, audienceTypes: [...form.audienceTypes], audienceOther,
    hostOrganization: form.hostOrganization.trim() || null,
    organizingOrganization: form.organizingOrganization.trim() || null,
    sponsorOrganization: form.sponsorOrganization.trim() || null,
    startsAt, endsAt, registrationDeadline, capacity, feeType: form.feeType as 'free' | 'paid', feeAmountCents, questions: items, coverUrl: coverUrl.value || null, coverSourceUrl: coverUrl.value ? coverSourceUrl.value || null : null, imageUrls }
}
function updateDescription(value: ActivityRichValue) {
  if (busy.value || !editable.value || started.value) return
  form.description = value.text
  descriptionDelta.value = value.delta
}
async function selectLocation() {
  if (busy.value || loading.value || error.value || started.value || !editable.value || disposed) return
  const request = ++generation, token = session.token, epoch = session.epoch
  const current = () => request === generation && !disposed && token === session.token && epoch === session.epoch
  busy.value = true
  selectingLocation.value = true
  locationError.value = ''
  try {
    const location = await chooseActivityLocation()
    if (current() && location) {
      form.location = location.location
      locationCoordinates.value = { latitude: location.latitude, longitude: location.longitude }
    }
  } catch (e) { if (current()) locationError.value = errorMessage(e) }
  finally { if (current()) { busy.value = false; selectingLocation.value = false } }
}
async function changeImage(index: number, recrop = false) {
  if (busy.value || started.value || !editable.value || !initialized) return
  const request = generation, token = session.token, epoch = session.epoch
  const current = () => request === generation && !disposed && token === session.token && epoch === session.epoch
  busy.value = true; uploadingIndex.value = index; coverError.value = ''
  try {
    const selectedPath = recrop ? await coverPreview.resolve(coverSourceUrl.value || coverUrl.value) : await chooseActivityImagePath()
    if (!selectedPath || !current()) return
    const path = index === 0 ? await cropper.value?.open(selectedPath) : selectedPath
    if (!path || !current()) return
    await uploadImageSlot(index, path, selectedPath, current, recrop ? coverSourceUrl.value || coverUrl.value : '')
  } catch (e) {
    if (current()) {
      coverError.value = errorMessage(e)
      if (e instanceof ApiError && (e.status === 401 || e.code === 'PROFILE_INCOMPLETE')) loginPage(target.value)
    }
  } finally { if (current()) { busy.value = false; uploadingIndex.value = -1 } }
}
async function uploadImageSlot(index: number, path: string, originalPath: string, current: () => boolean, sourceUrl = '') {
  let nextSource = sourceUrl
  await runImageUpload(index, async valid => {
    if (index === 0 && !nextSource) {
      const original = await readActivityImage(originalPath)
      if (!valid()) return
      nextSource = (await uploadSelectedCover(original.base64, original.mimeType)).coverUrl
    }
    if (!valid()) return
    const image = await readActivityImage(path)
    if (!valid()) return
    const uploaded = await uploadSelectedCover(image.base64, image.mimeType)
    if (!valid()) return
    coverPreview.remember(uploaded.coverUrl, path)
    if (!sourceUrl && nextSource) coverPreview.remember(nextSource, originalPath)
    if (index === 0) { coverUrl.value = uploaded.coverUrl; coverSourceUrl.value = nextSource }
    else extraImages.value[index - 1] = uploaded.coverUrl
  }, current)
}
async function retryImageUpload() {
  const selected = pendingImage.value
  if (!selected || busy.value || !editable.value || started.value || disposed) return
  const request = generation, token = session.token, epoch = session.epoch
  const current = () => request === generation && !disposed && token === session.token && epoch === session.epoch
  busy.value = true; uploadingIndex.value = selected.index; coverError.value = ''
  try { await runImageUpload(selected.index, selected.upload, current) }
  catch (e) { if (current()) coverError.value = errorMessage(e) }
  finally { if (current()) { busy.value = false; uploadingIndex.value = -1 } }
}
function discardPendingImage() {
  pendingImage.value = undefined
  coverError.value = ''
}
async function addImages() {
  if (busy.value || started.value || !editable.value || !initialized) return
  const request = generation, token = session.token, epoch = session.epoch
  const current = () => request === generation && !disposed && token === session.token && epoch === session.epoch
  const available = imageSlots.value.map((url, index) => url ? -1 : index).filter(index => index >= 0)
  if (!available.length) return
  busy.value = true; coverError.value = ''
  try {
    const paths = await chooseActivityImagePaths(available.length)
    for (const [position, selectedPath] of paths.slice(0, available.length).entries()) {
      if (!current()) return
      const index = available[position]
      uploadingIndex.value = index
      const path = index === 0 ? await cropper.value?.open(selectedPath) : selectedPath
      if (!path || !current()) return
      await uploadImageSlot(index, path, selectedPath, current)
    }
  } catch (e) { if (current()) coverError.value = errorMessage(e) + '；已上传图片已保留' }
  finally { if (current()) { busy.value = false; uploadingIndex.value = -1 } }
}
async function promoteImage(index: number) {
  if (busy.value || started.value || !editable.value || !imageSlots.value[index] || index === 0) return
  const originalUrl = imageSlots.value[index]
  const request = generation, token = session.token, epoch = session.epoch
  const current = () => request === generation && !disposed && token === session.token && epoch === session.epoch
  busy.value = true; uploadingIndex.value = index; coverError.value = ''
  try {
    const original = await coverPreview.resolve(originalUrl)
    const path = original ? await cropper.value?.open(original) : undefined
    if (!path || !current()) return
    await runImageUpload(index, async valid => {
      const image = await readActivityImage(path)
      if (!valid()) return
      const result = await uploadSelectedCover(image.base64, image.mimeType)
      if (!valid()) return
      coverPreview.remember(result.coverUrl, path)
      const rest = imageSlots.value.filter((url, position) => !!url && position !== index)
      coverUrl.value = result.coverUrl; coverSourceUrl.value = originalUrl
      extraImages.value = Array.from({ length: 8 }, (_, position) => rest[position] || '')
    }, current)
  } catch (e) { if (current()) coverError.value = errorMessage(e) }
  finally { if (current()) { busy.value = false; uploadingIndex.value = -1 } }
}
function removeImage(index: number) {
  if (busy.value || started.value || !editable.value) return
  if (index === 0) { coverUrl.value = ''; coverSourceUrl.value = '' } else extraImages.value[index - 1] = ''
  pendingImage.value = undefined
  coverError.value = ''
}
function previewCover(index = 0) {
  if (imageSlots.value[index]) {
    const url = imageSlots.value[index]
    void coverPreview.resolve(url).then(path => {
      if (path && imageSlots.value[index] === url) uni.previewImage({ current: path, urls: displayedPreviewImages.value })
    }).catch(e => { coverError.value = errorMessage(e) })
  }
}
function setCapacityLimited(limited: boolean) {
  if (busy.value || !editable.value || started.value) return
  if (!limited) form.capacity = ''
  capacityLimited.value = limited
}
function privateContactQuestion(prompt: string) { return /手机|电话|联系|微信|微\s*信|二维码|邮箱|邮件|电邮|qq|wechat|weixin|phone|mobile|e[\s-]*mail|qr[\s-]*code|contact/i.test(prompt) }
function visibilityDisabled(question: DraftQuestion) { return busy.value || !editable.value || privateContactQuestion(question.prompt) || (!!source.value?.hasRegistrationEver && !source.value.questions.find(item => item.id === question.id)?.publicToParticipants) }
function changeVisibility(question: DraftQuestion, value: boolean) { if (!visibilityDisabled(question)) question.publicToParticipants = value }
function questionLocked(question?: DraftQuestion | null) { return started.value || (!!source.value?.hasRegistrationEver && !!question?.id && source.value.questions.some(item => item.id === question.id)) }
function beginQuestion(question?: DraftQuestion) {
  if (busy.value || questionLocked(question) || !editable.value || (!question && questions.value.length >= 100)) return
  clearQuestionHistory()
  questionError.value = ''
  const commonField = question ? parseCommonField(question.commonField, question.type) : null
  editingCommonPrompt = commonField && question ? question.prompt.trim() : ''
  editingQuestion.value = question ? { ...question, commonField, requirementConfirmed: true } : { key: ++sequence, prompt: '', type: 'short_text', commonField: null, required: false, requirementConfirmed: false, options: '', publicToParticipants: false }
}
function saveQuestion() {
  if (!editingQuestion.value || busy.value || questionLocked(editingQuestion.value) || !editable.value) return
  const draft = { ...editingQuestion.value, prompt: editingQuestion.value.prompt.trim() }
  draft.commonField = parseCommonField(draft.commonField, draft.type)
  if (draft.commonField && draft.prompt !== editingCommonPrompt) draft.commonField = null
  if (!draft.prompt) { questionError.value = '请填写填写项名称'; return }
  if (!draft.requirementConfirmed) { questionError.value = '请明确选择此项为必填或选填'; return }
  if (draft.commonField && questions.value.some(question => question.key !== draft.key && question.commonField === draft.commonField)) {
    questionError.value = `本场活动已包含「${commonFieldPrompts[draft.commonField]}」常用填写项，每场最多设置一项`
    return
  }
  if (draft.type === 'single' || draft.type === 'multiple') {
    const options = draft.options.split('\n').map(item => item.trim()).filter(Boolean)
    if (!options.length || options.length > 100 || options.some(item => item.length > 200) || new Set(options).size !== options.length) {
      questionError.value = '请填写1–100个不同选项，每项最多200字'; return
    }
    draft.options = options.join('\n')
  } else draft.options = ''
  const index = questions.value.findIndex(question => question.key === draft.key)
  if (index >= 0) questions.value[index] = draft
  else if (questions.value.length < 100) questions.value.push(draft)
  closeQuestion()
}
function removeQuestion(key: number) {
  if (busy.value || questionLocked(questions.value.find(question => question.key === key)) || !editable.value) return
  const index = questions.value.findIndex(question => question.key === key)
  if (index >= 0) questions.value.splice(index, 1)
}
function moveQuestion(from: number, to: number) {
  if (busy.value || started.value || !editable.value || from < 0 || from >= questions.value.length || to < 0 || to >= questions.value.length || from === to) return
  const [question] = questions.value.splice(from, 1)
  questions.value.splice(to, 0, question)
}
type DragEvent = { touches?: ArrayLike<{ clientY: number }> }
function startQuestionDrag(index: number, event: DragEvent) {
  if (busy.value || started.value || !editable.value || !event.touches?.length) return
  dragIndex.value = index
  dragStartY = event.touches[0].clientY
  const windowWidth = uni.getWindowInfo?.().windowWidth ?? uni.getSystemInfoSync().windowWidth
  dragRowHeight = (Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 375) * 120 / 750
  dragOffset.value = 0
  suppressSortMenu = false
}
function moveQuestionDrag(event: DragEvent) {
  if (dragIndex.value < 0 || !event.touches?.length) return
  dragOffset.value = event.touches[0].clientY - dragStartY
}
async function endQuestionDrag() {
  if (dragIndex.value < 0) return
  const from = dragIndex.value
  const key = questions.value[from]?.key, token = session.token, epoch = session.epoch
  const to = Math.max(0, Math.min(questions.value.length - 1, from + Math.round(dragOffset.value / dragRowHeight)))
  suppressSortMenu = Math.abs(dragOffset.value) > 5
  dragIndex.value = -1
  dragOffset.value = 0
  // 微信视图层先清除拖动样式，再重排带 key 的行，避免复用旧位移。
  await nextTick()
  if (disposed || token !== session.token || epoch !== session.epoch || questions.value[from]?.key !== key) return
  moveQuestion(from, to)
}
function showSortMenu(index: number) {
  if (suppressSortMenu) { suppressSortMenu = false; return }
  if (busy.value || started.value || !editable.value) return
  const token = session.token, epoch = session.epoch, key = questions.value[index]?.key
  uni.showActionSheet({ itemList: ['上移一位', '下移一位'], success: result => {
    if (disposed || token !== session.token || epoch !== session.epoch) return
    const current = questions.value.findIndex(question => question.key === key)
    moveQuestion(current, current + (result.tapIndex === 0 ? -1 : 1))
  } })
}
function showSettingsHelp(kind: 'capacity' | 'deadline' | 'phone') {
  const content = kind === 'capacity' ? '人数上限不能低于当前有效报名人数。选择不限制后不设人数上限。' : kind === 'deadline' ? '设置时间时，最晚在活动开始时截止；不设提前截止时间时，满员暂停报名，有名额后可恢复，活动开始后截止。' : '手机号是报名必填字段，参与者可填写本次活动的联系手机号，不改变其账号绑定手机号。'
  uni.showModal({ title: kind === 'phone' ? '联系手机号' : '报名设置说明', content, showCancel: false })
}
function openDate(field: 'start' | 'end' | 'deadline') {
  if (busy.value || !editable.value || started.value) return
  dateField.value = field
  const today = dateParts(new Date().toISOString())
  pickerDate.value = form[field + 'Date' as 'startDate'] || today.date
  pickerTime.value = form[field + 'Time' as 'startTime'] || '09:00'
}
function confirmDate() {
  if (!dateField.value || !timestamp(pickerDate.value, pickerTime.value)) return
  const field = dateField.value
  form[field + 'Date' as 'startDate'] = pickerDate.value
  form[field + 'Time' as 'startTime'] = pickerTime.value
  if (field === 'deadline') customDeadline.value = true
  dateField.value = null
}
function clearDeadline() {
  customDeadline.value = false
  dateField.value = null
}
function displayTime(field: 'start' | 'end' | 'deadline') {
  const date = form[field + 'Date' as 'startDate'], time = form[field + 'Time' as 'startTime']
  return date && time ? date.replaceAll('-', '.') + ' ' + time : '选择日期和时间'
}
function changeStep(value: number) {
  if (busy.value || (optionalOnly.value && value === 2)) return
  step.value = value
  submitError.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
async function confirmPublish() {
  if (step.value !== 2 || busy.value || !editable.value) return
  if (!reviewed.value) { submitError.value = '请先核对活动信息与费用说明'; return }
  await submit(source.value?.lifecycle !== 'published')
}
function showPublishInformation() {
  uni.showModal({ title: '发布说明', content: '请核对活动时间、地点、咨询方式和报名设置。首次报名后，已有填写项内容和费用模式、金额将锁定，仍可新增私密填写项及调整顺序。' + feeDisclaimer + '。', showCancel: false })
}
function switchValue(event: unknown): boolean {
  return (event as { detail: { value: boolean } }).detail.value
}
const activityErrorFields: Record<string, [anchor: string, step: number]> = {
  INVALID_ACTIVITY_FEE: ['activity-fee', 0],
  INVALID_COVER: ['activity-images', 0],
  INVALID_ACTIVITY_DESCRIPTION: ['activity-description', 0],
  INVALID_ACTIVITY_TIME: ['activity-time', 0],
  INVALID_ACTIVITY_LOCATION: ['activity-location', 0],
  INVALID_ACTIVITY_AUDIENCE: ['activity-audience', 0],
  CAPACITY_BELOW_REGISTRATIONS: ['activity-capacity', 1],
  INVALID_QUESTIONS: ['activity-questions', 1],
}
async function showSubmitError(cause: unknown, current: () => boolean) {
  const message = errorMessage(cause)
  submitError.value = message
  const field = cause instanceof ActivityFieldError ? [cause.anchor, cause.step] as const
    : cause instanceof ApiError ? activityErrorFields[cause.code] : undefined
  if (!field) return
  const [anchor, targetStep] = field
  if (optionalOnly.value && targetStep === 0 && anchor !== 'activity-audience' && anchor !== 'poster-credits') return
  step.value = targetStep
  await nextTick()
  if (current() && step.value === targetStep && submitError.value === message) {
    uni.pageScrollTo({ selector: '#' + anchor, duration: 180 })
  }
}
function confirmNewPublication() {
  const optionalQuestions = questions.value.filter(question => !question.required)
  const suffix = optionalQuestions.length
    ? '当前有选填项：' + optionalQuestions.map(question => question.prompt).join('、') + '，参与者可不填写。'
    : ''
  return new Promise<boolean>(resolve => uni.showModal({
    title: '确认发布活动',
    content: (previewImages.value.length ? '图片通过审核后，会员即可浏览和报名。' : '发布后会员即可浏览和报名。') + '请确认时间、地点与费用信息准确。' + suffix,
    confirmText: '发布',
    success: result => resolve(!!result.confirm),
    fail: () => resolve(false),
  }))
}
async function writeActivity(input: ActivityWriteInput, current: () => boolean) {
  if (id.value) return api.updateActivity(id.value, input)
  const serialized = JSON.stringify(input)
  const attempt = pendingCreate ??= { requestId: newRequestId(), originalInput: serialized, edited: false }
  attempt.edited ||= serialized !== attempt.originalInput
  const activity = await api.createActivity({
    ...input, ...publication(), requestId: attempt.requestId, ...(repeatOf.value ? { repeatOfActivityId: repeatOf.value } : {}),
  })
  if (current() && attempt.edited && activity.lifecycle === 'draft') return api.updateActivity(activity.id, input)
  return activity
}
async function submit(publish = false) {
  if ((optionalOnly.value && publish) || busy.value || !showForm.value || !editable.value || disposed) return
  if (pendingImage.value) { changeStep(0); coverError.value = '请先重试或移除仍在检测的图片'; return }
  const request = ++generation, token = session.token, epoch = session.epoch
  const current = () => request === generation && !disposed && token === session.token && epoch === session.epoch
  submitError.value = ''
  let input: ActivityWriteInput
  try { input = payload() } catch (e) { await showSubmitError(e, current); return }
  busy.value = true
  try {
    if (publish && (!await confirmNewPublication() || !current())) return
    if (!await requireProfile(target.value) || !current()) return
    if (formOwner !== (useSessionStore().member?.id || '')) { reset(); error.value = '登录身份已变更，请重新填写活动'; return }
    const key = manualDraftKey()
    const activity = await writeActivity(input, current)
    if (!current()) return
    id.value = activity.id
    pendingCreate = undefined
    onAiDraftSaved?.(activity.id)
    onAiDraftSaved = undefined
    if (key) {
      try { uni.removeStorageSync(key) } catch { uni.showToast({ title: '已保存，本机草稿清理失败', icon: 'none' }) }
    }
    source.value = activity
    questions.value = activity.questions.map(question => ({
      key: ++sequence, id: question.id, prompt: question.prompt, type: question.type as QuestionType,
      commonField: parseCommonField(question.commonField, question.type as QuestionType),
      publicToParticipants: question.publicToParticipants ?? false, required: question.required, options: (question.options || []).join('\n'),
    }))
    if (publish) {
      if (previewImages.value.length && activity.lifecycle === 'draft') {
        const review = await api.publishActivityForReview(activity.id)
        if (!current()) return
        if (review) { navigate(routes.publicationReview + '?id=' + encodeURIComponent(review.id), true); return }
      }
      await api.publishActivity(activity.id)
    }
    if (!current()) return
    if (fromShare || optionalOnly.value) { uni.navigateBack(); return }
    navigate(routes.manage + '?id=' + encodeURIComponent(activity.id), true)
  } catch (e) {
    if (!current()) return
    await showSubmitError(e, current)
    if (e instanceof ApiError && (e.status === 401 || e.code === 'PROFILE_INCOMPLETE')) loginPage(target.value)
  } finally { if (request === generation && !disposed) busy.value = false }
}
const stopSessionWatch = watch(() => [session.token, session.epoch], () => {
  clearQuestionHistory(); cropper.value?.cancel()
  if (!formOwner || disposed) return
  generation++
  reset()
  busy.value = false
  loading.value = false
  error.value = '登录身份已变更，请重新加载后填写活动'
}, { flush: 'sync' })
onLoad(options => { id.value = String(options?.id || ''); repeatOf.value = id.value ? '' : String(options?.repeatOf || ''); fromAi = !repeatOf.value && options?.aiDraft === '1'; optionalOnly.value = fromAi && options?.optionalOnly === '1'; fromShare = !!id.value && options?.from === 'share' })
onShow(load)
onHide(() => { flushManualDraft(); clearQuestionHistory() })
onUnload(() => { flushManualDraft(); cropper.value?.cancel(); clearQuestionHistory(); disposed = true; generation++; stopSessionWatch() })
</script>

<template>
  <view
    class="activity-editor"
    :class="{ 'settings-page': step === 1, 'confirmation-page': step === 2, 'has-submit-error': !!submitError }"
  >
    <PageReturn />
    <view v-if="showForm" class="steps">
      <button
        class="step"
        :class="{ current: step === 0, completed: step > 0 }"
        :disabled="busy"
        @click="changeStep(0)"
      >
        {{ optionalOnly ? '更多设置' : '基本信息' }}
      </button>
      <view
        class="step-line"
        :class="{ completed: step > 0 }"
      />
      <button
        class="step"
        :class="{ current: step === 1, completed: step > 1 }"
        :disabled="busy"
        @click="changeStep(1)"
      >
        报名设置
      </button>
      <view
        v-if="!optionalOnly"
        class="step-line"
        :class="{ 'muted-line': step === 0 }"
      />
      <button
        v-if="!optionalOnly"
        class="step last-step"
        :class="{ current: step === 2 }"
        :disabled="busy"
        @click="changeStep(2)"
      >
        确认发布
      </button>
    </view>
    <view v-if="membershipRequired && group" class="editor-membership-note">只有{{ group.name }}的正式在册会员可以发起聚会。</view>
    <GatherMembershipNote v-else-if="membershipRequired" class="editor-membership-note" />
      <picker v-if="group && showForm && !id" :disabled="busy" :range="choices" range-key="label" :value="selectedIndex" @change="choose">
        <view style="padding:24rpx;background:white;color:#145639">{{ group.name }} · {{ choices[selectedIndex].label }} ﹀</view>
      </picker>
    <RequestState
      v-else
      :loading="loading"
      :error="error"
      @retry="load"
    />
    <template v-if="showForm">
      <view v-if="restoredDraft" class="notice">已恢复上次填写的本机草稿，可继续编辑。</view>
      <view v-if="repeatOf && !id" class="notice">已带入上一场活动的内容，请设置本场的开始和结束时间。</view>
      <view
        v-if="aiDraftMissing"
        class="notice"
      >
        AI 草稿已失效，你可以手动填写活动，或返回助手重新生成。
      </view>
      <view
        v-if="aiDraftApplied"
        class="notice"
      >
        {{ optionalOnly ? '聚会必填信息已在对话中确认，这里只需按需补充选填项。' : '已带入对话中确认的信息。你可以补充封面、单位署名和报名填写项。' }}
      </view>
      <view
        v-if="!editable"
        class="notice"
      >
        当前活动状态不允许修改，请返回管理页查看。
      </view>
      <view
        v-if="started && editable"
        class="notice"
      >
        活动已开始，仅可修改咨询联系方式。
      </view>
      <view
        v-show="step === 0"
        class="basic-information"
      >
        <view v-if="!optionalOnly" id="activity-fee" class="form-card type-card">
          <view class="card-heading"><text>活动类型</text><text class="helper">选择活动类型</text></view>
          <view class="activity-types">
            <button
              class="type-option"
              :class="{ selected: form.feeType === 'free' }"
              :disabled="busy || locked || !editable"
              @click="form.feeType = 'free'"
            >
              <view class="radio-dot" /><view><text class="type-name">免费活动</text><text class="type-note">不收取费用，开放更多同行参与</text></view>
            </button>
            <button
              class="type-option"
              :class="{ selected: form.feeType === 'paid' }"
              :disabled="busy || locked || !editable"
              @click="form.feeType = 'paid'"
            >
              <view class="radio-dot" /><view><text class="type-name">收费活动</text><text class="type-note">设置参与费用，筛选更精准的参与者</text></view>
            </button>
          </view>
          <view
            v-if="form.feeType === 'paid'"
            class="paid-details"
          >
            <view class="amount-row">
              <text class="amount-label">参与费用</text>
              <view class="amount-control">
                <text class="amount-currency">¥</text>
                <input
                  v-model="form.amount"
                  class="amount-input"
                  type="digit"
                  placeholder="请输入金额"
                  :maxlength="12"
                  :disabled="busy || locked || !editable"
                  :cursor-spacing="130"
                >
                <text class="amount-unit">元 / 人</text>
              </view>
            </view>
            <view class="helper fee-hint">{{ feeDisclaimer }}</view>
          </view>
          <view
            v-if="locked"
            class="helper lock-hint"
          >
            已有报名或活动已开始，费用模式及金额不可修改。
          </view>
        </view>
        <view v-if="!optionalOnly" id="activity-title" class="form-card title-card">
          <view class="card-heading"><text>活动标题 <text class="required">*</text></text><text class="helper">{{ form.title.length }}/{{ Math.max(50, source?.title.length || 0) }}</text></view>
          <input
            v-model="form.title"
            class="field"
            placeholder="请输入活动标题，例如：地产行业AI应用实战分享"
            :maxlength="Math.max(50, source?.title.length || 0)"
            :disabled="busy || !editable || started"
            :cursor-spacing="130"
          >
        </view>
        <view v-if="!optionalOnly" id="activity-images" class="form-card activity-images-card">
          <view class="card-heading"><text>活动图片</text><text class="helper">{{ previewImages.length }} / 9 · 选填</text></view>
          <view class="activity-image-slots">
            <template
              v-for="(url, index) in imageSlots"
              :key="index"
            >
              <view
                v-if="url"
                class="activity-image-slot"
              >
                <view
                  class="activity-image-preview"
                  @click="previewCover(index)"
                >
                  <image
                    :src="coverPreview.display(url)"
                    :mode="index === 0 ? 'aspectFill' : 'aspectFit'"
                  /><text>{{ index === 0 ? '封面 · 5:4' : '图片 ' + (index + 1) }}</text>
                </view>
                <view
                  class="activity-image-actions"
                >
                  <button
                    v-if="index === 0"
                    :disabled="busy || started || !editable"
                    @click="changeImage(0, true)"
                  >
                    重裁
                  </button>
                  <button
                    v-if="index > 0"
                    :disabled="busy || started || !editable"
                    @click="promoteImage(index)"
                  >
                    设为封面
                  </button>
                  <button
                    :disabled="busy || started || !editable"
                    :loading="uploadingIndex === index"
                    @click="changeImage(index)"
                  >
                    替换
                  </button>
                  <button
                    :disabled="busy || started || !editable"
                    @click="removeImage(index)"
                  >
                    移除
                  </button>
                </view>
              </view>
            </template>
            <button
              v-if="previewImages.length < 9"
              class="activity-image-add"
              aria-label="添加活动图片"
              :disabled="busy || started || !editable"
              :loading="uploadingIndex >= 0"
              @click="addImages()"
            >
              <text>＋</text>
            </button>
          </view>
          <text class="helper image-rules">首张封面须裁剪为 5:4，其余图片完整展示，最多 9 张，可一次多选。PNG / JPG，每张 2 MB 内。</text>
          <text
            v-if="!coverUrl && extraImages.some(Boolean)"
            class="image-warning"
          >
            请先设置封面，再保存活动图片；其他图片不会自动变为封面。
          </text>
        </view>
        <view
          v-if="coverError"
          class="notice"
        >
          {{ coverError }}
          <button
            v-if="pendingImage"
            class="text-button"
            :disabled="busy"
            @click="retryImageUpload"
          >
            重试所选图片
          </button><button
            v-if="pendingImage"
            class="text-button"
            :disabled="busy"
            @click="discardPendingImage"
          >
            移除待审图片
          </button>
        </view>
        <view v-if="!optionalOnly" id="activity-description" class="form-card description-card">
          <view class="card-heading"><text>活动介绍 <text class="required">*</text></text><text class="helper">{{ form.description.length }}/10000</text></view>
          <ActivityRichEditor
            :value="{ text: form.description, delta: descriptionDelta }"
            :disabled="busy || !editable || started"
            @update:value="updateDescription"
            @validity="richValid = $event"
          />
        </view>
        <view v-if="!optionalOnly" id="activity-time" class="form-card time-card">
          <view class="card-heading"><text>活动时间 <text class="required">*</text></text></view>
          <view class="event-times">
            <button
              class="time-control"
              :disabled="busy || !editable || started"
              @click="openDate('start')"
            >
              <view class="time-copy"><text class="helper">开始时间</text><text>{{ displayTime('start') }}</text></view><uni-icons
                type="right"
                size="24rpx"
                color="#8b97aa"
              />
            </button>
            <text class="time-separator">—</text>
            <button
              class="time-control end-time"
              :disabled="busy || !editable || started"
              @click="openDate('end')"
            >
              <view class="time-copy"><text class="helper">结束时间</text><text>{{ displayTime('end') }}</text></view><uni-icons
                type="right"
                size="24rpx"
                color="#8b97aa"
              />
            </button>
          </view>
        </view>
        <view v-if="!optionalOnly" id="activity-location" class="form-card location-card">
          <view class="card-heading">
            <text>活动地点 <text class="required">*</text></text><button
              class="location-link"
              :disabled="busy || !editable || started"
              @click="selectLocation"
            >
              {{ selectingLocation ? '选点中' : '地图选点' }}
            </button>
          </view>
          <view class="field icon-field">
            <uni-icons
              type="location"
              size="34rpx"
            /><input
              v-model="form.location"
              placeholder="请输入活动地点"
              :focus="locationFocus"
              :maxlength="500"
              :disabled="busy || !editable || started"
              :cursor-spacing="130"
              @blur="locationFocus = false"
            ><uni-icons
              type="right"
              size="24rpx"
              color="#8b97aa"
            />
          </view>
          <view class="field-note">{{ locationCoordinates ? '已设置导航位置；手动修改地址后需重新选点' : '尚未设置导航位置，请地图选点；仅手填地址无法导航' }}</view>
          <view
            v-if="locationError"
            class="error"
          >
            {{ locationError }}
          </view>
        </view>
        <view id="activity-audience" class="form-card">
          <view class="card-heading"><text>聚会人员</text><text class="helper">选填 · 可多选</text></view>
          <view class="audience-options">
            <button
              v-for="option in audienceOptions"
              :key="option.key"
              class="audience-option"
              :class="{ chosen: form.audienceTypes.includes(option.key) }"
              :disabled="busy || !editable || started"
              @click="toggleAudience(option.key)"
            >
              <text class="audience-check">{{ form.audienceTypes.includes(option.key) ? '✓' : '' }}</text>{{ option.label }}
            </button>
          </view>
          <input
            v-if="form.audienceTypes.includes('other')"
            v-model="form.audienceOther"
            class="field audience-other"
            aria-label="其他聚会人员"
            placeholder="填写参加对象，如园区创业者"
            :maxlength="120"
            :disabled="busy || !editable || started"
            :cursor-spacing="130"
          >
          <view class="field-note">说明活动面向谁，报名资格以「报名范围」为准。</view>
        </view>
        <view class="two-column">
          <view class="form-card capacity-card">
            <view class="card-heading"><text>活动人数</text></view><view class="field icon-field">
              <uni-icons
                type="personadd"
                size="32rpx"
              /><input
                v-model="form.capacity"
                type="number"
                placeholder="不限人数"
                :maxlength="10"
                :disabled="busy || !editable || started"
                :cursor-spacing="130"
              ><text>人</text>
            </view>
          </view>
          <view class="form-card deadline-card">
            <view class="card-heading"><text>报名截止时间</text></view><button
              class="field deadline-control"
              :disabled="busy || !editable || started"
              @click="openDate('deadline')"
            >
              <view class="clock-icon" /><text>{{ customDeadline ? displayTime('deadline') : '活动开始时截止' }}</text><uni-icons
                type="right"
                size="24rpx"
                color="#8b97aa"
              />
            </button>
          </view>
        </view>
        <view v-if="!optionalOnly" id="activity-contact" class="form-card contact-card">
          <view class="card-heading"><text>咨询联系方式 <text class="required">*</text></text></view><view class="field icon-field">
            <uni-icons
              type="phone"
              size="32rpx"
            /><input
              v-model="form.consultationContact"
              placeholder="请输入联系电话或微信号"
              :maxlength="1000"
              :disabled="busy || !editable"
              :cursor-spacing="130"
            >
          </view><view class="field-note">用于参与者咨询活动相关问题，仅对报名用户可见</view>
        </view>
        <view class="form-card">
          <view
            id="poster-credits"
            class="card-heading"
          >
            <text>海报署名</text><text class="helper">选填</text>
          </view>
          <view
            v-for="field in organizationFields"
            :key="field.key"
            class="field icon-field organization-field"
          >
            <text>{{ field.label }}</text><input
              v-model="form[field.key]"
              :aria-label="field.label"
              placeholder="填写单位名称"
              :maxlength="120"
              :disabled="busy || !editable || started"
              :cursor-spacing="130"
            >
          </view>
          <view class="field-note">已填写的单位将显示在活动海报上，每项最多 60 字。</view>
        </view>
      </view>
      <view
        v-show="step === 1"
        class="registration-settings"
      >
        <view class="settings-card required-card">
          <view class="settings-heading">
            <text>需要报名</text><view
              class="registration-switch"
              role="switch"
              aria-checked="true"
              aria-disabled="true"
            >
              <view />
            </view>
          </view>
          <view class="settings-description">开启后，参与者需填写报名信息才能参加活动</view>
          <view class="settings-note">当前活动统一需要报名，暂不支持关闭</view>
        </view>
        <view class="settings-card">
          <view class="settings-heading"><text>报名范围</text></view>
          <view class="settings-description">决定谁能报名，按活动所属社群的在册身份判断。</view>
          <view class="scope-options" role="radiogroup" aria-label="报名范围">
            <button
              v-for="option in registrationScopeOptions"
              :key="option.key"
              class="settings-option"
              :class="{ selected: form.registrationScope === option.key }"
              role="radio"
              :aria-checked="form.registrationScope === option.key"
              :disabled="busy || !editable || started"
              @click="form.registrationScope = option.key"
            >
              <view class="radio-dot" />{{ option.label }}
            </button>
          </view>
        </view>
        <view id="activity-capacity" class="settings-card">
          <view class="settings-heading">
            <text>报名人数限制</text><button
              class="help-button"
              aria-label="人数限制说明"
              @click="showSettingsHelp('capacity')"
            >
              ?
            </button>
          </view>
          <view class="settings-options">
            <view class="option-pair">
              <button
                class="settings-option"
                :class="{ selected: capacityLimited }"
                :disabled="busy || !editable || started"
                @click="setCapacityLimited(true)"
              >
                <view class="radio-dot" />限制人数
              </button>
              <button
                class="settings-option"
                :class="{ selected: !capacityLimited }"
                :disabled="busy || !editable || started"
                @click="setCapacityLimited(false)"
              >
                <view class="radio-dot" />不限制
              </button>
            </view>
            <view class="setting-value">
              <text class="helper">人数上限</text><view class="setting-input">
                <input
                  v-model="form.capacity"
                  type="number"
                  :placeholder="capacityLimited ? '请输入人数' : '不限人数'"
                  :maxlength="10"
                  :disabled="!capacityLimited || busy || !editable || started"
                  :cursor-spacing="130"
                ><text>人</text>
              </view>
            </view>
          </view>
        </view>
        <view id="activity-deadline" class="settings-card">
          <view class="settings-heading">
            <text>报名截止设置</text><button
              class="help-button"
              aria-label="截止时间说明"
              @click="showSettingsHelp('deadline')"
            >
              ?
            </button>
          </view>
          <view class="settings-options">
            <view class="option-pair">
              <button
                class="settings-option"
                :class="{ selected: customDeadline }"
                :disabled="busy || !editable || started"
                @click="openDate('deadline')"
              >
                <view class="radio-dot" />按时间截止
              </button>
              <button
                class="settings-option"
                :class="{ selected: !customDeadline }"
                :disabled="busy || !editable || started"
                @click="clearDeadline"
              >
                <view class="radio-dot" />{{ capacityLimited ? '报满截止' : '开始时截止' }}
              </button>
            </view>
            <view class="setting-value">
              <text class="helper">截止时间</text><button
                class="setting-input settings-date"
                :disabled="busy || !editable || started"
                @click="openDate('deadline')"
              >
                <view class="clock-icon" /><text>{{ customDeadline ? displayTime('deadline') : '活动开始时截止' }}</text><uni-icons
                  type="right"
                  size="24rpx"
                  color="#7b889d"
                />
              </button>
            </view>
          </view>
          <view
            v-if="!customDeadline"
            class="settings-note"
          >
            {{ capacityLimited ? '满员暂停报名，有名额后可恢复；最晚于活动开始时截止' : '未设置提前截止时间，活动开始后不再接受报名' }}
          </view>
        </view>
        <view id="activity-questions" class="settings-card questions-card">
          <view class="settings-heading"><text>报名信息收集</text><text class="helper sorting-note">{{ started ? '活动已开始，填写项不可修改' : '拖动左侧图标可调整填写项顺序' }}</text></view>
          <view class="settings-description">手机号为系统必填项；其他项请明确选择必填或选填。已有报名后可新增私密项及排序，原有题目不可修改或删除；新增必填不要求历史报名补填。</view>
          <view class="question-list">
            <button
              class="question-row system-question"
              @click="showSettingsHelp('phone')"
            >
              <view class="question-handle fixed-handle">
                <uni-icons
                  type="list"
                  size="29rpx"
                  color="#7c8a9e"
                />
              </view><view class="question-copy"><view class="question-title"><text>手机号</text><text class="require-badge">必填</text></view><text class="question-subtitle">用于活动联系</text></view><text class="system-badge">系统字段</text><uni-icons
                type="right"
                size="24rpx"
                color="#7b889d"
              />
            </button>
            <view
              v-for="(question,index) in questions"
              :key="question.key"
              :id="'activity-question-' + question.key"
              class="question-row"
              :class="{ dragging: dragIndex === index }"
              :style="{ transform: 'translateY(' + (dragIndex === index ? dragOffset : 0) + 'px)' }"
            >
              <button
                class="question-handle"
                :disabled="busy || started || !editable"
                aria-label="调整填写项顺序"
                @touchstart.stop="startQuestionDrag(index,$event)"
                @touchmove.stop.prevent="moveQuestionDrag($event)"
                @touchend.stop="endQuestionDrag"
                @touchcancel="dragIndex = -1; dragOffset = 0"
                @click="showSortMenu(index)"
              >
                <uni-icons
                  type="list"
                  size="29rpx"
                  color="#7c8a9e"
                />
              </button>
              <button
                class="question-open"
                :disabled="busy || questionLocked(question) || !editable"
                @click="beginQuestion(question)"
              >
                <view class="question-copy">
                  <view class="question-title">
                    <text class="question-prompt">{{ index + 1 }}. {{ question.prompt || '未填写名称' }}</text><text
                      class="require-badge"
                      :class="{ optional: !question.required }"
                    >
                      {{ question.required ? '必填' : '选填' }}
                    </text>
                  </view><text class="question-subtitle">{{ questionLabels[questionTypes.indexOf(question.type)] }}</text>
                </view><uni-icons
                  type="right"
                  size="24rpx"
                  color="#7b889d"
                />
              </button>
              <button
                class="delete-question"
                :disabled="busy || questionLocked(question) || !editable"
                :aria-label="'删除第' + (index+1) + '题'"
                @click="removeQuestion(question.key)"
              >
                <uni-icons
                  type="trash"
                  size="31rpx"
                  color="#7b889d"
                />
              </button>
            </view>
          </view>
          <button
            class="add-question-row"
            :disabled="busy || started || !editable || questions.length >= 100"
            @click="beginQuestion()"
          >
            <text class="plus">＋</text>添加报名填写项
          </button>
        </view>
        <view
          v-if="questions.length"
          class="settings-card visibility-card"
        >
          <view class="settings-heading">报名名单公开字段</view>
          <view class="settings-note">开启后，该项答案会显示在本活动报名名单中，仅资料完整且报名有效的参与者可见。关闭时仅发起人和平台管理员可查看；手机号、微信等联系方式始终不能公开。首次报名后，原公开项只能关闭，新增项保持私密。</view>
          <view
            v-for="question in questions"
            :key="question.key"
            class="visibility-row"
          >
            <view class="visibility-label">
              {{ question.prompt }}<text
                v-if="privateContactQuestion(question.prompt)"
                class="settings-note"
              >
                联系方式不公开
              </text>
            </view>
            <switch
              :checked="!!question.publicToParticipants && !privateContactQuestion(question.prompt)"
              :disabled="visibilityDisabled(question)"
              color="#16865c"
              @change="changeVisibility(question, switchValue($event))"
            />
          </view>
        </view>
        <view id="activity-registration-notice" class="settings-card notice-card">
          <view class="settings-heading"><text>报名须知</text><text class="require-badge optional">选填</text></view><view class="settings-description">向参与者展示报名须知、费用说明等重要信息</view><view class="notice-input">
            <textarea
              v-model="registrationNotice"
              :disabled="busy || !editable || started"
              placeholder="请填写参与要求、携带物品、注意事项等"
              :cursor-spacing="130"
              :maxlength="500"
            /><text>{{ registrationNotice.length }}/500</text>
          </view>
        </view>
      </view>
      <view
        v-show="step === 2"
        class="confirmation-content"
      >
        <view class="review-card">
          <view class="review-heading">
            <text>活动预览</text><button
              class="review-edit"
              :disabled="busy"
              @click="changeStep(0)"
            >
              <uni-icons
                type="compose"
                size="27rpx"
                color="#18a457"
              />编辑
            </button>
          </view>
          <ActivityImageGallery
            v-if="displayedPreviewImages.length"
            :urls="displayedPreviewImages"
          />
          <view
            v-else
            class="preview-cover empty-cover"
          >
            <text>未设置活动封面</text>
          </view>
          <view class="preview-title">{{ form.title.trim() || '请补充活动标题' }}</view>
          <view class="preview-badges"><text class="preview-fee">{{ form.feeType === 'paid' ? '收费活动 · ¥' + (form.amount || '待填写') : form.feeType === 'free' ? '免费活动' : '费用待确认' }}</text><text class="preview-state">{{ source?.lifecycle === 'published' ? '已发布 · 修改预览' : '待发布' }}</text></view>
          <view class="preview-meta"><view class="clock-icon" /><text>{{ previewTime }}</text></view>
          <view class="preview-meta">
            <uni-icons
              type="location"
              size="32rpx"
              color="#164f41"
            /><text>{{ form.location.trim() || '请补充活动地点' }}</text>
          </view>
          <view class="preview-meta">
            <uni-icons
              type="personadd"
              size="32rpx"
              color="#164f41"
            /><text>{{ form.capacity ? '限额 ' + form.capacity + ' 人' : '不限人数' }} | 已报名 {{ source?.activeRegistrationCount || 0 }} 人</text>
          </view>
          <view class="preview-meta"><text>报名范围：{{ registrationScopeText(form.registrationScope) }}</text></view>
          <view
            v-if="previewAudience"
            class="preview-meta"
          >
            <text>聚会人员（仅作说明）：{{ previewAudience }}</text>
          </view>
          <view class="preview-organizer">
            <image
              v-if="session.member?.avatarUrl"
              class="organizer-avatar"
              :src="mediaUrl(session.member.avatarUrl)"
              mode="aspectFill"
              @click="openAvatar({ memberId: session.member.id, avatarUrl: session.member.avatarUrl, displayName: session.member.displayName })"
            /><view
              v-else
              class="organizer-avatar avatar-empty"
              @click="session.member && openAvatar({ memberId: session.member.id, displayName: session.member.displayName })"
            >
              <uni-icons
                type="person"
                size="34rpx"
                color="#638375"
              />
            </view><text>发起人</text><text>{{ session.member?.displayName || '当前会员' }}</text>
          </view>
          <view
            v-for="field in previewOrganizations"
            :key="field.key"
            class="preview-meta"
          >
            <text>{{ field.label }}：{{ form[field.key].trim() }}</text>
          </view>
        </view>
        <view class="review-card">
          <view class="review-heading">活动简介</view><rich-text
            v-if="form.description.trim()"
            class="preview-description"
            :nodes="activityRichTextNodes(descriptionDelta, form.description)"
          /><text
            v-else
            class="preview-description"
          >
            请补充活动介绍
          </text>
        </view>
        <view class="review-card">
          <view class="review-heading">
            <text>报名设置</text><button
              class="review-edit"
              :disabled="busy"
              @click="changeStep(1)"
            >
              编辑<uni-icons
                type="compose"
                size="27rpx"
                color="#18a457"
              />
            </button>
          </view>
          <view class="review-detail">
            <uni-icons
              type="list"
              size="32rpx"
              color="#164f41"
            /><view><text class="review-label">需要报名</text><text class="review-muted">参与者需填写报名表才能参加活动</text></view>
          </view>
          <view class="review-detail">
            <uni-icons
              type="personadd"
              size="32rpx"
              color="#164f41"
            /><view><text class="review-label">人数限制</text><text class="review-muted">{{ form.capacity ? '限额 ' + form.capacity + ' 人' : '不限人数' }}</text></view>
          </view>
          <view class="review-detail"><view class="clock-icon" /><view><text class="review-label">报名截止时间</text><text class="review-muted">{{ customDeadline ? displayTime('deadline') + '（按时间截止）' : '活动开始时截止' }}</text></view></view>
          <view class="review-detail">
            <uni-icons
              type="list"
              size="32rpx"
              color="#164f41"
            /><view>
              <text class="review-label">报名信息收集</text><text class="review-muted">共 {{ questions.length + 1 }} 项（含手机号{{ previewQuestionTypes ? '、' + previewQuestionTypes : '' }}）</text><view
                v-for="question in questions"
                :key="question.key"
                class="review-question"
              >
                <text :class="['require-badge', { optional: !question.required }]">{{ question.required ? '必填' : '选填' }}</text><text>{{ question.prompt }}</text>
              </view><text
                v-if="questions.some(question => !question.required)"
                class="review-muted"
              >
                选填项允许参与者留空，请确认符合收集需求。
              </text>
            </view>
          </view>
          <view class="review-detail">
            <uni-icons
              type="list"
              size="32rpx"
              color="#164f41"
            /><view><text class="review-label">报名须知</text><text class="review-muted notice-text">{{ registrationNotice.trim() || '未设置' }}</text></view>
          </view>
        </view>
        <view class="review-card">
          <view class="review-heading">
            <text>其他信息</text><button
              class="review-edit"
              :disabled="busy"
              @click="changeStep(0)"
            >
              编辑<uni-icons
                type="compose"
                size="27rpx"
                color="#18a457"
              />
            </button>
          </view>
          <view class="review-detail">
            <uni-icons
              type="phone"
              size="32rpx"
              color="#164f41"
            /><view><text class="review-label">咨询联系方式</text><text class="review-muted">{{ form.consultationContact.trim() || '请补充联系电话或微信号' }}</text></view>
          </view>
          <view class="review-detail">
            <uni-icons
              type="checkmarkempty"
              size="32rpx"
              color="#164f41"
            /><view><text class="review-label">活动声明</text><text class="review-muted">{{ form.feeType === 'free' ? '本活动为免费活动，有聚点不收取任何费用。' : form.feeType === 'paid' ? feeDisclaimer + '。' : '请先确认活动费用模式' }}</text></view>
          </view>
        </view>
      </view>
      <view
        class="editor-footer"
        :class="{ 'review-footer': step === 2, 'editor-footer-error': !!submitError }"
      >
        <view v-if="submitError" class="error submit-error" role="alert">{{ submitError }}</view>
        <view
          v-if="step === 2"
          class="review-agreement"
        >
          <button
            class="review-checkbox"
            role="checkbox"
            :aria-checked="reviewed"
            :class="{ checked: reviewed }"
            :disabled="busy || !editable"
            aria-label="我已核对活动信息与费用说明"
            @click="reviewed = !reviewed"
          >
            <uni-icons
              v-if="reviewed"
              type="checkmarkempty"
              size="24rpx"
              color="#fff"
            />
          </button><text>我已核对活动信息与费用说明</text><button
            class="review-guidance"
            @click="showPublishInformation"
          >
            发布说明
          </button>
        </view>
        <view class="footer-actions">
          <button
            v-if="step === 0"
            class="draft-button"
            :loading="busy"
            :disabled="busy || !editable"
            @click="submit(false)"
          >
            {{ source?.lifecycle === 'published' ? '保存修改' : '保存草稿' }}
          </button>
          <button
            v-else
            class="draft-button"
            :disabled="busy"
            @click="changeStep(step - 1)"
          >
            {{ step === 2 ? '上一步：报名设置' : optionalOnly ? '上一步：更多设置' : '上一步：基本信息' }}
          </button>
          <button
            v-if="optionalOnly && step === 1"
            class="next-button"
            :loading="busy"
            :disabled="busy || !editable"
            @click="submit(false)"
          >
            保存设置，查看预览
          </button>
          <button
            v-else-if="step < 2"
            class="next-button"
            :disabled="busy || !editable"
            @click="changeStep(step + 1)"
          >
            {{ step === 0 ? '下一步：报名设置' : '下一步：确认发布' }} <text class="arrow">→</text>
          </button>
          <button
            v-else
            class="next-button"
            :loading="busy"
            :disabled="busy || !editable || !reviewed"
            @click="confirmPublish"
          >
            {{ source?.lifecycle === 'published' ? '确认保存' : '确认发布' }}
          </button>
        </view>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
    <view
      v-if="editingQuestion"
      class="date-mask question-mask"
      @click="closeQuestion"
    >
      <view
        class="date-sheet question-sheet"
        @click.stop
      >
        <view class="date-sheet-title">
          <text>{{ questions.some(q => q.key === editingQuestion?.key) ? '编辑报名填写项' : '添加报名填写项' }}</text><button
            class="close-question"
            @click="closeQuestion"
          >
            取消
          </button>
        </view>
        <view class="question-form-label">常用填写项</view>
        <view class="question-presets">
          <text class="phone-included">手机号 · 已包含</text>
          <button
            v-for="prompt in commonQuestions"
            :key="prompt"
            class="preset-button"
            @click="selectCommonQuestion(prompt)"
          >
            {{ prompt }}
          </button>
        </view>
        <view class="question-form-label">填写项名称 <text class="required">*</text></view><input
          v-model="editingQuestion.prompt"
          class="field"
          placeholder="请输入填写项名称"
          :maxlength="1000"
          :cursor-spacing="130"
          @focus="showQuestionHistory"
        >
        <view
          v-if="historyOpen"
          class="question-history"
        >
          <view class="history-heading">
            <text>本人历史填写项</text><button
              class="history-action"
              @click="clearQuestionHistory"
            >
              收起
            </button>
          </view>
          <scroll-view
            scroll-y
            class="history-scroll"
            @scrolltolower="loadQuestionHistory(true)"
          >
            <button
              v-for="(item,index) in historyItems"
              :key="index"
              class="history-item"
              @click="selectQuestionTemplate(item)"
            >
              <text>{{ item.prompt }}</text><text class="history-type">{{ questionLabels[questionTypes.indexOf(item.type)] }}</text>
              <text
                v-if="item.options?.length"
                class="history-options"
              >
                {{ item.options.join('、') }}
              </text>
            </button>
            <text
              v-if="historyLoading"
              class="history-state"
            >
              正在加载…
            </text>
            <view
              v-else-if="historyError"
              class="history-state"
            >
              {{ historyError }}<button
                class="history-action"
                @click="retryQuestionHistory"
              >
                重试
              </button>
            </view>
            <text
              v-else-if="!historyItems.length"
              class="history-state"
            >
              暂无已保存的填写项，可直接填写名称
            </text>
            <button
              v-else-if="historyHasMore"
              class="history-action"
              @click="loadQuestionHistory(true)"
            >
              加载更多
            </button>
            <text
              v-else
              class="history-state"
            >
              没有更多了
            </text>
          </scroll-view>
        </view>
        <view class="question-form-options">
          <picker
            :range="questionLabels"
            :value="questionTypes.indexOf(editingQuestion.type)"
            @change="editingQuestion.type = questionTypes[Number($event.detail.value)]"
          >
            <view>
              题型：{{ questionLabels[questionTypes.indexOf(editingQuestion.type)] }} <uni-icons
                type="bottom"
                size="28rpx"
              />
            </view>
          </picker><view class="question-required">
            <button
              :class="{ selected: editingQuestion.requirementConfirmed && editingQuestion.required }"
              @click="editingQuestion.required = true; editingQuestion.requirementConfirmed = true; questionError = ''"
            >
              必填
            </button>
            <button
              :class="{ selected: editingQuestion.requirementConfirmed && !editingQuestion.required }"
              @click="editingQuestion.required = false; editingQuestion.requirementConfirmed = true; questionError = ''"
            >
              选填
            </button>
          </view>
        </view>
        <view class="helper">{{ editingQuestion.requirementConfirmed ? (editingQuestion.required ? '必填：新报名及修改报名资料时必须填写' : '选填：参与者可以留空') : '请选择必填或选填，确认后才能保存' }}</view>
        <template v-if="editingQuestion.type === 'single' || editingQuestion.type === 'multiple'">
          <view class="question-form-label">选项</view>
          <view v-for="(option, index) in optionRows" :key="index" class="choice-row">
            <text>选项 {{ index + 1 }}</text>
            <input
              class="field"
              :value="option"
              placeholder="填写选项内容"
              :maxlength="200"
              :cursor-spacing="130"
              @input="writeOption(index, $event)"
            >
          </view>
          <button class="add-question-row" :disabled="optionRows.length >= 100" @click="addOption">＋ 添加选项</button>
        </template>
        <view
          v-if="questionError"
          class="error"
        >
          {{ questionError }}
        </view><button
          class="next-button save-question"
          :disabled="busy || questionLocked(editingQuestion) || !editable"
          @click="saveQuestion"
        >
          保存填写项
        </button>
      </view>
    </view>
    <view
      v-if="dateField"
      class="date-mask"
    >
      <view class="date-sheet">
        <view class="date-sheet-title">{{ dateField === 'start' ? '开始时间' : dateField === 'end' ? '结束时间' : '报名截止时间' }}<text class="helper">北京时间</text></view>
        <view class="date-pickers">
          <picker
            mode="date"
            :value="pickerDate"
            @change="pickerDate = String($event.detail.value)"
          >
            <view class="field">{{ pickerDate }}</view>
          </picker><picker
            mode="time"
            :value="pickerTime"
            @change="pickerTime = String($event.detail.value)"
          >
            <view class="field">{{ pickerTime }}</view>
          </picker>
        </view>
        <button
          v-if="dateField === 'deadline'"
          class="clear-deadline"
          @click="clearDeadline"
        >
          不提前截止，使用活动开始时间
        </button>
        <view class="date-actions">
          <button
            class="draft-button"
            @click="dateField = null"
          >
            取消
          </button><button
            class="next-button"
            @click="confirmDate"
          >
            确定
          </button>
        </view>
      </view>
    </view>
  </view>
  <ActivityCoverCropper ref="cropper" />
</template>
<style scoped>
.editor-membership-note{margin-top:12rpx}
.visibility-row{display:flex;align-items:center;justify-content:space-between;gap:20rpx;padding:18rpx 0}.visibility-label{flex:1;min-width:0;overflow-wrap:anywhere;font-size:28rpx}.visibility-label text{display:block}
.activity-editor{min-height:100vh;background:#f4f9f7;color:#111a2d;padding:20rpx 47rpx calc(106rpx + env(safe-area-inset-bottom));font-size:27rpx;line-height:1.45}
.steps{display:flex;align-items:center;justify-content:space-between;gap:10rpx;height:72rpx;margin:0 55rpx 16rpx}.step{flex-shrink:0;white-space:nowrap;font-size:27rpx;font-weight:500;line-height:51rpx;padding:0 20rpx;background:transparent;color:#717b90;border-radius:30rpx}.step.current{background:linear-gradient(110deg,#318e6f,#135741);color:#fff}.step.completed{color:#197757}.last-step{padding-right:0}.step-line{height:2rpx;background:#55a891;flex:1;min-width:24rpx}.muted-line{background:#cbd2dd}
.form-card{background:#fff;border-radius:11rpx;padding:17rpx 18rpx;margin-bottom:14rpx}.card-heading{display:flex;align-items:center;justify-content:space-between;gap:8rpx;font-size:30rpx;line-height:42rpx;font-weight:600;margin-bottom:10rpx}.helper{font-size:24rpx;color:#7b879d;font-weight:400;line-height:1.5}.required{margin-left:3rpx;margin-right:0;color:#ea2027}.field{display:block;background:linear-gradient(110deg,#f7f9fa,#f5f7f8);border:1rpx solid #edf0f3;border-radius:8rpx;min-height:66rpx;height:66rpx;line-height:66rpx;width:100%;padding:0 15rpx;font-size:27rpx;color:#172239}.field::placeholder,.description-input::placeholder{color:#8c96a8}
.type-card{padding-top:14rpx;padding-bottom:15rpx}.type-card .card-heading{margin-bottom:17rpx}.activity-types{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:19rpx}.type-option{display:flex;align-items:flex-start;gap:14rpx;text-align:left;border:1rpx solid #e0e6ed;background:#fafbfc;border-radius:7rpx;padding:20rpx 17rpx;min-height:117rpx;font-size:27rpx;line-height:1.6}.type-option.selected{border-color:#298363;background:#f6faf8}.type-name{display:block;font-size:30rpx;font-weight:600;white-space:nowrap}.type-note{display:block;font-size:24rpx;color:#768399;white-space:nowrap;letter-spacing:-.35rpx}.radio-dot{width:19rpx;height:29rpx;border:1.5rpx solid #9aa5b7;border-radius:50%;margin-top:7rpx;flex-shrink:0}.selected .radio-dot{border:6rpx solid #2b8064}.paid-details{margin-top:17rpx}.amount-row{display:flex;flex-direction:column;gap:10rpx}.amount-label{font-size:27rpx;font-weight:600;color:#263c35}.amount-control{display:flex;align-items:center;gap:12rpx;min-height:78rpx;padding:0 20rpx;border:1rpx solid #d9e5e1;border-radius:10rpx;background:#f7faf8}.amount-currency{font-size:30rpx;font-weight:600;color:#2b8064}.amount-input{flex:1;min-width:0;height:78rpx;font-size:30rpx;color:#263c35}.amount-unit{flex:none;font-size:25rpx;color:#667c73;white-space:nowrap}.fee-hint,.lock-hint{margin-top:11rpx;font-size:23rpx}.title-card{padding-top:11rpx;padding-bottom:11rpx}
.unavailable-label{font-size:20rpx;color:#97a0ad}
.description-box{border:1rpx solid #e2e7ee;border-radius:8rpx;overflow:hidden}.format-toolbar{height:63rpx;display:flex;align-items:center;gap:26rpx;padding:0 20rpx;background:#f5f7f9;border-bottom:1rpx solid #e3e8ef;color:#8993a2;font-size:32rpx}.format-bold{font-weight:700}.format-italic{font-family:Georgia,serif;font-style:italic}.format-underline{text-decoration:underline}.toolbar-divider{width:1rpx;height:29rpx;background:#dfe5ed}.toolbar-note{font-size:20rpx;margin-left:auto;white-space:nowrap}.description-input{font-size:27rpx;padding:14rpx 15rpx;height:110rpx;min-height:110rpx;width:100%;line-height:1.6;background:#fcfdfd}
.time-card{padding-top:12rpx;padding-bottom:12rpx}.event-times{display:flex;align-items:center;gap:20rpx}.time-control{display:flex;align-items:center;gap:12rpx;flex:1;min-width:0;background:#f6f8fa;border-radius:8rpx;padding:13rpx 16rpx;height:95rpx;text-align:left;font-size:27rpx}.time-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:3rpx;white-space:nowrap}.time-separator{color:#9ba7ba}.end-time{padding-left:18rpx}.time-control:first-child::before,.clock-icon{content:'';display:block;width:17rpx;height:26rpx;border:1.6rpx solid #172239;border-radius:50%;flex-shrink:0;background:linear-gradient(#172239,#172239) 50% 25% / 1.3rpx 6rpx no-repeat,linear-gradient(35deg,transparent 40%,#172239 42%,#172239 59%,transparent 62%) 70% 65% / 6rpx 4rpx no-repeat}
.location-link{background:transparent;color:#14745a;border-radius:0;padding:0;font-size:26rpx;line-height:42rpx}.icon-field{display:flex;align-items:center;gap:23rpx}.icon-field input{width:0;flex:1;min-width:0;font-size:27rpx;line-height:66rpx;height:66rpx}.field-note{color:#7d899c;font-size:23rpx;margin:3rpx 0 0 61rpx;line-height:33rpx}.two-column{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:9rpx}.two-column .form-card{min-width:0;padding:11rpx 16rpx 14rpx}.two-column .card-heading{margin-bottom:6rpx}.two-column .field{height:60rpx;min-height:60rpx;line-height:60rpx;padding:0 13rpx}.two-column .icon-field{gap:23rpx}.deadline-control{display:flex;align-items:center;gap:13rpx;white-space:nowrap}.deadline-control text{flex:1;text-align:left;font-size:26rpx;letter-spacing:-.6rpx}.contact-card{padding-top:7rpx;padding-bottom:7rpx}.contact-card .card-heading{margin-bottom:6rpx}
.editor-footer{position:fixed;z-index:5;bottom:0;left:0;right:0;padding:11rpx 52rpx calc(13rpx + env(safe-area-inset-bottom));background:#fff;display:flex;gap:13rpx}.editor-footer button{height:77rpx;line-height:77rpx;font-size:29rpx;font-weight:500;padding:0 15rpx;border-radius:40rpx;white-space:nowrap}.draft-button{background:#edf5f2;color:#154e41;flex:0.42}.next-button{background:linear-gradient(110deg,#2d8c6c,#15573f);color:white;flex:0.58}.arrow{margin-left:10rpx;font-size:36rpx}.submit-error{margin:10rpx 0}.registration-settings{font-size:39rpx}.registration-settings .card{padding:34rpx}.hint{color:#7c8490;font-size:36rpx;line-height:1.65;margin-top:20rpx}.question{border-top:1rpx solid #edf1ee;padding-top:20rpx;margin-top:34rpx}.question>.input{margin-top:17rpx}.question-settings{margin:12rpx 0}.type-label{padding:22rpx 0;color:#24684f;min-width:120rpx}.add-question{margin-top:34rpx;width:100%}.section-title .small{font-weight:400}
.date-mask{position:fixed;inset:0;z-index:10;background:#17283266;display:flex;align-items:flex-end}.date-sheet{width:100%;background:#fff;border-radius:24rpx 24rpx 0 0;padding:42rpx 30rpx calc(30rpx + env(safe-area-inset-bottom));font-size:39rpx}.date-sheet-title{display:flex;justify-content:space-between;align-items:center;margin-bottom:34rpx}.date-sheet .helper{font-size:35rpx}.date-pickers,.date-actions{display:flex;gap:20rpx}.date-pickers picker{flex:1}.date-sheet .field{height:120rpx;line-height:120rpx;font-size:42rpx}.date-actions{margin-top:34rpx}.date-actions button{flex:1;padding:25rpx;font-size:42rpx}.clear-deadline{font-size:36rpx;background:transparent;color:#247757;padding:28rpx 0}
@media(max-width:360px){.activity-editor{padding-left:28rpx;padding-right:28rpx}.steps{margin-left:25rpx;margin-right:25rpx}.type-option{padding-left:12rpx;padding-right:8rpx;gap:10rpx}.type-note{font-size:23rpx}.format-toolbar{gap:22rpx}.editor-footer{padding-left:28rpx;padding-right:28rpx}}

.settings-page{padding-left:26rpx;padding-right:26rpx}.settings-page .steps{margin-left:75rpx;margin-right:75rpx}.settings-page .editor-footer{padding-left:28rpx;padding-right:28rpx}.settings-page .editor-footer .draft-button{flex:.45}.settings-page .editor-footer .next-button{flex:.55}.registration-settings{font-size:27rpx}.settings-card{padding:20rpx 20rpx;background:#fff;border-radius:10rpx;margin-bottom:17rpx}.settings-heading{display:flex;align-items:center;gap:12rpx;min-height:42rpx;font-size:30rpx;font-weight:600;margin-bottom:11rpx}.settings-description{font-size:27rpx;color:#77849a;line-height:1.55}.settings-note{font-size:20rpx;color:#8a96a6;margin-top:7rpx}.required-card .settings-heading{justify-content:space-between;margin-bottom:0}.registration-switch{width:66rpx;height:53rpx;border-radius:22rpx;background:linear-gradient(90deg,#249064,#13764e);padding:3rpx;display:flex;justify-content:flex-end}.registration-switch view{height:47rpx;width:31rpx;border-radius:50%;background:white;box-shadow:0 1rpx 4rpx #153f3a44}.help-button{font-size:23rpx;border:1.5rpx solid #8390a4;color:#8390a4;background:transparent;width:17rpx;height:26rpx;line-height:21rpx;padding:0;border-radius:50%;font-weight:500}.settings-options{display:grid;grid-template-columns:minmax(0,1.56fr) minmax(0,1fr);gap:42rpx;align-items:end}.option-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18rpx}.settings-option{height:77rpx;display:flex;align-items:center;justify-content:center;gap:16rpx;border:1rpx solid #e5edef;background:#f9fcfc;border-radius:5rpx;padding:0 8rpx;white-space:nowrap;font-size:27rpx;line-height:1.4}.settings-option .radio-dot{margin:0;width:20rpx;height:30rpx}.setting-value{min-width:0}.setting-value>.helper{display:block;margin-bottom:4rpx}.setting-input{height:66rpx;border:1rpx solid #e5edef;border-radius:5rpx;background:#f8fbfb;display:flex;align-items:center;gap:12rpx;padding:0 16rpx;font-size:29rpx;line-height:1.4}.setting-input input{flex:1;min-width:0;width:0;font-size:29rpx}.settings-date{padding:0 14rpx;gap:12rpx;white-space:nowrap;font-size:26rpx}.settings-date text{flex:1;text-align:left;letter-spacing:-.45rpx}.sorting-note{margin-left:auto;font-size:23rpx}.questions-card .settings-heading{margin-bottom:4rpx}.question-list{margin-top:14rpx}.question-row{display:flex;align-items:center;height:102rpx;margin-bottom:6rpx;border:1rpx solid #e0eaed;border-radius:5rpx;background:#fafdfc;padding:0 14rpx 0 0;position:relative}.question-row.dragging{z-index:2;box-shadow:0 5rpx 20rpx #14584022;border-color:#31936e}.question-handle{flex-shrink:0;width:78rpx;height:99rpx;display:flex;align-items:center;justify-content:center;background:transparent;padding:0;border-radius:0;touch-action:none}.fixed-handle{width:78rpx}.system-question{text-align:left;font-size:27rpx;line-height:1.4;width:100%}.question-copy{flex:1;min-width:0;text-align:left}.question-title{display:flex;align-items:center;gap:12rpx;font-size:29rpx;line-height:42rpx}.question-prompt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.system-question .question-title{font-weight:600}.require-badge{flex-shrink:0;display:inline-block;border-radius:16rpx;background:#e6f4ee;color:#1b7250;font-size:23rpx;padding:1rpx 12rpx;line-height:33rpx;font-weight:400}.require-badge.optional{background:#eef2f4;color:#7e8999}.question-subtitle{display:block;font-size:24rpx;color:#7d899d;line-height:36rpx}.system-badge{background:#e7f3ee;color:#577278;border-radius:14rpx;font-size:23rpx;padding:4rpx 12rpx;margin-right:15rpx}.question-open{display:flex;align-items:center;gap:12rpx;flex:1;min-width:0;background:transparent;border-radius:0;padding:0;height:99rpx}.delete-question{padding:0;width:44rpx;height:84rpx;margin-left:14rpx;border-left:1rpx solid #e0e9ed;border-radius:0;background:transparent;display:flex;align-items:center;justify-content:flex-end}.add-question-row{width:100%;display:flex;align-items:center;justify-content:center;gap:16rpx;border:1rpx dashed #389e75;background:#f5fcf8;color:#137448;border-radius:4rpx;height:71rpx;font-size:29rpx;margin-top:14rpx;padding:0}.plus{font-size:44rpx;font-weight:300;line-height:1}.notice-card .settings-heading{margin-bottom:6rpx}.notice-unavailable{margin-left:auto;font-size:21rpx}.notice-input{position:relative;margin-top:7rpx;border:1rpx solid #e0e9ed;border-radius:5rpx;background:#f8fbfb;padding:14rpx 20rpx 29rpx}.notice-input textarea{width:100%;font-size:27rpx;line-height:1.5;height:50rpx;min-height:50rpx;color:#7d899d}.notice-input>text{position:absolute;right:10rpx;bottom:6rpx;font-size:23rpx;color:#7d899d}.question-mask{z-index:11}.question-sheet{max-height:85vh;overflow-y:auto}.close-question{font-size:38rpx;color:#718274;background:none;padding:0}.question-form-label{font-size:38rpx;margin-bottom:17rpx}.question-form-options{display:flex;justify-content:space-between;align-items:center;margin:24rpx 0}.question-required{display:flex;align-items:center;gap:12rpx}.save-question{width:100%;padding:25rpx;font-size:42rpx;margin-top:34rpx}
@media(max-width:360px){.settings-page .steps{margin-left:35rpx;margin-right:35rpx}.settings-options{gap:22rpx}.option-pair{gap:12rpx}.settings-option{font-size:26rpx;gap:10rpx}.settings-date{font-size:24rpx;padding:0 9rpx;gap:8rpx}.sorting-note{font-size:20rpx}.question-handle,.fixed-handle{width:58rpx}.question-title{font-size:27rpx;gap:7rpx}.require-badge{padding-left:9rpx;padding-right:9rpx}}

.footer-actions{display:flex;gap:13rpx;width:100%}.confirmation-page{padding-left:24rpx;padding-right:24rpx;padding-bottom:calc(155rpx + env(safe-area-inset-bottom));background:#f3fbf6}.confirmation-page .steps{margin-left:72rpx;margin-right:72rpx}.confirmation-page .step.current{background:linear-gradient(100deg,#23ae62,#11984c)}.confirmation-page .last-step{padding-right:20rpx}.review-card{background:white;border-radius:11rpx;padding:17rpx 21rpx;margin-bottom:17rpx}.review-heading{display:flex;align-items:center;justify-content:space-between;font-size:30rpx;font-weight:600;line-height:42rpx;margin-bottom:10rpx}.review-edit{display:flex;align-items:center;gap:7rpx;color:#18a457;font-size:26rpx;background:transparent;border-radius:0;padding:0;line-height:42rpx;font-weight:400}.preview-cover{height:269rpx;width:100%;border-radius:7rpx;display:block}.empty-cover{background:linear-gradient(115deg,#e1eee8,#f1f7f4);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12rpx;color:#7d9d90;font-size:26rpx}.preview-title{font-size:33rpx;font-weight:600;line-height:1.5;margin:10rpx 0 5rpx;overflow-wrap:anywhere}.preview-badges{display:flex;gap:11rpx;margin-bottom:13rpx}.preview-badges text{padding:4rpx 11rpx;border-radius:6rpx;font-size:27rpx;line-height:35rpx}.preview-fee{background:#fff0e4;color:#ef782f}.preview-state{background:#e8f7ee;color:#169c57}.preview-meta{display:flex;align-items:center;gap:16rpx;color:#58667d;font-size:27rpx;line-height:42rpx;margin:4rpx 0}.preview-meta>text{min-width:0;overflow-wrap:anywhere}.preview-meta .clock-icon{margin:0 3rpx;border-color:#164f41}.preview-organizer{display:flex;align-items:center;gap:13rpx;font-size:27rpx;color:#58667d;margin-top:8rpx}.organizer-avatar{width:35rpx;height:53rpx;border-radius:50%;flex-shrink:0}.avatar-empty{background:#eef4f1;display:flex;align-items:center;justify-content:center}.preview-description{display:block;white-space:pre-wrap;font-size:29rpx;line-height:1.5;color:#5c6980;overflow-wrap:anywhere}.review-detail{display:flex;align-items:flex-start;gap:22rpx;margin:7rpx 0}.review-detail>view:last-child{min-width:0;flex:1}.review-detail .clock-icon{margin:3rpx;border-color:#164f41}.review-label{display:block;font-size:27rpx;line-height:38rpx}.review-muted{display:block;color:#8a96ad;font-size:26rpx;line-height:36rpx;overflow-wrap:anywhere}.review-footer{display:block;padding:7rpx 32rpx calc(12rpx + env(safe-area-inset-bottom))}.review-agreement{display:flex;align-items:center;gap:8rpx;font-size:24rpx;margin-bottom:11rpx;line-height:42rpx}.review-footer .review-checkbox{width:23rpx;height:35rpx;line-height:30rpx;border:1rpx solid #9ebdaf;padding:0;flex:none;display:flex;align-items:center;justify-content:center;border-radius:50%;background:white}.review-footer .review-checkbox.checked{background:#1caa60;border-color:#1caa60}.review-footer .review-guidance{padding:0;color:#18a45c;background:transparent;font-size:23rpx;height:auto;line-height:42rpx;flex:none}.review-footer .draft-button{flex:1;background:#eaf6ee}.review-footer .next-button{flex:1;background:linear-gradient(110deg,#22b065,#159b4e)}.review-footer .next-button[disabled]{background:#dcece2;color:#82998c}
@media(max-width:360px){.confirmation-page .steps{margin-left:35rpx;margin-right:35rpx}.review-agreement{font-size:23rpx;gap:6rpx}.review-footer .review-guidance{font-size:21rpx}.review-detail{gap:16rpx}}

/* 微信模拟器验收尺寸：750rpx设计宽度，正文28rpx，触控区至少80rpx。 */
.activity-editor{padding-left:28rpx;padding-right:28rpx;padding-bottom:calc(150rpx + env(safe-area-inset-bottom));font-size:28rpx}.steps,.settings-page .steps,.confirmation-page .steps{margin-left:0;margin-right:0;gap:10rpx;height:80rpx;margin-bottom:20rpx}.step{font-size:28rpx;line-height:56rpx;padding:0 18rpx}.last-step{padding-right:18rpx}.step-line{min-width:12rpx}.form-card,.settings-card,.review-card{padding:22rpx 24rpx;margin-bottom:18rpx;border-radius:18rpx}.card-heading,.settings-heading,.review-heading{font-size:30rpx;line-height:44rpx;margin-bottom:14rpx}.helper{font-size:24rpx}.field{min-height:80rpx;height:80rpx;line-height:80rpx;font-size:28rpx}.icon-field input{font-size:28rpx;height:80rpx;line-height:80rpx}.activity-types{gap:16rpx}.type-option{gap:12rpx;padding:18rpx 16rpx;min-height:132rpx}.type-name{font-size:30rpx;white-space:normal}.type-note{font-size:24rpx;white-space:normal;letter-spacing:0;line-height:1.5}.radio-dot{width:30rpx;height:30rpx;margin-top:8rpx}.selected .radio-dot{border-width:9rpx}.format-toolbar{gap:24rpx;padding:0 18rpx;min-height:64rpx}.toolbar-note{font-size:22rpx}.description-input{height:180rpx;min-height:180rpx;font-size:28rpx}.event-times{gap:10rpx}.time-control{height:112rpx;padding:12rpx;gap:8rpx;font-size:24rpx}.time-copy{white-space:normal;line-height:1.5}.time-control:first-child::before{display:none}.end-time{padding-left:14rpx}.time-separator{font-size:26rpx}.icon-field{gap:16rpx}.field-note{font-size:24rpx;line-height:36rpx;margin-left:0;margin-top:10rpx}.two-column{grid-template-columns:minmax(0,1fr);gap:0}.two-column .form-card{padding:18rpx 24rpx}.two-column .field{height:80rpx;min-height:80rpx;line-height:80rpx}.deadline-control text{font-size:28rpx;letter-spacing:0}.contact-card{padding:20rpx 24rpx}.editor-footer,.settings-page .editor-footer{padding:16rpx 28rpx calc(16rpx + env(safe-area-inset-bottom))}.editor-footer button{height:84rpx;line-height:84rpx;font-size:28rpx;padding:0 16rpx}.footer-actions{gap:16rpx}.arrow{font-size:30rpx;margin-left:4rpx}.settings-options{grid-template-columns:minmax(0,1fr);gap:16rpx}.settings-option{height:80rpx;font-size:28rpx;gap:18rpx}.settings-option .radio-dot{width:30rpx;height:30rpx}.setting-value{display:flex;align-items:center;gap:20rpx}.setting-value>.helper{flex-shrink:0;width:110rpx;margin:0}.setting-input{flex:1;min-width:0;height:80rpx;font-size:28rpx}.setting-input input{font-size:28rpx}.settings-date{font-size:26rpx}.settings-date text{letter-spacing:0}.settings-description{font-size:28rpx}.settings-note{font-size:24rpx;line-height:1.5;margin-top:12rpx}.registration-switch{width:92rpx;height:52rpx;flex-shrink:0}.registration-switch view{width:48rpx;height:48rpx}.help-button{width:28rpx;height:28rpx;line-height:24rpx;font-size:22rpx}.questions-card .settings-heading{flex-wrap:wrap}.sorting-note{font-size:24rpx;margin-left:0;font-weight:400}.question-row{height:112rpx;margin-bottom:8rpx}.question-handle,.fixed-handle{width:58rpx;height:110rpx}.question-open{height:110rpx;gap:8rpx}.question-title{font-size:28rpx;line-height:40rpx;gap:8rpx}.question-subtitle{font-size:24rpx;line-height:36rpx}.require-badge{font-size:22rpx;line-height:30rpx;padding:2rpx 10rpx}.system-badge{font-size:22rpx;padding:4rpx 8rpx;margin-right:8rpx}.delete-question{width:42rpx;height:80rpx;margin-left:10rpx}.add-question-row{height:80rpx;font-size:28rpx}.notice-input textarea{font-size:26rpx;height:104rpx;min-height:104rpx}.notice-input>text{font-size:22rpx}.notice-input{padding-bottom:38rpx}.notice-unavailable{font-size:22rpx}.preview-cover{height:280rpx}.preview-title{font-size:32rpx}.preview-meta,.preview-organizer{font-size:28rpx;line-height:42rpx}.preview-description{font-size:28rpx;line-height:1.7}.preview-badges text{font-size:26rpx;line-height:34rpx}.organizer-avatar{width:56rpx;height:56rpx}.review-detail{gap:18rpx;margin:16rpx 0}.review-label{font-size:28rpx;line-height:42rpx}.review-muted{font-size:26rpx;line-height:40rpx}.review-agreement{font-size:24rpx;line-height:36rpx;flex-wrap:wrap}.review-footer .review-checkbox{width:36rpx;height:36rpx;line-height:34rpx}.review-footer .review-guidance{font-size:24rpx;line-height:36rpx;height:36rpx}.confirmation-page{padding-bottom:calc(210rpx + env(safe-area-inset-bottom))}.date-sheet .field{font-size:28rpx;height:80rpx;line-height:80rpx}.date-actions button,.save-question{font-size:28rpx;padding:20rpx}.date-sheet-title{font-size:30rpx}.question-form-label,.question-form-options,.close-question{font-size:28rpx}
.question-presets{display:flex;flex-wrap:wrap;gap:12rpx;margin:12rpx 0 24rpx}.preset-button,.phone-included{font-size:24rpx;line-height:36rpx;padding:12rpx 18rpx;border-radius:10rpx;background:#edf7f1;color:#1d654e}.phone-included{background:#f1f3f4;color:#738379}.question-history{border:1rpx solid #dbe8e0;border-radius:12rpx;margin:12rpx 0 20rpx;background:#f8fcfa}.history-heading{display:flex;align-items:center;justify-content:space-between;padding:8rpx 16rpx;font-size:24rpx;color:#657a70}.history-scroll{max-height:280rpx;height:280rpx}.history-item{display:flex;flex-wrap:wrap;align-items:center;gap:12rpx;width:100%;padding:16rpx;text-align:left;background:transparent;border-radius:0;border-top:1rpx solid #e4ede7;font-size:26rpx;line-height:1.5}.history-item>text:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.history-type{font-size:22rpx;color:#738379}.history-options{width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:22rpx;color:#738379}.history-action{background:transparent;color:#1d654e;font-size:24rpx;padding:10rpx 16rpx;line-height:36rpx}.history-state{display:block;padding:18rpx;font-size:24rpx;line-height:1.5;color:#738379}
.activity-image-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12rpx}.activity-image-preview{position:relative;height:170rpx;background:#eaf0ec;border-radius:10rpx;overflow:hidden}.activity-image-preview image{height:100%;width:100%}.activity-image-preview>text{position:absolute;top:6rpx;left:6rpx;background:#18583ede;color:white;font-size:20rpx;padding:3rpx 7rpx;border-radius:5rpx}.activity-image-add{height:170rpx;width:100%;border:1rpx dashed #bfd2c6;background:#f4f9f6;color:#286448;border-radius:10rpx;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:24rpx}.activity-image-add>text:first-child{font-size:40rpx}.activity-image-actions{display:flex;flex-wrap:wrap;justify-content:space-between;margin-top:8rpx;gap:2rpx}.activity-image-actions button{padding:10rpx 2rpx;background:transparent;font-size:22rpx;color:#286448;line-height:1.5}.image-rules{display:block;margin-top:18rpx;line-height:1.7}.image-warning{display:block;color:#b14e32;font-size:24rpx;margin-top:12rpx}
.review-question{display:flex;gap:12rpx;align-items:center;font-size:26rpx;margin-top:12rpx;overflow-wrap:anywhere}.question-required button{font-size:28rpx;min-width:112rpx;border:2rpx solid #c9d7d0;background:white;color:#52675b;padding:10rpx 18rpx;line-height:1.5}.question-required button.selected{color:#12643f;border-color:#16865c;background:#e8f5ee;font-weight:600}
.organization-field + .organization-field{margin-top:12rpx}
.choice-row{display:flex;align-items:center;gap:16rpx;margin-bottom:12rpx;font-size:26rpx}
.choice-row .field{flex:1;min-width:0;margin:0}
.scope-options { display: grid; gap: 12rpx; margin-top: 16rpx; }
.scope-options .settings-option { width: 100%; justify-content: flex-start; padding: 0 24rpx; }
.audience-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12rpx; }
.audience-option { display: flex; align-items: center; gap: 12rpx; width: 100%; min-height: 80rpx; padding: 12rpx 18rpx; border: 1rpx solid #dee8e2; border-radius: 12rpx; background: #fafcfb; color: #42594e; font-size: 27rpx; line-height: 1.4; }
.audience-option.chosen { border-color: #6a9d88; background: #eef6f1; color: #175f46; }
.audience-check { width: 28rpx; height: 28rpx; line-height: 28rpx; text-align: center; border: 1rpx solid #aabbb2; border-radius: 6rpx; background: #fff; font-size: 22rpx; }
.chosen .audience-check { background: #24785a; border-color: #24785a; color: #fff; }
.audience-other { margin-top: 14rpx; }
.editor-footer-error{flex-direction:column;gap:0}
.editor-footer .submit-error{margin:0 0 12rpx;padding:12rpx 16rpx;font-size:25rpx;line-height:1.5;overflow-wrap:anywhere}
.activity-editor.has-submit-error{padding-bottom:calc(270rpx + env(safe-area-inset-bottom))}
.confirmation-page.has-submit-error{padding-bottom:calc(330rpx + env(safe-area-inset-bottom))}
</style>
