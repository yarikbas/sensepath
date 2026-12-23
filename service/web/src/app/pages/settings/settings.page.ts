import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import {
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
import { MayHaveUnsaved } from '../../core/ui/unsaved';
import { VoiceControlService } from '../../core/voice/voice-control.service';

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
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
  host: { '(window:beforeunload)': 'onClosing($event)' },
})
export class SettingsPage implements OnInit, MayHaveUnsaved {
  private readonly api = inject(DevicesApi);
  private readonly i18n = inject(TranslocoService);
  private readonly names = inject(ClassNames);

  protected readonly limits = LIMITS;
  protected readonly actions = JOYSTICK_ACTIONS;
  protected readonly gestures = GESTURES;
  protected readonly settings = signal<DeviceSettings | null>(null);
  private readonly saved = signal<DeviceSettings | null>(null);
  protected readonly version = signal<number | null>(null);
  protected readonly classes = signal<string[]>([]);
  protected readonly classNames = signal(new ClassNameList());
  /** The page could not be opened; answers to saving are in `status` and `error`. */
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<Message | null>(null);
  protected readonly status = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly clashes = computed(() => {
    const s = this.settings();
    return new Set(s ? joystickClashes(s.joystick) : []);
  });

  constructor() {
    const remove = inject(VoiceControlService).setPageHandler((text) => this.onVoice(text));
    inject(DestroyRef).onDestroy(remove);
  }

  async ngOnInit(): Promise<void> {
    try {
      const [config, models, names] = await Promise.all([
        this.api.config(),
        this.api.models(),
        this.names.load(),
      ]);
      this.settings.set(config.settings);
      this.saved.set(config.settings);
      this.version.set(config.version);
      const labels = new Set([
        ...models.flatMap((m) => m.labels),
        ...config.settings.activeClasses,
      ]);
      this.classNames.set(names);
      // "numeric": 2 ₴ goes before 10 ₴.
      this.classes.set(
        [...labels].sort((a, b) =>
          names.of(a).localeCompare(names.of(b), this.i18n.getActiveLang(), { numeric: true }),
        ),
      );
    } catch (e) {
      this.loadError.set(devicesErrorKey(e));
    }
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

  protected toggleClass(key: string, on: boolean): void {
    const current = this.settings()?.activeClasses ?? [];
    this.patch({ activeClasses: on ? [...current, key] : current.filter((c) => c !== key) });
  }

  protected setGesture(action: string, gesture: string): void {
    const s = this.settings();
    if (s) {
      this.patch({ joystick: { ...s.joystick, [action]: gesture } });
    }
  }

  protected async save(): Promise<void> {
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
      const saved = await this.api.saveConfig(s);
      this.settings.set(saved.settings);
      this.saved.set(saved.settings);
      this.version.set(saved.version);
      this.status.set({ key: 'settings.saved', params: { version: saved.version } });
    } catch (e) {
      this.error.set({ key: devicesErrorKey(e) });
    } finally {
      this.busy.set(false);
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
    const command = parseSettingsCommand(text, current, phrases);
    if (command === null) {
      return null;
    }
    return this.apply(command);
  }

  private apply(command: SettingsCommand): string {
    const t = (key: string, params?: Record<string, unknown>) => this.i18n.translate(key, params);
    switch (command.kind) {
      case 'save':
        void this.save();
        return t('settingsVoice.saving');
      case 'read':
        return t('settingsVoice.summary', this.spoken(this.settings()!));
      case 'change': {
        this.patch(command.settings);
        const said = this.spoken(command.settings);
        return `${t(`settingsVoice.changed.${command.field}`, said)} ${t('settingsVoice.sayToSave')}`;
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
