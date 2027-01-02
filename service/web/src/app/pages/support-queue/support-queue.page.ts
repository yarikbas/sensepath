import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { SupportStats } from '../../core/support/support.models';
import { PageError } from '../../core/ui/page-error';

/** Where the support team starts (`/support-queue`): answer what waits, or look at what was. */
@Component({
  selector: 'app-support-queue-page',
  imports: [PageError, RouterLink, MatIconModule, TranslocoPipe],
  templateUrl: './support-queue.page.html',
  styleUrl: '../labeling/labeling.page.scss',
})
export class SupportQueuePage implements OnInit {
  private readonly api = inject(StaffSupportApi);

  protected readonly stats = signal<SupportStats | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.stats.set(await this.api.stats());
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }
}
