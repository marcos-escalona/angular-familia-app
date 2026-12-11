import { Component, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GiftService } from '../../../core/services/gift.service';
import { ProfileService } from '../../../core/services/profile.service';
import { Gift, GiftOccasion } from '../../../core/models/gift.model';

export interface OccasionSpendPart {
  ocasion: GiftOccasion;
  icon: string;
  badgeClass: string;
  total: number;
  count: number;
}

export interface MemberSpendSummary {
  memberName: string;
  totalSpent: number;
  count: number;
  avatarEmoji?: string;
  fotoUrl?: string;
  parts: OccasionSpendPart[];
}

@Component({
  selector: 'app-my-reservations',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './my-reservations.component.html',
  styleUrl: './my-reservations.component.css'
})
export class MyReservationsComponent {
  readonly giftService = inject(GiftService);
  private readonly profileService = inject(ProfileService);

  get reservations(): Gift[] {
    return this.giftService.myReservations();
  }

  get totalBudget(): number {
    return this.giftService.totalReservationsBudget();
  }

  get boughtCount(): number {
    return this.reservations.filter(g => g.estado === 'comprado').length;
  }

  get deletedNotices() {
    return this.giftService.deletedGiftNotices();
  }

  // Dinero de cada parte/ocasión (Reyes Magos, Cumpleaños, Amigo invisible, Otros) en reservas y compras
  readonly spentByOccasion = computed<OccasionSpendPart[]>(() => {
    const list = this.reservations;
    const definitions: { ocasion: GiftOccasion; icon: string; badgeClass: string }[] = [
      { ocasion: 'Reyes Magos', icon: '👑', badgeClass: 'badge-reyes' },
      { ocasion: 'Cumpleaños', icon: '🎂', badgeClass: 'badge-cumple' },
      { ocasion: 'Amigo invisible', icon: '🎭', badgeClass: 'badge-amigo' },
      { ocasion: 'Otros', icon: '🎁', badgeClass: 'badge-otros' }
    ];

    return definitions.map(def => {
      const items = list.filter(g => (g.ocasion || 'Reyes Magos') === def.ocasion);
      const total = items.reduce(
        (sum, g) => sum + (typeof g.precio === 'number' ? g.precio : parseFloat(String(g.precio)) || 0),
        0
      );
      return {
        ocasion: def.ocasion,
        icon: def.icon,
        badgeClass: def.badgeClass,
        total,
        count: items.length
      };
    });
  });

  // Historial de dinero dedicado a cada miembro familiar con desglose por ocasión
  readonly spentByMember = computed<MemberSpendSummary[]>(() => {
    const list = this.reservations;
    const map = new Map<string, {
      memberName: string;
      totalSpent: number;
      count: number;
      avatarEmoji?: string;
      fotoUrl?: string;
      occasions: Record<string, { total: number; count: number }>;
    }>();

    for (const g of list) {
      const uidKey = g.duenoUid || (g.dueno ? 'name_' + g.dueno.toLowerCase() : 'sin_asignar');
      const name = g.dueno || 'Familiar';
      const price = typeof g.precio === 'number' ? g.precio : parseFloat(String(g.precio)) || 0;
      const occ: GiftOccasion = g.ocasion || 'Reyes Magos';
      const profile = (g.duenoUid && this.profileService.profiles()[g.duenoUid]) || undefined;

      if (!map.has(uidKey)) {
        map.set(uidKey, {
          memberName: name,
          totalSpent: 0,
          count: 0,
          avatarEmoji: profile?.avatarEmoji || '🎁',
          fotoUrl: profile?.fotoUrl || '',
          occasions: {}
        });
      }

      const entry = map.get(uidKey)!;
      entry.memberName = name; // asegurar nombre actualizado
      entry.totalSpent += price;
      entry.count += 1;

      if (!entry.occasions[occ]) {
        entry.occasions[occ] = { total: 0, count: 0 };
      }
      entry.occasions[occ].total += price;
      entry.occasions[occ].count += 1;
    }

    const occMeta: Record<GiftOccasion, { icon: string; badgeClass: string }> = {
      'Reyes Magos': { icon: '👑', badgeClass: 'badge-reyes' },
      'Cumpleaños': { icon: '🎂', badgeClass: 'badge-cumple' },
      'Amigo invisible': { icon: '🎭', badgeClass: 'badge-amigo' },
      'Otros': { icon: '🎁', badgeClass: 'badge-otros' }
    };

    return Array.from(map.values()).map(e => ({
      memberName: e.memberName,
      totalSpent: e.totalSpent,
      count: e.count,
      avatarEmoji: e.avatarEmoji,
      fotoUrl: e.fotoUrl,
      parts: Object.entries(e.occasions).map(([occ, data]) => ({
        ocasion: occ as GiftOccasion,
        icon: occMeta[occ as GiftOccasion]?.icon || '🎁',
        badgeClass: occMeta[occ as GiftOccasion]?.badgeClass || 'badge-otros',
        total: data.total,
        count: data.count
      }))
    })).sort((a, b) => b.totalSpent - a.totalSpent);
  });

  // Total global de todas las compras sumadas
  readonly totalBoughtSpent = computed(() => {
    return this.spentByMember().reduce((sum, item) => sum + item.totalSpent, 0);
  });

  // Liberar reserva: SIN confirmación (acción directa)
  async onCancel(gift: Gift): Promise<void> {
    if (!gift.id) return;
    await this.giftService.cancelReservation(gift.id);
  }

  // Marcar/desmarcar comprado: SIN confirmación (acción directa)
  async onToggleBought(gift: Gift): Promise<void> {
    if (!gift.id) return;
    if (gift.estado === 'comprado') {
      await this.giftService.updateGift(gift.id, { estado: 'reservado' });
    } else {
      await this.giftService.markAsBought(gift.id, gift.ocasion);
    }
  }

  async dismissNotice(id?: string): Promise<void> {
    if (id) {
      await this.giftService.dismissNotice(id);
    }
  }
}
