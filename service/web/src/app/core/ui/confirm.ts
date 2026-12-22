import { Component, Injectable, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';

/** Translation keys of a question; `params` go to the title and the text. */
export interface Question {
  title: string;
  text: string;
  action: string;
  params?: Record<string, unknown>;
}

const TEXT_ID = 'confirm-text';

@Component({
  selector: 'app-confirm-dialog',
  imports: [MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>{{ question.title | transloco: question.params }}</h2>
    <mat-dialog-content [id]="textId">{{
      question.text | transloco: question.params
    }}</mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button type="button" class="refuse" cdkFocusInitial [mat-dialog-close]="false">
        {{ 'common.cancel' | transloco }}
      </button>
      <button mat-flat-button type="button" class="accept" [mat-dialog-close]="true">
        {{ question.action | transloco }}
      </button>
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
    const dialog = this.dialog.open<ConfirmDialog, Question, boolean>(ConfirmDialog, {
      data: question,
      role: 'alertdialog',
      ariaDescribedBy: TEXT_ID,
      maxWidth: '32rem',
    });
    return (await firstValueFrom(dialog.afterClosed())) === true;
  }
}
