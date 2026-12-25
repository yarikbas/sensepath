import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Box } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';
import { BoxEditor } from './box-editor';

@Component({
  imports: [BoxEditor],
  template: `<app-box-editor
    src="data:,"
    [width]="200"
    [height]="100"
    [classes]="classes"
    [classId]="classId()"
    alt="Фото"
    [(boxes)]="boxes"
  />`,
})
class Host {
  readonly classes = [
    { id: 'c1', key: 'cup', name: 'Чашка' },
    { id: 'c2', key: 'spoon', name: 'Ложка' },
  ];
  readonly classId = signal('c1');
  readonly boxes = signal<Box[]>([]);
}

describe('BoxEditor', () => {
  async function setup(boxes: Box[] = []) {
    TestBed.configureTestingModule({ imports: [Host, translocoTesting()] });
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.boxes.set(boxes);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    await fixture.whenStable();
    const stage = el.querySelector<HTMLElement>('.stage')!;
    stage.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100);
    const send = (type: string, target: Element, x: number, y: number) =>
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }),
      );
    const drag = async (target: Element, from: [number, number], to: [number, number]) => {
      send('pointerdown', target, ...from);
      send('pointermove', stage, ...to);
      send('pointerup', stage, ...to);
      await fixture.whenStable();
    };
    const key = async (options: KeyboardEventInit) => {
      el.querySelector('.box')!.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options }),
      );
      await fixture.whenStable();
    };
    const box = (index = 0) => {
      const b = host.boxes()[index];
      return [b.classId, ...[b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100))];
    };
    return { el, host, fixture, stage, drag, key, box };
  }

  const CUP: Box = { classId: 'c1', x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

  it('draws a box of the chosen thing', async () => {
    const { host, fixture, stage, drag, box, el } = await setup();
    host.classId.set('c2');
    await fixture.whenStable();
    await drag(stage, [100, 80], [20, 10]);
    expect(box()).toEqual(['c2', 10, 10, 40, 70]);
    expect(el.querySelector('.box')!.getAttribute('aria-label')).toBe('Ложка, рамка 1');
  });

  it('takes a click for nothing', async () => {
    const { host, stage, drag } = await setup();
    await drag(stage, [50, 50], [51, 50]);
    expect(host.boxes()).toEqual([]);
  });

  it('moves a box and stretches it by a corner', async () => {
    const { el, drag, box } = await setup([CUP]);
    await drag(el.querySelector('.box')!, [60, 30], [80, 40]);
    expect(box()).toEqual(['c1', 30, 30, 40, 40]);
    await drag(el.querySelector('.corner.se')!, [140, 70], [180, 90]);
    expect(box()).toEqual(['c1', 30, 30, 60, 60]);
  });

  it('works from the keyboard', async () => {
    const { host, key, box } = await setup([CUP]);
    await key({ key: 'ArrowRight' });
    await key({ key: 'ArrowDown', shiftKey: true });
    expect(box()).toEqual(['c1', 21, 20, 40, 41]);
    await key({ key: 'Delete' });
    expect(host.boxes()).toEqual([]);
  });

  it('removes a box with its button', async () => {
    const { el, host } = await setup([CUP]);
    el.querySelector<HTMLButtonElement>('button.remove')!.click();
    expect(host.boxes()).toEqual([]);
  });
});
