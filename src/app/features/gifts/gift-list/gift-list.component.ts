import { Component, EventEmitter, Input, Output, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Gift, GiftOccasion, GIFT_CATEGORIES, GIFT_PRIORITIES, sortGiftsByPriority } from '../../../core/models/gift.model';
import { GiftItemComponent } from '../gift-item/gift-item.component';
import { ProfileModalComponent } from '../../profile/profile-modal/profile-modal.component';
import { ProfileService } from '../../../core/services/profile.service';
import { AuthService } from '../../../core/services/auth.service';
import { GiftService } from '../../../core/services/gift.service';
import { GroupService } from '../../../core/services/group.service';
import { WishlistService } from '../../../core/services/wishlist.service';
import { UserProfile } from '../../../core/models/user-profile.model';

export interface FamilyGroup {
  ownerName: string;
  ownerUid?: string;
  isMyList: boolean;
  wishlistName?: string;
  gifts: Gift[];
  profile?: UserProfile;
}

@Component({
  selector: 'app-gift-list',
  standalone: true,
  imports: [CommonModule, FormsModule, GiftItemComponent, ProfileModalComponent],
  templateUrl: './gift-list.component.html',
  styleUrl: './gift-list.component.css'
})
export class GiftListComponent implements OnInit {
  private readonly giftService = inject(GiftService);
  private readonly authService = inject(AuthService);
  private readonly profileService = inject(ProfileService);
  private readonly wishlistService = inject(WishlistService);
  readonly groupService = inject(GroupService);

  private readonly _showOnlyMine = signal<boolean>(false);
  @Input()
  set showOnlyMine(val: boolean) {
    this._showOnlyMine.set(!!val);
  }
  get showOnlyMine(): boolean {
    return this._showOnlyMine();
  }

  private readonly _selectedWishlistId = signal<string>('');
  @Input()
  set selectedWishlistId(val: string) {
    this._selectedWishlistId.set(val || '');
  }
  get selectedWishlistId(): string {
    return this._selectedWishlistId();
  }

  @Output() editGift = new EventEmitter<Gift>();

  readonly categories = GIFT_CATEGORIES;
  readonly priorities = GIFT_PRIORITIES;

  // Filter Signals
  searchQuery = signal<string>('');
  selectedCategory = signal<string>('all');
  selectedPriority = signal<string>('all');
  maxPriceFilter = signal<number>(200);
  statusFilter = signal<string>('all'); // 'all', 'available', 'reserved'
  selectedUserFilter = signal<string>('all'); // 'all' o UID de un integrante específico del grupo

  // Modal State
  selectedMemberProfile = signal<UserProfile | null>(null);
  selectedMemberName = signal<string>('');
  isProfileModalOpen = signal<boolean>(false);

  // Accordion open states
  expandedOwners = signal<Record<string, boolean>>({});

  currentUser = computed(() => this.authService.currentUser());

  // Listado de integrantes del grupo activo para el filtro por usuario específico
  readonly groupMembersForFilter = computed<{ uid: string; nombre: string }[]>(() => {
    const activeGroup = this.groupService.activeGroup();
    const me = this.currentUser();
    const profiles = this.profileService.profiles();
    const allGifts = this.giftService.gifts();

    if (!activeGroup || !activeGroup.miembros) return [];

    const namesArr = activeGroup.miembrosNombres || [];
    const members: { uid: string; nombre: string }[] = [];

    activeGroup.miembros.forEach((uid, idx) => {
      if (!uid) return;
      if (me && me.uid === uid) return; // En Listas del Grupo se muestran los demás integrantes

      const profName = profiles[uid]?.nombre;
      const giftName = allGifts.find(g => g.duenoUid === uid)?.dueno;
      const fallbackName = idx < namesArr.length ? namesArr[idx] : undefined;
      const nombre = profName || giftName || fallbackName || 'Miembro del grupo';

      members.push({ uid, nombre });
    });

    return members.sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  // Si cambia el grupo y el usuario filtrado no está en él, tratar como 'all'
  readonly effectiveUserFilter = computed<string>(() => {
    const sel = this.selectedUserFilter();
    if (sel === 'all') return 'all';
    return this.groupMembersForFilter().some(m => m.uid === sel) ? sel : 'all';
  });

  // Visibilidad de reservas según configuración del grupo activo
  readonly shouldShowReservations = computed(() => {
    if (this.authService.isAdmin()) return true;
    return this.groupService.activeGroup()?.mostrarReservas !== false;
  });

  // Precio máximo fijo en 200€
  readonly maxAvailablePrice = computed(() => 200);

  ngOnInit(): void {
    this.maxPriceFilter.set(200);
  }

  // Filtered & Grouped Gifts (siempre ordenados de mayor a menor prioridad)
  familyGroups = computed<FamilyGroup[]>(() => {
    const allGifts = this.giftService.gifts();
    const user = this.currentUser();
    const onlyMine = this._showOnlyMine();
    const mySelectedListId = this._selectedWishlistId();
    const query = this.searchQuery().toLowerCase().trim();
    const cat = this.selectedCategory();
    const prio = this.selectedPriority();
    const maxPrice = this.maxPriceFilter();
    const statusMode = this.statusFilter();
    const userFilter = this.effectiveUserFilter();
    const activeGroup = this.groupService.activeGroup();

    // Cache de la única lista activa por miembro en este grupo
    const memberActiveListCache = new Map<string, { id: string; nombre: string; esPrincipal?: boolean } | null>();

    // 1. Filter gifts (Identificando estrictamente por UID)
    const filtered = allGifts.filter(gift => {
      const isMine = !!user && !!user.uid && gift.duenoUid === user.uid;

      if (onlyMine) {
        if (!isMine) return false;
        // Filtrar por la lista seleccionada del propio usuario
        if (mySelectedListId && !this.giftService.giftBelongsToList(gift, mySelectedListId)) {
          return false;
        }
      } else {
        // En "Listas del Grupo", excluir mi propia lista
        if (isMine) return false;
        if (!activeGroup || !activeGroup.id) return false;

        const memberUids = activeGroup.miembros || [];
        const isOwnerInGroup = gift.duenoUid ? memberUids.includes(gift.duenoUid) : false;
        if (!isOwnerInGroup || !gift.duenoUid) return false;

        // Filtro por usuario específico del grupo (Requisito 4)
        if (userFilter !== 'all' && gift.duenoUid !== userFilter) {
          return false;
        }

        // Mostrar únicamente la lista que este miembro tenga asignada a este grupo ("Solo puede aparecer una lista al grupo")
        if (!memberActiveListCache.has(gift.duenoUid)) {
          const wl = this.wishlistService.getActiveWishlistForUserInGroup(gift.duenoUid, activeGroup.id);
          memberActiveListCache.set(
            gift.duenoUid,
            wl && wl.id ? { id: wl.id, nombre: wl.nombre, esPrincipal: wl.esPrincipal } : null
          );
        }
        const activeListForMember = memberActiveListCache.get(gift.duenoUid);
        if (!activeListForMember) return false;
        if (!this.giftService.giftBelongsToList(gift, activeListForMember.id)) {
          return false;
        }
      }

      // Filtro de texto (título, descripción, tienda o dueño)
      if (query) {
        const matchTitle = gift.item.toLowerCase().includes(query);
        const matchDesc = gift.descripcion?.toLowerCase().includes(query);
        const matchStore = gift.tienda?.toLowerCase().includes(query);
        const matchOwner = gift.dueno.toLowerCase().includes(query);
        if (!matchTitle && !matchDesc && !matchStore && !matchOwner) return false;
      }

      // Categoría
      if (cat !== 'all' && gift.categoria !== cat) {
        return false;
      }

      // Prioridad
      if (prio !== 'all' && gift.prioridad !== prio) {
        return false;
      }

      // Filtro por precio con barra deslizante
      const p = typeof gift.precio === 'number' ? gift.precio : parseFloat(String(gift.precio)) || 0;
      if (p > maxPrice) {
        return false;
      }

      // Filtro por estado
      if (statusMode === 'available' && gift.reservado && !isMine) return false;
      if (statusMode === 'reserved' && !gift.reservado) return false;

      return true;
    });

    // 2. Agrupar por miembro familiar (clave por UID único) y ordenar cada lista de MAYOR a MENOR prioridad (Requisito 5)
    const groupMap: Record<string, Gift[]> = {};
    const seenGiftIds = new Set<string>();
    for (const g of filtered) {
      if (g.id && seenGiftIds.has(g.id)) continue;
      if (g.id) seenGiftIds.add(g.id);
      const ownerKey = g.duenoUid || (g.dueno ? 'name_' + g.dueno.toLowerCase() : 'sin_asignar');
      if (!groupMap[ownerKey]) groupMap[ownerKey] = [];
      groupMap[ownerKey].push(g);
    }

    const groups: FamilyGroup[] = [];
    for (const ownerKey of Object.keys(groupMap)) {
      const memberGifts = sortGiftsByPriority(groupMap[ownerKey]);
      const first = memberGifts[0];
      const ownerUid = first?.duenoUid;
      const profile = (ownerUid && this.profileService.profiles()[ownerUid]) || undefined;
      const ownerName = profile?.nombre || first?.dueno || 'Sin Asignar';
      const isMine = !!user && !!user.uid && ownerUid === user.uid;
      const activeListInfo = ownerUid ? memberActiveListCache.get(ownerUid) : null;

      groups.push({
        ownerName,
        ownerUid,
        isMyList: isMine,
        wishlistName: activeListInfo && !activeListInfo.esPrincipal ? activeListInfo.nombre : undefined,
        gifts: memberGifts,
        profile
      });
    }

    // 3. Si un integrante del grupo creó una lista específica para este grupo pero aún tiene 0 regalos en ella,
    // mostrar la tarjeta de esa lista específica (y NUNCA la principal) cuando no hay filtros de búsqueda/categoría activos
    const hasItemFilters =
      !!query || cat !== 'all' || prio !== 'all' || statusMode !== 'all';

    if (!onlyMine && activeGroup?.id && !hasItemFilters) {
      const existingOwnerUids = new Set(groups.map(g => g.ownerUid).filter(Boolean));
      const namesArr = activeGroup.miembrosNombres || [];

      (activeGroup.miembros || []).forEach((memberUid, idx) => {
        if (!memberUid) return;
        if (user?.uid && memberUid === user.uid) return;
        if (userFilter !== 'all' && memberUid !== userFilter) return;
        if (existingOwnerUids.has(memberUid)) return;

        const wl = this.wishlistService.getActiveWishlistForUserInGroup(memberUid, activeGroup.id!);
        if (wl && !wl.esPrincipal) {
          const profile = this.profileService.profiles()[memberUid];
          const fallbackName = idx < namesArr.length ? namesArr[idx] : undefined;
          const ownerName = profile?.nombre || wl.duenoNombre || fallbackName || 'Miembro del grupo';
          groups.push({
            ownerName,
            ownerUid: memberUid,
            isMyList: false,
            wishlistName: wl.nombre,
            gifts: [],
            profile
          });
        }
      });
    }

    groups.sort((a, b) => a.ownerName.localeCompare(b.ownerName));
    return groups;
  });

  isGroupExpanded(ownerName: string): boolean {
    const states = this.expandedOwners();
    if (states[ownerName] !== undefined) {
      return states[ownerName];
    }
    return true;
  }

  toggleGroup(ownerName: string): void {
    this.expandedOwners.update(prev => ({
      ...prev,
      [ownerName]: !this.isGroupExpanded(ownerName)
    }));
  }

  openProfileModal(ownerName: string): void {
    this.selectedMemberName.set(ownerName);
    const profile = this.profileService.getProfileByName(ownerName) || null;
    this.selectedMemberProfile.set(profile);
    this.isProfileModalOpen.set(true);
  }

  closeProfileModal(): void {
    this.isProfileModalOpen.set(false);
  }

  getOccasionTotals(group: FamilyGroup): { ocasion: GiftOccasion; icon: string; badgeClass: string; total: number }[] {
    const definitions: { ocasion: GiftOccasion; icon: string; badgeClass: string }[] = [
      { ocasion: 'Reyes Magos', icon: '👑', badgeClass: 'badge-reyes' },
      { ocasion: 'Cumpleaños', icon: '🎂', badgeClass: 'badge-cumple' },
      { ocasion: 'Amigo invisible', icon: '🎭', badgeClass: 'badge-amigo' },
      { ocasion: 'Otros', icon: '🎁', badgeClass: 'badge-otros' }
    ];

    const list = definitions
      .map(def => {
        const total = group.gifts
          .filter(g => g.reservado && ((g.ocasion || 'Reyes Magos') === def.ocasion))
          .reduce((sum, g) => sum + (typeof g.precio === 'number' ? g.precio : parseFloat(String(g.precio)) || 0), 0);
        return { ...def, total };
      })
      .filter(item => item.total > 0);

    if (list.length === 0) {
      return [{ ocasion: 'Reyes Magos', icon: '👑', badgeClass: 'badge-reyes', total: 0 }];
    }

    return list;
  }

  getMemberTotalReserved(group: FamilyGroup): number {
    return group.gifts
      .filter(g => g.reservado)
      .reduce((sum, g) => sum + (typeof g.precio === 'number' ? g.precio : parseFloat(String(g.precio)) || 0), 0);
  }

  getReyesMagosTotal(group: FamilyGroup): number {
    return group.gifts
      .filter(g => g.reservado && (!g.ocasion || g.ocasion === 'Reyes Magos'))
      .reduce((sum, g) => sum + (typeof g.precio === 'number' ? g.precio : parseFloat(String(g.precio)) || 0), 0);
  }

  onEdit(gift: Gift): void {
    this.editGift.emit(gift);
  }

  async onDelete(gift: Gift): Promise<void> {
    if (!gift.id) return;
    if (confirm(`¿Estás seguro de eliminar "${gift.item}"?`)) {
      await this.giftService.deleteGift(gift.id);
    }
  }

  async onReserve(event: { gift: Gift; ocasion: GiftOccasion }): Promise<void> {
    if (!event.gift.id) return;
    await this.giftService.reserveGift(event.gift.id, event.ocasion);
  }

  async onMarkBought(event: { gift: Gift; ocasion: GiftOccasion }): Promise<void> {
    if (!event.gift.id) return;
    await this.giftService.markAsBought(event.gift.id, event.ocasion);
  }

  async onCancelReservation(gift: Gift): Promise<void> {
    if (!gift.id) return;
    await this.giftService.cancelReservation(gift.id);
  }

  hasActiveFilters(): boolean {
    return (
      !!this.searchQuery() ||
      this.selectedCategory() !== 'all' ||
      this.selectedPriority() !== 'all' ||
      this.maxPriceFilter() < 200 ||
      this.statusFilter() !== 'all' ||
      (!this.showOnlyMine && this.effectiveUserFilter() !== 'all')
    );
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.selectedCategory.set('all');
    this.selectedPriority.set('all');
    this.maxPriceFilter.set(200);
    this.statusFilter.set('all');
    this.selectedUserFilter.set('all');
  }
}
