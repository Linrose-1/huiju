import type { CircleInboxItem } from '@/services/api/types'
import { navigate, routes } from '@/services/navigation'

export const circleNoticeLabels: Record<CircleInboxItem['kind'], string> = {
  comment: '新评论',
  reply: '新回复',
  friend_request: '好友申请',
  intent: '合作意向',
}

export function openCircleNotice(item: CircleInboxItem) {
  if (item.kind === 'friend_request') {
    navigate(routes.friendRequests + '?requestId=' + encodeURIComponent(item.id))
  } else if (item.postId) {
    const query = 'id=' + encodeURIComponent(item.postId) + '&noticeId=' + encodeURIComponent(item.id)
    if (item.kind === 'intent' && item.intentId) {
      navigate(routes.circleIntents + '?' + query + '&intentId=' + encodeURIComponent(item.intentId))
    } else if ((item.kind === 'comment' || item.kind === 'reply') && item.commentId) {
      navigate(routes.circleDetail + '?' + query + '&commentId=' + encodeURIComponent(item.commentId))
    }
  }
}

const pendingReads = new Set<Promise<unknown>>()

export async function markCircleNoticeRead(write: () => Promise<unknown>): Promise<void> {
  const request = write()
  pendingReads.add(request)
  try { await request }
  finally { pendingReads.delete(request) }
}

// A target can finish marking after the user has already returned to the unread list.
export function waitForCircleNoticeReads() {
  return Promise.allSettled(pendingReads)
}
