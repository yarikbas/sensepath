import {
  Component,
  DestroyRef,
  InjectionToken,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { unknownNote } from '../../core/configurations/training-note';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { isNetworkError } from '../form-utils';
import { Configuration, Device, VisibleDevice } from '../../core/devices/devices.models';
import {
  DevicesKnowledge,
  LoadState,
  LoadedDevice,
  MyDevices,
  loadedDevices,
  newestOf,
} from '../../core/devices/loaded';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { ThingList, Things } from '../../core/things/things';
import { Confirm } from '../../core/ui/confirm';
import { Icon } from '../../core/ui/icon';
import { IconName } from '../../core/ui/icons';
import { SAVE_FILE, fileSlug } from '../../core/ui/save-file';
import { DevicePicture } from './device-picture';
import { PageError } from '../../core/ui/page-error';

/** How often the page asks what has changed. */
export const DEVICE_POLL_MS = new InjectionToken<number>('DEVICE_POLL_MS', { factory: () => 2500 });

/** After so many questions in vain the person hears what to check. */
const LONG_SEARCH = 12;
/** A device in a drawer may be off for days: then the page asks no more. */
const MOST_CHECKS = 120;
/** After them the state is asked for this many times less often. */
const SLOWER = 6;

/** The configuration on the device is not what the person wants there, and loading it again helps. */
const AGAIN: readonly LoadState[] = ['behind', 'failed', 'refused'];
const ON_THE_WAY: readonly LoadState[] = ['preparing', 'waiting'];

/** The same for the eye: the colour and the drawing next to the sentence. */
const LOOKS: Record<LoadState, { colour: 'good' | 'wait' | 'bad' | ''; icon: IconName }> = {
  empty: { colour: '', icon: 'device' },
  preparing: { colour: 'wait', icon: 'wait' },
  waiting: { colour: 'wait', icon: 'wait' },
  working: { colour: 'good', icon: 'yes' },
  behind: { colour: 'bad', icon: 'warning' },
  failed: { colour: 'bad', icon: 'warning' },
  refused: { colour: 'bad', icon: 'warning' },
};

/** Connect the device, load a configuration onto it, disconnect it (`/device`). */
@Component({
  selector: 'app-device-page',
  imports: [
    PageError,
    DevicePicture,
    Icon,
    MatButtonModule,
    More,
    Overview,
    Part,
    Parts,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './device.page.html',
  styleUrls: ['../configurations/things.scss', './device.page.scss'],
})
export class DevicePage implements OnInit {
  private readonly api = inject(DevicesApi);
  private readonly source = inject(MyDevices);
  private readonly thingsOf = inject(Things);
  private readonly confirm = inject(Confirm);
  private readonly saveFile = inject(SAVE_FILE);
  private readonly pollMs = inject(DEVICE_POLL_MS);
  private readonly i18n = inject(TranslocoService);

  protected readonly looks = LOOKS;
  private readonly parts = viewChild(Parts);
  protected readonly known = signal<DevicesKnowledge | null>(null);
  private readonly things = signal<ThingList | null>(null);
  protected readonly devices = computed(() => {
    const known = this.known();
    return known ? loadedDevices(known) : [];
  });
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly preferred = this.route.snapshot.queryParamMap.get('configuration');
  protected readonly configurations = computed(() => {
    const all = this.known()?.configurations ?? [];
    const first = all.find((c) => c.id === this.preferred);
    return first ? [first, ...all.filter((c) => c !== first)] : all;
  });
  protected readonly shown = new Paged(this.configurations);
  /** The most needed part is the first. */
  protected readonly order = computed(() =>
    this.devices().length === 0
      ? ['connect', 'load', 'settings']
      : ['load', 'settings', 'connect', 'disconnect'],
  );
  /** The configuration to load again with one press. */
  protected readonly again = computed(() => {
    const id = this.newest()?.configurationId;
    return this.devices().some((d) => AGAIN.includes(d.state))
      ? (this.configurations().find((c) => c.id === id) ?? null)
      : null;
  });
  private readonly newest = computed(() => newestOf(this.known()?.packages ?? []));
  /** The file of the last configuration, for a device without the internet. */
  protected readonly file = computed(() => {
    const newest = this.newest();
    return newest?.status === 'Ready' ? newest : null;
  });

  protected readonly found = signal<readonly VisibleDevice[]>([]);
  protected readonly foundShown = new Paged(this.found);
  private readonly searches = signal(0);
  protected readonly isLong = computed(() => this.searches() >= LONG_SEARCH);
  /** The search cannot reach the site: that says nothing about the device. */
  protected readonly isCutOff = signal(false);
  protected readonly news = signal<string>('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private stateTimer: ReturnType<typeof setTimeout> | undefined;
  private checks = 0;
  private isGone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.isGone = true;
      clearTimeout(this.searchTimer);
      clearTimeout(this.stateTimer);
    });
    effect(() => {
      clearTimeout(this.searchTimer);
      if (this.isSearching()) {
        this.found.set([]);
        this.searches.set(0);
        void this.search();
      }
    });
  }

  private readonly isSearching = computed(() => this.parts()?.now()?.id() === 'connect');

  async ngOnInit(): Promise<void> {
    // Only for the names of what a device cannot look for yet.
    void this.thingsOf.load().then(
      (things) => this.things.set(things),
      () => undefined,
    );
    try {
      this.show(await this.source.load());
      if (
        this.preferred &&
        this.configurations()[0]?.id === this.preferred &&
        !this.route.snapshot.queryParamMap.has('part') &&
        !this.isGone
      ) {
        await this.router.navigate([], {
          queryParams: { part: this.devices().length ? 'load' : 'connect' },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected open(part: string | null): void {
    this.parts()?.open(part);
  }

  /** "SensePath: працює конфігурація «Дім»." */
  protected stateOf({ device, state, configuration }: LoadedDevice): string {
    return this.i18n.translate(`device.state.${state}`, {
      device: device.name,
      name: configuration ?? this.i18n.translate('device.unnamed'),
    });
  }

  private unknownIn({ unknown }: Configuration): string {
    const things = this.things();
    return things ? unknownNote(unknown, things, this.i18n) : '';
  }

  protected about(configuration: Configuration): string {
    const count = configuration.things.length + configuration.items.length;
    const isThere = this.newest()?.configurationId === configuration.id;
    return [
      this.i18n.translate('configurations.count', { count }),
      this.unknownIn(configuration),
      isThere ? this.i18n.translate('device.isLoaded') : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  protected async connect(device: VisibleDevice): Promise<void> {
    await this.run(async () => {
      const taken = await this.api.pair(device.id);
      const known = await this.source.load();
      this.checks = 0;
      this.show(known);
      this.news.set(this.i18n.translate('device.connected', { device: taken.name }));
      const hasOne = loadedDevices(known).some(
        (d) => d.device.id === taken.id && d.state !== 'empty' && d.state !== 'behind',
      );
      // A device without a configuration is silent, so choosing one is the next step. So it is when
      // the person came from a configuration that is not the one on its way.
      const isWanted =
        !this.preferred || newestOf(known.packages)?.configurationId === this.preferred;
      this.open(hasOne && isWanted ? null : 'load');
    });
  }

  protected async load(configuration: Configuration): Promise<void> {
    await this.run(async () => {
      await this.api.loadConfiguration(configuration.id);
      this.checks = 0;
      this.show(await this.source.load());
      this.news.set(
        [
          this.devices().length > 0
            ? ''
            : this.i18n.translate('device.loadedFirst', { name: configuration.name }),
          this.unknownIn(configuration),
        ]
          .filter(Boolean)
          .join(' '),
      );
      this.open(this.devices().length > 0 ? null : 'connect');
    });
  }

  protected async download(): Promise<void> {
    await this.run(async () => {
      const file = this.file()!;
      const name = file.configurationName ?? file.modelName;
      this.saveFile(
        await this.api.packageFile(file.id),
        `sensepath-${fileSlug(name) || 'configuration'}.zip`,
      );
      this.news.set(this.i18n.translate('device.fileSaved'));
    });
  }

  protected async disconnect(device: Device): Promise<void> {
    const isSure = await this.confirm.ask({
      title: 'device.confirmDisconnect',
      text: 'device.confirmDisconnectText',
      action: 'device.disconnectIt',
      params: { device: device.name },
    });
    if (!isSure) {
      return;
    }
    await this.run(async () => {
      await this.api.revoke(device.id);
      this.show(await this.source.load());
      this.news.set(this.i18n.translate('device.disconnected', { device: device.name }));
      this.open(null);
    });
  }

  /** While a configuration is on its way, the page follows it. */
  private show(known: DevicesKnowledge): void {
    this.known.set(known);
    clearTimeout(this.stateTimer);
    const isMoving = this.devices().some((d) => ON_THE_WAY.includes(d.state));
    if (this.isGone || !isMoving) {
      return;
    }
    // A device may be switched on much later: the page goes on asking, less often.
    const pause = this.checks++ < MOST_CHECKS ? this.pollMs : this.pollMs * SLOWER;
    this.stateTimer = setTimeout(async () => {
      // A failed question changes nothing: the next one simply asks again.
      const fresh = await this.source.load().catch(() => known);
      if (!this.isGone && this.known() === known) {
        this.show(fresh === known ? { ...known } : fresh);
      }
    }, pause);
  }

  private async search(): Promise<void> {
    let isCutOff = false;
    const found = await this.api.visibleDevices().catch((e) => {
      isCutOff = isNetworkError(e);
      return this.found();
    });
    if (this.isGone || !this.isSearching()) {
      return;
    }
    this.isCutOff.set(isCutOff);
    // The same list again would be said again.
    if (
      found.map((d) => d.id).join() !==
      this.found()
        .map((d) => d.id)
        .join()
    ) {
      this.found.set(found);
    }
    this.searches.update((n) => (found.length > 0 || isCutOff ? 0 : n + 1));
    this.searchTimer = setTimeout(() => void this.search(), this.pollMs);
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.news.set('');
    try {
      await action();
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
