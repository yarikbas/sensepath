import { SettingsPhrases, parseSettingsCommand } from './settings-voice';
import { SETTINGS } from '../../../testing/devices';

const PHRASES: SettingsPhrases = {
  volume: ['гучність'],
  louder: ['голосніше', 'гучніше'],
  quieter: ['тихіше'],
  speed: ['швидкість'],
  faster: ['швидше'],
  slower: ['повільніше'],
  threshold: ['поріг'],
  languageUk: ['українською', 'мова українська'],
  languageEn: ['англійською', 'мова англійська'],
  percent: ['відсотками'],
  words: ['словами'],
  clock: ['за годинником'],
  sides: ['ліворуч праворуч'],
  save: ['зберегти', 'збережи'],
  read: ['прочитай налаштування'],
};

const NUMBERS = { один: 1, два: 2, "п'ять": 5, шістдесят: 60, сімдесят: 70, півтора: 1.5 };
const parse = (text: string, settings = SETTINGS) =>
  parseSettingsCommand(text, settings, PHRASES, NUMBERS);

describe('parseSettingsCommand', () => {
  it('sets the volume to a spoken number, within 20..100', () => {
    expect(parse('гучність 60')).toEqual({
      kind: 'change',
      field: 'volume',
      settings: { ...SETTINGS, volume: 60 },
    });
    expect(parse('Гучність 150')).toMatchObject({ settings: { volume: 100 }, edge: 'most' });
    expect(parse('гучність 100')).not.toHaveProperty('edge');
    // The device is never quieter: speech is the only way out of silence.
    expect(parse('Гучність 0')).toMatchObject({ settings: { volume: 20 }, edge: 'least' });
    expect(parse('поріг 1')).toMatchObject({ edge: 'least' });
  });

  it('turns the volume up and down in steps of 10', () => {
    expect(parse('голосніше')).toMatchObject({ field: 'volume', settings: { volume: 90 } });
    expect(parse('тихіше будь ласка')).toMatchObject({ settings: { volume: 70 } });
    expect(parse('голосніше', { ...SETTINGS, volume: 100 })).toMatchObject({
      settings: { volume: 100 },
    });
  });

  it('changes the speech rate by number or step', () => {
    expect(parse('швидкість 1,5')).toMatchObject({
      field: 'speechRate',
      settings: { speechRate: 1.5 },
    });
    expect(parse('швидше')).toMatchObject({ settings: { speechRate: 1.25 } });
    expect(parse('повільніше', { ...SETTINGS, speechRate: 0.5 })).toMatchObject({
      settings: { speechRate: 0.5 },
    });
  });

  it('reads the threshold as percent or a fraction', () => {
    expect(parse('поріг 70')).toMatchObject({
      field: 'confidenceThreshold',
      settings: { confidenceThreshold: 0.7 },
    });
    expect(parse('поріг 0.4')).toMatchObject({ settings: { confidenceThreshold: 0.4 } });
    expect(parse('поріг 5')).toMatchObject({ settings: { confidenceThreshold: 0.2 } });
  });

  it('takes a whole number for the threshold as percent, even one', () => {
    expect(parse('поріг 1')).toMatchObject({ settings: { confidenceThreshold: 0.2 } });
  });

  it('rounds the speech rate to the steps the device has', () => {
    expect(parse('швидкість 1.13')).toMatchObject({ settings: { speechRate: 1.25 } });
    expect(parse('швидкість 1,1')).toMatchObject({ settings: { speechRate: 1 } });
  });

  it('understands numbers said as words', () => {
    expect(parse('гучність шістдесят')).toMatchObject({ settings: { volume: 60 } });
    expect(parse('поріг сімдесят п’ять')).toMatchObject({
      settings: { confidenceThreshold: 0.75 },
    });
    expect(parse('швидкість півтора')).toMatchObject({ settings: { speechRate: 1.5 } });
    expect(parse('швидкість два')).toMatchObject({ settings: { speechRate: 2 } });
  });

  it('switches language together with a matching voice', () => {
    expect(parse('говори англійською')).toMatchObject({
      field: 'language',
      settings: { language: 'en', voice: 'en_US-lessac-medium' },
    });
  });

  it('switches how certainty and direction are spoken', () => {
    expect(parse('відсотками')).toMatchObject({
      field: 'uncertainty',
      settings: { uncertainty: 'percent' },
    });
    expect(parse('напрямок за годинником')).toMatchObject({
      field: 'direction',
      settings: { direction: 'clock' },
    });
  });

  it('knows save and read', () => {
    expect(parse('збережи')).toEqual({ kind: 'save' });
    expect(parse('прочитай налаштування')).toEqual({ kind: 'read' });
  });

  it('needs a number for volume, speed and threshold, and ignores other talk', () => {
    expect(parse('гучність')).toBeNull();
    expect(parse('яка сьогодні погода')).toBeNull();
  });
});
