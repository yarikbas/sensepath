import { VoiceCommandMatcher, normalizeTranscript } from '../voice/voice-command-matcher';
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
  | { kind: 'change'; field: SettingsField; settings: DeviceSettings }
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
): SettingsCommand | null {
  const id = new VoiceCommandMatcher<SettingsCommandId>(phrases).match(transcript);
  if (id === null) {
    return null;
  }
  const number = spokenNumber(transcript);
  const change = (field: SettingsField, patch: Partial<DeviceSettings>): SettingsCommand => ({
    kind: 'change',
    field,
    settings: { ...current, ...patch },
  });
  const { volume, speechRate, confidenceThreshold } = LIMITS;

  switch (id) {
    case 'save':
      return { kind: 'save' };
    case 'read':
      return { kind: 'read' };
    case 'volume':
      return number === null
        ? null
        : change('volume', { volume: Math.round(clamp(number, volume.min, volume.max)) });
    case 'louder':
    case 'quieter': {
      const step = id === 'louder' ? volume.step : -volume.step;
      return change('volume', { volume: clamp(current.volume + step, volume.min, volume.max) });
    }
    case 'speed':
      return number === null
        ? null
        : change('speechRate', { speechRate: clamp(number, speechRate.min, speechRate.max) });
    case 'faster':
    case 'slower': {
      const step = id === 'faster' ? speechRate.step : -speechRate.step;
      return change('speechRate', {
        speechRate: clamp(current.speechRate + step, speechRate.min, speechRate.max),
      });
    }
    case 'threshold': {
      if (number === null) {
        return null;
      }
      // "поріг 70" means 70 %; "поріг 0.7" is already a fraction.
      const fraction = number > 1 ? number / 100 : number;
      return change('confidenceThreshold', {
        confidenceThreshold: round2(
          clamp(fraction, confidenceThreshold.min, confidenceThreshold.max),
        ),
      });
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

function spokenNumber(transcript: string): number | null {
  const match = /(\d+(?:[.,]\d+)?)/.exec(normalizeDecimal(transcript));
  return match ? Number(match[1].replace(',', '.')) : null;
}

/** normalizeTranscript drops punctuation, which would split "1,5" in two; keep decimal marks between digits. */
function normalizeDecimal(text: string): string {
  return normalizeTranscript(text.replace(/(\d)[.,](\d)/g, '$1d$2')).replace(/(\d)d(\d)/g, '$1.$2');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
