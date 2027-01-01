import { Component, Injectable, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { Icon } from './icon';

/** Translation keys of a question; `params` go to the title and the text. */
export interface Question {
  title: string;
  text: string;
  action: string;
  /** The other answer when both are harmless, like "do not save"; the question starts on `action` then. */
  refuse?: string;
  /** It takes away something that does not come back: the button says so by its colour too. */
  danger?: 'removes' | 'stops';
  params?: Record<string, unknown>;
}

const TEXT_ID = 'confirm-text';

@Component({
  selector: 'app-confirm-dialog',
  imports: [Icon, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>{{ question.title | transloco: question.params }}</h2>
    <mat-dialog-content [id]="textId">{{
      question.text | transloco: question.params
    }}</mat-dialog-content>
    <mat-dialog-actions>
      @if (question.refuse; as refuse) {
        <button
          mat-flat-button
          type="button"
          class="accept"
          cdkFocusInitial
          [mat-dialog-close]="true"
        >
          {{ question.action | transloco }}
        </button>
        <button mat-button type="button" class="refuse" [mat-dialog-close]="false">
          {{ refuse | transloco }}
        </button>
      } @else {
        <button mat-button type="button" class="refuse" cdkFocusInitial [mat-dialog-close]="false">
          {{ (question.danger ? 'common.keep' : 'common.cancel') | transloco }}
        </button>
        <button
          mat-flat-button
          type="button"
          class="accept"
          [class.danger]="!!question.danger"
          [mat-dialog-close]="true"
        >
          @if (question.danger === 'removes') {
            <app-icon name="remove" />
          }
          {{ question.action | transloco }}
        </button>
      }
    </mat-dialog-actions>
  `,
})
class ConfirmDialog {
  protected readonly question = inject<Question>(MAT_DIALOG_DATA);
  protected readonly textId = TEXT_ID;
}

/** Asks once more before a step that is hard or impossible to take back. */
@Injectable({ providedIn: 'root' })
export class Confirm {
  private readonly dialog = inject(MatDialog);

  /** Closing the dialog in any other way than with the action button means no. */
  async ask(question: Question): Promise<boolean> {
    return (await this.choose(question)) === true;
  }

  /** Both buttons are answers; `undefined` when the person closed the question without one. */
  async choose(question: Question): Promise<boolean | undefined> {
    const dialog = this.dialog.open<ConfirmDialog, Question, boolean>(ConfirmDialog, {
      data: question,
      role: 'alertdialog',
      ariaDescribedBy: TEXT_ID,
      maxWidth: '32rem',
    });
    return firstValueFrom(dialog.afterClosed());
  }
}
