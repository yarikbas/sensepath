import { TestBed } from '@angular/core/testing';
import { SupportApi } from '../../core/support/support-api';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { Confirm } from '../../core/ui/confirm';
import { translocoTesting } from '../../../testing/i18n';
import { SupportKnowledgePage } from './support-knowledge.page';

describe('SupportKnowledgePage', () => {
  const staff = {
    addQuestion: vi.fn(),
    changeQuestion: vi.fn(),
    removeQuestion: vi.fn(),
    quickReplies: vi.fn(),
    addQuickReply: vi.fn(),
    changeQuickReply: vi.fn(),
    removeQuickReply: vi.fn(),
  };
  const support = { questions: vi.fn() };
  const confirm = { ask: vi.fn() };

  async function setup() {
    Object.values(staff).forEach((f) => f.mockReset().mockResolvedValue({}));
    support.questions
      .mockReset()
      .mockResolvedValue([
        { id: 'q1', language: 'uk', question: 'Мовчить?', answer: 'Увімкніть.' },
      ]);
    staff.quickReplies.mockResolvedValue([{ id: 'r1', title: 'Перезапуск', text: 'Вимкніть.' }]);
    confirm.ask.mockReset().mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [SupportKnowledgePage, translocoTesting()],
      providers: [
        { provide: StaffSupportApi, useValue: staff },
        { provide: SupportApi, useValue: support },
        { provide: Confirm, useValue: confirm },
      ],
    });
    const fixture = TestBed.createComponent(SupportKnowledgePage);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const save = async (title: string, text: string) => {
      el.querySelector<HTMLInputElement>('.edit input')!.value = title;
      el.querySelector<HTMLTextAreaElement>('.edit textarea')!.value = text;
      el.querySelector('.edit')!.dispatchEvent(new Event('submit'));
      await settle();
    };
    return { el, press, save };
  }

  it('shows the frequent questions first and adds one', async () => {
    const { el, press, save } = await setup();
    expect(support.questions).toHaveBeenCalledWith('uk');
    expect(el.querySelector('[data-entry=q1]')?.textContent).toContain('Увімкніть.');
    await press('.add');
    expect(document.activeElement).toBe(el.querySelector('.edit input'));
    await save(' Як зарядити? ', 'Кабелем.');
    expect(staff.addQuestion).toHaveBeenCalledWith({
      language: 'uk',
      question: 'Як зарядити?',
      answer: 'Кабелем.',
    });
    expect(el.querySelector('.edit')).toBeNull();
    expect(el.querySelector('[role=status]')?.textContent).toContain('Збережено');
  });

  it('changes a question in its place', async () => {
    const { press, save } = await setup();
    await press('[data-entry=q1] .change');
    await save('Мовчить?', 'Натисніть кнопку.');
    expect(staff.changeQuestion).toHaveBeenCalledWith({
      id: 'q1',
      language: 'uk',
      question: 'Мовчить?',
      answer: 'Натисніть кнопку.',
    });
  });

  it('asks for both fields', async () => {
    const { el, press, save } = await setup();
    await press('.add');
    await save('Щось', '  ');
    expect(staff.addQuestion).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
  });

  it('leaves the complaint behind when another section is opened', async () => {
    const { el, press, save } = await setup();
    await press('.add');
    await save('Щось', '  ');
    await press('[data-kind=replies]');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('keeps ready replies too', async () => {
    const { el, press, save } = await setup();
    await press('[data-kind=replies]');
    expect(el.querySelector('[data-entry=r1]')?.textContent).toContain('Вимкніть.');
    await press('[data-entry=r1] .change');
    await save('Перезапуск', 'Вимкніть і ввімкніть.');
    expect(staff.changeQuickReply).toHaveBeenCalledWith({
      id: 'r1',
      title: 'Перезапуск',
      text: 'Вимкніть і ввімкніть.',
    });
    await press('.add');
    await save('Дякуємо', 'Дякуємо за лист.');
    expect(staff.addQuickReply).toHaveBeenCalledWith({
      title: 'Дякуємо',
      text: 'Дякуємо за лист.',
    });
  });

  it('removes only after a question', async () => {
    const { press } = await setup();
    confirm.ask.mockResolvedValueOnce(false);
    await press('[data-entry=q1] .remove');
    expect(staff.removeQuestion).not.toHaveBeenCalled();
    await press('[data-entry=q1] .remove');
    expect(staff.removeQuestion).toHaveBeenCalledWith('q1');
  });
});
