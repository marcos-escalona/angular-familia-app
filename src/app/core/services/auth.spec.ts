import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: FirebaseService, useValue: { db: null, auth: null, isBrowser: () => false } }
      ]
    });
    service = TestBed.inject(AuthService);
  });

  it('debe crearse correctamente e inicializar señales', () => {
    expect(service).toBeTruthy();
    expect(service.currentUser()).toBeNull();
    expect(service.isAdmin()).toBe(false);
  });

  it('debe identificar correctamente si un usuario es administrador', () => {
    // Si no hay usuario activo, isAdmin debe ser falso
    expect(service.isAdmin()).toBe(false);

    // Si el usuario tiene el email del administrador configurado
    service.currentUser.set({
      uid: 'admin_test_123',
      nombre: 'Marcos Admin',
      email: 'marcos.admin@familia.app'
    });

    expect(service.isAdmin()).toBe(true);
  });

  it('un usuario normal no debe tener privilegios de administrador', () => {
    service.currentUser.set({
      uid: 'user_regular_456',
      nombre: 'Familiar Normal',
      email: 'familiar@correo.com'
    });

    expect(service.isAdmin()).toBe(false);
  });
});
