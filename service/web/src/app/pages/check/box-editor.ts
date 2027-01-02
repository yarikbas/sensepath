import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  CORNERS,
  Corner,
  Point,
  Rect,
  isBigEnough,
  moved,
  rectBetween,
  stretched,
} from '../../core/catalog/box-math';
import { Box, DatasetClass } from '../../core/catalog/catalog.models';

/** How far an arrow key goes: one hundredth of the photo. */
const STEP = 0.01;

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -STEP, y: 0 },
  ArrowRight: { x: STEP, y: 0 },
  ArrowUp: { x: 0, y: -STEP },
  ArrowDown: { x: 0, y: STEP },
};

/** What the pointer that is pressed now does. */
type Drag =
  | { kind: 'draw'; from: Point }
  | { kind: 'move'; index: number; from: Point; box: Box }
  | { kind: 'stretch'; index: number; corner: Corner; box: Box };

/**
 * A photo with boxes on it. A box is drawn by dragging over the photo with a mouse or a finger, moved by
 * dragging it, stretched by its corners. On the keyboard: arrows move the box, with Shift they change its
 * size, Delete removes it.
 */
@Component({
  selector: 'app-box-editor',
  imports: [TranslocoPipe],
  templateUrl: './box-editor.html',
  styleUrl: './box-editor.scss',
})
export class BoxEditor {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly src = input.required<string>();
  readonly width = input.required<number>();
  readonly height = input.required<number>();
  readonly classes = input.required<DatasetClass[]>();
  /** New boxes are of this class. */
  readonly classId = input.required<string>();
  readonly alt = input.required<string>();
  readonly boxes = model.required<Box[]>();
  readonly failed = output<void>();

  protected readonly corners = CORNERS;
  protected readonly selected = signal<number | null>(null);
  protected readonly loaded = signal(false);
  protected readonly drawn = signal<Rect | null>(null);
  private readonly drag = signal<Drag | null>(null);
  protected readonly dragging = computed(() => this.drag() !== null);

  protected name(box: Box): string {
    return this.classes().find((c) => c.id === box.classId)?.name ?? '';
  }

  /** The colour of a class: the same one on the photo and in the list next to it. */
  protected colour(classId: string): number {
    return this.classes().findIndex((c) => c.id === classId) % 6;
  }

  protected percent(value: number): string {
    return `${value * 100}%`;
  }

  /** A box in the middle, for those who cannot drag. */
  add(): void {
    this.boxes.update((all) => [
      ...all,
      { classId: this.classId(), x: 0.3, y: 0.3, width: 0.4, height: 0.4 },
    ]);
    this.select(this.boxes().length - 1);
  }

  protected remove(index: number): void {
    this.boxes.update((all) => all.filter((_, i) => i !== index));
    this.selected.set(null);
    this.host.nativeElement.querySelector<HTMLElement>('.stage')?.focus();
  }

  protected press(event: PointerEvent): void {
    if (event.button !== 0 || this.drag()) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('.remove')) {
      return;
    }
    const stage = event.currentTarget as HTMLElement;
    const from = this.pointOf(event, stage);
    const index = Number(target.closest<HTMLElement>('.box')?.dataset['index'] ?? -1);
    const corner = target.dataset['corner'] as Corner | undefined;
    // The finger may leave the photo and still draws.
    stage.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    if (index < 0) {
      this.selected.set(null);
      this.drag.set({ kind: 'draw', from });
      return;
    }
    this.select(index);
    const box = this.boxes()[index];
    this.drag.set(
      corner ? { kind: 'stretch', index, corner, box } : { kind: 'move', index, from, box },
    );
  }

  protected drags(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag) {
      return;
    }
    const to = this.pointOf(event, event.currentTarget as HTMLElement);
    switch (drag.kind) {
      case 'draw':
        this.drawn.set(rectBetween(drag.from, to));
        break;
      case 'move':
        this.change(drag.index, moved(drag.box, to.x - drag.from.x, to.y - drag.from.y));
        break;
      case 'stretch':
        this.change(drag.index, stretched(drag.box, drag.corner, to));
    }
  }

  protected release(): void {
    const drawn = this.drawn();
    if (this.drag()?.kind === 'draw' && drawn && isBigEnough(drawn)) {
      this.boxes.update((all) => [...all, { ...drawn, classId: this.classId() }]);
      this.select(this.boxes().length - 1);
    }
    this.cancel();
  }

  protected cancel(): void {
    this.drag.set(null);
    this.drawn.set(null);
  }

  protected key(event: KeyboardEvent, index: number): void {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.remove(index);
      return;
    }
    const step = ARROWS[event.key];
    if (!step || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    const box = this.boxes()[index];
    this.change(
      index,
      event.shiftKey
        ? stretched(box, 'se', {
            x: box.x + box.width + step.x,
            y: box.y + box.height + step.y,
          })
        : moved(box, step.x, step.y),
    );
  }

  private change(index: number, to: Rect): void {
    this.boxes.update((all) => all.map((b, i) => (i === index ? { ...b, ...to } : b)));
  }

  private select(index: number): void {
    this.selected.set(index);
    // The box may only appear with the next render.
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`.box[data-index="${index}"]`)
        ?.focus({ preventScroll: true }),
    );
  }

  private pointOf(event: PointerEvent, stage: HTMLElement): Point {
    const r = stage.getBoundingClientRect();
    return { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height };
  }
}
