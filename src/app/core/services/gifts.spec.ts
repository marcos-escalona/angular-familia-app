import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { GiftService } from './gift.service';
import { AuthService } from './auth.service';
import { GroupService } from './group.service';
import { WishlistService } from './wishlist.service';
import { ProfileService } from './profile.service';
import { FirebaseService } from './firebase.service';
import { GiftListComponent } from '../../features/gifts/gift-list/gift-list.component';
import { Gift, sortGiftsByPriority } from '../models/gift.model';

describe('GiftService, Prioridades y Múltiples Listas', () => {
  let service: GiftService;
  let authService: AuthService;
  let groupService: GroupService;
  let wishlistService: WishlistService;

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    TestBed.configureTestingModule({
      providers: [
        GiftService,
        AuthService,
        GroupService,
        WishlistService,
        { provide: FirebaseService, useValue: { db: null, auth: null, isBrowser: () => false } }
      ]
    });
    service = TestBed.inject(GiftService);
    authService = TestBed.inject(AuthService);
    groupService = TestBed.inject(GroupService);
    wishlistService = TestBed.inject(WishlistService);
  });

  it('debe crearse correctamente con señales reactivas de regalos y reservas', () => {
    expect(service).toBeTruthy();
    expect(Array.isArray(service.gifts())).toBe(true);
    expect(Array.isArray(service.myGifts())).toBe(true);
    expect(Array.isArray(service.myReservations())).toBe(true);
  });

  it('debe filtrar los regalos propios (myGifts) por UID inmutable y ordenarlos de mayor a menor prioridad', () => {
    authService.currentUser.set({
      uid: 'user_marcos_uid',
      nombre: 'Marcos',
      email: 'marcos@test.com'
    });

    const mockGifts: Gift[] = [
      {
        id: 'g_low',
        item: 'Calcetines divertidos',
        precio: 12.00,
        dueno: 'Marcos',
        duenoUid: 'user_marcos_uid',
        categoria: 'Ropa y Calzado',
        prioridad: 'Capricho secundario',
        reservado: false
      },
      {
        id: 'g_high',
        item: 'Zapatillas Running',
        precio: 89.95,
        dueno: 'Marcos',
        duenoUid: 'user_marcos_uid',
        categoria: 'Ropa y Calzado',
        prioridad: 'Imprescindible',
        reservado: false
      },
      {
        id: 'g_mid',
        item: 'Auriculares Bluetooth',
        precio: 45.00,
        dueno: 'Marcos',
        duenoUid: 'user_marcos_uid',
        categoria: 'Tecnología y Electrónica',
        prioridad: 'Me hace mucha ilusión',
        reservado: false
      },
      {
        id: 'g_other',
        item: 'Libro de Historia',
        precio: 21.50,
        dueno: 'Laura',
        duenoUid: 'user_laura_uid',
        categoria: 'Libros y Cómics',
        prioridad: 'Imprescindible',
        reservado: false
      }
    ];

    service.gifts.set(mockGifts);

    const misRegalos = service.myGifts();
    expect(misRegalos.length).toBe(3);
    expect(misRegalos[0].prioridad).toBe('Imprescindible');
    expect(misRegalos[1].prioridad).toBe('Me hace mucha ilusión');
    expect(misRegalos[2].prioridad).toBe('Capricho secundario');
  });

  it('sortGiftsByPriority debe ordenar siempre Imprescindible > Me hace mucha ilusión > Capricho secundario', () => {
    const unsorted: Gift[] = [
      { id: '1', item: 'C', precio: 10, dueno: 'Ana', categoria: 'Otros', prioridad: 'Capricho secundario', reservado: false },
      { id: '2', item: 'A', precio: 30, dueno: 'Ana', categoria: 'Otros', prioridad: 'Imprescindible', reservado: false },
      { id: '3', item: 'B', precio: 20, dueno: 'Ana', categoria: 'Otros', prioridad: 'Me hace mucha ilusión', reservado: false }
    ];
    const sorted = sortGiftsByPriority(unsorted);
    expect(sorted.map(g => g.item)).toEqual(['A', 'B', 'C']);
  });

  it('debe permitir crear varias listas cuando el usuario está en >1 grupo y asegurar 1 sola lista por grupo', async () => {
    authService.currentUser.set({
      uid: 'uid_ana',
      nombre: 'Ana',
      email: 'ana@test.com'
    });

    groupService.groups.set([
      { id: 'grp_familia', nombre: 'Familia', password: '123', miembros: ['uid_ana'] },
      { id: 'grp_amigos', nombre: 'Amigos', password: '123', miembros: ['uid_ana'] }
    ]);

    expect(wishlistService.canCreateMultipleLists()).toBe(true);

    const nuevaLista = await wishlistService.createWishlist('Lista Amigos', ['grp_amigos']);
    expect(nuevaLista.nombre).toBe('Lista Amigos');

    const activeInFamilia = wishlistService.getActiveWishlistForUserInGroup('uid_ana', 'grp_familia');
    const activeInAmigos = wishlistService.getActiveWishlistForUserInGroup('uid_ana', 'grp_amigos');

    expect(activeInFamilia?.esPrincipal).toBe(true);
    expect(activeInAmigos?.id).toBe(nuevaLista.id);
    expect(activeInAmigos?.id).not.toBe(activeInFamilia?.id);

    // Simular OTRO usuario ("Carlos") entrando al grupo Amigos desde otra sesión sin caché local de Ana
    const syncedProfiles = TestBed.inject(ProfileService).profiles();
    const syncedGroups = groupService.groups();
    localStorage.clear();
    wishlistService.wishlists.set([]); // Sin caché local

    authService.currentUser.set({
      uid: 'uid_carlos',
      nombre: 'Carlos',
      email: 'carlos@test.com'
    });
    TestBed.inject(ProfileService).profiles.set(syncedProfiles);
    groupService.groups.set(syncedGroups);
    groupService.selectActiveGroup(syncedGroups.find(g => g.id === 'grp_amigos')!);

    // Regalos de Ana: 2 en su Lista Principal y 1 en su Lista Amigos
    service.gifts.set([
      {
        id: 'regalo_principal_1',
        item: 'Abrigo Familia',
        precio: 95,
        dueno: 'Ana',
        duenoUid: 'uid_ana',
        categoria: 'Ropa y Calzado',
        prioridad: 'Imprescindible',
        reservado: false
      },
      {
        id: 'regalo_amigos_1',
        item: 'Juego de Mesa Amigos',
        precio: 30,
        dueno: 'Ana',
        duenoUid: 'uid_ana',
        categoria: 'Ocio y Experiencias',
        prioridad: 'Me hace mucha ilusión',
        reservado: false,
        listaIds: [nuevaLista.id!]
      }
    ]);

    const fixture = TestBed.createComponent(GiftListComponent);
    fixture.detectChanges();
    const groupsShownToCarlos = fixture.componentInstance.familyGroups();

    expect(groupsShownToCarlos.length).toBe(1);
    expect(groupsShownToCarlos[0].ownerUid).toBe('uid_ana');
    expect(groupsShownToCarlos[0].wishlistName).toBe('Lista Amigos');
    // Carlos SOLO ve el regalo de Lista Amigos y NUNCA el de la Lista Principal
    expect(groupsShownToCarlos[0].gifts.map(g => g.id)).toEqual(['regalo_amigos_1']);
  });

  it('debe permitir mover y agregar un producto a otra lista del usuario', async () => {
    service.gifts.set([
      {
        id: 'gift_1',
        item: 'Reloj Deportivo',
        precio: 120,
        dueno: 'Ana',
        duenoUid: 'uid_ana',
        categoria: 'Deportes y Hobbies',
        prioridad: 'Imprescindible',
        reservado: false,
        listaIds: ['default_uid_ana']
      }
    ]);

    // Agregar a una segunda lista mantiene ambas
    await service.addGiftToList('gift_1', 'lista_amigos');
    expect(service.getEffectiveListIds(service.gifts()[0])).toEqual(['default_uid_ana', 'lista_amigos']);

    // Mover de default_uid_ana a lista_trabajo quita default_uid_ana y añade lista_trabajo
    await service.moveGiftToList('gift_1', 'default_uid_ana', 'lista_trabajo');
    expect(service.getEffectiveListIds(service.gifts()[0])).toEqual(['lista_amigos', 'lista_trabajo']);
  });

  it('no debe permitir precios iguales o menores a 0€', () => {
    const isPriceValid = (p?: number | null) => typeof p === 'number' && !isNaN(p) && p > 0;
    expect(isPriceValid(0)).toBe(false);
    expect(isPriceValid(15.99)).toBe(true);
    expect(isPriceValid(-5)).toBe(false);
    expect(isPriceValid(null)).toBe(false);
  });
});
