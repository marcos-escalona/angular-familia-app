import { ApplicationConfig, provideBrowserGlobalErrorListeners, ENVIRONMENT_INITIALIZER, inject, PLATFORM_ID, ErrorHandler } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { FirebaseService } from './core/services/firebase.service';
import { GlobalAppErrorHandler } from './core/services/error-log.service';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withFetch()),
    provideClientHydration(withEventReplay()),
    { provide: ErrorHandler, useClass: GlobalAppErrorHandler },
    {
      provide: ENVIRONMENT_INITIALIZER,
      multi: true,
      useFactory: () => {
        const platformId = inject(PLATFORM_ID);
        const firebaseService = inject(FirebaseService);
        return () => {
          if (isPlatformBrowser(platformId) && firebaseService.app) {
            try {
              const reCaptchaKey = 'PON_AQUI_TU_CLAVE_PUBLICA_DE_RECAPTCHA';
              if (reCaptchaKey && !reCaptchaKey.startsWith('PON_AQUI')) {
                initializeAppCheck(firebaseService.app, {
                  provider: new ReCaptchaV3Provider(reCaptchaKey),
                  isTokenAutoRefreshEnabled: true
                });
              }
            } catch (err) {
              console.warn('Firebase App Check aviso de inicialización:', err);
            }
          }
        };
      }
    }
  ]
};
