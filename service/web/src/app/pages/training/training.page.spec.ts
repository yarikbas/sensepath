import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { TrainingPage } from './training.page';
import { TrainingApi } from '../../core/training/training-api';
import { TrainableDataset, TrainingJob, TrainingPlace } from '../../core/training/training.models';
import { JOB } from '../../../testing/training';
import { translocoTesting } from '../../../testing/i18n';

const READY: TrainableDataset = {
  id: 'd1',
  name: 'Гроші',
  labels: ['uah-100', 'uah-500'],
  imageCount: 20,
  annotationCount: 31,
  readyAt: '2026-12-10T09:00:00Z',
};

describe('TrainingPage', () => {
  const api = { datasets: vi.fn(), jobs: vi.fn(), start: vi.fn(), place: vi.fn() };

  async function setup(
    datasets: TrainableDataset[],
    jobs: TrainingJob[],
    place: TrainingPlace | null = 'RemoteServer',
  ) {
    api.place.mockReset();
    if (place) {
      api.place.mockResolvedValue(place);
    } else {
      api.place.mockRejectedValue(new Error('boom'));
    }
    api.datasets.mockReset().mockResolvedValue(datasets);
    api.jobs.mockReset().mockResolvedValue(jobs);
    api.start.mockReset();
    await TestBed.configureTestingModule({
      imports: [TrainingPage, translocoTesting()],
      providers: [provideRouter([]), { provide: TrainingApi, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(TrainingPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists ready datasets and the jobs with their progress', async () => {
    const { el } = await setup([READY], [JOB]);

    expect(el.textContent).toContain('Гроші');
    expect(el.textContent).toContain('Фото: 20, рамок: 31, класів: 2');
    const job = el.querySelector<HTMLAnchorElement>('a.job')!;
    expect(job.getAttribute('href')).toBe('/training/jobs/j1');
    expect(job.textContent).toContain('Гривні');
    expect(el.textContent).toContain('Триває навчання · епоха 2 з 10');
  });

  it('starts training of a named model and opens the job', async () => {
    const { fixture, el } = await setup([READY], []);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.start.mockResolvedValue({ ...JOB, id: 'j9' });

    const epochs = el.querySelector<HTMLInputElement>('input[type=number]')!;
    expect(epochs.value).toBe('100');
    epochs.value = '30';
    epochs.dispatchEvent(new Event('input'));
    const name = el.querySelector<HTMLInputElement>('input.name')!;
    expect(name.value).toBe('Гроші');
    name.value = ' Гривні для крамниці ';
    name.dispatchEvent(new Event('input'));
    const purpose = el.querySelector('select')!;
    expect([...purpose.options].map((o) => o.text.trim())).toContain('Для двору');
    purpose.value = 'Shop';
    purpose.dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('button.start')!.click();
    await fixture.whenStable();

    expect(api.start).toHaveBeenCalledWith('d1', {
      name: 'Гривні для крамниці',
      purpose: 'Shop',
      epochs: 30,
    });
    expect(navigate).toHaveBeenCalledWith(['/training/jobs', 'j9']);
  });

  it('refuses epochs outside 1..300 without calling the service', async () => {
    const { fixture, el } = await setup([READY], []);

    const epochs = el.querySelector<HTMLInputElement>('input[type=number]')!;
    epochs.value = '1000';
    epochs.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button.start')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.start).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('від 1 до 300');
  });

  it('explains a refusal from the service', async () => {
    const { fixture, el } = await setup([READY], []);
    api.start.mockRejectedValue(
      new HttpErrorResponse({ status: 409, error: { code: 'AlreadyTraining' } }),
    );

    el.querySelector<HTMLButtonElement>('button.start')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')!.textContent).toContain('вже навчається');
  });

  it('says what to do when nothing is ready', async () => {
    const { el } = await setup([], []);

    expect(el.textContent).toContain('Немає перевірених датасетів');
  });

  it('says where the training will run and links to the choice', async () => {
    const { el } = await setup([READY], [], 'OwnComputer');

    const place = el.querySelector('.place')!;
    expect(place.textContent).toContain('на вашому комп’ютері');
    expect(place.querySelector('a')!.getAttribute('href')).toBe('/settings/training');
  });

  it('still lists the datasets when the place cannot be read', async () => {
    const { el } = await setup([READY], [], null);

    expect(el.textContent).toContain('Гроші');
    expect(el.querySelector('.place')).toBeNull();
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('keeps the button focusable while the training starts, and starts it once', async () => {
    const { fixture, el } = await setup([READY], []);
    let refuse: (e: unknown) => void = () => undefined;
    api.start.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    const button = el.querySelector<HTMLButtonElement>('button.start')!;

    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    refuse(new HttpErrorResponse({ status: 503 }));
    await fixture.whenStable();

    expect(api.start).toHaveBeenCalledTimes(1);
  });
});
