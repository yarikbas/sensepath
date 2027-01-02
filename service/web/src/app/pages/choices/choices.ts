import { Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Choice, PAGES, choicesOf, titleOf } from '../../core/site-map/site-map';
import { Icon } from '../../core/ui/icon';
import { IconName } from '../../core/ui/icons';

const PICTURES: Partial<Record<Choice, IconName>> = {
  register: 'signUp',
  login: 'signIn',
  configurations: 'configurations',
  items: 'thing',
  device: 'device',
  support: 'support',
  profile: 'person',
  billing: 'pay',
  mode: 'mode',
  siteVoice: 'volume',
  deleteAccount: 'remove',
  logout: 'logout',
  datasets: 'photo',
  training: 'training',
  models: 'box',
};

/** Where a person can go from this page: a few links, each with one sentence about it. */
@Component({
  selector: 'app-choices',
  imports: [Icon, RouterLink, TranslocoPipe],
  template: `
    <ul class="choices" [class.leading]="leading()">
      @for (choice of choices(); track choice.id) {
        <li>
          @if (choice.picture; as picture) {
            <app-icon [name]="picture" />
          }
          @if (choice.path; as path) {
            <a [routerLink]="path">{{ choice.title | transloco }}</a>
          } @else {
            <button type="button" class="logout" (click)="logout()">
              {{ choice.title | transloco }}
            </button>
          }
          <p class="intro">{{ 'choices.' + choice.id | transloco }}</p>
        </li>
      }
    </ul>
  `,
})
export class Choices {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly page = input.required<string>();
  /** The first of them is the main thing on the page. */
  readonly leading = input(false, { transform: booleanAttribute });

  protected readonly choices = computed(() =>
    choicesOf(this.auth, this.page()).map((id: Choice) => ({
      id,
      title: titleOf(id),
      picture: PICTURES[id],
      path: id === 'logout' ? null : PAGES[id].path,
    })),
  );

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/');
  }
}
