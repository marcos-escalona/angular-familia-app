import { Injectable, inject, signal, computed, NgZone } from '@angular/core';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  doc,
  Firestore
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import { ProfileService } from './profile.service';
import { Gift, GiftCategory, GiftPriority, GiftStatus, GiftOccasion, DeletedGiftNotice, sortGiftsByPriority } from '../models/gift.model';

@Injectable({
  providedIn: 'root'
})
export class GiftService {
  private readonly firebaseService = inject(FirebaseService);
  private readonly authService = inject(AuthService);
  private readonly profileService = inject(ProfileService);
  private readonly ngZone = inject(NgZone);

  private get db(): Firestore | null {
    return this.firebaseService.db;
  }

  // All gifts in real time
  readonly gifts = signal<Gift[]>([]);
  readonly loading = signal<boolean>(true);

  // Deleted gift notices for current user
  readonly deletedGiftNotices = signal<DeletedGiftNotice[]>([]);

  // Gifts created by the current user (Owner view - strictly by UID, sorted highest to lowest priority!)
  readonly myGifts = computed(() => {
    const user = this.authService.currentUser();
    if (!user || !user.uid) return [];
    return sortGiftsByPriority(this.gifts().filter(g => g.duenoUid === user.uid));
  });

  // Gifts reserved or bought by current user for others (strictly by UID!)
  readonly myReservations = computed(() => {
    const user = this.authService.currentUser();
    if (!user || !user.uid) return [];
    return this.gifts().filter(g => {
      // Un usuario nunca tiene como reserva su propio regalo
      if (g.duenoUid === user.uid) return false;
      return g.reservado && g.compradorUid === user.uid;
    });
  });

  // Total budget spent/reserved by current user
  readonly totalReservationsBudget = computed(() => {
    return this.myReservations().reduce((total, gift) => {
      const price = typeof gift.precio === 'number' ? gift.precio : parseFloat(String(gift.precio)) || 0;
      return total + price;
    }, 0);
  });

  // Previous reservations map to detect removals in real-time
  private previousReservations = new Map<string, Gift>();
  private initialLoadDone = false;

  constructor() {
    if (this.firebaseService.isBrowser() && this.db) {
      this.initGiftsListener();
      this.initNoticesListener();
    } else {
      this.loading.set(false);
    }
  }

  private initGiftsListener(): void {
    if (!this.db) return;
    const giftsCol = collection(this.db, 'regalos');

    onSnapshot(giftsCol, (snapshot) => {
      const items: Gift[] = [];
      const currentIds = new Set<string>();

      snapshot.forEach((docSnap) => {
        if (currentIds.has(docSnap.id)) return;
        currentIds.add(docSnap.id);
        const data = docSnap.data();
        const gift: Gift = {
          id: docSnap.id,
          item: data['item'] || 'Regalo sin nombre',
          precio: typeof data['precio'] === 'number' ? data['precio'] : parseFloat(data['precio']) || 0,
          url: data['url'] || '',
          descripcion: data['descripcion'] || '',
          categoria: (data['categoria'] as GiftCategory) || 'Otros',
          prioridad: (data['prioridad'] as GiftPriority) || 'Me hace mucha ilusión',
          imagen: data['imagen'] || '',
          tienda: data['tienda'] || '',
          dueno: data['dueno'] || 'Familia',
          duenoUid: data['duenoUid'] || '',
          duenoFoto: data['duenoFoto'] || '',
          reservado: !!data['reservado'],
          comprador: data['comprador'] || null,
          compradorUid: data['compradorUid'] || null,
          estado: (data['estado'] as GiftStatus) || (data['reservado'] ? 'reservado' : 'disponible'),
          ocasion: (data['ocasion'] as GiftOccasion) || (data['reservado'] ? 'Reyes Magos' : undefined),
          listaIds: Array.isArray(data['listaIds']) ? data['listaIds'] : undefined,
          fechaCreacion: data['fechaCreacion'] || 0
        };
        items.push(gift);
      });

      // Detect in-session removals of gifts that current user had reserved
      const currentUser = this.authService.currentUser();
      if (this.initialLoadDone && currentUser) {
        this.previousReservations.forEach((prevGift, id) => {
          if (!currentIds.has(id)) {
            // It was removed! Add in-memory notice if not already present
            this.ngZone.run(() => {
              this.deletedGiftNotices.update(notices => [
                {
                  id: 'local-' + Date.now() + '-' + id,
                  paraUsuario: currentUser.nombre,
                  paraUid: currentUser.uid,
                  regaloItem: prevGift.item,
                  dueno: prevGift.dueno,
                  precio: prevGift.precio,
                  fecha: Date.now()
                },
                ...notices
              ]);
            });
          }
        });
      }

      // Update previous reservations map for current user (strictly by UID)
      this.previousReservations.clear();
      if (currentUser && currentUser.uid) {
        items.forEach(g => {
          const isMine = g.duenoUid === currentUser.uid;
          const iReserved = g.compradorUid === currentUser.uid;
          if (!isMine && g.reservado && iReserved && g.id) {
            this.previousReservations.set(g.id, g);
          }
        });
      }

      this.initialLoadDone = true;

      // Wrap in NgZone so Angular detects changes immediately without page refresh
      const sortedItems = sortGiftsByPriority(items);
      this.ngZone.run(() => {
        this.gifts.set(sortedItems);
        this.loading.set(false);
      });
    }, (error) => {
      console.error('Error escuchando regalos de Firestore:', error);
      this.ngZone.run(() => {
        this.loading.set(false);
      });
    });
  }

  private initNoticesListener(): void {
    if (!this.db) return;
    const noticesCol = collection(this.db, 'avisos_eliminados');

    onSnapshot(noticesCol, (snapshot) => {
      const user = this.authService.currentUser();
      const list: DeletedGiftNotice[] = [];

      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        const notice: DeletedGiftNotice = {
          id: docSnap.id,
          paraUsuario: data['paraUsuario'] || '',
          paraUid: data['paraUid'] || '',
          regaloItem: data['regaloItem'] || '',
          dueno: data['dueno'] || '',
          duenoUid: data['duenoUid'] || '',
          precio: data['precio'] || 0,
          fecha: data['fecha'] || Date.now(),
          leido: !!data['leido']
        };

        if (user) {
          const isForMe =
            (notice.paraUid && notice.paraUid === user.uid) ||
            (notice.paraUsuario && notice.paraUsuario.toLowerCase() === user.nombre.toLowerCase());
          if (isForMe && !notice.leido) {
            list.push(notice);
          }
        }
      });

      this.ngZone.run(() => {
        // Merge with any local notices without duplicating
        this.deletedGiftNotices.update(current => {
          const localOnly = current.filter(n => n.id?.startsWith('local-'));
          const existingIds = new Set(list.map(n => n.id));
          return [...list, ...localOnly.filter(n => !existingIds.has(n.id))];
        });
      });
    });
  }

  async dismissNotice(noticeId: string): Promise<void> {
    // Optimistic removal
    this.deletedGiftNotices.update(notices => notices.filter(n => n.id !== noticeId));

    if (this.db && noticeId && !noticeId.startsWith('local-')) {
      try {
        await deleteDoc(doc(this.db, 'avisos_eliminados', noticeId));
      } catch (e) {
        console.warn('Error borrando aviso:', e);
      }
    }
  }

  async addGift(gift: {
    item: string;
    precio: number;
    url?: string;
    descripcion?: string;
    categoria: GiftCategory;
    prioridad: GiftPriority;
    imagen?: string;
    tienda?: string;
    listaIds?: string[];
  }): Promise<void> {
    if (!this.db) throw new Error('Base de datos no inicializada');
    const user = this.authService.currentUser();
    if (!user) throw new Error('Usuario no autenticado');

    const defaultListId = `default_${user.uid}`;
    const effectiveListaIds =
      gift.listaIds && gift.listaIds.length > 0
        ? Array.from(new Set(gift.listaIds.filter(Boolean)))
        : [defaultListId];

    const newGift = {
      item: gift.item.trim(),
      precio: gift.precio || 0,
      url: gift.url?.trim() || '',
      descripcion: gift.descripcion?.trim() || '',
      categoria: gift.categoria || 'Otros',
      prioridad: gift.prioridad || 'Me hace mucha ilusión',
      imagen: gift.imagen?.trim() || '',
      tienda: gift.tienda?.trim() || '',
      dueno: user.nombre,
      duenoUid: user.uid,
      duenoFoto: user.fotoUrl || '',
      reservado: false,
      comprador: null,
      compradorUid: null,
      estado: 'disponible',
      listaIds: effectiveListaIds,
      fechaCreacion: Date.now()
    };

    const docRef = await addDoc(collection(this.db, 'regalos'), newGift);

    // Evitar duplicado visual si onSnapshot ya añadió el regalo en tiempo real
    this.gifts.update(items => {
      if (items.some(g => g.id === docRef.id)) {
        return sortGiftsByPriority(items);
      }
      return sortGiftsByPriority([
        { id: docRef.id, ...newGift, estado: 'disponible' as GiftStatus },
        ...items
      ]);
    });
  }

  getEffectiveListIds(gift: Gift): string[] {
    const defaultId = `default_${gift.duenoUid || ''}`;
    if (gift.listaIds && gift.listaIds.length > 0) {
      return [...gift.listaIds];
    }
    return [defaultId];
  }

  giftBelongsToList(gift: Gift, listId: string): boolean {
    if (!listId) return true;
    return this.getEffectiveListIds(gift).includes(listId);
  }

  // Mover un regalo de una lista del usuario a otra lista suya
  async moveGiftToList(giftId: string, fromListId: string, toListId: string): Promise<void> {
    if (!giftId || !toListId || fromListId === toListId) return;
    const gift = this.gifts().find(g => g.id === giftId);
    if (!gift) return;

    const current = this.getEffectiveListIds(gift).filter(id => id !== fromListId);
    const nextIds = Array.from(new Set([...current, toListId]));
    await this.updateGift(giftId, { listaIds: nextIds });
  }

  // Agregar (compartir) un regalo también en otra lista del usuario sin quitarlo de la actual
  async addGiftToList(giftId: string, toListId: string): Promise<void> {
    if (!giftId || !toListId) return;
    const gift = this.gifts().find(g => g.id === giftId);
    if (!gift) return;

    const current = this.getEffectiveListIds(gift);
    if (current.includes(toListId)) return;
    const nextIds = Array.from(new Set([...current, toListId]));
    await this.updateGift(giftId, { listaIds: nextIds });
  }

  // Quitar un regalo únicamente de una lista concreta (si está en más de una lista)
  async removeGiftFromList(giftId: string, listId: string): Promise<void> {
    if (!giftId || !listId) return;
    const gift = this.gifts().find(g => g.id === giftId);
    if (!gift) return;

    const current = this.getEffectiveListIds(gift);
    if (current.length <= 1) {
      await this.deleteGift(giftId);
      return;
    }
    const nextIds = current.filter(id => id !== listId);
    await this.updateGift(giftId, { listaIds: nextIds });
  }

  // Reasignar regalos de una lista eliminada a la Lista Principal para no perderlos
  async reassignDeletedListGifts(duenoUid: string, deletedListId: string, fallbackListId: string): Promise<void> {
    const affected = this.gifts().filter(
      g => g.duenoUid === duenoUid && g.id && this.getEffectiveListIds(g).includes(deletedListId)
    );
    for (const g of affected) {
      const remaining = this.getEffectiveListIds(g).filter(id => id !== deletedListId);
      const nextIds = remaining.length > 0 ? remaining : [fallbackListId];
      await this.updateGift(g.id!, { listaIds: Array.from(new Set(nextIds)) });
    }
  }

  async updateGift(id: string, gift: Partial<Gift>): Promise<void> {
    // Optimistic update (re-sorting if priority changed!)
    this.gifts.update(items =>
      sortGiftsByPriority(items.map(g => (g.id === id ? { ...g, ...gift } : g)))
    );

    if (this.db) {
      const docRef = doc(this.db, 'regalos', id);
      await updateDoc(docRef, { ...gift });
    }
  }

  async deleteGift(id: string): Promise<void> {
    const giftToDelete = this.gifts().find(g => g.id === id);

    // If gift was reserved or bought, alert the buyer in Firestore!
    if (giftToDelete && giftToDelete.reservado && (giftToDelete.comprador || giftToDelete.compradorUid) && this.db) {
      try {
        await addDoc(collection(this.db, 'avisos_eliminados'), {
          paraUsuario: giftToDelete.comprador || '',
          paraUid: giftToDelete.compradorUid || '',
          regaloItem: giftToDelete.item,
          dueno: giftToDelete.dueno,
          duenoUid: giftToDelete.duenoUid || '',
          precio: giftToDelete.precio || 0,
          fecha: Date.now(),
          leido: false
        });
      } catch (e) {
        console.warn('Error guardando aviso de eliminación:', e);
      }
    }

    // 1. Optimistic removal (Instant UI update!)
    this.gifts.update(items => items.filter(g => g.id !== id));

    // 2. Persist to Firestore
    if (this.db) {
      try {
        const docRef = doc(this.db, 'regalos', id);
        await deleteDoc(docRef);
      } catch (e) {
        console.error('Error al eliminar regalo de Firestore:', e);
        throw e;
      }
    }
  }

  // Elimina todos los deseos de la lista de un usuario (para Administrador)
  async deleteWishlistByUser(duenoUid: string, duenoNombre: string): Promise<number> {
    const matching = this.gifts().filter(g => {
      if (duenoUid && g.duenoUid) return g.duenoUid === duenoUid;
      return !!(g.dueno && duenoNombre && g.dueno.toLowerCase() === duenoNombre.toLowerCase());
    });

    const idsToDelete = matching.map(g => g.id).filter((id): id is string => !!id);

    this.gifts.update(items => items.filter(g => !idsToDelete.includes(g.id || '')));

    if (this.db && idsToDelete.length > 0) {
      for (const id of idsToDelete) {
        try {
          await deleteDoc(doc(this.db, 'regalos', id));
        } catch (e) {
          console.warn('Error eliminando regalo individual en Firestore:', e);
        }
      }
    }
    return idsToDelete.length;
  }

  // Sincroniza el cambio de nombre del usuario en todos los regalos donde es dueño o comprador (estrictamente por UID)
  async updateOwnerNameInGifts(userUid: string, newName: string): Promise<void> {
    if (!userUid || !newName) return;

    this.gifts.update(items =>
      items.map(g => {
        let updated = { ...g };
        if (g.duenoUid === userUid) updated.dueno = newName;
        if (g.compradorUid === userUid) updated.comprador = newName;
        return updated;
      })
    );

    if (this.db) {
      try {
        const snap = await getDocs(collection(this.db, 'regalos'));
        for (const d of snap.docs) {
          const data = d.data();
          const isOwner = data['duenoUid'] === userUid;
          const isBuyer = data['compradorUid'] === userUid;

          const updatePayload: any = {};
          if (isOwner) updatePayload.dueno = newName;
          if (isBuyer) updatePayload.comprador = newName;

          if (Object.keys(updatePayload).length > 0) {
            await updateDoc(doc(this.db, 'regalos', d.id), updatePayload);
          }
        }
      } catch (e) {
        console.warn('Error actualizando nombres en regalos de Firestore:', e);
      }
    }
  }

  async reserveGift(id: string, ocasion: GiftOccasion = 'Reyes Magos'): Promise<void> {
    const user = this.authService.currentUser();
    if (!user) throw new Error('Debes iniciar sesión para reservar');

    // 1. Optimistic update (INSTANT in UI!)
    this.gifts.update(items =>
      items.map(g =>
        g.id === id
          ? {
              ...g,
              reservado: true,
              estado: 'reservado',
              comprador: user.nombre,
              compradorUid: user.uid,
              ocasion: ocasion
            }
          : g
      )
    );

    // 2. Persist to Firestore
    if (this.db) {
      const docRef = doc(this.db, 'regalos', id);
      await updateDoc(docRef, {
        reservado: true,
        estado: 'reservado',
        comprador: user.nombre,
        compradorUid: user.uid,
        ocasion: ocasion
      });
    }
  }

  async markAsBought(id: string, ocasion?: GiftOccasion): Promise<void> {
    const user = this.authService.currentUser();
    if (!user) throw new Error('Debes iniciar sesión para marcar como comprado');

    const currentGift = this.gifts().find(g => g.id === id);
    const finalOccasion: GiftOccasion = ocasion || currentGift?.ocasion || 'Reyes Magos';

    // 1. Optimistic update (INSTANT in UI!)
    this.gifts.update(items =>
      items.map(g =>
        g.id === id
          ? {
              ...g,
              reservado: true,
              estado: 'comprado',
              comprador: user.nombre,
              compradorUid: user.uid,
              ocasion: finalOccasion
            }
          : g
      )
    );

    // 2. Persist to Firestore
    if (this.db) {
      const docRef = doc(this.db, 'regalos', id);
      await updateDoc(docRef, {
        reservado: true,
        estado: 'comprado',
        comprador: user.nombre,
        compradorUid: user.uid,
        ocasion: finalOccasion
      });
    }
  }

  async cancelReservation(id: string): Promise<void> {
    // 1. Optimistic update (INSTANT in UI!)
    this.gifts.update(items =>
      items.map(g =>
        g.id === id
          ? {
              ...g,
              reservado: false,
              estado: 'disponible',
              comprador: null,
              compradorUid: null,
              ocasion: undefined
            }
          : g
      )
    );

    // 2. Persist to Firestore
    if (this.db) {
      const docRef = doc(this.db, 'regalos', id);
      await updateDoc(docRef, {
        reservado: false,
        estado: 'disponible',
        comprador: null,
        compradorUid: null,
        ocasion: null
      });
    }
  }
}
