import { Injectable, inject, signal, NgZone, ErrorHandler } from '@angular/core';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  getDocs
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { AppErrorLog } from '../models/app-error.model';

const STORAGE_ERRORS_KEY = 'familia_errors_log';

@Injectable({
  providedIn: 'root'
})
export class ErrorLogService {
  private readonly firebaseService = inject(FirebaseService);
  private readonly ngZone = inject(NgZone);

  readonly errors = signal<AppErrorLog[]>([]);

  constructor() {
    this.loadFromStorage();
    if (this.firebaseService.isBrowser() && this.firebaseService.db) {
      this.initListener();
    }
  }

  private initListener(): void {
    const db = this.firebaseService.db;
    if (!db) return;

    try {
      const colRef = collection(db, 'errores_app');
      onSnapshot(colRef, (snapshot) => {
        const items: AppErrorLog[] = [];
        snapshot.forEach((snap) => {
          const d = snap.data();
          items.push({
            id: snap.id,
            hash: d['hash'] || snap.id,
            mensaje: d['mensaje'] || 'Error desconocido',
            origen: d['origen'] || '',
            boton: d['boton'] || '',
            usuarioNombre: d['usuarioNombre'] || '',
            usuarioEmail: d['usuarioEmail'] || '',
            usuarioUid: d['usuarioUid'] || '',
            ruta: d['ruta'] || '',
            detallesTecnicos: d['detallesTecnicos'] || '',
            vecesOcurrido: d['vecesOcurrido'] || 1,
            primeraVez: d['primeraVez'] || Date.now(),
            ultimaVez: d['ultimaVez'] || Date.now()
          });
        });

        // Ordenar por última vez ocurrido descendente
        items.sort((a, b) => b.ultimaVez - a.ultimaVez);

        this.ngZone.run(() => {
          this.errors.set(items);
          this.saveToStorage(items);
        });
      }, (err) => {
        console.warn('Aviso escuchando errores en Firestore:', err);
      });
    } catch (e) {
      console.warn('Error inicializando listener de errores:', e);
    }
  }

  private hashString(str: string): string {
    let hash = 0;
    const clean = str.trim().toLowerCase().slice(0, 150);
    for (let i = 0; i < clean.length; i++) {
      hash = (hash << 5) - hash + clean.charCodeAt(i);
      hash |= 0;
    }
    return 'err_' + Math.abs(hash).toString(36);
  }

  private loadFromStorage(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_ERRORS_KEY);
      if (raw) {
        this.errors.set(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
  }

  private saveToStorage(items: AppErrorLog[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_ERRORS_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  }

  logError(
    errorInput: any,
    context?: string | {
      origen?: string;
      boton?: string;
      usuarioNombre?: string;
      usuarioEmail?: string;
      usuarioUid?: string;
      ruta?: string;
      detalles?: string;
    }
  ): void {
    let rawMsg = '';
    let stackTrace = '';

    if (typeof errorInput === 'string') {
      rawMsg = errorInput;
    } else if (errorInput && errorInput.message) {
      rawMsg = errorInput.message;
      if (errorInput.stack) stackTrace = String(errorInput.stack).slice(0, 800);
    } else {
      rawMsg = String(errorInput);
    }

    if (!rawMsg || rawMsg.includes('ResizeObserver') || rawMsg.includes('Non-Error promise rejection')) {
      return; // Ignorar avisos ruidosos del navegador
    }

    let origen = 'App';
    let boton = '';
    let usuarioNombre = '';
    let usuarioEmail = '';
    let usuarioUid = '';
    let ruta = '';
    let detallesTecnicos = stackTrace;

    if (typeof context === 'string') {
      origen = context;
    } else if (context && typeof context === 'object') {
      if (context.origen) origen = context.origen;
      if (context.boton) boton = context.boton;
      if (context.usuarioNombre) usuarioNombre = context.usuarioNombre;
      if (context.usuarioEmail) usuarioEmail = context.usuarioEmail;
      if (context.usuarioUid) usuarioUid = context.usuarioUid;
      if (context.ruta) ruta = context.ruta;
      if (context.detalles) detallesTecnicos = context.detalles;
    }

    // Si no se proporcionaron datos del usuario, intentar recuperarlos de la sesión activa
    if (!usuarioNombre && typeof localStorage !== 'undefined') {
      try {
        const uSession = localStorage.getItem('familia_user_session');
        const aSession = localStorage.getItem('familia_admin_session');
        const s = uSession ? JSON.parse(uSession) : (aSession ? JSON.parse(aSession) : null);
        if (s) {
          usuarioNombre = s.nombre || '';
          usuarioEmail = s.email || '';
          usuarioUid = s.uid || '';
        }
      } catch {
        // ignore
      }
    }

    if (!ruta && typeof window !== 'undefined') {
      ruta = window.location.pathname || '';
    }

    const hash = this.hashString(rawMsg + (boton ? '_' + boton : ''));
    const now = Date.now();
    const existing = this.errors().find(e => e.hash === hash);

    let updatedList: AppErrorLog[];
    let entryToSave: AppErrorLog;

    if (existing) {
      entryToSave = {
        ...existing,
        vecesOcurrido: (existing.vecesOcurrido || 1) + 1,
        ultimaVez: now,
        origen: origen || existing.origen,
        boton: boton || existing.boton,
        usuarioNombre: usuarioNombre || existing.usuarioNombre,
        usuarioEmail: usuarioEmail || existing.usuarioEmail,
        usuarioUid: usuarioUid || existing.usuarioUid,
        ruta: ruta || existing.ruta,
        detallesTecnicos: detallesTecnicos || existing.detallesTecnicos
      };
      updatedList = this.errors().map(e => e.hash === hash ? entryToSave : e);
    } else {
      entryToSave = {
        id: hash,
        hash,
        mensaje: rawMsg.slice(0, 500),
        origen,
        boton,
        usuarioNombre,
        usuarioEmail,
        usuarioUid,
        ruta,
        detallesTecnicos,
        vecesOcurrido: 1,
        primeraVez: now,
        ultimaVez: now
      };
      updatedList = [entryToSave, ...this.errors()];
    }

    updatedList.sort((a, b) => b.ultimaVez - a.ultimaVez);

    this.ngZone.run(() => {
      this.errors.set(updatedList);
      this.saveToStorage(updatedList);
    });

    const db = this.firebaseService.db;
    if (db) {
      try {
        const docRef = doc(db, 'errores_app', hash);
        setDoc(docRef, entryToSave, { merge: true }).catch(err => {
          console.warn('Aviso guardando error en Firestore:', err);
        });
      } catch (err) {
        console.warn('Aviso error doc ref Firestore:', err);
      }
    }
  }

  async eliminarError(hashOrId: string): Promise<void> {
    this.ngZone.run(() => {
      const filtered = this.errors().filter(e => e.hash !== hashOrId && e.id !== hashOrId);
      this.errors.set(filtered);
      this.saveToStorage(filtered);
    });

    const db = this.firebaseService.db;
    if (db) {
      try {
        await deleteDoc(doc(db, 'errores_app', hashOrId));
      } catch (err) {
        console.warn('Aviso borrando error en Firestore:', err);
      }
    }
  }

  async limpiarTodos(): Promise<void> {
    const all = [...this.errors()];
    this.ngZone.run(() => {
      this.errors.set([]);
      this.saveToStorage([]);
    });

    const db = this.firebaseService.db;
    if (db) {
      for (const item of all) {
        try {
          const docId = item.id || item.hash;
          await deleteDoc(doc(db, 'errores_app', docId));
        } catch {
          // ignore
        }
      }
    }
  }
}

// Global Angular ErrorHandler provider
@Injectable()
export class GlobalAppErrorHandler implements ErrorHandler {
  private readonly errorLogService = inject(ErrorLogService);

  handleError(error: any): void {
    console.error('Unhandled error captured:', error);
    this.errorLogService.logError(error, 'Global');
  }
}

