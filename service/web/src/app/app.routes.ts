import { inject } from '@angular/core';
import { ResolveFn, Routes } from '@angular/router';
import { keepsOnlyItems } from './core/auth/access';
import { areaGuard, authGuard, guestGuard } from './core/auth/auth.guards';
import { AuthService } from './core/auth/auth.service';
import { unsavedGuard } from './core/ui/unsaved';

const itemsTitle =
  (items: string, datasets: string): ResolveFn<string> =>
  () =>
    keepsOnlyItems(inject(AuthService)) ? items : datasets;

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
    path: 'confirm',
    title: 'pages.confirm',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/confirm/confirm.page').then((m) => m.ConfirmPage),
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
    path: 'profile/delete',
    title: 'pages.deleteAccount',
    // Stays open when the account and the session are gone, to say so.
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/profile/delete-account.page').then((m) => m.DeleteAccountPage),
  },
  {
    path: 'datasets',
    title: itemsTitle('pages.items', 'pages.datasets'),
    canActivate: [areaGuard('datasets')],
    loadComponent: () =>
      import('./pages/dataset-list/dataset-list.page').then((m) => m.DatasetsPage),
  },
  {
    path: 'datasets/new',
    title: itemsTitle('pages.itemNew', 'pages.datasetNew'),
    canActivate: [areaGuard('datasets')],
    loadComponent: () =>
      import('./pages/dataset-form/dataset-form.page').then((m) => m.DatasetFormPage),
  },
  {
    path: 'datasets/starter',
    title: 'pages.starter',
    canActivate: [areaGuard('starter')],
    loadComponent: () => import('./pages/starter/starter.page').then((m) => m.StarterPage),
  },
  {
    path: 'datasets/:id/edit',
    title: itemsTitle('pages.itemEdit', 'pages.datasetEdit'),
    canActivate: [areaGuard('datasets')],
    loadComponent: () =>
      import('./pages/dataset-form/dataset-form.page').then((m) => m.DatasetFormPage),
  },
  {
    path: 'datasets/:id',
    title: itemsTitle('pages.item', 'pages.dataset'),
    canActivate: [areaGuard('datasets')],
    loadComponent: () => import('./pages/dataset/dataset.page').then((m) => m.DatasetPage),
  },
  {
    path: 'training',
    title: 'pages.training',
    canActivate: [areaGuard('training')],
    loadComponent: () => import('./pages/training/training.page').then((m) => m.TrainingPage),
  },
  {
    path: 'training/jobs/:id',
    title: 'pages.trainingJob',
    canActivate: [areaGuard('training')],
    loadComponent: () => import('./pages/job/job.page').then((m) => m.JobPage),
  },
  {
    path: 'models',
    title: 'pages.models',
    canActivate: [areaGuard('models')],
    loadComponent: () => import('./pages/models/models.page').then((m) => m.ModelsPage),
  },
  {
    path: 'settings',
    title: 'pages.settings',
    canActivate: [areaGuard('settings')],
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
  },
  {
    path: 'settings/mode',
    title: 'pages.mode',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/mode/mode.page').then((m) => m.ModePage),
  },
  {
    path: 'settings/training',
    title: 'pages.trainingPlace',
    canActivate: [areaGuard('training')],
    loadComponent: () =>
      import('./pages/training-place/training-place.page').then((m) => m.TrainingPlacePage),
  },
  {
    path: 'devices',
    title: 'pages.devices',
    canActivate: [areaGuard('devices')],
    loadComponent: () => import('./pages/devices/devices.page').then((m) => m.DevicesPage),
  },
  {
    path: 'packages',
    title: 'pages.packages',
    canActivate: [areaGuard('packages')],
    loadComponent: () => import('./pages/packages/packages.page').then((m) => m.PackagesPage),
  },
  {
    path: 'billing',
    title: 'pages.billing',
    canActivate: [areaGuard('billing')],
    loadComponent: () => import('./pages/billing/billing.page').then((m) => m.BillingPage),
  },
  {
    path: 'billing/test-payment',
    title: 'pages.testPayment',
    canActivate: [areaGuard('billing')],
    loadComponent: () =>
      import('./pages/test-payment/test-payment.page').then((m) => m.TestPaymentPage),
  },
  {
    path: 'support',
    title: 'pages.support',
    canActivate: [areaGuard('support')],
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
    canActivate: [areaGuard('supportQueue')],
    loadComponent: () =>
      import('./pages/support-queue/support-queue.page').then((m) => m.SupportQueuePage),
  },
  {
    path: 'admin',
    title: 'pages.admin',
    canActivate: [areaGuard('admin')],
    loadComponent: () => import('./pages/admin/admin.page').then((m) => m.AdminPage),
  },
  {
    path: 'admin/users',
    title: 'pages.adminUsers',
    canActivate: [areaGuard('users')],
    loadComponent: () =>
      import('./pages/admin-users/admin-users.page').then((m) => m.AdminUsersPage),
  },
  {
    path: 'labeling',
    title: 'pages.labeling',
    canActivate: [areaGuard('labeling')],
    loadComponent: () => import('./pages/labeling/labeling.page').then((m) => m.LabelingPage),
  },
  {
    path: 'review',
    title: 'pages.reviewQueue',
    canActivate: [areaGuard('review')],
    loadComponent: () =>
      import('./pages/review-list/review-list.page').then((m) => m.ReviewListPage),
  },
  {
    path: 'review/:id',
    title: 'pages.review',
    canActivate: [areaGuard('review')],
    loadComponent: () => import('./pages/review/review.page').then((m) => m.ReviewPage),
  },
  {
    path: '**',
    title: 'pages.notFound',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
