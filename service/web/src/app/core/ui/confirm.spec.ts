import { TestBed } from '@angular/core/testing';
import { Confirm } from './confirm';
import { translocoTesting } from '../../../testing/i18n';

describe('Confirm', () => {
  const question = {
    title: 'dataset.confirmDeletePhoto',
    params: { name: 'чашка.jpg' },
    text: 'common.cannotUndo',
    action: 'dataset.confirm',
  };

  async function ask() {
    return opened((confirm) => confirm.ask(question));
  }

  async function opened<T>(open: (confirm: Confirm) => Promise<T>) {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const answer = open(TestBed.inject(Confirm));
    await vi.waitFor(() => expect(document.querySelector('[role=alertdialog]')).not.toBeNull());
    TestBed.tick();
    return { answer, dialog: document.querySelector('[role=alertdialog]')! };
  }

  it('names what will happen and starts on the safe button', async () => {
    const { answer, dialog } = await ask();

    expect(dialog.textContent).toContain('Видалити фото чашка.jpg?');
    expect(dialog.textContent).toContain('Цю дію не можна скасувати');
    const describedBy = dialog.getAttribute('aria-describedby')!;
    expect(document.getElementById(describedBy)?.textContent).toContain('не можна скасувати');
    // jsdom has no layout, so the dialog cannot move the focus itself; the mark is what it looks for.
    expect(dialog.querySelector('[cdkFocusInitial]')).toBe(dialog.querySelector('button.refuse'));

    dialog.querySelector<HTMLButtonElement>('button.refuse')!.click();
    expect(await answer).toBe(false);
  });

  it('marks what cannot be taken back and calls the safe answer by what it does', async () => {
    const { dialog } = await opened((confirm) => confirm.ask({ ...question, danger: 'removes' }));
    const [keep, remove] = dialog.querySelectorAll('button');
    expect(keep.textContent).toContain('Ні, залишити');
    expect(remove.classList).toContain('danger');
    expect(remove.querySelector('app-icon')).not.toBeNull();
  });

  it('answers yes only after the action button', async () => {
    const { answer, dialog } = await ask();
    dialog.querySelector<HTMLButtonElement>('button.accept')!.click();
    expect(await answer).toBe(true);
  });

  function pressEscape() {
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    Object.defineProperty(escape, 'keyCode', { value: 27 });
    document.body.dispatchEvent(escape);
  }

  it('takes Escape as no', async () => {
    const { answer } = await ask();
    pressEscape();
    expect(await answer).toBe(false);
  });

  it('starts on the action when the other answer is harmless too, and tells Escape from both', async () => {
    const choose = (confirm: Confirm) =>
      confirm.choose({ ...question, action: 'common.save', refuse: 'common.doNotSave' });
    const first = await opened(choose);
    expect(first.dialog.querySelector('[cdkFocusInitial]')?.textContent.trim()).toBe('Зберегти');
    first.dialog.querySelector<HTMLButtonElement>('button.refuse')!.click();
    expect(await first.answer).toBe(false);
  });

  it('gives no answer when the question is closed', async () => {
    const { answer } = await opened((confirm) => confirm.choose(question));
    pressEscape();
    expect(await answer).toBeUndefined();
  });
});
