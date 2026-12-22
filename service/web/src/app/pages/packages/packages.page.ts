import {
  DOCUMENT,
  Component,
  DestroyRef,
  InjectionToken,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { DevicePackage, PublishedModel, isWaiting } from '../../core/devices/devices.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

/** How often the list is fetched again while a package is being built. */
export const PACKAGES_POLL_MS = new InjectionToken<number>('PACKAGES_POLL_MS', {
  factory: () => 3000,
});

/** Saves a blob as a file in the browser (a port, so tests need no real download). */
export const SAVE_FILE = new InjectionToken<(blob: Blob, name: string) => void>('SAVE_FILE', {
  factory: () => {
    const document = inject(DOCUMENT);
    return (blob: Blob, name: string) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  },
});

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
};

/** Build a package for the wearable from a published model, and download it for offline install (`/packages`). */
@Component({
  selector: 'app-packages-page',
  imports: [MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './packages.page.html',
  styleUrl: './packages.page.scss',
})
export class PackagesPage implements OnInit {
  private readonly api = inject(DevicesApi);
  private readonly pollMs = inject(PACKAGES_POLL_MS);
  private readonly saveFile = inject(SAVE_FILE);
  private readonly i18n = inject(TranslocoService);
  private readonly classNames = inject(ClassNames);
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  protected readonly models = signal<PublishedModel[] | null>(null);
  protected readonly names = signal(new ClassNameList());
  protected readonly packages = signal<DevicePackage[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  /** What happened to the packages last, for the status line. */
  protected readonly news = signal<{ key: string; package: DevicePackage }[]>([]);
  protected readonly waiting = computed(() => this.packages().some(isWaiting));

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.pollTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const [models, packages, names] = await Promise.all([
        this.api.models(),
        this.api.packages(),
        this.classNames.load(),
      ]);
      this.names.set(names);
      this.models.set(models);
      this.show(packages);
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  /** Size in megabytes with one decimal, in the page language's number format. */
  protected megabytes(bytes: number): string {
    return new Intl.NumberFormat(this.i18n.getActiveLang(), { maximumFractionDigits: 1 }).format(
      bytes / 1_048_576,
    );
  }

  protected async build(model: PublishedModel): Promise<void> {
    await this.run(model.id, async () => {
      const requested = await this.api.requestPackage(model.id);
      this.show([requested, ...this.packages().filter((p) => p.id !== requested.id)]);
      this.tell([requested]);
    });
  }

  protected async download(p: DevicePackage): Promise<void> {
    await this.run(p.id, async () => {
      const blob = await this.api.packageFile(p.id);
      this.saveFile(blob, this.fileName(p));
    });
  }

  private fileName(p: DevicePackage): string {
    const slug = [...this.names().ofModel(p.modelName).toLocaleLowerCase()]
      .map((ch) => TRANSLIT[ch] ?? ch)
      .join('')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return `sensepath-${slug || 'model'}-v${p.modelVersion}-${p.id.slice(0, 8)}.zip`;
  }

  /** While a package is being built the list is fetched again; a failed refresh just tries later. */
  private show(packages: DevicePackage[]): void {
    const wereWaiting = new Set(
      this.packages()
        .filter(isWaiting)
        .map((p) => p.id),
    );
    this.packages.set(packages);
    this.tell(packages.filter((p) => wereWaiting.has(p.id) && !isWaiting(p)));
    clearTimeout(this.pollTimer);
    if (this.destroyed || !packages.some(isWaiting)) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        const fresh = await this.api.packages();
        if (!this.destroyed) {
          this.show(fresh);
        }
      } catch {
        if (!this.destroyed) {
          this.show(packages);
        }
      }
    }, this.pollMs);
  }

  /** The table changes silently for a screen reader, so the status line says it. */
  private tell(changed: DevicePackage[]): void {
    if (changed.length > 0) {
      this.news.set(changed.map((p) => ({ key: `packages.news.${p.status}`, package: p })));
    }
  }

  private async run(id: string, action: () => Promise<void>): Promise<void> {
    // The buttons keep the keyboard focus while they are switched off, so they still get clicks.
    if (this.busy() !== null) {
      return;
    }
    this.busy.set(id);
    this.error.set(null);
    try {
      await action();
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    } finally {
      this.busy.set(null);
    }
  }
}
