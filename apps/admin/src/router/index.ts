import { createRouter, createWebHistory } from 'vue-router'
import { allowedRoute, isMembershipApplicationsRoute, membershipApplicationsPath } from '../services/access'
import { refreshMembershipReviewAccess, session } from '../services/admin'

export { allowedRoute, isMembershipApplicationsRoute, membershipApplicationsPath } from '../services/access'

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(to, from, savedPosition) {
    if (to.path !== from.path && to.matched.some(record => record.meta.activityPage)) return savedPosition ?? { top: 0 }
  },
  routes: [
    // The public root should not fetch an analytics dashboard before the session check.
    { path: '/', redirect: () => allowedRoute('/login') ?? '/login' },
    { path: '/analytics', component: () => import('../modules/analytics/AnalyticsPage.vue') },
    { path: '/engagement', component: () => import('../modules/analytics/EngagementPage.vue') },
    { path: '/content', component: () => import('../modules/content/ContentPage.vue') },
    { path: '/advertising', component: () => import('../modules/advertising/AdvertisingPage.vue') },
    { path: '/community-openings', component: () => import('../modules/communities/OpeningsPage.vue') },
    { path: '/brand', component: () => import('../modules/brand/BrandPage.vue') },
    { path: '/legal', component: () => import('../modules/legal/LegalSettingsPage.vue'), meta: { title: '协议管理' } },
    { path: '/mcp-settings', component: () => import('../modules/mcp/McpSettingsPage.vue') },
    { path: '/membership-fees', component: () => import('../modules/membership/MembershipFeesPage.vue') },
    { path: membershipApplicationsPath, component: () => import('../modules/membership/MembershipApplicationsPage.vue'), meta: { membershipReview: true } },
    { path: '/office', component: () => import('../modules/communities/OfficePage.vue') },
    { path: '/login', component: () => import('../modules/auth/LoginPage.vue') },
    { path: '/password', component: () => import('../modules/auth/PasswordPage.vue') },
    { path: '/feedback', component: () => import('../modules/feedback/FeedbackPage.vue') },
    { path: '/activities', name: 'activity-list', component: () => import('../modules/activities/ActivitiesRoute.vue'), meta: { activityPage: true } },
    { path: '/activities/:id', name: 'activity-detail', component: () => import('../modules/activities/ActivityDetailPage.vue'), meta: { activityPage: true, title: '活动详情' } },
    { path: '/activities/:id/registrations', name: 'activity-registrations', component: () => import('../modules/activities/ActivityRegistrationsPage.vue'), meta: { activityPage: true, title: '报名名单' } },
    { path: '/circle', component: () => import('../modules/circle/CirclePage.vue') },
    { path: '/members', component: () => import('../modules/members/MembersPage.vue') },
    { path: '/accounts', component: () => import('../modules/accounts/AccountsPage.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/analytics' },
  ],
})
// App keeps business views hidden until the initial cookie check completes.
router.beforeEach(async to => {
  if (!session.initialized) return undefined
  if (session.account && isMembershipApplicationsRoute(to.path)) await refreshMembershipReviewAccess()
  return allowedRoute(to.path)
})
