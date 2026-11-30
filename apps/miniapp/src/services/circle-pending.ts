import { API_BASE_URL } from '@/services/api/environment'

export function circlePendingKey(kind: 'comment' | 'intent', memberId: string | undefined, postId: string) {
  return memberId && postId ? `huiju:circle-pending:${API_BASE_URL}:${memberId}:${postId}:${kind}` : ''
}
