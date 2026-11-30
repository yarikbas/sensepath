import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';

/** Target of the link in the confirmation letter: /confirm-email?userId=…&token=… */
@Component({
  selector: 'app-confirm-email-page',
  imports: [RouterLink, TranslocoPipe],
  template: `
    <h1>{{ 'pages.confirmEmail' | transloco }}</h1>
    @switch (state()) {
      @case ('working') {
        <p role="status">{{ 'auth.confirming' | transloco }}</p>
      }
      @case ('failed') {
        <p class="form-error" role="alert">{{ 'auth.confirmFailed' | transloco }}</p>
        <a routerLink="/login">{{ 'nav.login' | transloco }}</a>
      }
    }
  `,
})
export class ConfirmEmailPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly i18n = inject(TranslocoService);

  protected readonly state = signal<'working' | 'failed'>('working');

  async ngOnInit(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const userId = params.get('userId');
    const token = params.get('token');
    if (!userId || !token) {
      this.state.set('failed');
      return;
    }
    try {
      await this.auth.confirmEmail(userId, token);
      void this.announcer.announce(this.i18n.translate('auth.confirmed'));
      await this.router.navigateByUrl('/');
    } catch {
      this.state.set('failed');
    }
  }
}
