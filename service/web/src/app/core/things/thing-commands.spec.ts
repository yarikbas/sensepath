import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { ThingCommands } from './thing-commands';

describe('ThingCommands', () => {
  it.each([
    ['Чи є парасоля?', { what: 'ask', name: 'парасоля' }],
    ['Чи є у вас парасоля', { what: 'ask', name: 'парасоля' }],
    ['Додай мої ключі', { what: 'add', name: 'мої ключі' }],
    ['додай', { what: 'add', name: '' }],
    ['Прибери чашку.', { what: 'remove', name: 'чашку' }],
    ['Зберегти', null],
  ])('understands "%s"', (said, command) => {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    expect(TestBed.inject(ThingCommands).of(said)).toEqual(command);
  });
});
