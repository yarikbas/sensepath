import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { LabelingPage } from './labeling.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { SITE_HOST } from '../../core/catalog/labeling-tool';
import { translocoTesting } from '../../../testing/i18n';

describe('LabelingPage', () => {
  const kitchen = { id: 'd1', name: 'Кухня', updatedAt: '2026-12-20T10:00:00Z', note: null };
  const hall = { ...kitchen, id: 'd2', name: 'Коридор', note: 'Обведіть парасольку' };
  const api = { labelingTasks: vi.fn(), getLabeling: vi.fn(), submitLabeling: vi.fn() };

  async function setup(tasks: unknown[], host = 'localhost') {
    Object.values(api).forEach((f) => f.mockReset());
    api.labelingTasks.mockResolvedValue(tasks);
    api.getLabeling.mockResolvedValue({ url: 'http://localhost:8090/p/1', done: 1, total: 3 });
    TestBed.configureTestingModule({
      imports: [LabelingPage, translocoTesting()],
      providers: [
        { provide: CatalogApi, useValue: api },
        { provide: SITE_HOST, useValue: host },
      ],
    });
    const fixture = TestBed.createComponent(LabelingPage);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r, 0));
      }
      fixture.detectChanges();
    };
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const submit = async () => {
      el.querySelector<HTMLButtonElement>('button.submit-labeling[data-voice-confirm]')!.click();
      await settle();
    };
    return { el, submit };
  }

  it('lists what waits for boxes with the progress, the link and the admin’s note', async () => {
    const { el } = await setup([kitchen, hall]);
    const tasks = el.querySelectorAll('.task');
    expect(tasks.length).toBe(2);
    expect(tasks[0].textContent).toContain('Розмічено 1 з 3');
    expect(tasks[0].querySelector('a')?.getAttribute('href')).toBe('http://localhost:8090/p/1');
    expect(tasks[0].querySelector('.review-note')).toBeNull();
    expect(tasks[1].textContent).toContain('Обведіть парасольку');
    expect(el.querySelector('.labeling-tunnel')).toBeNull();
  });

  it('explains on a public site why the link may not open', async () => {
    const { el } = await setup([kitchen], 'sensepath.example');
    expect(el.querySelector('.labeling-tunnel')).not.toBeNull();
  });

  it('sends a finished task for review and takes it off the list', async () => {
    const { el, submit } = await setup([kitchen]);
    api.submitLabeling.mockResolvedValue(undefined);
    await submit();
    expect(api.submitLabeling).toHaveBeenCalledWith('d1');
    expect(el.querySelector('.task')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Кухня');
    expect(el.textContent).toContain('Зараз розмічати нічого');
  });

  it('says how many photos are left', async () => {
    const { el, submit } = await setup([kitchen]);
    api.submitLabeling.mockRejectedValue(
      new HttpErrorResponse({
        status: 409,
        error: { code: 'LabelingIncomplete', done: 2, total: 3 },
      }),
    );
    await submit();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('лише 2 з 3');
    expect(el.querySelector('.progress')?.textContent).toContain('2 з 3');
  });
});
