import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { TranslocoPipe } from '@jsverse/transloco';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TranslatedPaginatorIntl } from '../../core/i18n/translated-paginator-intl';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { StaffTicket } from '../../core/support/support.models';
import { Flash, FlashPlace } from '../../core/ui/flash';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { Conversation } from './conversation';
import { PageError } from '../../core/ui/page-error';

export const LIST_POLL_MS = 30_000;

/** The three lists that look and work the same. */
export type Box = 'answer' | 'history' | 'admin';

export const BOX_PATHS: Record<Box, string> = {
  answer: '/support-queue/answer',
  history: '/support-queue/history',
  admin: '/admin/support',
};

/** Like mail: the tickets at the left, the open one at the right. On a phone one of the two. */
@Component({
  selector: 'app-support-desk-page',
  imports: [
    PageError,
    Conversation,
    FlashPlace,
    RouterLink,
    MatButtonModule,
    MatPaginatorModule,
    TranslocoPipe,
    LocalDatePipe,
  ],
  providers: [{ provide: MatPaginatorIntl, useClass: TranslatedPaginatorIntl }],
  templateUrl: './support-desk.page.html',
  styleUrl: './support-desk.page.scss',
})
export class SupportDeskPage implements OnInit {
  private readonly api = inject(StaffSupportApi);
  private readonly router = inject(Router);
  private readonly destroyed = inject(DestroyRef);
  private readonly flash = inject(Flash);
  private readonly focus = injectFocusAfterRender();

  readonly box = input.required<Box>();
  /** The open ticket. */
  readonly ticket = input<string>();

  protected readonly tickets = signal<StaffTicket[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly everybody = signal(false);
  protected readonly search = signal('');
  protected readonly page = signal({ page: 1, pageSize: 1, total: 0 });
  protected readonly path = computed(() => BOX_PATHS[this.box()]);
  /** The last question wins when two answers come in the other order. */
  private asked = 0;

  constructor() {
    effect(() => {
      this.box();
      this.tickets.set(null);
      void this.load();
    });
  }

  ngOnInit(): void {
    const timer = setInterval(
      () => document.hidden || void this.load(this.page().page),
      LIST_POLL_MS,
    );
    this.destroyed.onDestroy(() => clearInterval(timer));
  }

  protected find(event: Event, text: string): void {
    event.preventDefault();
    this.search.set(text.trim());
    void this.load();
  }

  protected show(everybody: boolean): void {
    this.everybody.set(everybody);
    void this.load();
  }

  protected turn(event: PageEvent): void {
    void this.load(event.pageIndex + 1);
  }

  /** The conversation has changed: the list says the same. */
  protected changed(): Promise<void> {
    return this.load(this.page().page);
  }

  /**
   * Answered and closed: the next one this person has already taken, or the bare list. A free one is not
   * opened by itself, because whoever opens it takes it from the others.
   */
  protected async done(id: string): Promise<void> {
    // The conversation that would say it is gone.
    this.flash.show('desk.closed', undefined, { here: true });
    await this.load();
    const next = this.tickets()?.find((t) => t.ticket.id !== id && t.mine);
    await this.router.navigate([this.path()], {
      queryParams: { ticket: next?.ticket.id },
    });
    // The next conversation takes the focus itself.
    if (!next) this.focus('h1');
  }

  protected async load(page = 1): Promise<void> {
    const asked = ++this.asked;
    try {
      const [items, total, pageSize] = await this.ask(page);
      if (asked === this.asked) {
        this.tickets.set(items);
        this.page.set({ page, pageSize, total });
        this.error.set(null);
      }
    } catch (e) {
      if (asked === this.asked) {
        this.error.set(supportErrorKey(e));
      }
    }
  }

  private async ask(page: number): Promise<[StaffTicket[], number, number]> {
    if (this.box() === 'history') {
      const found = await this.api.history({
        everybody: this.everybody(),
        search: this.search(),
        page,
      });
      return [found.items, found.total, found.pageSize];
    }
    const items = await (this.box() === 'admin' ? this.api.forAdmin() : this.api.waiting());
    return [items, items.length, Math.max(1, items.length)];
  }
}
