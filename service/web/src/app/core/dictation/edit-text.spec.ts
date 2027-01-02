import en from '../../../../public/i18n/en.json';
import uk from '../../../../public/i18n/uk.json';
import { replaceSaid } from './edit-text';

const say = (value: string, said: string, latin = false) =>
  replaceSaid(value, said, uk.dictation.edit, latin ? uk.latin : null);

describe('replaceSaid', () => {
  it('requires the complete old word when the word marker is uncertain', () => {
    const phrase = 'replace the whole blue with green';
    expect(replaceSaid('blue', phrase, en.dictation.edit, null)).toBe('green');
    expect(replaceSaid('blue sky', phrase, en.dictation.edit, null)).toBe(false);
    expect(replaceSaid('ivan', 'replace i with wine', en.dictation.edit, en.latin)).toBe(false);
  });

  it('edits spoken addresses', () => {
    expect(say('olena', 'заміни о на а', true)).toBe('alena');
    expect(say('olena', 'видали останню літеру', true)).toBe('olen');
    expect(say('olena', 'поміняй букву о на букву а', true)).toBe('alena');
  });
  it('replaces a letter by its place', () => {
    expect(say('Ілона', 'заміни першу літеру на о')).toBe('Олона');
    expect(say('Олена', 'заміни другу букву на н')).toBe('Онена');
    expect(say('Олена', 'заміни останню літеру на и')).toBe('Олени');
  });

  it('replaces the letter that was named, the first one unless its number is said', () => {
    expect(say('Юлія', 'заміни і на й')).toBe('Юлйя');
    expect(say('Юлія', 'заміни першу літеру і на й')).toBe('Юлйя');
    expect(say('банан', 'заміни другу літеру а на о')).toBe('банон');
  });

  it('writes Latin letters into an address, also when they are called by their names', () => {
    expect(say('iaryk@gmail.com', 'заміни першу літеру ай на ігрек', true)).toBe('yaryk@gmail.com');
    expect(say('iaryk@gmail.com', 'заміни першу літеру і на y', true)).toBe('yaryk@gmail.com');
    expect(say('olena.b@ukr.net', 'заміни крапку на дефіс', true)).toBe('olena-b@ukr.net');
  });

  it('replaces words and keeps the capital letter', () => {
    expect(say('Мої ключі', 'заміни слово мої на твої')).toBe('Твої ключі');
    expect(say('Ключі від дому', 'заміни від дому на від машини')).toBe('Ключі від машини');
  });

  it('says that there is nothing to replace, and leaves other phrases alone', () => {
    expect(say('Олена', 'заміни щ на ш')).toBe(false);
    expect(say('Олена', 'заміни дев’яту літеру на ш')).toBe(false);
    expect(say('Олена', 'заміни')).toBeNull();
    expect(say('Олена', 'мої ключі на столі')).toBeNull();
  });

  it('does the same in English', () => {
    const edit = (value: string, said: string) => replaceSaid(value, said, en.dictation.edit, null);
    expect(edit('iaryk', 'replace the first letter i with y')).toBe('yaryk');
    expect(edit('my keys', 'replace the word keys with bag')).toBe('my bag');
  });
});
