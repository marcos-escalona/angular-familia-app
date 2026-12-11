import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { GiftService } from '../../core/services/gift.service';
import { GroupService } from '../../core/services/group.service';
import { ThemeService } from '../../core/services/theme.service';
import { SuggestionService } from '../../core/services/suggestion.service';
import { ErrorLogService } from '../../core/services/error-log.service';
import { ProfileService } from '../../core/services/profile.service';
import { WishlistService, StoredWishlist } from '../../core/services/wishlist.service';
import { GiftListComponent } from '../gifts/gift-list/gift-list.component';
import { GiftFormComponent } from '../gifts/gift-form/gift-form.component';
import { MyReservationsComponent } from '../gifts/my-reservations/my-reservations.component';
import { ProfileEditorComponent } from '../profile/profile-editor/profile-editor.component';
import { SuggestionBoxComponent } from '../suggestions/suggestion-box/suggestion-box.component';
import { AiHelpModalComponent } from '../help/ai-help-modal/ai-help-modal.component';
import { Gift, sortGiftsByPriority } from '../../core/models/gift.model';
import { Group } from '../../core/models/group.model';
import { UserProfile } from '../../core/models/user-profile.model';

type DashboardTab = 'family' | 'my-list' | 'reservations' | 'profile' | 'suggestions' | 'settings' | 'admin' | 'groups';
type AdminSection = 'groups' | 'wishlists' | 'suggestions' | 'profiles' | 'errors' | 'diagnostics';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    GiftListComponent,
    GiftFormComponent,
    MyReservationsComponent,
    ProfileEditorComponent,
    SuggestionBoxComponent,
    AiHelpModalComponent
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css'
})
export class DashboardComponent implements OnInit {
  readonly authService = inject(AuthService);
  readonly giftService = inject(GiftService);
  readonly groupService = inject(GroupService);
  readonly themeService = inject(ThemeService);
  readonly suggestionService = inject(SuggestionService);
  readonly errorLogService = inject(ErrorLogService);
  readonly profileService = inject(ProfileService);
  readonly wishlistService = inject(WishlistService);
  private readonly router = inject(Router);

  showLoginGroupNotification = signal<boolean>(false);

  ngOnInit(): void {
    // Al iniciar sesión no debe meterse en ningún grupo por defecto ni ver listas de ese grupo.
    // Si no tiene grupo seleccionado y no ha descartado el aviso en esta sesión, mostramos la notificación:
    const promptDismissed = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('familia_group_prompt_dismissed');
    if (!this.groupService.activeGroup() && !promptDismissed) {
      this.showLoginGroupNotification.set(true);
    }
  }

  onAcceptGroupNotification(): void {
    this.dismissGroupNotification();
    this.groupService.openGroupModal();
  }

  onDismissGroupNotification(): void {
    this.dismissGroupNotification();
  }

  private dismissGroupNotification(): void {
    this.showLoginGroupNotification.set(false);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('familia_group_prompt_dismissed', 'true');
    }
  }

  activeTab = signal<DashboardTab>('family');
  activeAdminSection = signal<AdminSection>('groups');

  // Form Modal / Drawer State
  showGiftForm = signal<boolean>(false);
  giftToEdit = signal<Gift | null>(null);

  // Estado para múltiples listas de deseos del usuario (Requisito 3)
  selectedMyWishlistId = signal<string>('');
  showWishlistManagerForm = signal<boolean>(false);
  editingWishlist = signal<StoredWishlist | null>(null);
  wishlistFormName = signal<string>('');
  wishlistFormGroupIds = signal<Set<string>>(new Set());
  wishlistFormError = signal<string>('');
  wishlistFormSuccess = signal<string>('');

  activeMyWishlistId = computed<string>(() => {
    const lists = this.wishlistService.myWishlists();
    const sel = this.selectedMyWishlistId();
    if (sel && lists.some(l => l.id === sel)) {
      return sel;
    }
    return lists[0]?.id || '';
  });

  activeMyWishlist = computed<StoredWishlist | null>(() => {
    const id = this.activeMyWishlistId();
    return this.wishlistService.myWishlists().find(l => l.id === id) || null;
  });

  activeMyWishlistGiftsCount = computed<number>(() => {
    const id = this.activeMyWishlistId();
    const mine = this.giftService.myGifts();
    if (!id) return mine.length;
    return mine.filter(g => this.giftService.giftBelongsToList(g, id)).length;
  });

  currentUser = computed(() => this.authService.currentUser());
  isAdmin = computed(() => this.authService.isAdmin());

  reservationsCount = computed(() => this.giftService.myReservations().length);
  myGiftsCount = computed(() => this.giftService.myGifts().length);
  deletedNotices = computed(() => this.giftService.deletedGiftNotices());

  // Estado para gestión de grupos (Admin)
  newGroupName = signal<string>('');
  newGroupPassword = signal<string>('');
  newGroupMostrarReservas = signal<boolean>(true);
  showNewGroupPassword = signal<boolean>(false);
  editingGroup = signal<Group | null>(null);
  editGroupName = signal<string>('');
  editGroupPassword = signal<string>('');
  editGroupMostrarReservas = signal<boolean>(true);
  showEditGroupPassword = signal<boolean>(false);
  showAdminGroupForm = signal<boolean>(false);
  groupActionError = signal<string>('');
  groupActionSuccess = signal<string>('');
  revealedPasswords = signal<Record<string, boolean>>({});

  // Estado para unirse / seleccionar grupo (Usuario)
  selectedGroupIdForJoin = signal<string>('');
  groupJoinPassword = signal<string>('');
  showJoinPassword = signal<boolean>(false);
  groupJoinError = signal<string>('');
  groupJoinLoading = signal<boolean>(false);
  showModalCreateGroup = signal<boolean>(false);

  // Visor de capturas de sugerencias (Admin)
  modalImagePreview = signal<string | null>(null);

  // Menú lateral desplegable a la izquierda
  isSidebarOpen = signal<boolean>(false);
  isSidebarHiddenDesktop = signal<boolean>(false);

  toggleSidebar(): void {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      this.isSidebarHiddenDesktop.update(v => !v);
    } else {
      this.isSidebarOpen.update(v => !v);
    }
  }

  closeSidebar(): void {
    this.isSidebarOpen.set(false);
  }
  adminSelectedUserForGifts = signal<string>('all');
  adminGiftsSearch = signal<string>('');

  // Estado para colapsar / minimizar listas de deseos de usuarios en panel Admin
  collapsedAdminWishlists = signal<Record<string, boolean>>({});

  toggleAdminWishlist(key: string): void {
    this.collapsedAdminWishlists.update(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  }

  isAdminWishlistCollapsed(key: string): boolean {
    return !!this.collapsedAdminWishlists()[key];
  }

  // Estado para selección múltiple de regalos por parte del Admin
  selectedAdminGiftIds = signal<Set<string>>(new Set());

  // Estado para edición de perfiles de usuario por parte del Admin
  editingUserProfile = signal<UserProfile | null>(null);
  adminEditName = signal<string>('');
  adminEditCalzado = signal<string>('');
  adminEditRopa = signal<string>('');
  adminEditAnillo = signal<string>('');
  adminEditGustos = signal<string>('');
  adminEditAlergias = signal<string>('');
  adminEditNoRegalar = signal<string>('');
  adminEditBio = signal<string>('');
  adminEditProfileLoading = signal<boolean>(false);
  adminEditProfileError = signal<string>('');

  // Estado para el sistema integral de tests y diagnóstico en vivo
  diagnosticRunning = signal<boolean>(false);
  diagnosticFixing = signal<boolean>(false);
  diagnosticFixSuccess = signal<string>('');
  diagnosticResults = signal<{
    executedAt: number;
    totalChecks: number;
    passedChecks: number;
    issuesFound: number;
    checks: {
      category: string;
      title: string;
      status: 'ok' | 'warning' | 'error';
      message: string;
      details?: string[];
      canFix?: boolean;
    }[];
  } | null>(null);

  // Listado de usuarios con sus listas de deseos para el Admin
  adminUsersWithGifts = computed(() => {
    const gifts = this.giftService.gifts();
    const profiles = this.profileService.allProfilesList();
    const map: Record<string, { nombre: string; uid?: string; fotoUrl?: string; avatarEmoji?: string; gifts: Gift[] }> = {};

    for (const g of gifts) {
      const key = (g.duenoUid || g.dueno || 'Sin asignar').toLowerCase();
      if (!map[key]) {
        const prof = profiles.find(p => p.uid === g.duenoUid || p.nombre.toLowerCase() === g.dueno.toLowerCase());
        map[key] = {
          nombre: g.dueno,
          uid: g.duenoUid,
          fotoUrl: prof?.fotoUrl,
          avatarEmoji: prof?.avatarEmoji || '🎁',
          gifts: []
        };
      }
      map[key].gifts.push(g);
    }

    for (const p of profiles) {
      const key = (p.uid || p.nombre).toLowerCase();
      if (!map[key]) {
        map[key] = {
          nombre: p.nombre,
          uid: p.uid,
          fotoUrl: p.fotoUrl,
          avatarEmoji: p.avatarEmoji || '🎁',
          gifts: []
        };
      }
    }

    return Object.values(map).map(u => ({
      ...u,
      gifts: sortGiftsByPriority(u.gifts)
    }));
  });

  async dismissNotice(id?: string): Promise<void> {
    if (id) {
      await this.giftService.dismissNotice(id);
    }
  }

  setTab(tab: DashboardTab): void {
    this.activeTab.set(tab);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      this.closeSidebar();
    }
    if (tab !== 'my-list') {
      this.showGiftForm.set(false);
      this.giftToEdit.set(null);
    }
  }

  setAdminSection(sec: AdminSection): void {
    this.activeAdminSection.set(sec);
  }

  openAddGift(): void {
    const user = this.currentUser();
    const activeGrp = this.groupService.activeGroup();
    if (this.activeTab() === 'family' && user?.uid && activeGrp?.id) {
      const groupList = this.wishlistService.getActiveWishlistForUserInGroup(user.uid, activeGrp.id);
      if (groupList?.id) {
        this.selectedMyWishlistId.set(groupList.id);
      }
    }
    this.giftToEdit.set(null);
    this.showGiftForm.set(true);
    this.activeTab.set('my-list');
  }

  // --- GESTIÓN DE MÚLTIPLES LISTAS DE REGALOS DEL USUARIO (REQUISITO 3) ---

  selectMyWishlist(listId?: string): void {
    if (!listId) return;
    this.selectedMyWishlistId.set(listId);
    this.showGiftForm.set(false);
    this.giftToEdit.set(null);
  }

  getWishlistGiftsCount(listId?: string): number {
    if (!listId) return 0;
    return this.giftService.myGifts().filter(g => this.giftService.giftBelongsToList(g, listId)).length;
  }

  getWishlistGroupNames(wl: StoredWishlist): string[] {
    const allGroups = this.groupService.groups();
    return (wl.grupoIds || [])
      .map(gid => allGroups.find(g => g.id === gid)?.nombre)
      .filter((n): n is string => !!n);
  }

  getCurrentListNameInGroup(groupId?: string): string {
    const user = this.currentUser();
    if (!user?.uid || !groupId) return 'Ninguna';
    const active = this.wishlistService.getActiveWishlistForUserInGroup(user.uid, groupId);
    return active?.nombre || 'Ninguna';
  }

  openCreateWishlistForm(): void {
    this.editingWishlist.set(null);
    this.wishlistFormName.set('');
    this.wishlistFormGroupIds.set(new Set());
    this.wishlistFormError.set('');
    this.showWishlistManagerForm.set(true);
  }

  openEditWishlistForm(wl: StoredWishlist): void {
    this.editingWishlist.set(wl);
    this.wishlistFormName.set(wl.nombre);
    this.wishlistFormGroupIds.set(new Set(wl.grupoIds || []));
    this.wishlistFormError.set('');
    this.showWishlistManagerForm.set(true);
  }

  closeWishlistManagerForm(): void {
    this.showWishlistManagerForm.set(false);
    this.editingWishlist.set(null);
    this.wishlistFormError.set('');
  }

  isGroupCheckedInWishlistForm(groupId?: string): boolean {
    if (!groupId) return false;
    return this.wishlistFormGroupIds().has(groupId);
  }

  toggleGroupInWishlistForm(groupId?: string): void {
    if (!groupId) return;
    this.wishlistFormGroupIds.update(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  }

  async onSaveWishlistForm(): Promise<void> {
    this.wishlistFormError.set('');
    try {
      const groupIds = Array.from(this.wishlistFormGroupIds());
      const editing = this.editingWishlist();
      if (editing && editing.id) {
        await this.wishlistService.updateWishlist(editing.id, this.wishlistFormName(), groupIds);
        this.wishlistFormSuccess.set(`✅ Lista «${this.wishlistFormName().trim()}» actualizada correctamente.`);
      } else {
        const created = await this.wishlistService.createWishlist(this.wishlistFormName(), groupIds);
        if (created.id) {
          this.selectedMyWishlistId.set(created.id);
        }
        this.wishlistFormSuccess.set(`✨ Nueva lista «${created.nombre}» creada y vinculada al grupo seleccionado.`);
      }
      this.closeWishlistManagerForm();
      setTimeout(() => this.wishlistFormSuccess.set(''), 4500);
    } catch (err: any) {
      this.wishlistFormError.set(err?.message || 'Error al guardar la lista de deseos.');
    }
  }

  async onDeleteMyWishlist(wl: StoredWishlist): Promise<void> {
    const user = this.currentUser();
    if (!user?.uid || !wl.id || wl.esPrincipal) return;
    if (
      confirm(
        `¿Eliminar la lista «${wl.nombre}»?\n\nSus productos no se borrarán: pasarán a estar en tu Lista Principal.`
      )
    ) {
      try {
        const fallbackId = await this.wishlistService.deleteWishlist(wl.id);
        await this.giftService.reassignDeletedListGifts(user.uid, wl.id, fallbackId);
        this.selectedMyWishlistId.set(fallbackId);
        this.wishlistFormSuccess.set(`🗑️ Lista «${wl.nombre}» eliminada. Sus deseos están en tu Lista Principal.`);
        setTimeout(() => this.wishlistFormSuccess.set(''), 4500);
      } catch (err: any) {
        this.wishlistFormError.set(err?.message || 'No se pudo eliminar la lista.');
      }
    }
  }

  onEditGift(gift: Gift): void {
    this.giftToEdit.set(gift);
    this.showGiftForm.set(true);
    this.activeTab.set('my-list');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onGiftSaved(): void {
    this.showGiftForm.set(false);
    this.giftToEdit.set(null);
  }

  onGiftCancelled(): void {
    this.showGiftForm.set(false);
    this.giftToEdit.set(null);
  }

  async logout(): Promise<void> {
    if (confirm('¿Cerrar sesión de tu lista familiar?')) {
      await this.authService.logout();
      this.router.navigate(['/login']);
    }
  }

  // --- MÉTODOS DE GESTIÓN DE GRUPOS (ADMINISTRADOR) ---

  togglePasswordVisibility(groupId: string): void {
    this.revealedPasswords.update(prev => ({
      ...prev,
      [groupId]: !prev[groupId]
    }));
  }

  async onCreateGroup(): Promise<void> {
    if (!this.newGroupName().trim() || !this.newGroupPassword().trim()) {
      this.groupActionError.set('Debes indicar el nombre y la contraseña del grupo');
      return;
    }
    try {
      this.groupActionError.set('');
      await this.groupService.createGroup(
        this.newGroupName(),
        this.newGroupPassword(),
        this.newGroupMostrarReservas()
      );
      this.newGroupName.set('');
      this.newGroupPassword.set('');
      this.newGroupMostrarReservas.set(true);
      this.showAdminGroupForm.set(false);
      this.groupActionSuccess.set('✨ Grupo creado correctamente con acceso seguro');
      setTimeout(() => this.groupActionSuccess.set(''), 4000);
    } catch (err: any) {
      this.groupActionError.set(err.message || 'Error al crear el grupo');
    }
  }

  async onCreateGroupFromModal(): Promise<void> {
    if (!this.newGroupName().trim() || !this.newGroupPassword().trim()) {
      this.groupJoinError.set('Debes indicar el nombre y la contraseña del grupo');
      return;
    }
    try {
      this.groupJoinError.set('');
      await this.groupService.createGroup(
        this.newGroupName(),
        this.newGroupPassword(),
        this.newGroupMostrarReservas()
      );
      this.newGroupName.set('');
      this.newGroupPassword.set('');
      this.newGroupMostrarReservas.set(true);
      this.showModalCreateGroup.set(false);
      this.groupService.closeGroupModal();
      this.setTab('family');
    } catch (err: any) {
      this.groupJoinError.set(err.message || 'Error al crear el grupo');
    }
  }

  startEditGroup(group: Group): void {
    this.editingGroup.set(group);
    this.editGroupName.set(group.nombre);
    this.editGroupPassword.set(group.password);
    this.editGroupMostrarReservas.set(group.mostrarReservas !== false);
    this.groupActionError.set('');
  }

  cancelEditGroup(): void {
    this.editingGroup.set(null);
    this.editGroupName.set('');
    this.editGroupPassword.set('');
    this.editGroupMostrarReservas.set(true);
    this.groupActionError.set('');
  }

  async onUpdateGroup(): Promise<void> {
    const group = this.editingGroup();
    if (!group || !group.id) return;
    if (!this.editGroupName().trim() || !this.editGroupPassword().trim()) {
      this.groupActionError.set('El nombre y la contraseña no pueden estar vacíos');
      return;
    }
    try {
      await this.groupService.updateGroup(
        group.id,
        this.editGroupName(),
        this.editGroupPassword(),
        this.editGroupMostrarReservas()
      );
      this.editingGroup.set(null);
      this.groupActionSuccess.set('✅ Grupo actualizado con éxito');
      this.scrollToAlert();
      setTimeout(() => this.groupActionSuccess.set(''), 4000);
    } catch (err: any) {
      this.groupActionError.set(err.message || 'Error al actualizar grupo');
      this.scrollToAlert();
    }
  }

  async onDeleteGroup(group: Group): Promise<void> {
    if (!group.id) return;
    if (confirm(`¿Estás seguro de eliminar definitivamente el grupo "${group.nombre}"?`)) {
      try {
        await this.groupService.deleteGroup(group.id);
        this.groupActionSuccess.set(`Grupo "${group.nombre}" eliminado`);
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 4000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar grupo');
        this.scrollToAlert();
      }
    }
  }

  getGroupMembersDetails(group: Group): Array<{ uid: string; nombre: string }> {
    const uids = group.miembros || [];
    const names = group.miembrosNombres || [];
    const count = Math.max(uids.length, names.length);
    const result: Array<{ uid: string; nombre: string }> = [];

    for (let i = 0; i < count; i++) {
      const uid = uids[i] || `uid-${i}`;
      const nombre = names[i] || `Miembro ${i + 1}`;
      result.push({ uid, nombre });
    }
    return result;
  }

  async onAdminRemoveMember(group: Group, memberUid: string, memberName: string): Promise<void> {
    if (!group.id) return;
    if (confirm(`¿Estás seguro de expulsar a "${memberName}" del grupo "${group.nombre}"?\nAl entrar a la aplicación se le notificará que ha sido eliminado de este grupo.`)) {
      try {
        await this.groupService.removeMemberByAdmin(group.id, memberUid, memberName);
        this.groupActionSuccess.set(`✅ "${memberName}" ha sido expulsado del grupo "${group.nombre}"`);
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 5000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar miembro');
        this.scrollToAlert();
      }
    }
  }

  private scrollToAlert(): void {
    setTimeout(() => {
      const alertEl = document.querySelector('.main-content .alert, .admin-panel-wrap .alert');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  // --- MÉTODOS PARA ACCIONES DE ADMIN ---

  async onAdminCancelReservation(gift: Gift): Promise<void> {
    if (!gift.id) return;
    if (confirm(`¿Liberar la reserva de "${gift.item}" para que quede disponible nuevamente?`)) {
      await this.giftService.cancelReservation(gift.id);
    }
  }

  async onAdminDeleteGift(gift: Gift): Promise<void> {
    if (!gift.id) return;
    if (confirm(`¿Eliminar definitivamente el regalo "${gift.item}" de ${gift.dueno}? Se borrará de la pantalla y de la base de datos.`)) {
      try {
        await this.giftService.deleteGift(gift.id);
        this.groupActionSuccess.set(`✅ Regalo "${gift.item}" eliminado de la base de datos.`);
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 4000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar regalo');
        this.scrollToAlert();
      }
    }
  }

  async onAdminDeleteUserWishlist(userName: string, userUid?: string): Promise<void> {
    if (confirm(`¿Estás seguro de eliminar COMPLETAMENTE la lista de deseos de "${userName}"? Se borrarán todos sus regalos tanto de la pantalla como de la base de datos.`)) {
      try {
        const count = await this.giftService.deleteWishlistByUser(userUid || '', userName);
        this.groupActionSuccess.set(`✅ Se eliminaron ${count} regalo(s) de la lista de ${userName} en la base de datos.`);
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 4000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar la lista de deseos');
        this.scrollToAlert();
      }
    }
  }

  async onAdminDeleteSuggestion(id?: string): Promise<void> {
    if (!id) return;
    if (confirm('¿Eliminar esta sugerencia del buzón? Se borrará tanto de la pantalla como de la base de datos.')) {
      try {
        await this.suggestionService.eliminarSugerencia(id);
        this.groupActionSuccess.set('✅ Sugerencia eliminada de la base de datos con éxito.');
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 4000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar sugerencia');
        this.scrollToAlert();
      }
    }
  }

  // --- MÉTODOS PARA SELECCIÓN MÚLTIPLE DE REGALOS (ADMIN) ---

  isGiftSelected(giftId?: string): boolean {
    if (!giftId) return false;
    return this.selectedAdminGiftIds().has(giftId);
  }

  toggleGiftSelection(giftId?: string): void {
    if (!giftId) return;
    this.selectedAdminGiftIds.update(prev => {
      const next = new Set(prev);
      if (next.has(giftId)) {
        next.delete(giftId);
      } else {
        next.add(giftId);
      }
      return next;
    });
  }

  selectAllUserGifts(gifts: Gift[]): void {
    this.selectedAdminGiftIds.update(prev => {
      const next = new Set(prev);
      for (const g of gifts) {
        if (g.id) next.add(g.id);
      }
      return next;
    });
  }

  deselectAllUserGifts(gifts: Gift[]): void {
    this.selectedAdminGiftIds.update(prev => {
      const next = new Set(prev);
      for (const g of gifts) {
        if (g.id) next.delete(g.id);
      }
      return next;
    });
  }

  areAllUserGiftsSelected(gifts: Gift[]): boolean {
    if (!gifts || gifts.length === 0) return false;
    const selected = this.selectedAdminGiftIds();
    return gifts.every(g => g.id && selected.has(g.id));
  }

  clearSelectedGifts(): void {
    this.selectedAdminGiftIds.set(new Set());
  }

  async onAdminDeleteSelectedGifts(): Promise<void> {
    const selectedIds = Array.from(this.selectedAdminGiftIds());
    if (selectedIds.length === 0) return;

    const count = selectedIds.length;
    if (confirm(`¿Estás seguro de que deseas eliminar permanentemente los ${count} regalos seleccionados de la base de datos?\n\nEsta acción borrará los deseos y liberará cualquier reserva asociada.`)) {
      try {
        let deletedCount = 0;
        for (const id of selectedIds) {
          await this.giftService.deleteGift(id);
          deletedCount++;
        }
        this.clearSelectedGifts();
        this.groupActionSuccess.set(`✅ Se han eliminado correctamente ${deletedCount} regalos de la base de datos.`);
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 5000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar los regalos seleccionados');
        this.scrollToAlert();
      }
    }
  }

  // --- MÉTODOS PARA EDICIÓN DE PERFIL DE USUARIOS (ADMIN) ---

  openAdminEditProfile(prof: UserProfile): void {
    this.editingUserProfile.set(prof);
    this.adminEditName.set(prof.nombre || '');
    this.adminEditCalzado.set(prof.tallaCalzado || '');
    this.adminEditRopa.set(prof.tallaRopa || '');
    this.adminEditAnillo.set(prof.tallaAnillo || '');
    this.adminEditGustos.set(prof.generosFavoritos || '');
    this.adminEditAlergias.set(prof.alergiasRestricciones || '');
    this.adminEditNoRegalar.set(prof.noRegalar || '');
    this.adminEditBio.set(prof.biografia || '');
    this.adminEditProfileError.set('');
  }

  closeAdminEditProfile(): void {
    this.editingUserProfile.set(null);
    this.adminEditProfileError.set('');
  }

  async saveAdminEditProfile(): Promise<void> {
    const prof = this.editingUserProfile();
    if (!prof || !prof.uid) return;

    const newName = this.adminEditName().trim();
    if (!newName) {
      this.adminEditProfileError.set('El nombre del usuario no puede estar vacío.');
      return;
    }

    this.adminEditProfileLoading.set(true);
    this.adminEditProfileError.set('');

    try {
      const oldName = prof.nombre;
      // 1. Si el nombre cambió, actualizarlo atómicamente en /usernames y en /usuarios
      if (newName !== oldName) {
        await this.profileService.changeUsername(prof.uid, newName, oldName);
        await this.giftService.updateOwnerNameInGifts(prof.uid, newName);
        await this.groupService.updateMemberNameInGroups(prof.uid, newName, oldName);
      }

      // 2. Guardar el resto de datos del perfil
      const updatedProfile: UserProfile = {
        ...prof,
        nombre: newName,
        tallaCalzado: this.adminEditCalzado().trim(),
        tallaRopa: this.adminEditRopa().trim(),
        tallaAnillo: this.adminEditAnillo().trim(),
        generosFavoritos: this.adminEditGustos().trim(),
        alergiasRestricciones: this.adminEditAlergias().trim(),
        noRegalar: this.adminEditNoRegalar().trim(),
        biografia: this.adminEditBio().trim(),
        fechaActualizacion: Date.now()
      };

      await this.profileService.saveProfile(updatedProfile);

      this.closeAdminEditProfile();
      this.groupActionSuccess.set(`✅ Perfil de "${newName}" actualizado correctamente por el Administrador.`);
      this.scrollToAlert();
      setTimeout(() => this.groupActionSuccess.set(''), 5000);
    } catch (err: any) {
      console.error('Error al guardar perfil de usuario:', err);
      this.adminEditProfileError.set(err.message || 'Error al actualizar el perfil.');
    } finally {
      this.adminEditProfileLoading.set(false);
    }
  }

  // --- MÉTODOS PARA DIAGNÓSTICO Y TEST INTEGRAL DEL SISTEMA ---

  async runSystemDiagnostics(): Promise<void> {
    this.diagnosticRunning.set(true);
    this.diagnosticFixSuccess.set('');
    try {
      const checks: {
        category: string;
        title: string;
        status: 'ok' | 'warning' | 'error';
        message: string;
        details?: string[];
        canFix?: boolean;
      }[] = [];

      const profiles = this.profileService.allProfilesList();
      const gifts = this.giftService.gifts();
      const groups = this.groupService.groups();
      const suggestions = this.suggestionService.suggestions();

      // Test 1: Comprobación de Colección /usernames y atomicidad de usuarios
      const missingUsernames: string[] = [];
      for (const p of profiles) {
        if (p.nombre) {
          const exists = this.profileService.getProfileByName(p.nombre);
          if (!exists) {
            missingUsernames.push(`${p.nombre} (UID: ${p.uid})`);
          }
        }
      }
      if (missingUsernames.length > 0) {
        checks.push({
          category: 'Cuentas y Nombres de Usuario',
          title: 'Sincronización de Identidad (/usernames)',
          status: 'warning',
          message: `${missingUsernames.length} usuario(s) podrían requerir reindexado en la colección /usernames.`,
          details: missingUsernames,
          canFix: true
        });
      } else {
        checks.push({
          category: 'Cuentas y Nombres de Usuario',
          title: 'Sincronización de Identidad (/usernames)',
          status: 'ok',
          message: `Todos los ${profiles.length} usuarios registrados tienen nombres válidos y consistentes.`
        });
      }

      // Test 2: Validación de Regalos (Precios > 0€ y Dueño UID)
      const zeroPriceGifts: string[] = [];
      const missingUidGifts: string[] = [];
      const missingTitleGifts: string[] = [];
      for (const g of gifts) {
        if (g.precio === undefined || g.precio === null || isNaN(g.precio) || g.precio <= 0) {
          zeroPriceGifts.push(`"${g.item || 'Sin nombre'}" (${g.dueno}): ${g.precio}€`);
        }
        if (!g.duenoUid) {
          missingUidGifts.push(`"${g.item}" (${g.dueno})`);
        }
        if (!g.item || !g.item.trim()) {
          missingTitleGifts.push(`ID: ${g.id || 'N/A'}`);
        }
      }

      if (zeroPriceGifts.length > 0) {
        checks.push({
          category: 'Regalos y Deseos',
          title: 'Regla de Precios > 0€',
          status: 'error',
          message: `Se han detectado ${zeroPriceGifts.length} regalo(s) con precio 0€ o inválido.`,
          details: zeroPriceGifts,
          canFix: true
        });
      } else {
        checks.push({
          category: 'Regalos y Deseos',
          title: 'Regla de Precios > 0€',
          status: 'ok',
          message: `Todos los ${gifts.length} regalos registrados tienen precios válidos superiores a 0€.`
        });
      }

      if (missingUidGifts.length > 0) {
        checks.push({
          category: 'Regalos y Deseos',
          title: 'Identidad Inmutable de Regalos (duenoUid)',
          status: 'warning',
          message: `${missingUidGifts.length} regalo(s) provienen de versiones anteriores y no tienen duenoUid vinculado.`,
          details: missingUidGifts,
          canFix: true
        });
      } else {
        checks.push({
          category: 'Regalos y Deseos',
          title: 'Identidad Inmutable de Regalos (duenoUid)',
          status: 'ok',
          message: `El 100% de los regalos están vinculados a los UIDs inmutables de sus dueños.`
        });
      }

      // Test 3: Grupos familiares
      const emptyGroups: string[] = [];
      for (const grp of groups) {
        if (!grp.miembros || grp.miembros.length === 0) {
          emptyGroups.push(grp.nombre);
        }
      }
      if (emptyGroups.length > 0) {
        checks.push({
          category: 'Grupos Familiares',
          title: 'Comprobación de Miembros de Grupo',
          status: 'warning',
          message: `${emptyGroups.length} grupo(s) no tienen miembros asignados.`,
          details: emptyGroups
        });
      } else {
        checks.push({
          category: 'Grupos Familiares',
          title: 'Comprobación de Miembros de Grupo',
          status: 'ok',
          message: `Los ${groups.length} grupos activos tienen miembros correctamente asignados.`
        });
      }

      // Test 4: Reservas e Historial
      const corruptReservations: string[] = [];
      for (const g of gifts) {
        if (g.reservado && (!g.comprador || !g.comprador.trim())) {
          corruptReservations.push(`Regalo "${g.item}" marcado reservado pero sin comprador`);
        }
      }
      if (corruptReservations.length > 0) {
        checks.push({
          category: 'Reservas y Secretos',
          title: 'Integridad de Reservas',
          status: 'error',
          message: `Se encontraron ${corruptReservations.length} reserva(s) con inconsistencias.`,
          details: corruptReservations,
          canFix: true
        });
      } else {
        checks.push({
          category: 'Reservas y Secretos',
          title: 'Integridad de Reservas',
          status: 'ok',
          message: 'Todas las reservas activas están correctamente asignadas con comprador y ocasión.'
        });
      }

      // Test 5: Buzón de sugerencias
      checks.push({
        category: 'Buzón de Sugerencias',
        title: 'Estado del Buzón',
        status: 'ok',
        message: `${suggestions.length} sugerencia(s) registradas y accesibles.`
      });

      const passed = checks.filter(c => c.status === 'ok').length;
      const issues = checks.filter(c => c.status !== 'ok').length;

      this.diagnosticResults.set({
        executedAt: Date.now(),
        totalChecks: checks.length,
        passedChecks: passed,
        issuesFound: issues,
        checks
      });
    } finally {
      this.diagnosticRunning.set(false);
    }
  }

  async fixSystemInconsistencies(): Promise<void> {
    this.diagnosticFixing.set(true);
    this.diagnosticFixSuccess.set('');
    try {
      const profiles = this.profileService.allProfilesList();
      const gifts = this.giftService.gifts();

      let fixedCount = 0;

      // 1. Asegurar colección /usernames para todos los perfiles
      for (const prof of profiles) {
        if (prof.uid && prof.nombre) {
          try {
            await this.profileService.claimInitialUsername(prof.uid, prof.nombre);
            fixedCount++;
          } catch {
            // ignore
          }
        }
      }

      // 2. Corregir regalos que no tengan duenoUid o tengan precio 0
      for (const gift of gifts) {
        if (!gift.id) continue;
        const updates: Partial<Gift> = {};

        // Si le falta duenoUid, buscarlo por nombre
        if (!gift.duenoUid && gift.dueno) {
          const match = profiles.find(p => p.nombre.toLowerCase() === gift.dueno.toLowerCase());
          if (match && match.uid) {
            updates.duenoUid = match.uid;
          }
        }

        // Si el precio es <= 0, corregirlo a precio mínimo simbólico para no romper reglas
        if (gift.precio === undefined || gift.precio === null || isNaN(gift.precio) || gift.precio <= 0) {
          updates.precio = 1.00;
        }

        if (Object.keys(updates).length > 0) {
          await this.giftService.updateGift(gift.id, updates);
          fixedCount++;
        }
      }

      // Volver a ejecutar el test tras reparar
      await this.runSystemDiagnostics();

      this.diagnosticFixSuccess.set(`✅ Auto-reparación completada con éxito. Se han corregido o sincronizado ${fixedCount} elementos.`);
      setTimeout(() => this.diagnosticFixSuccess.set(''), 6000);
    } catch (err: any) {
      console.error('Error al reparar inconsistencias:', err);
      alert('Error durante la reparación: ' + (err.message || 'Error desconocido'));
    } finally {
      this.diagnosticFixing.set(false);
    }
  }

  async onAdminDeleteUserAccount(prof: UserProfile): Promise<void> {
    const current = this.authService.currentUser();
    if (current && current.uid === prof.uid) {
      alert('No puedes eliminar tu propia cuenta de Administrador.');
      return;
    }

    if (confirm(`⚠️ ¿ELIMINAR DEFINITIVAMENTE LA CUENTA de "${prof.nombre}" (${prof.email})?\n\nEsta acción:\n- Borrará su perfil de usuario.\n- Eliminará todos sus regalos y deseos de la base de datos.\n- Lo expulsará de todos los grupos.\n\n¿Deseas continuar?`)) {
      try {
        // 1. Eliminar perfil en perfiles/usuarios
        await this.profileService.deleteUserProfile(prof.uid);
        // 2. Eliminar todos sus regalos de regalos
        await this.giftService.deleteWishlistByUser(prof.uid, prof.nombre);
        // 3. Eliminar de todos los grupos
        await this.groupService.removeUserFromAllGroups(prof.uid, prof.nombre);

        this.groupActionSuccess.set(`✅ Cuenta y datos de "${prof.nombre}" eliminados con éxito en la base de datos.`);
        this.scrollToAlert();
        setTimeout(() => this.groupActionSuccess.set(''), 5000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al eliminar cuenta de usuario');
        this.scrollToAlert();
      }
    }
  }

  async onAdminDeleteError(hashOrId: string): Promise<void> {
    await this.errorLogService.eliminarError(hashOrId);
  }

  async onAdminClearAllErrors(): Promise<void> {
    if (confirm('¿Estás seguro de limpiar la lista de errores registrados?')) {
      await this.errorLogService.limpiarTodos();
    }
  }

  openScreenshotModal(url: string): void {
    this.modalImagePreview.set(url);
  }

  closeScreenshotModal(): void {
    this.modalImagePreview.set(null);
  }

  // --- MÉTODOS PARA UNIRSE / CAMBIAR DE GRUPO (USUARIO) ---

  selectGroupToJoin(group: Group): void {
    this.selectedGroupIdForJoin.set(group.id || '');
    this.groupJoinPassword.set('');
    this.groupJoinError.set('');
  }

  cancelJoinSelection(): void {
    this.selectedGroupIdForJoin.set('');
    this.groupJoinPassword.set('');
    this.groupJoinError.set('');
  }

  async onJoinGroupSubmit(group: Group): Promise<void> {
    if (!group.id) return;
    if (!this.groupJoinPassword().trim()) {
      this.groupJoinError.set('Introduce la contraseña del grupo');
      return;
    }

    this.groupJoinLoading.set(true);
    this.groupJoinError.set('');

    try {
      const res = await this.groupService.joinGroup(group.id, this.groupJoinPassword());
      if (res.success) {
        this.selectedGroupIdForJoin.set('');
        this.groupJoinPassword.set('');
        this.setTab('family');
      } else {
        this.groupJoinError.set(res.error || 'Contraseña incorrecta');
      }
    } finally {
      this.groupJoinLoading.set(false);
    }
  }

  enterDirectly(group: Group): void {
    this.groupService.selectActiveGroup(group);
    this.groupService.closeGroupModal();
    this.setTab('family');
  }

  async onLeaveGroup(group: Group): Promise<void> {
    if (!group.id) return;
    if (confirm(`¿Estás seguro de que quieres salirte del grupo "${group.nombre}"?\nTus deseos ya no se mostrarán a los integrantes de este grupo.`)) {
      try {
        await this.groupService.leaveGroup(group.id);
        this.groupActionSuccess.set(`Has salido del grupo "${group.nombre}"`);
        setTimeout(() => this.groupActionSuccess.set(''), 4000);
      } catch (err: any) {
        this.groupActionError.set(err.message || 'Error al salir del grupo');
      }
    }
  }
}
