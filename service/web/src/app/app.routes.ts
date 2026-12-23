import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/auth/auth.guards';
import { unsavedGuard } from './core/ui/unsaved';

export const routes: Routes = [
  {
    path: '',
    title: 'pages.home',
    loadComponent: () => import('./pages/home/home.page').then((m) => m.HomePage),
  },
  {
    path: 'login',
    title: 'pages.login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    title: 'pages.register',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/register/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'set-password',
    title: 'pages.setPassword',
    loadComponent: () =>
      import('./pages/set-password/set-password.page').then((m) => m.SetPasswordPage),
  },
  {
    path: 'profile',
    title: 'pages.profile',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/profile/profile.page').then((m) => m.ProfilePage),
  },
  {
    path: 'datasets',
    title: 'pages.datasets',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/dataset-list/dataset-list.page').then((m) => m.DatasetsPage),
  },
  {
    path: 'datasets/new',
    title: 'pages.datasetNew',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/dataset-form/dataset-form.page').then((m) => m.DatasetFormPage),
  },
  {
    path: 'datasets/starter',
    title: 'pages.starter',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/starter/starter.page').then((m) => m.StarterPage),
  },
  {
    path: 'datasets/:id/edit',
    title: 'pages.datasetEdit',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/dataset-form/dataset-form.page').then((m) => m.DatasetFormPage),
  },
  {
    path: 'datasets/:id',
    title: 'pages.dataset',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/dataset/dataset.page').then((m) => m.DatasetPage),
  },
  {
    path: 'training',
    title: 'pages.training',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/training/training.page').then((m) => m.TrainingPage),
  },
  {
    path: 'training/jobs/:id',
    title: 'pages.trainingJob',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/job/job.page').then((m) => m.JobPage),
  },
  {
    path: 'models',
    title: 'pages.models',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/models/models.page').then((m) => m.ModelsPage),
  },
  {
    path: 'settings',
    title: 'pages.settings',
    canActivate: [authGuard],
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
  },
  {
    path: 'settings/training',
    title: 'pages.trainingPlace',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/training-place/training-place.page').then((m) => m.TrainingPlacePage),
  },
  {
    path: 'devices',
    title: 'pages.devices',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/devices/devices.page').then((m) => m.DevicesPage),
  },
  {
    path: 'packages',
    title: 'pages.packages',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/packages/packages.page').then((m) => m.PackagesPage),
  },
  {
    path: 'billing',
    title: 'pages.billing',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/billing/billing.page').then((m) => m.BillingPage),
  },
  {
    path: 'billing/test-payment',
    title: 'pages.testPayment',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/test-payment/test-payment.page').then((m) => m.TestPaymentPage),
  },
  {
    path: 'support',
    title: 'pages.support',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/support/support.page').then((m) => m.SupportPage),
  },
  {
    path: 'support/:id',
    title: 'pages.ticket',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/ticket/ticket.page').then((m) => m.TicketPage),
  },
  {
    path: 'support-queue',
    title: 'pages.supportQueue',
    canActivate: [roleGuard('support', 'admin')],
    loadComponent: () =>
      import('./pages/support-queue/support-queue.page').then((m) => m.SupportQueuePage),
  },
  {
    path: 'admin',
    title: 'pages.admin',
    canActivate: [roleGuard('admin')],
    loadComponent: () => import('./pages/admin/admin.page').then((m) => m.AdminPage),
  },
  {
    path: 'admin/users',
    title: 'pages.adminUsers',
    canActivate: [roleGuard('admin', 'support')],
    loadComponent: () =>
      import('./pages/admin-users/admin-users.page').then((m) => m.AdminUsersPage),
  },
  {
    path: 'review',
    title: 'pages.reviewQueue',
    canActivate: [roleGuard('admin')],
    loadComponent: () =>
      import('./pages/review-list/review-list.page').then((m) => m.ReviewListPage),
  },
  {
    path: 'review/:id',
    title: 'pages.review',
    canActivate: [roleGuard('admin')],
    loadComponent: () => import('./pages/review/review.page').then((m) => m.ReviewPage),
  },
  {
    path: '**',
    title: 'pages.notFound',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
