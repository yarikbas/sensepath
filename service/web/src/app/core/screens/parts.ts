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
import { ErrorStateMatcher } from '@angular/material/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Narrator } from '../narrator/narrator';
import { OpenPage, PART } from '../site-map/site-map';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { Back } from './back';
import { More, Paged } from './more';

/** More ways to go are not remembered by ear. */
const MOST_PARTS = 5;
const FIELDS = 'input, textarea, select';

class AnsweredWrong implements ErrorStateMatcher {
  isErrorState(control: AbstractControl | null): boolean {
    return !!control && control.invalid && control.touched && control.dirty;
  }
}

/**
 * A page with one thing on the screen at a time. Its sections are marked with `appPart`: first there
 * is a list of their names, then the one that was chosen. With `steps` the parts are questions of a
 * form and follow one another; the page asks {@link next} before it sends the form.
 * All the parts stay in the document, hidden, so the page works with them as with any others.
 */
@Component({
  selector: 'app-parts',
  // Every press of "Next" sends the form, so its questions that nobody has seen are not wrong yet.
  providers: [{ provide: ErrorStateMatcher, useClass: AnsweredWrong }],
  host: { '[class.open]': 'isOpen()', '[class.first]': 'first()', '[class.steps]': 'steps()' },
  imports: [Icon, More, RouterLink, TranslocoPipe],
  template: `
    @if (now(); as part) {
      @if (steps() && isOpen()) {
        <p class="step" data-unsaid>
          {{ 'parts.step' | transloco: { number: index() + 1, count: parts().length } }}
          <span class="rail" aria-hidden="true">
            @for (part of parts(); track part; let i = $index) {
              @if (i > 0) {
                <b [class.passed]="i <= index()"></b>
              }
              <i [class.passed]="i < index()" [class.now]="i === index()"></i>
            }
          </span>
        </p>
      }
      @if (isQuestion()) {
        <h2
          class="question"
          tabindex="-1"
          [attr.aria-describedby]="part.control() ? null : 'part-' + part.id()"
        >
          {{ part.name() ?? (part.title() | transloco) }}
        </h2>
      }
    }
    <ng-content />
    @if (!steps() && !whole() && now() === null) {
      <ul class="choices">
        @for (part of listed.shown(); track part.id()) {
          <li>
            @if (part.icon(); as icon) {
              <app-icon [name]="icon" />
            }
            @if (part.path(); as path) {
              <a [routerLink]="path">{{ part.title() | transloco }}</a>
            } @else {
              <a
                [routerLink]="[]"
                [queryParams]="{ part: part.id() }"
                queryParamsHandling="merge"
                >{{ part.name() ?? (part.title() | transloco) }}</a
              >
            }
            @if (part.hint(); as hint) {
              <p>{{ hint }}</p>
            }
          </li>
        }
      </ul>
      <app-more [list]="listed" />
    }
  `,
})
export class Parts {
  private readonly page = inject(OpenPage);
  private readonly router = inject(Router);
  private readonly narrator = inject(Narrator);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly steps = input(false, { transform: booleanAttribute });
  /** All the parts at once, for those who see the whole page. */
  readonly whole = input(false, { transform: booleanAttribute });
  readonly parts = contentChildren(Part, { descendants: true });
  protected readonly listed = new Paged(
    computed(() => this.parts().filter((part) => !part.after())),
    MOST_PARTS,
  );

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
  /** One of several is on the screen, so its name is the title. */
  protected readonly isOpen = computed(
    () => !this.whole() && this.now() !== null && (!this.steps() || this.parts().length > 1),
  );
  /** Its name is asked above the field. */
  protected readonly isQuestion = computed(
    () => this.isOpen() && (this.steps() || !!this.now()?.after()),
  );
  readonly first = computed(() => this.steps() && this.index() === 0);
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
    if (this.whole()) {
      return undefined;
    }
    if (this.steps()) {
      return this.parts()[this.index() - 1]?.id();
    }
    return this.now() ? (this.now()?.after() ?? null) : undefined;
  }

  /** Goes on to the next question; true when there are no more and every answer fits. */
  next(): boolean {
    if (this.whole()) {
      return true;
    }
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

  /**
   * To the field of the question (or its words, when there is nothing to fill in), the name of the
   * part or, back in the list, to the part it was.
   */
  private focus(now: Part | null, left: Part | null): void {
    const heading = now?.element.querySelector<HTMLElement>('h2');
    const target = this.isQuestion()
      ? (now?.element.querySelector<HTMLElement>(FIELDS) ??
        this.element.querySelector<HTMLElement>('.question'))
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
  host: { '[id]': "'part-' + id()", '[hidden]': '!parts.whole() && parts.now() !== this' },
})
export class Part {
  protected readonly parts = inject(Parts);
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly id = input('', { alias: 'appPart' });
  /** Translation key of its name. */
  readonly title = input('', { alias: 'partTitle' });
  /** Its name when that is not a text of the site. */
  readonly name = input<string | null>(null, { alias: 'partName' });
  /** A sentence about it in the list. */
  readonly hint = input<string | null>(null, { alias: 'partHint' });
  /** A drawing next to its name in the list. */
  readonly icon = input<IconName | null>(null, { alias: 'partIcon' });
  /** The page that opens instead: its place is in this list, though it has an address of its own. */
  readonly path = input<string | null>(null, { alias: 'partPath' });
  /** The part it continues: such a one is not in the list, and "back" leads to that part. */
  readonly after = input<string | null>(null, { alias: 'partAfter' });
  /** The answer to the question, checked before the next one. */
  readonly control = input<AbstractControl | null>(null, { alias: 'partControl' });

  isWrong(): boolean {
    return this.control()?.invalid ?? false;
  }

  /** The error is shown and the cursor is in the field again. */
  showWrong(): void {
    this.control()?.markAllAsTouched();
    this.control()?.markAllAsDirty();
    this.element.querySelector<HTMLElement>(FIELDS)?.focus();
  }
}

/** What stands above the list of parts and goes away with it when one of them is open. */
@Directive({
  selector: '[appOverview]',
  host: { '[hidden]': '!parts.whole() && parts.now() !== null' },
})
export class Overview {
  protected readonly parts = inject(Parts);
}
