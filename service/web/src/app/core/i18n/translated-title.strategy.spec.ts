import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslatedTitleStrategy } from './translated-title.strategy';
import { translocoTesting } from '../../../testing/i18n';

@Component({ template: '' })
class Blank {}

describe('TranslatedTitleStrategy', () => {
  it('translates the route title and announces the new page', async () => {
    const announced: string[] = [];
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([{ path: 'profile', component: Blank, title: 'pages.profile' }]),
        { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
        {
          provide: LiveAnnouncer,
          useValue: { announce: async (t: string) => void announced.push(t) },
        },
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/profile');
    expect(TestBed.inject(Title).getTitle()).toBe('Профіль — SensePath');
    expect(announced).toEqual(['Профіль']);
    // A part of the page has a name of its own, and the focus tells it.
    await TestBed.inject(Router).navigateByUrl('/profile?part=mine');
    expect(announced).toEqual(['Профіль']);
  });
});
