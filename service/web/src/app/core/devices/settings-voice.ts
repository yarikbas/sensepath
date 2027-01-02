import { spokenNumber } from '../dictation/spoken-text';
import { VoiceCommandMatcher } from '../voice/voice-command-matcher';
import { DeviceSettings, LIMITS, VOICES } from './devices.models';

export type SettingsCommandId =
  | 'volume'
  | 'louder'
  | 'quieter'
  | 'speed'
  | 'faster'
  | 'slower'
  | 'threshold'
  | 'languageUk'
  | 'languageEn'
  | 'percent'
  | 'words'
  | 'clock'
  | 'sides'
  | 'save'
  | 'read';

/** Phrase lists by command, from the i18n file of the current language (`settingsVoice.commands`). */
export type SettingsPhrases = Record<SettingsCommandId, readonly string[]>;

export type SettingsField = keyof Pick<
  DeviceSettings,
  'volume' | 'speechRate' | 'confidenceThreshold' | 'language' | 'uncertainty' | 'direction'
>;

export type SettingsCommand =
  /** With `edge` the person asked for more or less than is possible. */
  | { kind: 'change'; field: SettingsField; settings: DeviceSettings; edge?: 'most' | 'least' }
  | { kind: 'save' }
  | { kind: 'read' };

/**
 * Understands spoken settings commands such as "гучність 60", "швидше" or "відсотками".
 * Returns the changed settings (not saved yet), or null when the phrase is not a settings command.
 */
export function parseSettingsCommand(
  transcript: string,
  current: DeviceSettings,
  phrases: SettingsPhrases,
  numbers: Record<string, number> = {},
): SettingsCommand | null {
  const id = new VoiceCommandMatcher<SettingsCommandId>(phrases).match(transcript);
  if (id === null) {
    return null;
  }
  // The recognition writes a number as digits or as words, with any kind of apostrophe.
  const number = spokenNumber(transcript.toLocaleLowerCase().replace(/[’ʼ`]/g, "'"), numbers);
  const change = (field: SettingsField, patch: Partial<DeviceSettings>): SettingsCommand => ({
    kind: 'change',
    field,
    settings: { ...current, ...patch },
  });
  const within = (
    field: 'volume' | 'speechRate' | 'confidenceThreshold',
    asked: number,
  ): SettingsCommand => {
    const { min, max } = LIMITS[field];
    const command = change(field, { [field]: round2(clamp(asked, min, max)) });
    const edge = asked > max ? 'most' : asked < min ? 'least' : null;
    return edge && command.kind === 'change' ? { ...command, edge } : command;
  };
  const { volume, speechRate } = LIMITS;

  switch (id) {
    case 'save':
      return { kind: 'save' };
    case 'read':
      return { kind: 'read' };
    case 'volume':
      return number === null ? null : within('volume', Math.round(number));
    case 'louder':
    case 'quieter': {
      const step = id === 'louder' ? volume.step : -volume.step;
      return within('volume', current.volume + step);
    }
    case 'speed':
      return number === null ? null : within('speechRate', toStep(number, speechRate.step));
    case 'faster':
    case 'slower': {
      const step = id === 'faster' ? speechRate.step : -speechRate.step;
      return within('speechRate', current.speechRate + step);
    }
    case 'threshold': {
      if (number === null) {
        return null;
      }
      // "поріг 70" means 70 %; "поріг 0.7" is already a fraction.
      const fraction = number < 1 ? number : number / 100;
      return within('confidenceThreshold', fraction);
    }
    case 'languageUk':
    case 'languageEn': {
      const language = id === 'languageUk' ? 'uk' : 'en';
      return change('language', { language, voice: VOICES[language] });
    }
    case 'percent':
    case 'words':
      return change('uncertainty', { uncertainty: id });
    case 'clock':
    case 'sides':
      return change('direction', { direction: id });
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
