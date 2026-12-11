import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/handover/materials', name: 'handover-materials', component: () => import('@/views/MaterialDesk.vue') },
    { path: '/handover/desk', name: 'handover-desk', component: () => import('@/views/HandoverDesk.vue') },
    { path: '/handover/published', name: 'handover-published', component: () => import('@/views/PublishedMaterial.vue') },
    { path: '/handover/posting/:materialId', name: 'posting-draft', component: () => import('@/views/PostingDraft.vue'), meta: { bare: true } },
    { path: '/handover/audit', name: 'handover-audit', component: () => import('@/views/HandoverAudit.vue') },
    { path: '/handover/review', name: 'receipt-review', component: () => import('@/views/ReceiptReview.vue') },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
