import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { TRAININGS_POLL_MS, TrainingPage } from './training.page';
import { TrainingApi } from '../../core/training/training-api';
import {
  Computer,
  TrainableDataset,
  TrainingJob,
  TrainingPlace,
} from '../../core/training/training.models';
import { JOB, LAPTOP } from '../../../testing/training';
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
  const api = {
    datasets: vi.fn(),
    jobs: vi.fn(),
    start: vi.fn(),
    place: vi.fn(),
    choosePlace: vi.fn(),
    computers: vi.fn(),
  };

  async function setup(
    datasets: TrainableDataset[],
    jobs: TrainingJob[],
    place: TrainingPlace | null = 'RemoteServer',
    computers: Computer[] = [LAPTOP],
    from?: string,
  ) {
    api.place.mockReset();
    if (place) {
      api.place.mockResolvedValue(place);
    } else {
      api.place.mockRejectedValue(new Error('boom'));
    }
    api.choosePlace.mockReset().mockResolvedValue(undefined);
    api.computers.mockReset().mockResolvedValue(computers);
    api.datasets.mockReset().mockResolvedValue(datasets);
    api.jobs.mockReset().mockResolvedValue(jobs);
    api.start.mockReset();
    await TestBed.configureTestingModule({
      imports: [TrainingPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: TrainingApi, useValue: api },
        { provide: TRAININGS_POLL_MS, useValue: 20 },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TrainingPage);
    fixture.componentRef.setInput('dataset', from);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists ready datasets and the jobs with their progress', async () => {
    const { el } = await setup([READY], [JOB]);

    expect(el.textContent).toContain('Гроші');
    expect(el.textContent).toMatch(/20.*2/);
    const job = el.querySelector<HTMLAnchorElement>('a.job')!;
    expect(job.getAttribute('href')).toBe('/training/jobs/j1');
    expect(job.textContent).toContain('Гривні');
    expect(job.textContent).toContain('20%');
  });

  it('starts training of a named model and opens the job', async () => {
    const { fixture, el } = await setup([READY], []);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.start.mockResolvedValue({ ...JOB, id: 'j9' });

    const epochs = el.querySelector<HTMLInputElement>('input[type=number]')!;
    expect(epochs.value).toBe('100');
    epochs.value = '30';
    epochs.dispatchEvent(new Event('input'));
    const name = el.querySelector<HTMLInputElement>('input[name=name]')!;
    expect(name.value).toBe('Гроші');
    name.value = ' Гривні для крамниці ';
    name.dispatchEvent(new Event('input'));
    const purpose = el.querySelector<HTMLSelectElement>('select[name=purpose]')!;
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

  it('does not take another dataset instead of the one the person came from', async () => {
    const { fixture, el } = await setup([READY], [], 'RemoteServer', [LAPTOP], 'd7');
    expect(el.querySelector('.not-yet')!.textContent).toContain('ще готується');
    expect(el.querySelector<HTMLInputElement>('input[name=name]')!.value).toBe('');
    el.querySelector<HTMLButtonElement>('button.start')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.start).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Виберіть датасет');

    api.datasets.mockResolvedValue([READY, { ...READY, id: 'd7', name: 'Кухня' }]);
    await new Promise((r) => setTimeout(r, 60));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.not-yet')).toBeNull();
    expect(el.querySelector<HTMLSelectElement>('select[name=dataset]')!.value).toBe('d7');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('follows the trainings that are not over', async () => {
    const { fixture, el } = await setup([READY], [JOB]);
    api.jobs.mockResolvedValue([{ ...JOB, status: 'Succeeded' }]);
    await new Promise((r) => setTimeout(r, 60));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.job .badge.ok')).not.toBeNull();
    const calls = api.jobs.mock.calls.length;
    await new Promise((r) => setTimeout(r, 60));
    expect(api.jobs).toHaveBeenCalledTimes(calls);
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

    expect(el.textContent).toContain('Немає готових датасетів');
  });

  it('trains where the person chooses, and remembers it', async () => {
    const { fixture, el } = await setup([READY], []);
    api.start.mockResolvedValue(JOB);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(el.querySelector<HTMLInputElement>('input[value=RemoteServer]')!.checked).toBe(true);

    el.querySelector<HTMLInputElement>('input[value=OwnComputer]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.own a')!.getAttribute('href')).toBe('/settings/training');
    el.querySelector<HTMLButtonElement>('button.start')!.click();
    await fixture.whenStable();
    expect(api.choosePlace).toHaveBeenCalledWith('OwnComputer');
  });

  it('says that no own computer is connected yet', async () => {
    const { fixture, el } = await setup([READY], [], 'OwnComputer', []);
    await fixture.whenStable();
    expect(el.querySelector('.own')!.textContent!.trim().length).toBeGreaterThan(30);
  });

  it('still lists the datasets when the place cannot be read', async () => {
    const { el } = await setup([READY], [], null);

    expect(el.textContent).toContain('Гроші');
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
