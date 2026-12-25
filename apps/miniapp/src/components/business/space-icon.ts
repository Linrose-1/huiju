import type { Space } from '@/services/api/types'

// The service has no community logo field. Keep a stable fallback for each name.
export function spaceIcon(name: string) {
  if (/读书|书友|学友|校友|教育/.test(name)) return '/static/self-ui/book.png'
  if (/商会|协会|企业|联盟/.test(name)) return '/static/self-ui/building.png'
  if (/摄影|光影|拍摄/.test(name)) return '/static/self-ui/camera.png'
  if (/徒步|登山|户外/.test(name)) return '/static/self-ui/hike.png'
  if (/创客|青年|创新/.test(name)) return '/static/self-ui/sparkle.png'
  if (/创业|创投|产业/.test(name)) return '/static/self-ui/cube.png'
  if (/运动|羽毛球|体育|俱乐部/.test(name)) return '/static/self-ui/event.png'
  return '/static/self-ui/leaf.png'
}

// Keep custom titles intact even when the name itself contains a middle dot.
export function spaceRole(space: Space) {
  if (!space.registered) return ''
  const [primary, ...other] = space.titleNames ?? space.titles?.map(text => text.replace(/^[^·]+·/, '')) ?? []
  if (!primary) return ''
  return other.length ? primary + ' · 兼任' + other.join('、') : primary
}
