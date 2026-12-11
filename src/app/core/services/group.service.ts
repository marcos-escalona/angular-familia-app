import { Injectable, inject, signal, computed, NgZone } from '@angular/core';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  doc,
  arrayUnion,
  arrayRemove,
  Firestore
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import { Group, GroupRemovalNotice, GroupMemberListRef } from '../models/group.model';

const STORAGE_ACTIVE_GROUP_KEY = 'familia_active_group_id';
const STORAGE_GROUPS_BACKUP_KEY = 'familia_groups_backup';

@Injectable({
  providedIn: 'root'
})
export class GroupService {
  private readonly firebaseService = inject(FirebaseService);
  private readonly authService = inject(AuthService);
  private readonly ngZone = inject(NgZone);

  private get db(): Firestore | null {
    return this.firebaseService.db;
  }

  readonly groups = signal<Group[]>([]);
  readonly activeGroup = signal<Group | null>(null);
  readonly loading = signal<boolean>(true);
  readonly isGroupModalOpen = signal<boolean>(false);
  readonly groupRemovalNotices = signal<GroupRemovalNotice[]>([]);

  // Grupos a los que pertenece el usuario actual (puede estar en varios a la vez)
  readonly myJoinedGroups = computed<Group[]>(() => {
    const user = this.authService.currentUser();
    const all = this.groups();
    if (!user) return [];
    return all.filter(g => g.miembros && g.miembros.includes(user.uid));
  });

  constructor() {
    // Cargar respaldo local de inmediato si existe
    const backup = this.loadLocalBackup();
    if (backup.length > 0) {
      this.groups.set(backup);
      this.syncActiveGroup(backup);
    }

    if (this.firebaseService.isBrowser() && this.db) {
      this.initGroupsListener();
      this.initRemovalNoticesListener();
    } else {
      this.loading.set(false);
    }
  }

  private initGroupsListener(): void {
    if (!this.db) return;
    const groupsCol = collection(this.db, 'grupos');

    onSnapshot(groupsCol, (snapshot) => {
      const items: Group[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        items.push({
          id: docSnap.id,
          nombre: data['nombre'] || 'Grupo sin nombre',
          password: data['password'] || '',
          fechaCreacion: data['fechaCreacion'] || 0,
          creadoPor: data['creadoPor'] || 'Admin',
          miembros: Array.isArray(data['miembros']) ? data['miembros'] : [],
          miembrosNombres: Array.isArray(data['miembrosNombres']) ? data['miembrosNombres'] : [],
          mostrarReservas: data['mostrarReservas'] !== undefined ? data['mostrarReservas'] : true,
          listasPorMiembro:
            data['listasPorMiembro'] && typeof data['listasPorMiembro'] === 'object'
              ? data['listasPorMiembro']
              : {}
        });
      });

      this.ngZone.run(() => {
        if (items.length > 0 || this.groups().length === 0) {
          this.groups.set(items);
          this.saveLocalBackup(items);
        }
        this.syncActiveGroup(this.groups());
        this.loading.set(false);
      });
    }, (error) => {
      console.warn('Aviso escuchando grupos de Firestore (usando almacenamiento local):', error);
      this.ngZone.run(() => this.loading.set(false));
    });
  }

  private initRemovalNoticesListener(): void {
    if (!this.db) return;
    try {
      const colRef = collection(this.db, 'avisos_grupos_eliminados');
      onSnapshot(colRef, (snapshot) => {
        const user = this.authService.currentUser();
        if (!user) {
          this.groupRemovalNotices.set([]);
          return;
        }

        const notices: GroupRemovalNotice[] = [];
        snapshot.forEach((snap) => {
          const d = snap.data();
          const matchUid = d['usuarioUid'] && d['usuarioUid'] === user.uid;
          const matchName = d['usuarioNombre'] && user.nombre && d['usuarioNombre'].toLowerCase() === user.nombre.toLowerCase();
          if (matchUid || matchName) {
            notices.push({
              id: snap.id,
              usuarioUid: d['usuarioUid'] || '',
              usuarioNombre: d['usuarioNombre'] || '',
              grupoId: d['grupoId'] || '',
              grupoNombre: d['grupoNombre'] || 'Grupo',
              fecha: d['fecha'] || 0
            });
          }
        });

        this.ngZone.run(() => {
          this.groupRemovalNotices.set(notices);
          // Si el usuario tenía como activo el grupo del que ha sido expulsado, salir inmediatamente
          const active = this.activeGroup();
          if (active && notices.some(n => n.grupoId === active.id)) {
            this.leaveCurrentGroup();
          }
        });
      }, (err) => {
        console.warn('Aviso escuchando avisos_grupos_eliminados:', err);
      });
    } catch (err) {
      console.warn('Error al iniciar listener de avisos_grupos_eliminados:', err);
    }
  }

  private saveLocalBackup(groups: Group[]): void {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_GROUPS_BACKUP_KEY, JSON.stringify(groups));
      } catch {
        // ignore
      }
    }
  }

  private loadLocalBackup(): Group[] {
    if (typeof localStorage !== 'undefined') {
      try {
        const data = localStorage.getItem(STORAGE_GROUPS_BACKUP_KEY);
        return data ? JSON.parse(data) : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  private syncActiveGroup(items: Group[]): void {
    if (typeof localStorage === 'undefined') return;
    const user = this.authService.currentUser();
    const isAdmin = this.checkIsAdmin();
    const savedId = localStorage.getItem(STORAGE_ACTIVE_GROUP_KEY);

    if (savedId) {
      const found = items.find(g => g.id === savedId);
      if (found) {
        if (isAdmin || (user && found.miembros && found.miembros.includes(user.uid))) {
          this.activeGroup.set(found);
          return;
        } else {
          localStorage.removeItem(STORAGE_ACTIVE_GROUP_KEY);
        }
      }
    }

    const current = this.activeGroup();
    if (current && current.id) {
      const updatedCurrent = items.find(g => g.id === current.id);
      if (updatedCurrent) {
        if (isAdmin || (user && updatedCurrent.miembros && updatedCurrent.miembros.includes(user.uid))) {
          this.activeGroup.set(updatedCurrent);
          return;
        }
      }
    }

    // Al iniciar sesión NO se entra a ningún grupo por defecto.
    // activeGroup permanece null hasta que el usuario decida unirse o elegir uno.
  }

  // Verificación sólida de privilegios de administrador
  checkIsAdmin(): boolean {
    if (this.authService.isAdmin()) return true;
    if (typeof localStorage !== 'undefined' && !!localStorage.getItem('familia_admin_session')) {
      return true;
    }
    const user = this.authService.currentUser();
    return !!(user && (user.esAdmin || user.email === 'admin@familia.app' || user.email === 'marcos.admin@familia.app'));
  }

  // Comprueba si el usuario actual tiene acceso al grupo (miembro o admin)
  isUserMember(group: Group): boolean {
    const user = this.authService.currentUser();
    if (!user) return false;
    if (this.checkIsAdmin()) return true;
    return !!(group.miembros && group.miembros.includes(user.uid));
  }

  // Comprueba si el usuario está explícitamente registrado como miembro del grupo
  isActualMember(group: Group): boolean {
    const user = this.authService.currentUser();
    if (!user) return false;
    return !!(group.miembros && group.miembros.includes(user.uid));
  }

  // Salirse de un grupo: un usuario puede estar en varios grupos a la vez y salirse de cualquiera cuando lo desee
  async leaveGroup(groupId: string): Promise<void> {
    const user = this.authService.currentUser();
    if (!user) return;

    const group = this.groups().find(g => g.id === groupId);
    if (!group || !group.id) return;

    // Actualización local inmediata
    const newMembers = (group.miembros || []).filter(uid => uid !== user.uid);
    const newNames = (group.miembrosNombres || []).filter(name => name.toLowerCase() !== user.nombre.toLowerCase());

    const updatedGroup: Group = {
      ...group,
      miembros: newMembers,
      miembrosNombres: newNames
    };

    this.ngZone.run(() => {
      this.groups.update(prev => prev.map(g => (g.id === groupId ? updatedGroup : g)));
      this.saveLocalBackup(this.groups());

      // Si el grupo del que se sale es el grupo activo actual:
      if (this.activeGroup()?.id === groupId) {
        const remainingJoined = this.groups().filter(g => g.id !== groupId && g.miembros && g.miembros.includes(user.uid));
        if (remainingJoined.length > 0) {
          this.selectActiveGroup(remainingJoined[0]);
        } else {
          this.activeGroup.set(null);
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(STORAGE_ACTIVE_GROUP_KEY);
          }
          this.isGroupModalOpen.set(true);
        }
      }
    });

    // Persistir salida en Firestore
    if (this.db) {
      try {
        const docRef = doc(this.db, 'grupos', groupId);
        await updateDoc(docRef, {
          miembros: arrayRemove(user.uid),
          miembrosNombres: arrayRemove(user.nombre)
        });
      } catch (err) {
        console.warn('Aviso al salir del grupo en Firestore:', err);
      }
    }
  }

  // El usuario intenta unirse o ingresar a un grupo con la contraseña
  async joinGroup(groupId: string, passwordAttempt: string): Promise<{ success: boolean; error?: string }> {
    const group = this.groups().find(g => g.id === groupId);
    if (!group || !group.id) {
      return { success: false, error: 'El grupo no existe' };
    }

    const cleanAttempt = passwordAttempt.trim();
    const cleanPassword = (group.password || '').trim();

    const isAdmin = this.checkIsAdmin();
    if (!isAdmin && cleanAttempt !== cleanPassword) {
      return { success: false, error: 'Contraseña del grupo incorrecta' };
    }

    const user = this.authService.currentUser();
    if (user) {
      // Registrar al usuario en el grupo de forma inmediata
      const currentMembers = group.miembros || [];
      const currentNames = group.miembrosNombres || [];
      if (!currentMembers.includes(user.uid)) {
        group.miembros = [...currentMembers, user.uid];
        group.miembrosNombres = [...currentNames, user.nombre];
      }

      this.groups.update(prev => prev.map(g => (g.id === group.id ? { ...group } : g)));
      this.saveLocalBackup(this.groups());

      if (this.db) {
        try {
          const docRef = doc(this.db, 'grupos', group.id);
          await updateDoc(docRef, {
            miembros: arrayUnion(user.uid),
            miembrosNombres: arrayUnion(user.nombre)
          });
        } catch (err) {
          console.warn('Aviso al registrar miembro en Firestore:', err);
        }
      }
    }

    this.selectActiveGroup(group);
    this.closeGroupModal();
    return { success: true };
  }

  selectActiveGroup(group: Group): void {
    this.activeGroup.set(group);
    if (typeof localStorage !== 'undefined' && group.id) {
      localStorage.setItem(STORAGE_ACTIVE_GROUP_KEY, group.id);
    }
  }

  leaveCurrentGroup(): void {
    this.activeGroup.set(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_ACTIVE_GROUP_KEY);
    }
    this.isGroupModalOpen.set(true);
  }

  openGroupModal(): void {
    this.isGroupModalOpen.set(true);
  }

  closeGroupModal(): void {
    this.isGroupModalOpen.set(false);
  }

  // --- CRUD PARA ADMINISTRADORES ---

  async createGroup(nombre: string, password: string, mostrarReservas: boolean = true): Promise<Group> {
    if (!this.checkIsAdmin()) {
      throw new Error('Solo el administrador puede crear grupos. Inicia sesión como Administrador.');
    }
    if (!nombre || !nombre.trim()) {
      throw new Error('El nombre del grupo no puede estar vacío');
    }
    if (!password || !password.trim()) {
      throw new Error('Debes indicar una contraseña para el grupo');
    }

    const user = this.authService.currentUser();
    const tempId = 'grupo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const newGroupData: Group = {
      id: tempId,
      nombre: nombre.trim(),
      password: password.trim(),
      fechaCreacion: Date.now(),
      creadoPor: user?.nombre || 'Administrador',
      miembros: user ? [user.uid] : [],
      miembrosNombres: user ? [user.nombre] : [],
      mostrarReservas: mostrarReservas !== false
    };

    // 1. Actualización optimista instantánea (garantiza que la UI reaccione de inmediato)
    this.ngZone.run(() => {
      this.groups.update(prev => [newGroupData, ...prev.filter(g => g.id !== tempId)]);
      this.selectActiveGroup(newGroupData);
      this.saveLocalBackup(this.groups());
    });

    // 2. Persistir en Firestore
    if (this.db) {
      try {
        const { id, ...dataToSave } = newGroupData;
        const docRef = await addDoc(collection(this.db, 'grupos'), dataToSave);
        const savedGroup: Group = { id: docRef.id, ...dataToSave };

        this.ngZone.run(() => {
          this.groups.update(prev => [savedGroup, ...prev.filter(g => g.id !== tempId && g.id !== docRef.id)]);
          this.selectActiveGroup(savedGroup);
          this.saveLocalBackup(this.groups());
        });
        return savedGroup;
      } catch (err) {
        console.warn('Aviso al persistir grupo en Firestore (se mantiene en sesión local):', err);
      }
    }

    return newGroupData;
  }

  async updateGroup(id: string, nombre: string, password: string, mostrarReservas?: boolean): Promise<void> {
    if (!this.checkIsAdmin()) {
      throw new Error('Solo el administrador puede editar grupos');
    }
    if (!nombre || !nombre.trim()) {
      throw new Error('El nombre del grupo no puede estar vacío');
    }
    if (!password || !password.trim()) {
      throw new Error('La contraseña no puede estar vacía');
    }

    this.ngZone.run(() => {
      this.groups.update(prev =>
        prev.map(g => {
          if (g.id !== id) return g;
          return {
            ...g,
            nombre: nombre.trim(),
            password: password.trim(),
            mostrarReservas: mostrarReservas !== undefined ? mostrarReservas : (g.mostrarReservas !== false)
          };
        })
      );
      const current = this.activeGroup();
      if (current && current.id === id) {
        this.activeGroup.set({
          ...current,
          nombre: nombre.trim(),
          password: password.trim(),
          mostrarReservas: mostrarReservas !== undefined ? mostrarReservas : (current.mostrarReservas !== false)
        });
      }
      this.saveLocalBackup(this.groups());
    });

    if (this.db) {
      try {
        const docRef = doc(this.db, 'grupos', id);
        const updateData: any = {
          nombre: nombre.trim(),
          password: password.trim()
        };
        if (mostrarReservas !== undefined) {
          updateData.mostrarReservas = mostrarReservas;
        }
        await updateDoc(docRef, updateData);
      } catch (err) {
        console.warn('Aviso al actualizar grupo en Firestore:', err);
      }
    }
  }

  async deleteGroup(id: string): Promise<void> {
    if (!this.checkIsAdmin()) {
      throw new Error('Solo el administrador puede eliminar grupos');
    }

    this.ngZone.run(() => {
      this.groups.update(prev => prev.filter(g => g.id !== id));
      const current = this.activeGroup();
      if (current && current.id === id) {
        this.leaveCurrentGroup();
      }
      this.saveLocalBackup(this.groups());
    });

    if (this.db) {
      try {
        const docRef = doc(this.db, 'grupos', id);
        await deleteDoc(docRef);
      } catch (err) {
        console.warn('Aviso al eliminar grupo en Firestore:', err);
      }
    }
  }

  // Expulsar a un miembro de un grupo como Administrador
  async removeMemberByAdmin(groupId: string, memberUid: string, memberName: string): Promise<void> {
    if (!this.checkIsAdmin()) {
      throw new Error('Solo el administrador puede eliminar miembros del grupo');
    }

    const group = this.groups().find(g => g.id === groupId);
    if (!group) return;

    const newMembers = (group.miembros || []).filter(u => u !== memberUid);
    const newNames = (group.miembrosNombres || []).filter(n => n.toLowerCase() !== memberName.toLowerCase());

    this.ngZone.run(() => {
      this.groups.update(prev =>
        prev.map(g => (g.id === groupId ? { ...g, miembros: newMembers, miembrosNombres: newNames } : g))
      );
      this.saveLocalBackup(this.groups());
    });

    if (this.db) {
      try {
        const docRef = doc(this.db, 'grupos', groupId);
        await updateDoc(docRef, {
          miembros: arrayRemove(memberUid),
          miembrosNombres: arrayRemove(memberName)
        });

        // Guardar aviso para que el usuario expulsado lo reciba al entrar
        await addDoc(collection(this.db, 'avisos_grupos_eliminados'), {
          usuarioUid: memberUid,
          usuarioNombre: memberName,
          grupoId: groupId,
          grupoNombre: group.nombre,
          fecha: Date.now()
        });
      } catch (err) {
        console.warn('Aviso al eliminar miembro en Firestore:', err);
      }
    }
  }

  // El usuario expulsado marca como visto el aviso
  async dismissRemovalNotice(noticeId: string): Promise<void> {
    this.ngZone.run(() => {
      this.groupRemovalNotices.update(prev => prev.filter(n => n.id !== noticeId));
    });

    if (this.db && noticeId) {
      try {
        await deleteDoc(doc(this.db, 'avisos_grupos_eliminados', noticeId));
      } catch (err) {
        console.warn('Aviso al descartar aviso de expulsión de Firestore:', err);
      }
    }
  }

  // Sincroniza el cambio de nombre de usuario en todos los grupos donde participa
  async updateMemberNameInGroups(userUid: string, newName: string, oldName: string): Promise<void> {
    if (!userUid || !newName) return;

    this.ngZone.run(() => {
      this.groups.update(prev =>
        prev.map(g => {
          if (!g.miembros || !g.miembros.includes(userUid)) return g;
          const uIdx = g.miembros.indexOf(userUid);
          const newNames = [...(g.miembrosNombres || [])];
          if (uIdx !== -1 && uIdx < newNames.length) {
            newNames[uIdx] = newName;
          } else if (oldName) {
            const nIdx = newNames.findIndex(n => n.toLowerCase() === oldName.toLowerCase());
            if (nIdx !== -1) newNames[nIdx] = newName;
          }
          return { ...g, miembrosNombres: newNames };
        })
      );
      this.saveLocalBackup(this.groups());
    });

    if (this.db) {
      try {
        const snap = await getDocs(collection(this.db, 'grupos'));
        for (const d of snap.docs) {
          const data = d.data();
          const members: string[] = data['miembros'] || [];
          if (members.includes(userUid)) {
            const uIdx = members.indexOf(userUid);
            const names: string[] = data['miembrosNombres'] || [];
            if (uIdx !== -1 && uIdx < names.length) {
              names[uIdx] = newName;
            } else if (oldName) {
              const nIdx = names.findIndex(n => n.toLowerCase() === oldName.toLowerCase());
              if (nIdx !== -1) names[nIdx] = newName;
            }
            await updateDoc(doc(this.db, 'grupos', d.id), { miembrosNombres: names });
          }
        }
      } catch (err) {
        console.warn('Aviso al actualizar nombre en grupos de Firestore:', err);
      }
    }
  }

  // Sincroniza en cada grupo qué lista concreta muestra el usuario (garantizando que todos los miembros del grupo vean esa lista y NO la principal)
  async syncUserListsInGroups(
    userUid: string,
    assignmentsByGroup: Record<string, GroupMemberListRef | null>
  ): Promise<void> {
    if (!userUid) return;
    const targetGroupIds = Object.keys(assignmentsByGroup);
    if (targetGroupIds.length === 0) return;

    this.ngZone.run(() => {
      this.groups.update(prev =>
        prev.map(g => {
          if (!g.id || !(g.id in assignmentsByGroup)) return g;
          const nextMap = { ...(g.listasPorMiembro || {}), [userUid]: assignmentsByGroup[g.id] };
          return { ...g, listasPorMiembro: nextMap };
        })
      );
      const active = this.activeGroup();
      if (active?.id && active.id in assignmentsByGroup) {
        this.activeGroup.set({
          ...active,
          listasPorMiembro: { ...(active.listasPorMiembro || {}), [userUid]: assignmentsByGroup[active.id] }
        });
      }
      this.saveLocalBackup(this.groups());
    });

    if (this.db) {
      const dbRef = this.db;
      const writes = targetGroupIds.map(gid => {
        const grp = this.groups().find(g => g.id === gid);
        const updatedMap = { ...(grp?.listasPorMiembro || {}), [userUid]: assignmentsByGroup[gid] };
        return updateDoc(doc(dbRef, 'grupos', gid), { listasPorMiembro: updatedMap });
      });
      Promise.all(writes).catch(err => {
        console.warn('Aviso al sincronizar listasPorMiembro en grupos de Firestore:', err);
      });
    }
  }

  // Elimina a un usuario de todos los grupos (al eliminar su cuenta)
  async removeUserFromAllGroups(userUid: string, userName?: string): Promise<void> {
    this.ngZone.run(() => {
      this.groups.update(prev =>
        prev.map(g => {
          const members = (g.miembros || []).filter(u => u !== userUid);
          const names = (g.miembrosNombres || []).filter(n => !userName || n.toLowerCase() !== userName.toLowerCase());
          return { ...g, miembros: members, miembrosNombres: names };
        })
      );
      this.saveLocalBackup(this.groups());
    });

    if (this.db) {
      try {
        const snap = await getDocs(collection(this.db, 'grupos'));
        for (const d of snap.docs) {
          const data = d.data();
          const members: string[] = data['miembros'] || [];
          if (members.includes(userUid)) {
            const newM = members.filter(u => u !== userUid);
            const newN = (data['miembrosNombres'] || []).filter((n: string) => !userName || n.toLowerCase() !== userName.toLowerCase());
            await updateDoc(doc(this.db, 'grupos', d.id), {
              miembros: newM,
              miembrosNombres: newN
            });
          }
        }
      } catch (err) {
        console.warn('Aviso al retirar usuario de grupos de Firestore:', err);
      }
    }
  }
}
