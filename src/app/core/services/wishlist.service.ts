import { Injectable, inject, signal, computed, effect, NgZone } from '@angular/core';
import { AuthService } from './auth.service';
import { GroupService } from './group.service';
import { ProfileService } from './profile.service';
import { GroupMemberListRef } from '../models/group.model';
import { Wishlist } from '../models/gift.model';

export interface StoredWishlist extends Wishlist {
  gruposExcluidos?: string[];
}

const STORAGE_WISHLISTS_BACKUP_KEY = 'familia_wishlists_backup';

@Injectable({
  providedIn: 'root'
})
export class WishlistService {
  private readonly authService = inject(AuthService);
  private readonly groupService = inject(GroupService);
  private readonly profileService = inject(ProfileService);
  private readonly ngZone = inject(NgZone);

  readonly wishlists = signal<StoredWishlist[]>([]);
  private migratedLocalForUid = new Set<string>();

  // Indica si el usuario actual pertenece a más de un grupo y por tanto puede crear varias listas
  readonly canCreateMultipleLists = computed<boolean>(() => {
    return this.groupService.myJoinedGroups().length > 1;
  });

  // Listas del usuario autenticado (siempre incluye al menos su Lista Principal)
  readonly myWishlists = computed<StoredWishlist[]>(() => {
    const user = this.authService.currentUser();
    if (!user || !user.uid) return [];
    return this.getWishlistsForUser(user.uid, user.nombre);
  });

  constructor() {
    const backup = this.loadLocalBackup();
    if (backup.length > 0) {
      this.wishlists.set(backup);
    }

    // Auto-sincronizar si el usuario ya tenía listas creadas localmente antes de sincronizarse en usuarios/grupos
    effect(() => {
      const user = this.authService.currentUser();
      const joinedGroups = this.groupService.myJoinedGroups();
      const prof = user?.uid ? this.profileService.profiles()[user.uid] : undefined;
      if (!user?.uid || joinedGroups.length === 0 || this.migratedLocalForUid.has(user.uid)) {
        return;
      }
      const localUserLists = this.wishlists().filter(l => l.duenoUid === user.uid);
      const remoteLists = prof?.listasDeseos || [];
      if (localUserLists.some(l => !l.esPrincipal) && remoteLists.length === 0) {
        this.migratedLocalForUid.add(user.uid);
        const merged = this.getWishlistsForUser(user.uid, user.nombre);
        this.persistUserWishlistsEverywhere(user.uid, user.nombre, merged);
      }
    });
  }

  private saveLocalBackup(items: StoredWishlist[]): void {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_WISHLISTS_BACKUP_KEY, JSON.stringify(items));
      } catch {
        // ignore
      }
    }
  }

  private loadLocalBackup(): StoredWishlist[] {
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_WISHLISTS_BACKUP_KEY);
        return raw ? JSON.parse(raw) : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  getDefaultListId(uid: string): string {
    return `default_${uid}`;
  }

  // Obtiene las listas guardadas de un usuario combinando Firestore en tiempo real (usuarios/{uid}) + caché local
  private getRawStoredListsForUser(uid: string): StoredWishlist[] {
    const fromProfile = this.profileService.profiles()[uid]?.listasDeseos;
    if (Array.isArray(fromProfile) && fromProfile.length > 0) {
      return fromProfile;
    }
    return this.wishlists().filter(l => l.duenoUid === uid);
  }

  // Obtiene todas las listas de un usuario (sintetizando su Lista Principal si aún no existe en BD)
  getWishlistsForUser(uid: string, userName: string = 'Mi Lista'): StoredWishlist[] {
    if (!uid) return [];
    const defaultId = this.getDefaultListId(uid);
    const userLists = this.getRawStoredListsForUser(uid);
    const joinedGroupIds = this.groupService.groups()
      .filter(g => g.id && g.miembros?.includes(uid))
      .map(g => g.id!);

    const customLists = userLists
      .filter(l => !l.esPrincipal && l.id !== defaultId)
      .sort((a, b) => (a.fechaCreacion || 0) - (b.fechaCreacion || 0));

    const assignedToCustom = new Set<string>();
    customLists.forEach(l => (l.grupoIds || []).forEach(gid => assignedToCustom.add(gid)));

    const existingPrincipal = userLists.find(l => l.esPrincipal || l.id === defaultId);
    const excluded = new Set<string>(existingPrincipal?.gruposExcluidos || []);

    // La Lista Principal cubre los grupos unidos que NO estén asignados a otra lista personalizada ni excluidos
    const effectivePrincipalGroups = joinedGroupIds.filter(
      gid => !assignedToCustom.has(gid) && !excluded.has(gid)
    );

    const resolvedName = this.profileService.profiles()[uid]?.nombre || userName;

    const principal: StoredWishlist = existingPrincipal
      ? {
          ...existingPrincipal,
          id: existingPrincipal.id || defaultId,
          duenoUid: uid,
          duenoNombre: existingPrincipal.duenoNombre || resolvedName,
          esPrincipal: true,
          grupoIds: effectivePrincipalGroups
        }
      : {
          id: defaultId,
          nombre: 'Lista Principal',
          duenoUid: uid,
          duenoNombre: resolvedName,
          grupoIds: effectivePrincipalGroups,
          esPrincipal: true,
          gruposExcluidos: [],
          fechaCreacion: 0
        };

    return [principal, ...customLists];
  }

  // Resuelve la ÚNICA lista de un usuario que debe mostrarse en un grupo concreto ("Solo puede aparecer una lista al grupo")
  // Garantiza que si el usuario asignó una lista específica a ese grupo, todos los miembros del grupo vean ESA lista y NO la principal.
  getActiveWishlistForUserInGroup(userUid: string, groupId: string): StoredWishlist | null {
    if (!userUid || !groupId) return null;
    const allUserLists = this.getWishlistsForUser(userUid);

    // 1. Buscar primero en las listas personalizadas del usuario (sincronizadas en usuarios/{uid})
    const customMatch = allUserLists.find(l => !l.esPrincipal && l.grupoIds.includes(groupId));
    if (customMatch) {
      return customMatch;
    }

    // 2. Comprobar también el mapa listasPorMiembro sincronizado directamente en el propio documento del grupo (grupos/{groupId})
    const grp = this.groupService.groups().find(g => g.id === groupId);
    if (grp?.listasPorMiembro && Object.prototype.hasOwnProperty.call(grp.listasPorMiembro, userUid)) {
      const ref = grp.listasPorMiembro[userUid];
      if (!ref) {
        return null; // El usuario dejó este grupo explícitamente sin lista
      }
      const matchedInUser = allUserLists.find(l => l.id === ref.id);
      if (matchedInUser) {
        return matchedInUser;
      }
      return {
        id: ref.id,
        nombre: ref.nombre || 'Lista de deseos',
        duenoUid: userUid,
        duenoNombre: this.profileService.profiles()[userUid]?.nombre || '',
        grupoIds: [groupId],
        esPrincipal: !!ref.esPrincipal,
        fechaCreacion: 0
      };
    }

    // 3. Si no hay lista específica para este grupo, comprobar si la Lista Principal cubre este grupo
    const principal = allUserLists.find(l => l.esPrincipal);
    if (principal && principal.grupoIds.includes(groupId)) {
      return principal;
    }

    return null;
  }

  // Crear nueva lista asignándola a uno o varios grupos (garantizando máximo 1 lista por grupo)
  async createWishlist(nombre: string, grupoIds: string[]): Promise<StoredWishlist> {
    const user = this.authService.currentUser();
    if (!user || !user.uid) {
      throw new Error('Debes iniciar sesión para crear una lista.');
    }

    const joinedGroups = this.groupService.myJoinedGroups();
    if (joinedGroups.length <= 1) {
      throw new Error('Debes pertenecer a más de un grupo para crear varias listas de regalos.');
    }

    const cleanName = nombre.trim();
    if (!cleanName) {
      throw new Error('Indica un nombre para la nueva lista de regalos.');
    }

    const cleanGroupIds = Array.from(new Set(grupoIds.filter(Boolean)));
    if (cleanGroupIds.length === 0) {
      throw new Error('Selecciona en qué grupo quieres que aparezca esta nueva lista.');
    }

    const newId = `lista_${user.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newWishlist: StoredWishlist = {
      id: newId,
      nombre: cleanName,
      duenoUid: user.uid,
      duenoNombre: user.nombre,
      grupoIds: cleanGroupIds,
      esPrincipal: false,
      gruposExcluidos: [],
      fechaCreacion: Date.now()
    };

    await this.applyExclusiveGroupAssignment(user.uid, user.nombre, newWishlist, true);
    return newWishlist;
  }

  // Editar nombre y grupos donde aparece una lista existente (manteniendo 1 sola lista por grupo)
  async updateWishlist(listId: string, nombre: string, grupoIds: string[]): Promise<void> {
    const user = this.authService.currentUser();
    if (!user || !user.uid) {
      throw new Error('Debes iniciar sesión para editar la lista.');
    }

    const cleanName = nombre.trim();
    if (!cleanName) {
      throw new Error('El nombre de la lista no puede estar vacío.');
    }

    const currentLists = this.getWishlistsForUser(user.uid, user.nombre);
    const target = currentLists.find(l => l.id === listId);
    if (!target) {
      throw new Error('No se encontró la lista seleccionada.');
    }

    const cleanGroupIds = Array.from(new Set(grupoIds.filter(Boolean)));

    const updatedTarget: StoredWishlist = {
      ...target,
      nombre: cleanName,
      grupoIds: cleanGroupIds
    };

    await this.applyExclusiveGroupAssignment(user.uid, user.nombre, updatedTarget, false);
  }

  private async applyExclusiveGroupAssignment(
    uid: string,
    userName: string,
    savedList: StoredWishlist,
    isNew: boolean
  ): Promise<void> {
    const currentLists = this.getWishlistsForUser(uid, userName);
    const joinedGroupIds = this.groupService.groups()
      .filter(g => g.id && g.miembros?.includes(uid))
      .map(g => g.id!);

    const claimedBySaved = new Set<string>(savedList.grupoIds);
    const updatedUserLists: StoredWishlist[] = [];

    // 1. Actualizar listas personalizadas quitándoles los grupos reclamados por savedList
    const customLists = currentLists.filter(l => !l.esPrincipal);
    const assignedToAnyCustom = new Set<string>();

    if (!savedList.esPrincipal) {
      savedList.grupoIds.forEach(gid => assignedToAnyCustom.add(gid));
    }

    for (const cl of customLists) {
      if (cl.id === savedList.id) {
        updatedUserLists.push(savedList);
      } else {
        const remaining = cl.grupoIds.filter(gid => !claimedBySaved.has(gid));
        remaining.forEach(gid => assignedToAnyCustom.add(gid));
        updatedUserLists.push({ ...cl, grupoIds: remaining });
      }
    }

    if (isNew && !savedList.esPrincipal) {
      updatedUserLists.push(savedList);
    }

    // 2. Actualizar la Lista Principal quitándole cualquier grupo asignado a una lista personalizada
    const existingPrincipal = currentLists.find(l => l.esPrincipal)!;
    let principalGroups: string[];
    let principalExcluded: string[];

    if (savedList.esPrincipal) {
      principalGroups = savedList.grupoIds.filter(gid => !assignedToAnyCustom.has(gid));
      principalExcluded = joinedGroupIds.filter(
        gid => !principalGroups.includes(gid) && !assignedToAnyCustom.has(gid)
      );
      updatedUserLists.unshift({
        ...existingPrincipal,
        ...savedList,
        esPrincipal: true,
        grupoIds: principalGroups,
        gruposExcluidos: principalExcluded
      });
    } else {
      const prevExcluded = new Set<string>(existingPrincipal.gruposExcluidos || []);
      principalGroups = joinedGroupIds.filter(
        gid => !assignedToAnyCustom.has(gid) && !prevExcluded.has(gid)
      );
      principalExcluded = Array.from(prevExcluded).filter(gid => !assignedToAnyCustom.has(gid));
      updatedUserLists.unshift({
        ...existingPrincipal,
        esPrincipal: true,
        grupoIds: principalGroups,
        gruposExcluidos: principalExcluded
      });
    }

    await this.persistUserWishlistsEverywhere(uid, userName, updatedUserLists);
  }

  private async persistUserWishlistsEverywhere(
    uid: string,
    userName: string,
    updatedUserLists: StoredWishlist[]
  ): Promise<void> {
    // 1. Actualizar caché local inmediata
    this.ngZone.run(() => {
      this.wishlists.update(prev => {
        const others = prev.filter(l => l.duenoUid !== uid);
        return [...others, ...updatedUserLists];
      });
      this.saveLocalBackup(this.wishlists());
    });

    // 2. Construir mapa de lista activa por cada grupo al que pertenece el usuario
    const joinedGroupIds = this.groupService.groups()
      .filter(g => g.id && g.miembros?.includes(uid))
      .map(g => g.id!);

    const assignmentsByGroup: Record<string, GroupMemberListRef | null> = {};
    for (const gid of joinedGroupIds) {
      const customAssigned = updatedUserLists.find(l => !l.esPrincipal && l.grupoIds.includes(gid));
      const principalAssigned = updatedUserLists.find(l => l.esPrincipal && l.grupoIds.includes(gid));
      const chosen = customAssigned || principalAssigned || null;
      assignmentsByGroup[gid] = chosen && chosen.id
        ? { id: chosen.id, nombre: chosen.nombre, esPrincipal: !!chosen.esPrincipal }
        : null;
    }

    // 3. Sincronizar en tiempo real tanto en usuarios/{uid} como en grupos/{groupId}
    await Promise.all([
      this.profileService.saveUserWishlists(uid, userName, updatedUserLists),
      this.groupService.syncUserListsInGroups(uid, assignmentsByGroup)
    ]);
  }

  // Eliminar una lista personalizada (sus grupos libres vuelven a estar cubiertos por la Lista Principal)
  async deleteWishlist(listId: string): Promise<string> {
    const user = this.authService.currentUser();
    if (!user || !user.uid) {
      throw new Error('Debes iniciar sesión.');
    }

    const defaultId = this.getDefaultListId(user.uid);
    const currentLists = this.getWishlistsForUser(user.uid, user.nombre);
    const target = currentLists.find(l => l.id === listId);
    if (!target || target.esPrincipal || listId === defaultId) {
      throw new Error('La lista principal no se puede eliminar.');
    }

    const remainingCustom = currentLists.filter(l => !l.esPrincipal && l.id !== listId);
    const assignedToRemainingCustom = new Set<string>();
    remainingCustom.forEach(l => l.grupoIds.forEach(gid => assignedToRemainingCustom.add(gid)));

    const existingPrincipal = currentLists.find(l => l.esPrincipal)!;
    const prevExcluded = new Set<string>(existingPrincipal.gruposExcluidos || []);
    const joinedGroupIds = this.groupService.groups()
      .filter(g => g.id && g.miembros?.includes(user.uid))
      .map(g => g.id!);

    const updatedPrincipal: StoredWishlist = {
      ...existingPrincipal,
      esPrincipal: true,
      grupoIds: joinedGroupIds.filter(gid => !assignedToRemainingCustom.has(gid) && !prevExcluded.has(gid))
    };

    const nextLists = [updatedPrincipal, ...remainingCustom];
    await this.persistUserWishlistsEverywhere(user.uid, user.nombre, nextLists);

    return defaultId;
  }
}
