import { createBrowserRouter } from 'react-router'

import { AppLayout } from '@/components/layout/app-layout'
import { RequireAuth } from '@/components/require-auth'
import { AdminUsersPage } from '@/pages/admin-users'
import { AuthCallbackPage } from '@/pages/auth-callback'
import { CategoriesPage } from '@/pages/categories'
import { HomePage } from '@/pages/home'
import { LoginPage } from '@/pages/login'
import { MatchesPage } from '@/pages/matches'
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
      { path: 'items/:id', element: <PlaceholderPage title="Item detail" owner="Faisal" milestone="M7" /> },
      {
        path: 'report',
        element: <RequireAuth><ReportPage /></RequireAuth>,
      },
      {
        path: 'my-reports',
        element: <RequireAuth><PlaceholderPage title="My reports" owner="Faisal" milestone="M7" /></RequireAuth>,
      },
      {
        path: 'admin/categories',
        element: <RequireAuth roles={['admin']}><PlaceholderPage title="Manage categories" owner="Faisal" milestone="M7" /></RequireAuth>,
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
