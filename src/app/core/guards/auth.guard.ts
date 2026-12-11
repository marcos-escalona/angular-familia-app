import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  // Esperar a que la autenticación de Firebase termine de inicializarse
  await authService.waitForAuthReady();

  if (authService.isAuthenticated()) {
    return true;
  }

  // Comprobar si hay sesión en localStorage como fallback
  if (typeof localStorage !== 'undefined' &&
      (localStorage.getItem('familia_admin_session') || localStorage.getItem('familia_user_session'))) {
    return true;
  }

  return router.createUrlTree(['/login']);
};

