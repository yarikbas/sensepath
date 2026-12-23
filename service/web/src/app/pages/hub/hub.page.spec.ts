import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { AuthService } from '../../core/auth/auth.service';
import { HubPage } from './hub.page';

describe('HubPage', () => {
  it('names itself after its route and offers what is inside', () => {
    TestBed.configureTestingModule({
      imports: [HubPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: ActivatedRoute, useValue: { snapshot: { title: 'pages.model' } } },
      ],
    });
    const fixture = TestBed.createComponent(HubPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')!.textContent).toBe('Моя модель');
    expect([...el.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/device/model/items',
      '/device/model/add',
    ]);
  });
});
