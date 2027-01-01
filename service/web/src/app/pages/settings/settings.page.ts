import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { More, Paged } from '../../core/screens/more';
import { Part, Parts } from '../../core/screens/parts';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { newestOf } from '../../core/devices/loaded';
import {
  DeviceConfig,
  DeviceSettings,
  DirectionFormat,
  GESTURES,
  JOYSTICK_ACTIONS,
  LIMITS,
  Language,
  UncertaintyFormat,
  VOICES,
  joystickClashes,
} from '../../core/devices/devices.models';
import {
  SettingsCommand,
  SettingsPhrases,
  parseSettingsCommand,
} from '../../core/devices/settings-voice';
import { SubscriptionNote } from '../../core/billing/subscription-note';
import { Dial } from '../../core/ui/dial';
import { MayHaveUnsaved } from '../../core/ui/unsaved';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { PageError } from '../../core/ui/page-error';

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/**
 * What the wearable says and how the joystick works (`/settings`). Every field also changes by
 * voice ("гучність 60", "швидше", "відсотками", "зберегти"), so a blind user needs no mouse.
 */
@Component({
  selector: 'app-settings-page',
  imports: [
    PageError,
    Dial,
    More,
    Part,
    Parts,
    RouterLink,
    MatButtonModule,
    SubscriptionNote,
    TranslocoPipe,
  ],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
  host: { '(window:beforeunload)': 'onClosing($event)' },
})
export class SettingsPage implements OnInit, MayHaveUnsaved {
  private readonly api = inject(DevicesApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly limits = LIMITS;
  protected readonly actions = new Paged(signal(JOYSTICK_ACTIONS));
  protected readonly gestures = GESTURES;
  protected readonly settings = signal<DeviceSettings | null>(null);
  private readonly saved = signal<DeviceSettings | null>(null);
  /** The version the page shows, with the changes of the person on top. */
  private version = 0;
  /** The page could not be opened; answers to saving are in `status` and `error`. */
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<Message | null>(null);
  protected readonly status = signal<Message | null>(null);
  private readonly inside = viewChild(Parts);
  protected readonly busy = signal(false);
  protected readonly clashes = computed(() => {
    const s = this.settings();
    return new Set(s ? joystickClashes(s.joystick) : []);
  });

  constructor() {
    // What was saved in one part is not said once more in the next one.
    let before: string | null | undefined;
    effect(() => {
      const parts = this.inside();
      const part = parts?.now()?.id() ?? null;
      if (before !== undefined && before !== part) untracked(() => this.status.set(null));
      before = parts && part;
    });
    const remove = inject(VoiceControlService).setPageHandler((text) => this.onVoice(text));
    inject(DestroyRef).onDestroy(remove);
  }

  async ngOnInit(): Promise<void> {
    try {
      const config = await this.api.config();
      const volume = Math.max(config.settings.volume, LIMITS.volume.min);
      const settings = { ...config.settings, volume };
      this.settings.set(settings);
      this.saved.set(settings);
      this.version = config.version;
    } catch (e) {
      this.loadError.set(devicesErrorKey(e));
    }
  }

  /** Saved just now. */
  protected isSaved(): boolean {
    return this.status() !== null && !this.hasUnsaved();
  }

  /** The device does not get it by itself, so loading is the next step. */
  protected isWaiting(): boolean {
    return this.isSaved() && this.status()?.key === 'settings.saved';
  }

  hasUnsaved(): boolean {
    return JSON.stringify(this.settings()) !== JSON.stringify(this.saved());
  }

  /** The browser then asks in its own words whether to close the tab. */
  protected onClosing(event: Event): void {
    if (this.hasUnsaved()) {
      event.preventDefault();
    }
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  protected setLanguage(language: string): void {
    const lang = language as Language;
    this.patch({ language: lang, voice: VOICES[lang] ?? VOICES.uk });
  }

  protected setNumber(field: 'speechRate' | 'volume' | 'confidenceThreshold', value: string): void {
    this.patch({ [field]: Number(value) });
  }

  protected setUncertainty(value: UncertaintyFormat): void {
    this.patch({ uncertainty: value });
  }

  protected setDirection(value: DirectionFormat): void {
    this.patch({ direction: value });
  }

  protected setGesture(action: string, gesture: string): void {
    const s = this.settings();
    if (s) {
      this.patch({ joystick: { ...s.joystick, [action]: gesture } });
    }
  }

  async save(): Promise<void> {
    const s = this.settings();
    if (!s || this.busy()) {
      return;
    }
    this.status.set(null);
    if (this.clashes().size > 0) {
      this.error.set({ key: 'settings.joystickClash' });
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      const saved = await this.store(s);
      // Changed meanwhile, by voice for one: that is not saved yet and must not be lost.
      this.settings.update((now) => now && { ...saved.settings, ...changes(s, now) });
      this.saved.set(saved.settings);
      this.status.set({ key: (await this.sent()) ? 'settings.savedAndSent' : 'settings.saved' });
    } catch (e) {
      this.error.set({ key: devicesErrorKey(e) });
    } finally {
      this.busy.set(false);
    }
  }

  /** What was saved in another window meanwhile stays, and the changes made here are put on top of it. */
  private async store(
    settings: DeviceSettings,
    mine = changes(this.saved()!, settings),
    tries = 3,
  ): Promise<DeviceConfig> {
    try {
      const saved = await this.api.saveConfig(settings, this.version);
      this.version = saved.version;
      return saved;
    } catch (e) {
      const isChanged = e instanceof HttpErrorResponse && e.error?.code === 'ConfigChanged';
      if (!isChanged || tries === 1) {
        throw e;
      }
      const latest = await this.api.config();
      this.version = latest.version;
      return this.store({ ...latest.settings, ...mine }, mine, tries - 1);
    }
  }

  /**
   * Sends the new voice and controls to the device with the configuration it has. If the person has
   * changed that configuration meanwhile, they decide themselves when to load it.
   */
  private async sent(): Promise<boolean> {
    try {
      const [packages, configurations] = await Promise.all([
        this.api.packages(),
        this.api.configurations(),
      ]);
      const newest = newestOf(packages);
      const loaded = configurations.find((c) => c.id === newest?.configurationId);
      if (!loaded || loaded.revision !== newest?.configurationRevision) {
        return false;
      }
      await this.api.loadConfiguration(loaded.id);
      return true;
    } catch {
      return false;
    }
  }

  private patch(change: Partial<DeviceSettings>): void {
    this.status.set(null);
    this.error.set(null);
    this.settings.update((s) => (s ? { ...s, ...change } : s));
  }

  private onVoice(text: string): string | null {
    const current = this.settings();
    if (!current) {
      return null;
    }
    const phrases = this.i18n.translateObject('settingsVoice.commands') as SettingsPhrases;
    const numbers = this.i18n.translateObject('dictation.numbers') as Record<string, number>;
    const command = parseSettingsCommand(text, current, phrases, numbers);
    if (command === null) {
      return null;
    }
    return this.apply(command);
  }

  private apply(command: SettingsCommand): string {
    const t = (key: string, params?: Record<string, unknown>) => this.i18n.translate(key, params);
    switch (command.kind) {
      case 'save': {
        // It does not say it is saving when nothing is being saved.
        const busy = this.busy();
        void this.save();
        if (busy) return t('settingsVoice.stillSaving');
        return t(this.clashes().size > 0 ? 'settings.joystickClash' : 'settingsVoice.saving');
      }
      case 'read':
        return t('settingsVoice.summary', this.spoken(this.settings()!));
      case 'change': {
        this.patch(command.settings);
        const said = this.spoken(command.settings);
        const edge = command.edge ? `${t(`dictation.${command.edge}`)} ` : '';
        return `${t(`settingsVoice.changed.${command.field}`, said)} ${edge}${t('settingsVoice.sayToSave')}`;
      }
    }
  }

  private spoken(s: DeviceSettings): Record<string, unknown> {
    const t = (key: string) => this.i18n.translate(key);
    return {
      language: t(`settings.languages.${s.language}`),
      speechRate: s.speechRate,
      volume: s.volume,
      threshold: this.percent(s.confidenceThreshold),
      uncertainty: t(`settings.uncertaintyFormats.${s.uncertainty}`),
      direction: t(`settings.directionFormats.${s.direction}`),
    };
  }
}

/** The fields of `to` that are not as they were in `from`. */
function changes(from: DeviceSettings, to: DeviceSettings): Partial<DeviceSettings> {
  const isSame = (key: string) =>
    JSON.stringify(from[key as keyof DeviceSettings]) ===
    JSON.stringify(to[key as keyof DeviceSettings]);
  return Object.fromEntries(Object.entries(to).filter(([key]) => !isSame(key)));
}
