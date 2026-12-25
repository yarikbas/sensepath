import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChildren,
  effect,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Narrator } from '../narrator/narrator';
import { OpenPage, PART } from '../site-map/site-map';
import { Back } from './back';

const FIELDS = 'input, textarea, select';

/**
 * A page with one thing on the screen at a time. Its sections are marked with `appPart`: first there
 * is a list of their names, then the one that was chosen. With `steps` the parts are questions of a
 * form and follow one another; the page asks {@link next} before it sends the form.
 * All the parts stay in the document, hidden, so the page works with them as with any others.
 */
@Component({
  selector: 'app-parts',
  host: { '[class.open]': 'now() !== null' },
  imports: [RouterLink, TranslocoPipe],
  template: `
    @if (steps() && parts().length > 1) {
      <p class="step">
        {{ 'parts.step' | transloco: { number: index() + 1, count: parts().length } }}
      </p>
      @if (now(); as part) {
        <h2 class="question" tabindex="-1">{{ part.title() | transloco }}</h2>
      }
    }
    <ng-content />
    @if (!steps() && now() === null) {
      <ul class="choices">
        @for (part of parts(); track part.id()) {
          <li>
            <a [routerLink]="[]" [queryParams]="{ part: part.id() }">{{
              part.title() | transloco
            }}</a>
          </li>
        }
      </ul>
    }
  `,
})
export class Parts {
  private readonly page = inject(OpenPage);
  private readonly router = inject(Router);
  private readonly narrator = inject(Narrator);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly steps = input(false, { transform: booleanAttribute });
  readonly parts = contentChildren(Part, { descendants: true });

  /** The address is changed a moment later than the person has answered. */
  private readonly chosen = linkedSignal(() => this.page.part());

  readonly now = computed(() => {
    const parts = this.parts();
    const found = parts.findIndex((part) => part.id() === this.chosen());
    if (!this.steps()) {
      return parts[found] ?? null;
    }
    // After a reload the earlier questions have lost their answers.
    const missed = parts.slice(0, Math.max(0, found)).find((part) => part.isWrong());
    return missed ?? parts[Math.max(0, found)] ?? null;
  });
  protected readonly index = computed(() => this.parts().indexOf(this.now()!));
  /** The next press sends the form. */
  readonly last = computed(() => this.index() === this.parts().length - 1);

  constructor() {
    inject(DestroyRef).onDestroy(inject(Back).opened(this));
    const injector = inject(Injector);
    let before: Part | null | undefined;
    effect(() => {
      const now = this.now();
      const left = before;
      before = this.parts().length > 0 ? now : undefined;
      // What was pressed is hidden now. Where the site reads itself, the reader moves the focus.
      if (left !== undefined && left !== now && !this.narrator.on()) {
        afterNextRender(() => this.focus(now, left), { injector });
      }
    });
  }

  earlier(): string | null | undefined {
    if (this.steps()) {
      return this.parts()[this.index() - 1]?.id();
    }
    return this.now() ? null : undefined;
  }

  /** Goes on to the next question; true when there are no more and every answer fits. */
  next(): boolean {
    const now = this.now();
    if (now?.isWrong()) {
      now.showWrong();
      return false;
    }
    if (!this.last()) {
      this.open(this.parts()[this.index() + 1].id());
      return false;
    }
    const wrong = this.parts().find((part) => part.isWrong());
    if (wrong) {
      wrong.showWrong();
      this.open(wrong.id());
    }
    return !wrong;
  }

  /** To the field of the question, the name of the part or, back in the list, to the part it was. */
  private focus(now: Part | null, left: Part | null): void {
    const heading = now?.element.querySelector<HTMLElement>('h2');
    const target = this.steps()
      ? now?.element.querySelector<HTMLElement>(FIELDS)
      : (heading ??
        this.element.querySelector<HTMLElement>(`.choices a[href*="${PART}=${left?.id()}"]`));
    if (target && target === heading) {
      heading.tabIndex = -1;
    }
    target?.focus();
  }

  open(id: string | null): void {
    this.chosen.set(id);
    void this.router.navigate([], { queryParams: { [PART]: id }, queryParamsHandling: 'merge' });
  }
}

/** One thing on a page: a section or a question of a form. */
@Directive({
  selector: '[appPart]',
  host: { '[hidden]': 'parts.now() !== this' },
})
export class Part {
  protected readonly parts = inject(Parts);
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly id = input.required<string>({ alias: 'appPart' });
  /** Translation key of its name. */
  readonly title = input.required<string>({ alias: 'partTitle' });
  /** The answer to the question, checked before the next one. */
  readonly control = input<AbstractControl | null>(null, { alias: 'partControl' });

  isWrong(): boolean {
    return this.control()?.invalid ?? false;
  }

  /** The error is shown and the cursor is in the field again. */
  showWrong(): void {
    this.control()?.markAllAsTouched();
    this.element.querySelector<HTMLElement>(FIELDS)?.focus();
  }
}
