import { Injectable, inject, signal, NgZone } from '@angular/core';
import {
  collection,
  onSnapshot,
  addDoc,
  deleteDoc,
  getDocs,
  doc,
  query,
  orderBy
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import { Suggestion } from '../models/suggestion.model';

const STORAGE_SUGGESTIONS_KEY = 'familia_suggestions_backup';

@Injectable({
  providedIn: 'root'
})
export class SuggestionService {
  private readonly firebaseService = inject(FirebaseService);
  private readonly authService = inject(AuthService);
  private readonly ngZone = inject(NgZone);

  readonly suggestions = signal<Suggestion[]>([]);
  readonly loading = signal<boolean>(true);

  constructor() {
    this.loadLocalBackup();
    if (this.firebaseService.isBrowser() && this.firebaseService.db) {
      this.initListener();
    } else {
      this.loading.set(false);
    }
  }

  private initListener(): void {
    const db = this.firebaseService.db;
    if (!db) return;

    try {
      const colRef = collection(db, 'sugerencias');

      const processSnapshot = (snapshot: any) => {
        const items: Suggestion[] = [];
        snapshot.forEach((snap: any) => {
          const d = snap.data();
          items.push({
            id: snap.id,
            titulo: d['titulo'] || '',
            descripcion: d['descripcion'] || '',
            capturaUrl: d['capturaUrl'] || '',
            usuarioNombre: d['usuarioNombre'] || 'Anónimo',
            usuarioEmail: d['usuarioEmail'] || '',
            usuarioUid: d['usuarioUid'] || '',
            fecha: d['fecha'] || 0
          });
        });

        // Ordenar siempre por fecha descendente
        items.sort((a, b) => (b.fecha || 0) - (a.fecha || 0));

        this.ngZone.run(() => {
          this.suggestions.set(items);
          this.saveLocalBackup(items);
          this.loading.set(false);
        });
      };

      try {
        const q = query(colRef, orderBy('fecha', 'desc'));
        onSnapshot(q, processSnapshot, (err) => {
          console.warn('Aviso escuchando sugerencias con orderBy (reintentando directo):', err);
          onSnapshot(colRef, processSnapshot, (err2) => {
            console.warn('Aviso escuchando sugerencias directo de Firestore:', err2);
            this.ngZone.run(() => this.loading.set(false));
          });
        });
      } catch {
        onSnapshot(colRef, processSnapshot, (err2) => {
          console.warn('Aviso escuchando sugerencias de Firestore:', err2);
          this.ngZone.run(() => this.loading.set(false));
        });
      }
    } catch (e) {
      console.warn('Error inicializando listener de sugerencias:', e);
      this.loading.set(false);
    }
  }

  private loadLocalBackup(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const data = localStorage.getItem(STORAGE_SUGGESTIONS_KEY);
      if (data) {
        this.suggestions.set(JSON.parse(data));
      }
    } catch {
      // ignore
    }
  }

  private saveLocalBackup(items: Suggestion[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_SUGGESTIONS_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  }

  async enviarSugerencia(sugerencia: { titulo: string; descripcion: string; capturaUrl?: string }): Promise<void> {
    const user = this.authService.currentUser();
    const newSug: Suggestion = {
      titulo: sugerencia.titulo.trim(),
      descripcion: sugerencia.descripcion.trim(),
      capturaUrl: sugerencia.capturaUrl || '',
      usuarioNombre: user?.nombre || 'Usuario',
      usuarioEmail: user?.email || '',
      usuarioUid: user?.uid || '',
      fecha: Date.now()
    };

    const db = this.firebaseService.db;
    if (db) {
      try {
        const colRef = collection(db, 'sugerencias');
        const docRef = await addDoc(colRef, newSug);
        this.ngZone.run(() => {
          this.suggestions.update(prev => [
            { ...newSug, id: docRef.id },
            ...prev.filter(s => s.id !== docRef.id)
          ]);
          this.saveLocalBackup(this.suggestions());
        });
      } catch (err: any) {
        console.error('Error guardando sugerencia en Firestore:', err);
        throw new Error('No se pudo enviar la sugerencia a Firestore: ' + (err?.message || 'Error de red o permisos'));
      }
    } else {
      const tempId = 'sug-' + Date.now();
      this.ngZone.run(() => {
        const updated = [{ ...newSug, id: tempId }, ...this.suggestions()];
        this.suggestions.set(updated);
        this.saveLocalBackup(updated);
      });
    }
  }

  async eliminarSugerencia(id: string): Promise<void> {
    const sugToDelete = this.suggestions().find(s => s.id === id);

    this.ngZone.run(() => {
      const updated = this.suggestions().filter(s => s.id !== id);
      this.suggestions.set(updated);
      this.saveLocalBackup(updated);
    });

    const db = this.firebaseService.db;
    if (db) {
      try {
        if (id && !id.startsWith('sug-')) {
          await deleteDoc(doc(db, 'sugerencias', id));
        } else if (sugToDelete) {
          // Si el ID era temporal, buscar por título y fecha en Firestore para asegurar el borrado
          const colRef = collection(db, 'sugerencias');
          const snap = await getDocs(colRef);
          for (const d of snap.docs) {
            const data = d.data();
            if (data['titulo'] === sugToDelete.titulo && Math.abs((data['fecha'] || 0) - sugToDelete.fecha) < 5000) {
              await deleteDoc(doc(db, 'sugerencias', d.id));
              break;
            }
          }
        }
      } catch (err) {
        console.error('Error al eliminar sugerencia de Firestore:', err);
        throw err;
      }
    }
  }
}

