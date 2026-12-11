import { Injectable, inject, signal, computed } from '@angular/core';
import {
  signInWithPopup,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  User
} from 'firebase/auth';
import { FirebaseService } from './firebase.service';
import { ProfileService } from './profile.service';
import { UserProfile } from '../models/user-profile.model';
import { ADMIN_PASSWORD } from '../config/firebase.config';

const STORAGE_USER_SESSION = 'familia_user_session';
const STORAGE_ADMIN_SESSION = 'familia_admin_session';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly firebaseService = inject(FirebaseService);
  private readonly profileService = inject(ProfileService);

  readonly currentUser = signal<UserProfile | null>(null);
  readonly loading = signal<boolean>(true);

  private authReadyResolve?: () => void;
  private readonly authReadyPromise = new Promise<void>(resolve => {
    this.authReadyResolve = resolve;
  });

  readonly isAuthenticated = computed(() => !!this.currentUser());
  readonly isAdmin = computed(() => {
    if (typeof localStorage !== 'undefined' && !!localStorage.getItem(STORAGE_ADMIN_SESSION)) {
      return true;
    }
    const u = this.currentUser();
    if (!u) return false;
    return (
      !!u.esAdmin ||
      u.email === 'admin@familia.app' ||
      u.email === 'marcos.admin@familia.app' ||
      u.uid === 'admin-marcos-special-uid'
    );
  });

  constructor() {
    if (this.firebaseService.isBrowser()) {
      this.initAuth();
    } else {
      this.loading.set(false);
      this.authReadyResolve?.();
    }
  }

  async waitForAuthReady(): Promise<void> {
    if (!this.loading()) return;
    // Timeout de seguridad de 3 segundos para no bloquear la navegación si no hay red
    await Promise.race([
      this.authReadyPromise,
      new Promise<void>(res => setTimeout(res, 3000))
    ]);
  }

  private initAuth(): void {
    const auth = this.firebaseService.auth;

    // 1. Restaurar de inmediato la sesión guardada para que no parpadee ni cierre sesión
    if (typeof localStorage !== 'undefined') {
      const savedAdmin = localStorage.getItem(STORAGE_ADMIN_SESSION);
      if (savedAdmin) {
        try {
          const adminProfile = JSON.parse(savedAdmin) as UserProfile;
          this.currentUser.set(adminProfile);
        } catch {
          localStorage.removeItem(STORAGE_ADMIN_SESSION);
        }
      }

      const savedUser = localStorage.getItem(STORAGE_USER_SESSION);
      if (savedUser && !this.currentUser()) {
        try {
          const userProfile = JSON.parse(savedUser) as UserProfile;
          this.currentUser.set(userProfile);
        } catch {
          localStorage.removeItem(STORAGE_USER_SESSION);
        }
      }
    }

    if (!auth) {
      this.loading.set(false);
      this.authReadyResolve?.();
      return;
    }

    // Configurar persistencia local persistente de Firebase Auth
    try {
      setPersistence(auth, browserLocalPersistence).catch(err => {
        console.warn('Aviso configurando persistencia local de Firebase:', err);
      });
    } catch {
      // ignore
    }

    onAuthStateChanged(auth, async (user: User | null) => {
      if (user) {
        // Fetch or create profile
        let profile = await this.profileService.getProfile(user.uid);
        if (!profile) {
          const isExplicitAdmin = user.email === 'admin@familia.app' || user.email === 'marcos.admin@familia.app';
          const initialName = user.displayName || user.email?.split('@')[0] || 'Familiar';
          const uniqueUsername = await this.profileService.claimInitialUsername(user.uid, initialName);
          profile = {
            uid: user.uid,
            nombre: uniqueUsername,
            email: user.email || '',
            fotoUrl: user.photoURL || '',
            googlePhotoUrl: user.photoURL || '',
            avatarEmoji: '🎁',
            esAdmin: isExplicitAdmin
          };
          await this.profileService.saveProfile(profile);
        } else {
          let updated = false;
          if (user.photoURL && user.photoURL !== profile.googlePhotoUrl) {
            profile.googlePhotoUrl = user.photoURL;
            updated = true;
          }
          if (user.photoURL && !profile.fotoUrl && !profile.fotoBorrada && (!profile.avatarEmoji || profile.avatarEmoji === '🎁')) {
            profile.fotoUrl = user.photoURL;
            updated = true;
          }
          if (updated) {
            await this.profileService.saveProfile(profile);
          }
        }
        if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_ADMIN_SESSION)) {
          profile.esAdmin = true;
        }
        this.currentUser.set(profile);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_USER_SESSION, JSON.stringify(profile));
        }
      } else {
        if (typeof localStorage !== 'undefined' && !localStorage.getItem(STORAGE_ADMIN_SESSION)) {
          localStorage.removeItem(STORAGE_USER_SESSION);
          this.currentUser.set(null);
        }
      }
      this.loading.set(false);
      this.authReadyResolve?.();
    });
  }

  async signInWithGoogle(): Promise<void> {
    const auth = this.firebaseService.auth;
    if (!auth) throw new Error('Firebase Auth no disponible');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    const user = result.user;

    let profile = await this.profileService.getProfile(user.uid);
    if (!profile) {
      const isExplicitAdmin = user.email === 'admin@familia.app' || user.email === 'marcos.admin@familia.app';
      const initialName = user.displayName || user.email?.split('@')[0] || 'Familiar';
      const uniqueUsername = await this.profileService.claimInitialUsername(user.uid, initialName);
      profile = {
        uid: user.uid,
        nombre: uniqueUsername,
        email: user.email || '',
        fotoUrl: user.photoURL || '',
        googlePhotoUrl: user.photoURL || '',
        avatarEmoji: '🎁',
        esAdmin: isExplicitAdmin
      };
      await this.profileService.saveProfile(profile);
    } else {
      let updated = false;
      if (user.photoURL && user.photoURL !== profile.googlePhotoUrl) {
        profile.googlePhotoUrl = user.photoURL;
        updated = true;
      }
      if (user.photoURL && !profile.fotoUrl && !profile.fotoBorrada && (!profile.avatarEmoji || profile.avatarEmoji === '🎁')) {
        profile.fotoUrl = user.photoURL;
        updated = true;
      }
      if (updated) {
        await this.profileService.saveProfile(profile);
      }
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('familia_active_group_id');
      localStorage.setItem(STORAGE_USER_SESSION, JSON.stringify(profile));
    }
    this.currentUser.set(profile);
  }

  async loginWithEmail(email: string, pass: string): Promise<void> {
    const auth = this.firebaseService.auth;
    if (!auth) throw new Error('Firebase Auth no disponible');
    const result = await signInWithEmailAndPassword(auth, email, pass);
    const user = result.user;

    let profile = await this.profileService.getProfile(user.uid);
    if (!profile) {
      const isExplicitAdmin = email === 'admin@familia.app' || email === 'marcos.admin@familia.app';
      profile = {
        uid: user.uid,
        nombre: user.displayName || email.split('@')[0],
        email: user.email || email,
        fotoUrl: '',
        esAdmin: isExplicitAdmin
      };
      await this.profileService.saveProfile(profile);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('familia_active_group_id');
      localStorage.setItem(STORAGE_USER_SESSION, JSON.stringify(profile));
    }
    this.currentUser.set(profile);
  }

  async registerWithEmail(email: string, pass: string, nombre: string): Promise<void> {
    const auth = this.firebaseService.auth;
    if (!auth) throw new Error('Firebase Auth no disponible');

    const cleanName = nombre.trim();
    if (!cleanName) throw new Error('El nombre de usuario no puede estar vacío');

    // 1. Verificar primero si el nombre ya existe en la colección independiente usernames
    await this.profileService.checkUsernameAvailability(cleanName);

    // 2. Crear cuenta en Firebase Auth
    const result = await createUserWithEmailAndPassword(auth, email, pass);
    const user = result.user;

    await updateProfile(user, { displayName: cleanName });

    // 3. Reclamar el username en la colección usernames
    await this.profileService.claimInitialUsername(user.uid, cleanName);

    const isExplicitAdmin = email === 'admin@familia.app' || email === 'marcos.admin@familia.app';
    const profile: UserProfile = {
      uid: user.uid,
      nombre: cleanName,
      email: email.trim(),
      fotoUrl: '',
      esAdmin: isExplicitAdmin
    };
    await this.profileService.saveProfile(profile);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('familia_active_group_id');
      localStorage.setItem(STORAGE_USER_SESSION, JSON.stringify(profile));
    }
    this.currentUser.set(profile);
  }

  async loginAsAdmin(password: string): Promise<boolean> {
    if (password.trim() === ADMIN_PASSWORD) {
      let uid = 'admin-marcos-special-uid';
      const auth = this.firebaseService.auth;
      if (auth) {
        try {
          const userCred = await signInWithEmailAndPassword(auth, 'admin@familia.app', ADMIN_PASSWORD);
          uid = userCred.user.uid;
        } catch {
          try {
            const userCred = await createUserWithEmailAndPassword(auth, 'admin@familia.app', ADMIN_PASSWORD);
            uid = userCred.user.uid;
          } catch {
            // Continuar con sesión local si auth no está habilitado o hay error de red
          }
        }
      }

      const adminProfile: UserProfile = {
        uid: uid,
        nombre: 'Marcos (Admin)',
        email: 'marcos.admin@familia.app',
        fotoUrl: '',
        avatarEmoji: '👑',
        esAdmin: true
      };
      localStorage.setItem('familia_admin_session', JSON.stringify(adminProfile));
      localStorage.removeItem('familia_active_group_id');
      this.currentUser.set(adminProfile);
      return true;
    }
    return false;
  }

  async updateCurrentProfile(updated: Partial<UserProfile>): Promise<void> {
    const current = this.currentUser();
    if (!current) return;
    const newProfile: UserProfile = {
      ...current,
      ...updated
    };
    await this.profileService.saveProfile(newProfile);
    this.currentUser.set(newProfile);
    if (typeof localStorage !== 'undefined') {
      if (current.esAdmin) {
        localStorage.setItem(STORAGE_ADMIN_SESSION, JSON.stringify(newProfile));
      } else {
        localStorage.setItem(STORAGE_USER_SESSION, JSON.stringify(newProfile));
      }
    }
  }

  async logout(): Promise<void> {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_ADMIN_SESSION);
      localStorage.removeItem(STORAGE_USER_SESSION);
      localStorage.removeItem('familia_active_group_id');
    }
    const auth = this.firebaseService.auth;
    if (auth) {
      await signOut(auth);
    }
    this.currentUser.set(null);
  }
}

