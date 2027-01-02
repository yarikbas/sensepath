import { Injectable, inject } from '@angular/core';
import { Confirm } from '../ui/confirm';
import { Flash } from '../ui/flash';
import { ConfigurationDraft } from './draft';

/** Changes of a configuration that were never saved are not lost without asking the person. */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly draft = inject(ConfigurationDraft);
  private readonly confirm = inject(Confirm);
  private readonly flash = inject(Flash);

  /**
   * Asks whether to save them. True when the person may go on; false when they have closed the
   * question and stay with them. Fails when they cannot be saved. `here`: they stay on this page,
   * otherwise the message about saving is for the page they are going to.
   */
  async settle({ here = false } = {}): Promise<boolean> {
    if (!this.draft.changed()) {
      return true;
    }
    const answer = await this.confirm.choose({
      title: 'configuration.saveFirst',
      text: 'configuration.saveFirstText',
      action: 'common.save',
      refuse: 'common.doNotSave',
      params: { name: this.draft.now()!.name },
    });
    if (answer === undefined) {
      return false;
    }
    if (answer) {
      await this.draft.save();
      this.flash.show('configuration.saved', undefined, { here });
    } else {
      this.draft.drop();
    }
    return true;
  }
}
