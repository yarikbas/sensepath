import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Route, Router, Routes } from '@angular/router';
import { Area, keepsOnlyItems } from './core/auth/access';
import { areaGuard, authGuard, guestGuard } from './core/auth/auth.guards';
import { AuthService } from './core/auth/auth.service';
import { PAGES, PageId, START } from './core/site-map/site-map';
import { unsavedGuard } from './core/ui/unsaved';
import type { Box } from './pages/support-desk/support-desk.page';

/** With a device a person has items, not datasets; old links and bookmarks still work. */
const datasetsGuard: CanActivateFn = (route, state) =>
  inject(AuthService).isAuthenticated() && keepsOnlyItems(inject(AuthService))
    ? inject(Router).createUrlTree(['/device/model/items'])
    : areaGuard('datasets')(route, state);

/** Annotators and admins have a start page of their own. */
const startGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const start = auth.isAuthenticated() ? START[auth.mode()!] : undefined;
  return start ? inject(Router).createUrlTree([PAGES[start].path]) : true;
};

/** Helpers work with datasets of many things; a person with a device has items, one thing each. */
const forHelpers: CanMatchFn = () => !keepsOnlyItems(inject(AuthService));

const setForm = () => import('./pages/set-form/set-form.page').then((m) => m.SetFormPage);

const checkPhoto = () => import('./pages/check/check.page').then((m) => m.CheckPage);

const hub = () => import('./pages/hub/hub.page').then((m) => m.HubPage);

/** The team of support and the admins have the same page with different tickets. */
const desk = (page: PageId, access: Area, box: Box): Route => ({
  path: PAGES[page].path.slice(1),
  title: `pages.${page}`,
  canActivate: [areaGuard(access)],
  data: { box },
  loadComponent: () =>
    import('./pages/support-desk/support-desk.page').then((m) => m.SupportDeskPage),
});

export const routes: Routes = [
  {
    path: '',
    title: 'pages.home',
    canActivate: [startGuard],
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
    path: 'profile/voice',
    title: 'pages.siteVoice',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/site-voice/site-voice.page').then((m) => m.SiteVoicePage),
  },
  {
    path: 'device',
    title: 'pages.device',
    canActivate: [areaGuard('settings')],
    loadComponent: hub,
  },
  {
    path: 'device/community',
    title: 'pages.community',
    canActivate: [areaGuard('packages')],
    loadComponent: () => import('./pages/community/community.page').then((m) => m.CommunityPage),
  },
  {
    path: 'device/model',
    title: 'pages.model',
    canActivate: [areaGuard('packages')],
    loadComponent: hub,
  },
  {
    path: 'device/model/items',
    title: 'pages.items',
    canActivate: [areaGuard('settings')],
    loadComponent: () => import('./pages/items/items.page').then((m) => m.ItemsPage),
  },
  {
    path: 'device/model/add',
    title: 'pages.addItems',
    canActivate: [areaGuard('settings')],
    loadComponent: hub,
  },
  {
    path: 'device/model/add/provided',
    title: 'pages.provided',
    canActivate: [areaGuard('settings')],
    loadComponent: () => import('./pages/provided/provided.page').then((m) => m.ProvidedPage),
  },
  {
    path: 'datasets',
    title: 'pages.datasets',
    canActivate: [datasetsGuard],
    loadComponent: () =>
      import('./pages/dataset-list/dataset-list.page').then((m) => m.DatasetsPage),
  },
  {
    path: 'datasets/new',
    title: 'pages.datasetNew',
    canMatch: [forHelpers],
    canActivate: [areaGuard('starter')],
    loadComponent: setForm,
  },
  {
    path: 'datasets/:id/edit',
    title: 'pages.datasetEdit',
    canMatch: [forHelpers],
    canActivate: [areaGuard('starter')],
    loadComponent: setForm,
  },
  {
    path: 'datasets/new',
    title: 'pages.itemNew',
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
    title: 'pages.itemEdit',
    canActivate: [areaGuard('datasets')],
    loadComponent: () =>
      import('./pages/dataset-form/dataset-form.page').then((m) => m.DatasetFormPage),
  },
  {
    path: 'datasets/:id',
    title: 'pages.dataset',
    canMatch: [forHelpers],
    canActivate: [areaGuard('starter')],
    loadComponent: () => import('./pages/set/set.page').then((m) => m.SetPage),
  },
  {
    path: 'datasets/:id',
    title: 'pages.item',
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
    canActivate: [areaGuard('training')],
    loadComponent: () => import('./pages/models/models.page').then((m) => m.ModelsPage),
  },
  {
    path: 'models/:id',
    title: 'pages.trainedModel',
    canActivate: [areaGuard('models')],
    loadComponent: () => import('./pages/model/model.page').then((m) => m.ModelPage),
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
    canActivate: [areaGuard('trainingPlace')],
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
    path: 'support-queue/knowledge',
    title: 'pages.supportKnowledge',
    canActivate: [areaGuard('supportQueue')],
    loadComponent: () =>
      import('./pages/support-knowledge/support-knowledge.page').then(
        (m) => m.SupportKnowledgePage,
      ),
  },
  desk('supportAnswer', 'supportQueue', 'answer'),
  desk('supportHistory', 'supportQueue', 'history'),
  desk('adminSupport', 'admin', 'admin'),
  {
    path: 'admin',
    title: 'pages.admin',
    canActivate: [areaGuard('admin')],
    loadComponent: () => import('./pages/admin/admin.page').then((m) => m.AdminPage),
  },
  {
    path: 'admin/prices',
    title: 'pages.prices',
    canActivate: [areaGuard('admin')],
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./pages/prices/prices.page').then((m) => m.PricesPage),
  },
  {
    path: 'admin/models',
    title: 'pages.adminModels',
    canActivate: [areaGuard('admin')],
    loadComponent: () =>
      import('./pages/admin-models/admin-models.page').then((m) => m.AdminModelsPage),
  },
  {
    path: 'admin/statistics',
    title: 'pages.adminStats',
    canActivate: [areaGuard('admin')],
    loadComponent: () => import('./pages/statistics/statistics.page').then((m) => m.StatisticsPage),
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
    path: 'labeling/photo',
    title: 'pages.labelingPhoto',
    canActivate: [areaGuard('labeling')],
    loadComponent: checkPhoto,
  },
  {
    path: 'labeling/history',
    title: 'pages.labelingHistory',
    canActivate: [areaGuard('labeling')],
    loadComponent: () =>
      import('./pages/check-history/check-history.page').then((m) => m.CheckHistoryPage),
  },
  {
    path: 'labeling/history/:id',
    title: 'pages.labelingFix',
    canActivate: [areaGuard('labeling')],
    loadComponent: checkPhoto,
  },
  {
    path: '**',
    title: 'pages.notFound',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
