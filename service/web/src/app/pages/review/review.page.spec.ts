import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ReviewPage } from './review.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { AnnotatedImage, Dataset } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';

const dataset: Dataset = {
  id: 'd1',
  name: 'Кухня',
  description: null,
  status: 'InReview',
  classes: [
    { id: 'c1', key: 'keys', name: 'Ключі' },
    { id: 'c2', key: 'uah-500', name: '500 гривень' },
  ],
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
  reviewNote: null,
};

const images: AnnotatedImage[] = [
  {
    id: 'i1',
    fileName: 'a.jpg',
    downloadUrl: 'http://localhost:8080/catalog-images/datasets/d1/i1.clean?sig=1',
    width: 640,
    height: 480,
    boxes: [
      { classId: 'c1', x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
      { classId: 'c2', x: 0.5, y: 0.5, width: 0.25, height: 0.25 },
    ],
  },
  { id: 'i2', fileName: 'b.jpg', downloadUrl: null, width: 640, height: 480, boxes: [] },
];

describe('ReviewPage', () => {
  const api = { getDataset: vi.fn(), annotations: vi.fn(), approve: vi.fn(), reject: vi.fn() };

  async function setup() {
    Object.values(api).forEach((f) => f.mockReset());
    api.getDataset.mockResolvedValue(dataset);
    api.annotations.mockResolvedValue(images);
    await TestBed.configureTestingModule({
      imports: [ReviewPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    }).compileComponents();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ReviewPage);
    fixture.componentRef.setInput('id', 'd1');
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 5; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }
    fixture.detectChanges();
  }

  it('draws every box on its photo and describes it in words', async () => {
    const { el } = await setup();

    expect(el.querySelector('h1')?.textContent).toContain('Кухня');
    const boxes = [...el.querySelectorAll<HTMLElement>('.box')];
    expect(boxes.length).toBe(2);
    expect(boxes[0].style.left).toBe('10%');
    expect(boxes[0].style.top).toBe('20%');
    expect(boxes[0].style.width).toBe('30%');
    expect(boxes[0].style.height).toBe('40%');
    expect(boxes[0].textContent).toContain('Ключі');
    const first = el.querySelectorAll('.photos li')[0];
    expect(first.querySelector('img')?.getAttribute('alt')).toContain('Ключі, 500 гривень');
    expect(el.querySelectorAll('.photos li')[1].textContent).toContain('Нічого не позначено');
  });

  it('approves and returns to the queue', async () => {
    const { fixture, el, router } = await setup();
    api.approve.mockResolvedValue({ ...dataset, status: 'Ready' });

    el.querySelector<HTMLButtonElement>('button.approve[data-voice-confirm]')!.click();
    await settle(fixture);

    expect(api.approve).toHaveBeenCalledWith('d1');
    expect(router.navigate).toHaveBeenCalledWith(['/review']);
  });

  it('rejects only with a note for the owner', async () => {
    const { fixture, el, router } = await setup();
    api.reject.mockResolvedValue({ ...dataset, status: 'Labeling' });

    el.querySelector<HTMLButtonElement>('button.reject[data-voice-confirm]')!.click();
    fixture.detectChanges();
    expect(api.reject).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Напишіть, що виправити');

    const note = el.querySelector<HTMLTextAreaElement>('textarea')!;
    note.value = 'Рамки завеликі';
    note.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button.reject')!.click();
    await settle(fixture);

    expect(api.reject).toHaveBeenCalledWith('d1', 'Рамки завеликі');
    expect(router.navigate).toHaveBeenCalledWith(['/review']);
  });
});
