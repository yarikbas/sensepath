import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { AuthService } from '../auth/auth.service';
import { AssistantPanel } from './assistant-panel';
import { NextStep } from '../next-step/next-step';

describe('Assistant panel', () => {
  const next = { find: vi.fn() };

  async function open() {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: NextStep, useValue: next },
      ],
    });
    const panel = TestBed.inject(AssistantPanel);
    panel.open();
    panel.open();
    await settle();
    const all = document.querySelectorAll<HTMLElement>('[role=dialog]');
    expect(all.length).toBe(1);
    return all[0];
  }

  async function settle() {
    TestBed.tick();
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
  }

  async function ask(dialog: HTMLElement, text: string) {
    const input = dialog.querySelector<HTMLInputElement>('#assistant-question')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    dialog.querySelector<HTMLButtonElement>('button.ask')!.click();
    await settle();
  }

  const replyOf = (dialog: HTMLElement) => dialog.querySelector('.reply [role=status]')!;

  afterEach(() => TestBed.inject(MatDialog).closeAll());

  it('starts with the hint of the page and its questions', async () => {
    const dialog = await open();
    const hint = document.getElementById(dialog.getAttribute('aria-describedby')!)!;
    expect(hint.textContent).toContain('Звідси можна перейти');
    expect(dialog.querySelector('ul')?.textContent).toContain('З чого почати?');
    expect(replyOf(dialog).textContent?.trim()).toBe('');
  });

  it('answers a typed question in a status and links to the page', async () => {
    const dialog = await open();
    const status = replyOf(dialog);
    await ask(dialog, 'як прив’язати пристрій?');
    expect(replyOf(dialog)).toBe(status);
    expect(status.textContent).toContain('центральну кнопку');
    const link = dialog.querySelector<HTMLAnchorElement>('.reply a')!;
    expect(link.getAttribute('href')).toBe('/device');
    expect(link.textContent).toContain('Відкрити: Мій пристрій');
  });

  it('shows close questions, or the way to support, when it does not know', async () => {
    const dialog = await open();
    await ask(dialog, 'пакет і модель');
    expect(replyOf(dialog).textContent).toContain('Точної відповіді не знаю');
    expect(dialog.querySelectorAll('.reply button.question').length).toBeGreaterThan(0);

    await ask(dialog, 'яка погода');
    expect(replyOf(dialog).textContent).toContain('немає відповіді');
    expect(dialog.querySelector('.reply a')?.getAttribute('href')).toBe('/support');
    expect(dialog.querySelectorAll('.reply button.question').length).toBe(0);

    await ask(dialog, '  ');
    expect(replyOf(dialog).textContent).toContain('Спершу напишіть питання');
  });

  it('opens the answer right under the chosen question and closes it again', async () => {
    const dialog = await open();
    const button = dialog.querySelector<HTMLButtonElement>('button.question')!;
    const status = button.parentElement!.querySelector('[role=status]')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await settle();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(status.textContent).toContain('Потрібні два кроки');
    button.click();
    await settle();
    expect(status.textContent?.trim()).toBe('');
  });

  it('lists only the questions of the current mode, and answers the others', async () => {
    const dialog = await open();
    const all = dialog.querySelector('details')!;
    expect(all.textContent).toContain('Як під’єднати пристрій?');
    expect(all.textContent).not.toContain('Як навчити модель?');
    expect(all.textContent).not.toContain('Навчання моделей');
    await ask(dialog, 'як навчити модель?');
    expect(replyOf(dialog).textContent).toContain('в іншому режимі сайту: Помічник');
  });

  it('tells the next step', async () => {
    next.find.mockResolvedValue({ step: 'device', page: 'devices', path: '/device?part=connect' });
    const dialog = await open();
    dialog.querySelector<HTMLButtonElement>('button.next-step')!.click();
    TestBed.tick();
    expect(replyOf(dialog).textContent).toContain('Перевіряю');
    await settle();
    expect(replyOf(dialog).textContent).toContain('під’єднайте пристрій');
    expect(dialog.querySelector('.reply a')?.getAttribute('href')).toBe('/device?part=connect');
  });

  it('closes on the way to another page and moves the focus to its content', async () => {
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    document.body.appendChild(main);
    const dialog = await open();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await ask(dialog, 'як прив’язати пристрій?');
    dialog.querySelector<HTMLAnchorElement>('.reply a')!.click();
    await vi.waitFor(() => expect(document.activeElement).toBe(main));
    expect(document.querySelector('[role=dialog]')).toBeNull();
    main.remove();
  });
});
