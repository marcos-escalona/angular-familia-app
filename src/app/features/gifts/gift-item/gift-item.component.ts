import { Component, EventEmitter, Input, Output, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Gift, GiftOccasion, GIFT_OCCASIONS } from '../../../core/models/gift.model';
import { AuthService } from '../../../core/services/auth.service';
import { GroupService } from '../../../core/services/group.service';
import { GiftService } from '../../../core/services/gift.service';
import { WishlistService, StoredWishlist } from '../../../core/services/wishlist.service';

@Component({
  selector: 'app-gift-item',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './gift-item.component.html',
  styleUrl: './gift-item.component.css'
})
export class GiftItemComponent {
  private readonly authService = inject(AuthService);
  private readonly groupService = inject(GroupService);
  private readonly giftService = inject(GiftService);
  readonly wishlistService = inject(WishlistService);

  @Input({ required: true }) gift!: Gift;
  @Input() isMyList: boolean = false;
  @Input() currentWishlistId: string = '';

  @Output() edit = new EventEmitter<Gift>();
  @Output() delete = new EventEmitter<Gift>();
  @Output() reserve = new EventEmitter<{ gift: Gift; ocasion: GiftOccasion }>();
  @Output() markBought = new EventEmitter<{ gift: Gift; ocasion: GiftOccasion }>();
  @Output() cancelReservation = new EventEmitter<Gift>();

  readonly occasions = GIFT_OCCASIONS;
  selectedOccasion: GiftOccasion = 'Reyes Magos';

  // Estado para mover o agregar el producto a otra lista del usuario
  listActionMode = signal<'none' | 'move' | 'add'>('none');
  targetListId = signal<string>('');
  actionFeedback = signal<string>('');

  readonly myWishlists = computed(() => this.wishlistService.myWishlists());

  get currentUser() {
    return this.authService.currentUser();
  }

  get isAdmin() {
    return this.authService.isAdmin();
  }

  get effectiveGiftListIds(): string[] {
    return this.giftService.getEffectiveListIds(this.gift);
  }

  get giftListNames(): string[] {
    const ids = this.effectiveGiftListIds;
    const all = this.myWishlists();
    return ids
      .map(id => all.find(w => w.id === id)?.nombre)
      .filter((n): n is string => !!n);
  }

  get otherListsForMove(): StoredWishlist[] {
    const activeId = this.currentWishlistId || this.effectiveGiftListIds[0] || '';
    return this.myWishlists().filter(w => w.id && w.id !== activeId);
  }

  get unaddedListsForAdd(): StoredWishlist[] {
    const currentIds = new Set(this.effectiveGiftListIds);
    return this.myWishlists().filter(w => w.id && !currentIds.has(w.id));
  }

  get shouldShowReservations(): boolean {
    if (this.isAdmin) return true;
    return this.groupService.activeGroup()?.mostrarReservas !== false;
  }

  get isReservedByMe(): boolean {
    const u = this.currentUser;
    if (!u || !this.gift.reservado) return false;
    return !!u.uid && this.gift.compradorUid === u.uid;
  }

  get isBoughtByMe(): boolean {
    return this.isReservedByMe && this.gift.estado === 'comprado';
  }

  get isReservedByOther(): boolean {
    if (!this.gift.reservado) return false;
    return !this.isReservedByMe;
  }

  get priorityClass(): string {
    switch (this.gift.prioridad) {
      case 'Imprescindible': return 'badge-vital';
      case 'Me hace mucha ilusión': return 'badge-hope';
      case 'Capricho secundario': return 'badge-nice';
      default: return 'badge-hope';
    }
  }

  get priorityIcon(): string {
    switch (this.gift.prioridad) {
      case 'Imprescindible': return '⭐';
      case 'Me hace mucha ilusión': return '💖';
      case 'Capricho secundario': return '✨';
      default: return '🎁';
    }
  }

  openMovePanel(): void {
    if (this.listActionMode() === 'move') {
      this.listActionMode.set('none');
      return;
    }
    const candidates = this.otherListsForMove;
    this.targetListId.set(candidates[0]?.id || '');
    this.listActionMode.set('move');
  }

  openAddPanel(): void {
    if (this.listActionMode() === 'add') {
      this.listActionMode.set('none');
      return;
    }
    const candidates = this.unaddedListsForAdd;
    this.targetListId.set(candidates[0]?.id || '');
    this.listActionMode.set('add');
  }

  closeListPanel(): void {
    this.listActionMode.set('none');
  }

  async confirmMoveToList(): Promise<void> {
    if (!this.gift.id || !this.targetListId()) return;
    const fromId = this.currentWishlistId || this.effectiveGiftListIds[0] || '';
    const destName = this.myWishlists().find(w => w.id === this.targetListId())?.nombre || 'otra lista';
    await this.giftService.moveGiftToList(this.gift.id, fromId, this.targetListId());
    this.listActionMode.set('none');
    this.showBriefFeedback(`✅ Movido a «${destName}»`);
  }

  async confirmAddToList(): Promise<void> {
    if (!this.gift.id || !this.targetListId()) return;
    const destName = this.myWishlists().find(w => w.id === this.targetListId())?.nombre || 'otra lista';
    await this.giftService.addGiftToList(this.gift.id, this.targetListId());
    this.listActionMode.set('none');
    this.showBriefFeedback(`✅ Agregado también a «${destName}»`);
  }

  async onRemoveFromCurrentList(): Promise<void> {
    if (!this.gift.id || !this.currentWishlistId) return;
    await this.giftService.removeGiftFromList(this.gift.id, this.currentWishlistId);
  }

  private showBriefFeedback(msg: string): void {
    this.actionFeedback.set(msg);
    setTimeout(() => this.actionFeedback.set(''), 3500);
  }

  onEdit(): void {
    this.edit.emit(this.gift);
  }

  onDelete(): void {
    this.delete.emit(this.gift);
  }

  onReserve(): void {
    this.reserve.emit({ gift: this.gift, ocasion: this.selectedOccasion });
  }

  onMarkBought(): void {
    this.markBought.emit({ gift: this.gift, ocasion: this.selectedOccasion });
  }

  onCancelReservation(): void {
    this.cancelReservation.emit(this.gift);
  }
}
