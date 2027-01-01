import {
  Component,
  DestroyRef,
  InjectionToken,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import {
  Computer,
  DEFAULT_EPOCHS,
  MAX_EPOCHS,
  MAX_MODEL_NAME,
  ModelPurpose,
  PURPOSES,
  TrainableDataset,
  TrainingJob,
  TrainingPlace,
  isActive,
} from '../../core/training/training.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { PageError } from '../../core/ui/page-error';

/** How often the page asks for what is not over yet. */
export const TRAININGS_POLL_MS = new InjectionToken<number>('TRAININGS_POLL_MS', {
  factory: () => 10_000,
});

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** Make a model of a ready dataset, here or in the cloud, and the trainings so far (`/training`). */
@Component({
  selector: 'app-training-page',
  imports: [
    PageError,
    RouterLink,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    LocalDatePipe,
  ],
  templateUrl: './training.page.html',
  styleUrl: './training.page.scss',
})
export class TrainingPage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly router = inject(Router);
  private readonly pollMs = inject(TRAININGS_POLL_MS);
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private isLeft = false;

  /** Query parameter: the dataset the person came from. */
  readonly dataset = input<string>();

  protected readonly maxEpochs = MAX_EPOCHS;
  protected readonly maxName = MAX_MODEL_NAME;
  protected readonly purposes = PURPOSES;
  protected readonly places: readonly TrainingPlace[] = ['OwnComputer', 'RemoteServer'];

  protected readonly datasets = signal<TrainableDataset[] | null>(null);
  protected readonly jobs = signal<TrainingJob[]>([]);
  private readonly computers = signal<Computer[]>([]);
  protected readonly error = signal<Message | null>(null);
  protected readonly busy = signal(false);

  protected readonly datasetId = signal('');
  protected readonly chosen = computed(() =>
    this.datasets()?.find((d) => d.id === this.datasetId()),
  );
  /** The person came from a dataset that the training service has not heard of yet. */
  protected readonly isNotYet = computed(
    () => !!this.dataset() && !this.datasetId() && this.datasets() !== null,
  );
  private savedPlace: TrainingPlace | null = null;
  protected readonly place = signal<TrainingPlace>('RemoteServer');
  protected name = '';
  protected purpose: ModelPurpose = 'General';
  protected epochs = DEFAULT_EPOCHS;

  private readonly own = computed(() => this.computers().filter((c) => c.place === 'OwnComputer'));
  /** What has to be done before the own computer can train; `null` when it is ready. */
  protected readonly ownProblem = computed(() =>
    this.own().length === 0
      ? 'training.noOwn'
      : this.own().some((c) => c.online)
        ? null
        : 'training.ownOffline',
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.isLeft = true;
      clearTimeout(this.pollTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const [datasets, jobs, place, computers] = await Promise.all([
        this.api.datasets(),
        this.api.jobs(),
        // The page works without these two: the cloud is offered and nothing is said about computers.
        this.api.place().catch(() => null),
        this.api.computers().catch(() => []),
      ]);
      this.savedPlace = place;
      this.place.set(place ?? 'RemoteServer');
      this.computers.set(computers);
      this.jobs.set(jobs);
      this.datasets.set(datasets);
      // Taking another one silently would train a model of the wrong things.
      const wanted = this.dataset() ?? datasets[0]?.id;
      this.choose(datasets.find((d) => d.id === wanted)?.id ?? '');
      this.follow();
    } catch (e) {
      this.error.set({ key: trainingErrorKey(e) });
    }
  }

  /** The model is called like its dataset until the person writes something else. */
  protected choose(id: string): void {
    const before = this.chosen()?.name.slice(0, MAX_MODEL_NAME) ?? '';
    this.datasetId.set(id);
    if (this.name === before) {
      this.name = this.chosen()?.name.slice(0, MAX_MODEL_NAME) ?? '';
    }
  }

  /** Asks again while a training goes on or the dataset is on its way. */
  private follow(): void {
    if (this.isLeft || !(this.isNotYet() || this.jobs().some(isActive))) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      if (!document.hidden) {
        await this.refresh();
      }
      this.follow();
    }, this.pollMs);
  }

  private async refresh(): Promise<void> {
    const [jobs, datasets] = await Promise.all([
      this.api.jobs().catch(() => null),
      this.isNotYet() ? this.api.datasets().catch(() => null) : null,
    ]);
    if (jobs) {
      this.jobs.set(jobs);
    }
    if (datasets) {
      this.datasets.set(datasets);
      // The person may have chosen another one meanwhile.
      if (this.isNotYet() && datasets.some((d) => d.id === this.dataset())) {
        this.error.set(null);
        this.choose(this.dataset()!);
      }
    }
  }

  protected percent(job: TrainingJob): number {
    return Math.round(job.progress * 100);
  }

  protected readonly active = isActive;

  protected async start(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    if (!this.chosen()) {
      this.error.set({ key: 'training.chooseDataset' });
      return;
    }
    const epochs = Number(this.epochs);
    if (!Number.isInteger(epochs) || epochs < 1 || epochs > MAX_EPOCHS) {
      this.error.set({ key: 'training.epochsRange', params: { max: MAX_EPOCHS } });
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      if (this.place() !== this.savedPlace) {
        await this.api.choosePlace(this.place());
        this.savedPlace = this.place();
      }
      const job = await this.api.start(this.datasetId(), {
        name: this.name.trim(),
        purpose: this.purpose,
        epochs,
      });
      await this.router.navigate(['/training/jobs', job.id]);
    } catch (e) {
      this.error.set({ key: trainingErrorKey(e) });
    } finally {
      this.busy.set(false);
    }
  }
}
