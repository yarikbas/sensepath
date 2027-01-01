import en from '../../../../public/i18n/en.json';
import uk from '../../../../public/i18n/uk.json';
import { mendHeard } from './mend-heard';

describe('mendHeard', () => {
  const heard = (text: string) => mendHeard(text, uk.voice.heard);

  it('knows the button command said by a real person', () => {
    expect(heard('Натисне Зберегти файл.')).toBe('натисни зберегти файл');
    expect(heard('Натисне, чому пристрій мовчить')).toBe('натисни чому пристрій мовчить');
  });

  it('puts whole commands right', () => {
    expect(heard('Вести форму,')).toBe('ввести в форму');
    expect(heard('Закінчити ведення.')).toBe('закінчити введення');
    expect(heard('Вчистити:')).toBe('очистити');
  });

  it('knows what Chrome writes for the commands of a real person', () => {
    expect(heard('Ну тисни надіслати')).toBe('натисни надіслати');
    expect(heard('тисне віддати')).toBe('натисни віддати');
    expect(heard('почисте поле')).toBe('очисти поле');
    expect(heard('земни першу літеру о на а')).toBe('заміни першу літеру о на а');
    expect(heard('гучні 60')).toBe('гучність 60');
    expect(heard('гучність 60')).toBe('гучність 60');
    expect(heard('натисни надіслати')).toBe('натисни надіслати');
  });

  it('puts words right and keeps their endings', () => {
    expect(heard('Як видалити аккаунт?')).toBe('Як видалити акаунт?');
    expect(heard('Що таке сенспас?')).toBe('Що таке SensePath?');
  });

  it('leaves everything else as it was heard', () => {
    expect(heard('Мої ключі, від дачі.')).toBe('Мої ключі, від дачі.');
    expect(mendHeard('Press save', en.voice.heard)).toBe('Press save');
  });

  it('knows what was heard instead of the recorded commands', () => {
    expect(heard('Подивіться далі.')).toBe('куди йти далі');
    expect(heard('Заповнайте форму.')).toBe('заповни форму');
    expect(heard('Трі.')).toBe('три');
    expect(heard('Далее.')).toBe('далі');
    expect(heard('Пять.')).toBe("п'ять");
    expect(heard('Перейменувати конфігурацію')).toBe('змінити назву');
  });
});
