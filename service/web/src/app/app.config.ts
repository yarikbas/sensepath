import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ErrorStateMatcher } from '@angular/material/core';
import {
  RouteReuseStrategy,
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withNavigationErrorHandler,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { TranslocoService, provideTransloco } from '@jsverse/transloco';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AuthService } from './core/auth/auth.service';
import { LetterLanguage } from './core/auth/letter-language';
import { SessionExit } from './core/auth/session-exit';
import { libraryNamesInterceptor } from './core/i18n/library-names.interceptor';
import { LostPage } from './core/ui/lost-page';
import { WrongAnswer } from './core/ui/wrong-answer';
import { LANGUAGES, SiteLanguage, chosenLanguage } from './core/i18n/site-language';
import { NavigationFocus } from './core/narrator/navigation-focus';
import { TranslocoHttpLoader } from './core/i18n/transloco-loader';
import { TranslatedTitleStrategy } from './core/i18n/translated-title.strategy';
import { PagePerRecord } from './core/screens/page-per-record';
import { CanvasPhotoCheck } from './core/photos/canvas-photo-check';
import { PHOTO_CHECK } from './core/photos/photo-check';
import { PHRASE_VECTORS } from './core/voice/meaning/phrase-vectors';
import { browserPhraseVectors } from './core/voice/meaning/worker-phrase-vectors';
import { SPEECH_INPUT, SPEECH_OUTPUT } from './core/voice/speech';
import { RecordedSpeech } from './core/voice/recorded/recorded-speech';
import { ServerVoice } from './core/voice/recorded/server-voice';
import { WebAudioPlayer, loadClips } from './core/voice/recorded/web-audio-player';
import { WebSpeechInput, WebSpeechOutput } from './core/voice/web-speech';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([authInterceptor, libraryNamesInterceptor])),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withNavigationErrorHandler((e) => inject(LostPage).onError(e)),
    ),
    { provide: RouteReuseStrategy, useClass: PagePerRecord },
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    { provide: ErrorStateMatcher, useExisting: WrongAnswer },
    provideTransloco({
      config: {
        availableLangs: [...LANGUAGES],
        defaultLang: chosenLanguage(),
        fallbackLang: 'uk',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
    // Speech adapters: swap these lines to use another engine (e.g. a server-side ASR).
    { provide: PHOTO_CHECK, useFactory: () => new CanvasPhotoCheck() },
    { provide: SPEECH_INPUT, useFactory: () => new WebSpeechInput(window) },
    {
      provide: SPEECH_OUTPUT,
      useFactory: () => {
        const i18n = inject(TranslocoService);
        return new RecordedSpeech(
          new WebSpeechOutput(window),
          new WebAudioPlayer(window),
          () => loadClips(window),
          inject(ServerVoice),
          () => i18n.translate('narrator.unsaid'),
        );
      },
    },
    { provide: PHRASE_VECTORS, useFactory: () => browserPhraseVectors(window) },
    provideAppInitializer(() => inject(SiteLanguage).announce()),
    provideAppInitializer(() => inject(AuthService).restoreSession()),
    // Take the person to the login page (and say so) when their session ends on its own.
    provideAppInitializer(() => void inject(SessionExit)),
    provideAppInitializer(() => void inject(LetterLanguage)),
    // Own-reader users: move the focus to the page content on an in-app navigation (the site stays silent).
    provideAppInitializer(() => void inject(NavigationFocus)),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
