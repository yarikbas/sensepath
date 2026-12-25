import {
  Component,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { Narrator } from '../narrator/narrator';
import { Screen } from './screen';

/** A person who listens remembers a few things at a time. */
const AT_ONCE = 4;

/** A long list shown a few things at a time; `app-more` below it turns to the next ones. */
export class Paged<T> {
  private readonly from = linkedSignal<readonly T[], number>({
    source: () => this.all(),
    // A change of the list (something was removed) leaves the person where they were.
    computation: (all, before) => {
      const from = before?.value ?? 0;
      return from < all.length ? from : Math.max(0, from - this.size);
    },
  });

  readonly shown = computed(() => this.all().slice(this.from(), this.from() + this.size));
  readonly isLong = computed(() => this.all().length > this.size);
  /** How many are left after the shown ones. */
  readonly left = computed(() => Math.max(0, this.all().length - this.from() - this.size));

  constructor(
    private readonly all: Signal<readonly T[]>,
    private readonly size = AT_ONCE,
  ) {}

  /** The next ones, and after the last ones the first again. */
  next(): void {
    this.from.update((from) => (this.left() > 0 ? from + this.size : 0));
  }
}

/** Put it right after the list. */
@Component({
  selector: 'app-more',
  imports: [MatButtonModule, TranslocoPipe],
  template: `
    @if (list().isLong()) {
      <button mat-stroked-button type="button" class="more" (click)="turn()">
        {{
          (list().left() > 0 ? 'parts.more' : 'parts.again') | transloco: { count: list().left() }
        }}
      </button>
    }
  `,
})
export class More {
  private readonly narrator = inject(Narrator);
  private readonly screen = inject(Screen);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly list = input.required<Paged<unknown>>();

  protected turn(): void {
    this.list().next();
    afterNextRender(() => this.tell(), { injector: this.injector });
  }

  /** The cursor goes to the first of the new things, and the keys of all of them are told. */
  private tell(): void {
    const first = this.element.previousElementSibling?.querySelector<HTMLElement>(
      'a, button, input, select',
    );
    if (first) {
      if (this.narrator.on()) {
        this.narrator.handle(first);
      }
      first.focus();
    }
    if (this.narrator.on()) {
      void this.narrator.say(this.screen.read(false));
    }
  }
}
