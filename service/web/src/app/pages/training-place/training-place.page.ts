import {
  Component,
  DestroyRef,
  DOCUMENT,
  InjectionToken,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import { Computer, ConnectedComputer, TrainingPlace } from '../../core/training/training.models';
import { Confirm } from '../../core/ui/confirm';
import { PageError } from '../../core/ui/page-error';

/** Address of this site, as the program on the computer will open it. */
export const SITE_ORIGIN = new InjectionToken<string>('SITE_ORIGIN', {
  factory: () => inject(DOCUMENT).location.origin,
});

/** How often the list of computers is fetched again, so a started program shows up by itself. */
export const COMPUTERS_POLL_MS = new InjectionToken<number>('COMPUTERS_POLL_MS', {
  factory: () => 5000,
});

/** Choose where models are trained and connect the computers that do it (`/settings/training`). */
@Component({
  selector: 'app-training-place-page',
  imports: [
    PageError,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    LocalDatePipe,
  ],
  templateUrl: './training-place.page.html',
  styleUrl: './training-place.page.scss',
})
export class TrainingPlacePage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly confirm = inject(Confirm);
  private readonly clipboard = inject(Clipboard);
  private readonly pollMs = inject(COMPUTERS_POLL_MS);
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  protected readonly origin = inject(SITE_ORIGIN);
  protected readonly isAdmin = inject(AuthService).hasAnyRole(['admin']);
  protected readonly places: TrainingPlace[] = ['RemoteServer', 'OwnComputer'];
  protected readonly place = signal<TrainingPlace | null>(null);
  protected readonly computers = signal<Computer[]>([]);
  protected readonly connected = signal<ConnectedComputer | null>(null);
  /** Which of the shown commands is in the clipboard. */
  protected readonly copied = signal<string | null>(null);
  protected readonly name = signal('');
  protected readonly server = signal(false);
  protected readonly status = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly nameError = signal(false);
  protected readonly busy = signal(false);

  /** The chosen own computer is not running, so a new training would only wait. */
  protected readonly willWait = computed(
    () =>
      this.place() === 'OwnComputer' &&
      !this.computers().some((c) => c.place === 'OwnComputer' && c.online),
  );

  protected readonly commands = computed(() => {
    const computer = this.connected();
    return computer
      ? [
          {
            system: 'trainingPlace.windows',
            text: `powershell -ExecutionPolicy Bypass -File service\\ml-worker\\connect.ps1 -Site ${this.origin} -Key ${computer.key}`,
          },
          {
            system: 'trainingPlace.linux',
            text: `service/ml-worker/connect.sh ${this.origin} ${computer.key}`,
          },
        ]
      : [];
  });

  /** What is wrong with this site's address for the program, if anything. */
  protected readonly addressProblem = addressProblem(this.origin);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.pollTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const [place, computers] = await Promise.all([this.api.place(), this.api.computers()]);
      this.place.set(place);
      this.computers.set(computers);
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    }
    this.scheduleRefresh();
  }

  protected async choose(place: TrainingPlace, input: HTMLInputElement): Promise<void> {
    const saved = await this.run(async () => {
      await this.api.choosePlace(place);
      this.place.set(place);
      this.status.set('trainingPlace.saved');
    });
    if (!saved) {
      // The browser has already moved the dot; show what is really saved.
      const options = input.form?.elements.namedItem(input.name) as RadioNodeList;
      options.value = this.place() ?? '';
    }
  }

  protected async connect(event: Event): Promise<void> {
    event.preventDefault();
    this.nameError.set(!this.name().trim());
    if (this.nameError()) {
      (event.target as HTMLFormElement).querySelector('input')?.focus();
      return;
    }
    await this.run(async () => {
      const place = this.server() ? 'RemoteServer' : 'OwnComputer';
      this.connected.set(await this.api.connectComputer(this.name(), place));
      this.copied.set(null);
      this.name.set('');
      this.status.set('trainingPlace.connected');
      await this.refresh();
    });
  }

  protected async disconnect(computer: Computer): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'trainingPlace.confirmDisconnect',
      text: 'trainingPlace.confirmDisconnectText',
      action: 'trainingPlace.disconnect',
      params: { name: computer.name },
    });
    if (!sure) {
      return;
    }
    await this.run(async () => {
      await this.api.disconnectComputer(computer.id);
      if (this.connected()?.id === computer.id) {
        this.connected.set(null);
      }
      this.computers.update((all) => all.filter((c) => c.id !== computer.id));
      await this.refresh();
    });
  }

  /** The action is done already, and the next refresh brings the list if this one does not. */
  private async refresh(): Promise<void> {
    const computers = await this.api.computers().catch(() => null);
    if (computers) {
      this.computers.set(computers);
    }
  }

  protected copy(command: { system: string; text: string }): void {
    this.copied.set(this.clipboard.copy(command.text) ? command.system : null);
  }

  private async run(action: () => Promise<void>): Promise<boolean> {
    // The buttons stay focusable while they wait, so they still get clicks.
    if (this.busy()) {
      return false;
    }
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    try {
      await action();
      return true;
    } catch (e) {
      this.error.set(trainingErrorKey(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private scheduleRefresh(): void {
    if (this.destroyed) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        const computers = await this.api.computers();
        // An action in progress fetches the list itself; an older answer must not replace it.
        if (!this.busy()) {
          this.computers.set(computers);
        }
      } catch {
        // The next refresh tries again.
      }
      this.scheduleRefresh();
    }, this.pollMs);
  }
}

function addressProblem(origin: string): string | null {
  const { protocol, hostname } = new URL(origin);
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'trainingPlace.localAddress';
  }
  return protocol === 'https:' ? null : 'trainingPlace.plainAddress';
}
