import { Injectable, inject, signal, computed, NgZone } from '@angular/core';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  Firestore
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { UserProfile } from '../models/user-profile.model';

@Injectable({
  providedIn: 'root'
})
export class ProfileService {
  private readonly firebaseService = inject(FirebaseService);
  private readonly ngZone = inject(NgZone);
  private get db(): Firestore | null {
    return this.firebaseService.db;
  }

  readonly profiles = signal<Record<string, UserProfile>>({});
  readonly allProfilesList = computed<UserProfile[]>(() => Object.values(this.profiles()));

  constructor() {
    if (this.firebaseService.isBrowser() && this.db) {
      this.initProfilesListener();
    }
  }

  private initProfilesListener(): void {
    if (!this.db) return;
    const usersCollection = collection(this.db, 'usuarios');
    onSnapshot(usersCollection, snapshot => {
      const map: Record<string, UserProfile> = {};
      snapshot.forEach(docSnap => {
        const data = docSnap.data() as UserProfile;
        map[docSnap.id] = {
          ...data,
          uid: data.uid || docSnap.id
        };
      });
      this.ngZone.run(() => {
        this.profiles.set(map);
      });
    });
  }

  async getProfile(uid: string): Promise<UserProfile | null> {
    if (!this.db) return null;
    try {
      const snap = await getDoc(doc(this.db, 'usuarios', uid));
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }
    } catch (e) {
      console.warn('Error al cargar perfil:', e);
    }
    return null;
  }

  async saveProfile(profile: UserProfile): Promise<void> {
    const existing = this.profiles()[profile.uid];
    const mergedProfile: UserProfile = {
      ...(existing || {}),
      ...profile,
      listasDeseos: profile.listasDeseos !== undefined ? profile.listasDeseos : existing?.listasDeseos,
      fechaActualizacion: Date.now()
    };

    const cleanPayload: Record<string, any> = {};
    Object.entries(mergedProfile).forEach(([k, v]) => {
      if (v !== undefined) {
        cleanPayload[k] = v;
      }
    });

    this.profiles.update(prev => ({
      ...prev,
      [profile.uid]: mergedProfile
    }));

    if (!this.db) return;
    try {
      const ref = doc(this.db, 'usuarios', profile.uid);
      await setDoc(ref, cleanPayload, { merge: true });
    } catch (e) {
      console.error('Error al guardar perfil:', e);
      throw e;
    }
  }

  async saveUserWishlists(
    uid: string,
    userName: string,
    listasDeseos: NonNullable<UserProfile['listasDeseos']>
  ): Promise<void> {
    if (!uid) return;
    const sanitizedLists = listasDeseos.map(l => ({
      id: l.id || `default_${uid}`,
      nombre: l.nombre || 'Lista Principal',
      duenoUid: uid,
      duenoNombre: l.duenoNombre || userName || 'Familiar',
      grupoIds: Array.isArray(l.grupoIds) ? l.grupoIds : [],
      esPrincipal: !!l.esPrincipal,
      gruposExcluidos: Array.isArray(l.gruposExcluidos) ? l.gruposExcluidos : [],
      fechaCreacion: l.fechaCreacion || 0
    }));

    this.ngZone.run(() => {
      this.profiles.update(prev => {
        const existing = prev[uid] || { uid, nombre: userName, email: '' };
        return {
          ...prev,
          [uid]: {
            ...existing,
            listasDeseos: sanitizedLists,
            fechaActualizacion: Date.now()
          }
        };
      });
    });

    if (this.db) {
      try {
        const ref = doc(this.db, 'usuarios', uid);
        await setDoc(
          ref,
          {
            uid,
            listasDeseos: sanitizedLists,
            fechaActualizacion: Date.now()
          },
          { merge: true }
        );
      } catch (e) {
        console.warn('Aviso al sincronizar listasDeseos en usuarios:', e);
      }
    }
  }

  // 1. Verificar si un nombre de usuario ya está ocupado en la colección independiente 'usernames'
  async checkUsernameAvailability(username: string): Promise<void> {
    if (!this.db) return;
    const clean = username.trim();
    if (!clean) throw new Error('El nombre de usuario no puede estar vacío.');
    if (clean.length < 2) throw new Error('El nombre de usuario debe tener al menos 2 caracteres.');
    if (clean.includes('/') || clean.includes('\\') || clean.includes('.')) {
      throw new Error('El nombre de usuario no puede contener barras ni puntos.');
    }
    const key = clean.toLowerCase();
    const snap = await getDoc(doc(this.db, 'usernames', key));
    if (snap.exists()) {
      throw new Error(`El nombre de usuario "${clean}" ya está en uso por otra persona. Por favor, elige otro.`);
    }
  }

  // 2. Reclamar nombre inicial durante registro o primer login
  async claimInitialUsername(uid: string, preferredName: string): Promise<string> {
    if (!this.db) return preferredName;
    const clean = preferredName.trim() || 'Familiar';
    const key = clean.toLowerCase();
    const newUsernameRef = doc(this.db, 'usernames', key);
    try {
      const snap = await getDoc(newUsernameRef);
      if (!snap.exists()) {
        await setDoc(newUsernameRef, {
          uid: uid,
          username: clean,
          fechaCreacion: Date.now()
        });
        return clean;
      } else {
        const data = snap.data();
        if (data && data['uid'] === uid) {
          return clean; // Ya pertenecía a este UID
        }
        // Nombre ocupado por otro: generar variante única
        let uniqueName = clean;
        let counter = 1;
        while (true) {
          uniqueName = `${clean}${Math.floor(100 + Math.random() * 900)}`;
          const checkKey = uniqueName.toLowerCase();
          const checkSnap = await getDoc(doc(this.db, 'usernames', checkKey));
          if (!checkSnap.exists()) {
            await setDoc(doc(this.db, 'usernames', checkKey), {
              uid: uid,
              username: uniqueName,
              fechaCreacion: Date.now()
            });
            return uniqueName;
          }
          counter++;
          if (counter > 10) break;
        }
        return uniqueName;
      }
    } catch (e) {
      console.warn('Aviso reclamando nombre de usuario inicial:', e);
      return clean;
    }
  }

  // 3. CAMBIO DE NOMBRE CON TRANSACCIÓN ATÓMICA DE FIREBASE (REQUISITOS 1 Y 2)
  async changeUsername(uid: string, newUsername: string, oldUsername?: string): Promise<void> {
    if (!this.db) throw new Error('Base de datos no inicializada');

    const cleanNew = newUsername.trim();
    if (!cleanNew) {
      throw new Error('El nombre de usuario no puede estar vacío.');
    }
    if (cleanNew.length < 2) {
      throw new Error('El nombre de usuario debe tener al menos 2 caracteres.');
    }
    if (cleanNew.includes('/') || cleanNew.includes('\\') || cleanNew.includes('.')) {
      throw new Error('El nombre de usuario no puede contener barras ni puntos.');
    }

    const newKey = cleanNew.toLowerCase();
    const oldKey = oldUsername ? oldUsername.trim().toLowerCase() : '';

    // Si el nombre no ha cambiado en minúsculas, solo actualizar presentación
    if (oldKey && oldKey === newKey) {
      const userRef = doc(this.db, 'usuarios', uid);
      await setDoc(userRef, { nombre: cleanNew, fechaActualizacion: Date.now() }, { merge: true });
      this.profiles.update(prev => ({
        ...prev,
        [uid]: { ...(prev[uid] || {}), nombre: cleanNew, fechaActualizacion: Date.now() } as UserProfile
      }));
      return;
    }

    const newUsernameRef = doc(this.db, 'usernames', newKey);
    const oldUsernameRef = oldKey ? doc(this.db, 'usernames', oldKey) : null;
    const userRef = doc(this.db, 'usuarios', uid);

    await runTransaction(this.db, async (transaction) => {
      // 1. VERIFICAR: Comprobar si el documento con el nuevo nombre ya existe en la colección 'usernames'
      const newDoc = await transaction.get(newUsernameRef);
      if (newDoc.exists()) {
        const data = newDoc.data();
        if (data && data['uid'] && data['uid'] !== uid) {
          throw new Error(`El nombre de usuario "${cleanNew}" ya está en uso por otra persona. Por favor, elige otro.`);
        }
      }

      // 2. LIMPIAR EL ANTERIOR: Borrar el documento viejo de la colección 'usernames'
      if (oldUsernameRef) {
        const oldDoc = await transaction.get(oldUsernameRef);
        if (oldDoc.exists()) {
          const oldData = oldDoc.data();
          if (oldData && oldData['uid'] === uid) {
            transaction.delete(oldUsernameRef);
          }
        }
      }

      // 3. CREAR EL NUEVO: Crear nuevo documento en 'usernames' apuntando al UID del usuario
      transaction.set(newUsernameRef, {
        uid: uid,
        username: cleanNew,
        fechaActualizacion: Date.now()
      });

      // 4. ACTUALIZAR EL PERFIL: Actualizar campo nombre en el documento principal del usuario
      transaction.set(
        userRef,
        {
          nombre: cleanNew,
          fechaActualizacion: Date.now()
        },
        { merge: true }
      );
    });

    this.profiles.update(prev => {
      const existing = prev[uid] || { uid, email: '' };
      return {
        ...prev,
        [uid]: { ...existing, nombre: cleanNew, fechaActualizacion: Date.now() }
      };
    });
  }

  getProfileByName(nombre: string): UserProfile | undefined {
    const list = Object.values(this.profiles());
    return list.find(p => p.nombre.toLowerCase() === nombre.toLowerCase());
  }

  async deleteUserProfile(uid: string): Promise<void> {
    const prof = this.profiles()[uid];
    this.profiles.update(prev => {
      const copy = { ...prev };
      delete copy[uid];
      return copy;
    });

    if (this.db) {
      try {
        await deleteDoc(doc(this.db, 'usuarios', uid));
        if (prof && prof.nombre) {
          const key = prof.nombre.trim().toLowerCase();
          await deleteDoc(doc(this.db, 'usernames', key));
        }
      } catch (e) {
        console.error('Error al eliminar perfil de usuario de Firestore:', e);
        throw e;
      }
    }
  }
}
