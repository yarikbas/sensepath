import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { JobPage, TRAINING_POLL_MS } from './job.page';
import { TrainingApi } from '../../core/training/training-api';
import { TrainingJob } from '../../core/training/training.models';
import { JOB } from '../../../testing/training';
import { Confirm } from '../../core/ui/confirm';
import { translocoTesting } from '../../../testing/i18n';

describe('JobPage', () => {
  const api = { job: vi.fn(), cancel: vi.fn() };
  const confirm = { ask: vi.fn() };

  async function setup(...answers: TrainingJob[]) {
    api.job.mockReset();
    for (const a of answers) {
      api.job.mockResolvedValueOnce(a);
    }
    api.job.mockResolvedValue(answers[answers.length - 1]);
    api.cancel.mockReset();
    confirm.ask.mockReset().mockResolvedValue(true);
    await TestBed.configureTestingModule({
      imports: [JobPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: TrainingApi, useValue: api },
        { provide: Confirm, useValue: confirm },
        { provide: TRAINING_POLL_MS, useValue: 10 },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(JobPage);
    fixture.componentRef.setInput('id', 'j1');
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows progress and every epoch as a table next to the chart', async () => {
    const { fixture, el } = await setup(JOB);
    fixture.destroy();

    expect(el.querySelector('h1')!.textContent).toContain('Гривні');
    const bar = el.querySelector('progress')!;
    expect(bar.value).toBeCloseTo(0.2);
    expect(el.textContent).toContain('local-gtx1050');
    const rows = el.querySelectorAll('table tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[1].textContent).toContain('25');
    expect(el.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    // Up to three hundred rows: only for those who ask for them.
    expect(el.querySelector('table')!.closest('details')!.open).toBe(false);
    expect(el.querySelector('.badge')!.textContent).toContain('Триває навчання');
    expect(el.textContent).toContain('Навчено на 20%');
    expect(el.textContent).toContain('Прохід 2 із 10');
  });

  it('keeps refreshing while the job runs and stops when it ends', async () => {
    const done: TrainingJob = {
      ...JOB,
      status: 'Succeeded',
      epoch: 10,
      progress: 1,
      modelId: 'm1',
      metrics: { map50: 0.82, map50To95: 0.51, precision: 0.9, recall: 0.75, f1: 0.82 },
    };
    const { fixture, el } = await setup(JOB, done);

    await vi.waitFor(() => expect(api.job).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));
    fixture.detectChanges();

    expect(api.job).toHaveBeenCalledTimes(2);
    const numbers = [...el.querySelectorAll('.facts > div')].map((f) => f.textContent!.trim());
    expect(numbers[0]).toMatch(/називає правильно\s*90%/);
    expect(numbers[1]).toMatch(/знаходить\s*75%/);
    // Nothing is going on any more.
    expect(el.querySelector('progress')).toBeNull();
    expect(el.querySelector<HTMLAnchorElement>('a.model')!.getAttribute('href')).toBe('/models/m1');
    expect(el.querySelector('button.cancel')).toBeNull();
  });

  it('cancels a running job', async () => {
    const { fixture, el } = await setup(JOB);
    api.cancel.mockResolvedValue({ ...JOB, status: 'Cancelled' });

    el.querySelector<HTMLButtonElement>('button.cancel')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.destroy();

    expect(api.cancel).toHaveBeenCalledWith('j1');
    expect(el.textContent).toContain('Скасовано');
  });

  it('stays cancelled when an older answer comes late, and keeps the focus on the button', async () => {
    const { fixture, el } = await setup(JOB);
    let answerLate!: (job: TrainingJob) => void;
    api.job.mockReturnValue(new Promise<TrainingJob>((r) => (answerLate = r)));
    await vi.waitFor(() => expect(api.job).toHaveBeenCalledTimes(2));
    let cancelled!: (job: TrainingJob) => void;
    api.cancel.mockReturnValue(new Promise<TrainingJob>((r) => (cancelled = r)));

    const button = el.querySelector<HTMLButtonElement>('button.cancel')!;
    button.click();
    await vi.waitFor(() => expect(api.cancel).toHaveBeenCalledOnce());
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    cancelled({ ...JOB, status: 'Cancelled' });
    await fixture.whenStable();
    answerLate(JOB);
    await new Promise((r) => setTimeout(r, 30));
    fixture.detectChanges();

    expect(el.querySelector('.badge')!.textContent).toContain('Скасовано');
    expect(api.cancel).toHaveBeenCalledOnce();
  });

  it('keeps training when the second question is answered with no', async () => {
    const { fixture, el } = await setup(JOB);
    confirm.ask.mockResolvedValue(false);

    el.querySelector<HTMLButtonElement>('button.cancel')!.click();
    await fixture.whenStable();
    fixture.destroy();

    expect(confirm.ask).toHaveBeenCalledOnce();
    expect(api.cancel).not.toHaveBeenCalled();
  });

  it('shows why a job failed', async () => {
    const { el } = await setup({
      ...JOB,
      status: 'Failed',
      error: 'RuntimeError: CUDA out of memory',
    });

    expect(el.querySelector('[role=alert]')!.textContent).toContain('CUDA out of memory');
  });

  it.each([
    ['NoSignOfLife', 'понад добу не виходив на зв’язок'],
    ['NobodyTookIt', 'за тиждень'],
    ['ComputerDisconnected', 'від’єднали'],
  ])('explains %s in plain words', async (error, words) => {
    const { el } = await setup({ ...JOB, status: 'Failed', error });

    const alert = el.querySelector('[role=alert]')!.textContent!;
    expect(alert).toContain(words);
    expect(alert).not.toContain(error);
  });

  it('gives plain advice when there is no technical reason to show', async () => {
    const { el } = await setup({ ...JOB, status: 'Failed', error: null });

    const alert = el.querySelector('[role=alert]')!.textContent!;
    expect(alert).toContain('Навчання не вдалося. Спробуйте ще раз.');
    expect(alert).not.toContain('Причина');
  });

  it('says to start the program when the job waits for the own computer', async () => {
    const waiting: TrainingJob = { ...JOB, status: 'Queued', worker: null, place: 'OwnComputer' };
    const { fixture, el } = await setup(waiting);
    fixture.destroy();

    expect(el.textContent).toContain('Чекає на ваш комп’ютер');
  });

  it('starts from its heading, not from the top of the site, and only once', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const { fixture, el } = await setup(JOB, JOB, JOB);
    host.append(el);
    // The heading appears after the answer, so the page is opened again inside the document.
    fixture.componentInstance.ngOnInit();
    await vi.waitFor(() => expect(document.activeElement).toBe(el.querySelector('h1')));

    const back = host.appendChild(document.createElement('button'));
    back.focus();
    const calls = api.job.mock.calls.length;
    await vi.waitFor(() => expect(api.job.mock.calls.length).toBeGreaterThan(calls + 1));
    expect(document.activeElement).toBe(back);
    fixture.destroy();
    host.remove();
  });
});
