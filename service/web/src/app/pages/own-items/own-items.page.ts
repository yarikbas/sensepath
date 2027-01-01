import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { More, Paged } from '../../core/screens/more';
import { Thing, Things } from '../../core/things/things';
import { FlashPlace } from '../../core/ui/flash';
import { Icon } from '../../core/ui/icon';
import { PageError } from '../../core/ui/page-error';

/** The things of the person, whatever configurations they are in (`/items`). */
@Component({
  selector: 'app-own-items-page',
  imports: [PageError, FlashPlace, Icon, More, RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'pages.items' | transloco }}</h1>
    <p class="intro">{{ 'items.intro' | transloco }}</p>
    <app-flash />
    @if (error(); as e) {
      <app-page-error [error]="e" [loaded]="!!own()" />
    }
    @if (own(); as list) {
      @if (list.length === 0) {
        <p class="empty">{{ 'items.empty' | transloco }}</p>
      }
      <ul class="choices own">
        @for (t of shown.shown(); track t.id) {
          <li>
            @if (t.photo; as photo) {
              <span class="photo seen"><img [src]="photo" alt="" /></span>
            } @else {
              <app-icon [name]="t.state === 'any' || t.state === 'collected' ? 'group' : 'photo'" />
            }
            <a [routerLink]="['/items', t.id]">{{ t.name }}</a>
            <p>{{ 'items.state.' + t.state | transloco }}</p>
          </li>
        }
      </ul>
      <app-more [list]="shown" />
      <a [matButton]="list.length === 0 ? 'filled' : 'outlined'" routerLink="/items/new">
        <app-icon name="add" />{{ 'pages.itemNew' | transloco }}
      </a>
    } @else if (!error()) {
      <p data-unsaid data-loading>{{ 'common.loading' | transloco }}</p>
    }
  `,
})
export class OwnItemsPage implements OnInit {
  private readonly things = inject(Things);

  protected readonly own = signal<readonly Thing[] | null>(null);
  protected readonly shown = new Paged(computed(() => this.own() ?? []));
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.own.set((await this.things.load()).own);
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }
}
