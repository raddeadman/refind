import { createBrowserRouter } from 'react-router'

import { AppLayout } from '@/components/layout/app-layout'
import { RequireAuth } from '@/components/require-auth'
import { AdminCategoriesPage } from '@/pages/admin-categories'
import { AdminUsersPage } from '@/pages/admin-users'
import { AuthCallbackPage } from '@/pages/auth-callback'
import { CategoriesPage } from '@/pages/categories'
import { HomePage } from '@/pages/home'
import { ItemDetailPage } from '@/pages/item-detail'
import { LoginPage } from '@/pages/login'
import { MatchesPage } from '@/pages/matches'
import { MyReportsPage } from '@/pages/my-reports'
import { NotFoundPage } from '@/pages/not-found'
import { NotificationsPage } from '@/pages/notifications'
import { PlaceholderPage } from '@/pages/placeholder'
import { RegisterPage } from '@/pages/register'
import { ReportPage } from '@/pages/report'
import { SearchPage } from '@/pages/search'
import { StatisticsPage } from '@/pages/statistics'
import { VerifyEmailPage } from '@/pages/verify-email'

const staff = ['officer', 'admin'] as const

// Screens from proposal §6.1. Replace each PlaceholderPage as it is built.
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'categories', element: <CategoriesPage /> },

      // Habib – auth & claims
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      { path: 'verify-email', element: <VerifyEmailPage /> },
      { path: 'auth/callback', element: <AuthCallbackPage /> },
      {
        path: 'items/:id/claim',
        element: <RequireAuth><PlaceholderPage title="Claim this item" owner="Habib" milestone="M5" /></RequireAuth>,
      },
      {
        path: 'officer/claims',
        element: <RequireAuth roles={[...staff]}><PlaceholderPage title="Claim review queue" owner="Habib" milestone="M5" /></RequireAuth>,
      },
      {
        path: 'officer/claims/:id/handover',
        element: <RequireAuth roles={[...staff]}><PlaceholderPage title="Record handover" owner="Habib" milestone="M5" /></RequireAuth>,
      },

      // Faisal – items
      { path: 'search', element: <SearchPage /> },
      { path: 'items/:id', element: <ItemDetailPage /> },
      {
        path: 'report',
        element: <RequireAuth><ReportPage /></RequireAuth>,
      },
      {
        path: 'my-reports',
        element: <RequireAuth><MyReportsPage /></RequireAuth>,
      },
      {
        path: 'admin/categories',
        element: <RequireAuth roles={['admin']}><AdminCategoriesPage /></RequireAuth>,
      },

      // Abdullah – matching & admin
      {
        path: 'items/:id/matches',
        element: <RequireAuth><MatchesPage /></RequireAuth>,
      },
      {
        path: 'matches',
        element: <RequireAuth><MatchesPage /></RequireAuth>,
      },
      {
        path: 'notifications',
        element: <RequireAuth><NotificationsPage /></RequireAuth>,
      },
      {
        path: 'officer/statistics',
        element: <RequireAuth roles={[...staff]}><StatisticsPage /></RequireAuth>,
      },
      {
        path: 'admin/users',
        element: <RequireAuth roles={['admin']}><AdminUsersPage /></RequireAuth>,
      },

      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
