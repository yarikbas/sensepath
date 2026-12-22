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
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const answer = TestBed.inject(Confirm).ask(question);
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

  it('answers yes only after the action button', async () => {
    const { answer, dialog } = await ask();
    dialog.querySelector<HTMLButtonElement>('button.accept')!.click();
    expect(await answer).toBe(true);
  });

  it('takes Escape as no', async () => {
    const { answer } = await ask();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    Object.defineProperty(escape, 'keyCode', { value: 27 });
    document.body.dispatchEvent(escape);
    expect(await answer).toBe(false);
  });
});
