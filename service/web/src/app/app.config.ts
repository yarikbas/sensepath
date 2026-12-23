import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TitleStrategy, provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTransloco } from '@jsverse/transloco';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AuthService } from './core/auth/auth.service';
import { TranslocoHttpLoader } from './core/i18n/transloco-loader';
import { TranslatedTitleStrategy } from './core/i18n/translated-title.strategy';
import { CanvasPhotoCheck } from './core/photos/canvas-photo-check';
import { PHOTO_CHECK } from './core/photos/photo-check';
import { SPEECH_INPUT, SPEECH_OUTPUT } from './core/voice/speech';
import { WebSpeechInput, WebSpeechOutput } from './core/voice/web-speech';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideRouter(routes, withComponentInputBinding()),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    provideTransloco({
      config: {
        availableLangs: ['uk', 'en'],
        defaultLang: 'uk',
        fallbackLang: 'uk',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
    // Speech adapters: swap these two lines to use another engine (e.g. a server-side ASR).
    { provide: PHOTO_CHECK, useFactory: () => new CanvasPhotoCheck() },
    { provide: SPEECH_INPUT, useFactory: () => new WebSpeechInput(window) },
    { provide: SPEECH_OUTPUT, useFactory: () => new WebSpeechOutput(window) },
    provideAppInitializer(() => inject(AuthService).restoreSession()),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
