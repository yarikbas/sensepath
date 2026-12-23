import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Choice, PAGES, choicesOf, titleOf } from '../../core/site-map/site-map';

/** Where a person can go from this page: a few links, each with one sentence about it. */
@Component({
  selector: 'app-choices',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <ul>
      @for (choice of choices(); track choice.id) {
        <li>
          @if (choice.path; as path) {
            <a [routerLink]="path">{{ choice.title | transloco }}</a>
          } @else {
            <button mat-stroked-button type="button" class="logout" (click)="logout()">
              {{ choice.title | transloco }}
            </button>
          }
          <p>{{ 'choices.' + choice.id | transloco }}</p>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      gap: 0.75rem;
      margin: 1.5rem 0;
      padding: 0;
      list-style: none;
    }
    li {
      padding: 0.75rem 1rem;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 12px;
    }
    a {
      display: inline-block;
      padding: 0.25rem 0;
      font-size: 1.25rem;
      font-weight: 600;
    }
    p {
      margin: 0.25rem 0 0;
    }
  `,
})
export class Choices {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly page = input.required<string>();

  protected readonly choices = computed(() =>
    choicesOf(this.auth, this.page()).map((id: Choice) => ({
      id,
      title: titleOf(id),
      path: id === 'logout' ? null : PAGES[id].path,
    })),
  );

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/');
  }
}
