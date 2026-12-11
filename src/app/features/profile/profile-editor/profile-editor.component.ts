import { Component, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { ProfileService } from '../../../core/services/profile.service';
import { GiftService } from '../../../core/services/gift.service';
import { GroupService } from '../../../core/services/group.service';
import { UserProfile } from '../../../core/models/user-profile.model';

@Component({
  selector: 'app-profile-editor',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './profile-editor.component.html',
  styleUrl: './profile-editor.component.css'
})
export class ProfileEditorComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly profileService = inject(ProfileService);
  private readonly giftService = inject(GiftService);
  private readonly groupService = inject(GroupService);

  readonly emojis = ['🎁', '👑', '⭐', '🚀', '🐱', '🐶', '🍕', '☕', '🌸', '⚡', '🎨', '🎧', '⚽', '🎮', '💡'];

  nombre = '';
  avatarEmoji = '🎁';
  fotoUrl = '';
  fotoBorrada = false;
  tallaCalzado = '';
  tallaRopa = '';
  tallaAnillo = '';
  generosFavoritos = '';
  alergiasRestricciones = '';
  noRegalar = '';
  biografia = '';

  isSaving = signal<boolean>(false);
  saveSuccess = signal<string>('');
  errorMessage = signal<string>('');

  ngOnInit(): void {
    const user = this.authService.currentUser();
    if (user) {
      this.populateFields(user);
    }
  }

  private populateFields(u: UserProfile): void {
    this.nombre = u.nombre || '';
    this.avatarEmoji = u.avatarEmoji || '🎁';
    this.fotoUrl = u.fotoUrl || '';
    this.fotoBorrada = !!u.fotoBorrada;
    this.tallaCalzado = u.tallaCalzado || '';
    this.tallaRopa = u.tallaRopa || '';
    this.tallaAnillo = u.tallaAnillo || '';
    this.generosFavoritos = u.generosFavoritos || '';
    this.alergiasRestricciones = u.alergiasRestricciones || '';
    this.noRegalar = u.noRegalar || '';
    this.biografia = u.biografia || '';
  }

  selectEmoji(e: string): void {
    this.avatarEmoji = e;
    this.fotoUrl = ''; // Al elegir emoji se limpia la foto para que se muestre el icono elegido
    this.fotoBorrada = false;
  }

  resetToDefault(): void {
    this.fotoUrl = '';
    this.avatarEmoji = '🎁';
    this.fotoBorrada = true;
    this.saveSuccess.set('Icono borrado. Vuelto a icono normal por defecto (🎁)');
    setTimeout(() => this.saveSuccess.set(''), 3000);
  }

  restoreGooglePhoto(): void {
    const gPhoto = this.authService.currentUser()?.googlePhotoUrl;
    if (gPhoto) {
      this.fotoUrl = gPhoto;
      this.fotoBorrada = false;
      this.saveSuccess.set('Foto de Google restaurada');
      setTimeout(() => this.saveSuccess.set(''), 3000);
    }
  }

  onImageFileSelected(event: any): void {
    const file = event.target?.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      this.errorMessage.set('La imagen no puede pesar más de 2MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e: any) => {
      this.fotoUrl = e.target.result;
      this.fotoBorrada = false;
    };
    reader.readAsDataURL(file);
  }

  private scrollToAlert(): void {
    setTimeout(() => {
      const alertEl = document.querySelector('.profile-editor-card .alert');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  async onSave(): Promise<void> {
    if (!this.nombre.trim()) {
      this.errorMessage.set('El nombre no puede estar vacío');
      this.scrollToAlert();
      return;
    }

    const user = this.authService.currentUser();
    if (!user || !user.uid) return;

    const oldName = user.nombre || '';
    const newName = this.nombre.trim();
    const nameChanged = oldName && newName.toLowerCase() !== oldName.toLowerCase();

    this.isSaving.set(true);
    this.errorMessage.set('');
    this.saveSuccess.set('');

    try {
      // 1. Si el nombre cambió, ejecutar la transacción atómica con la colección independiente 'usernames'
      if (nameChanged) {
        await this.profileService.changeUsername(user.uid, newName, oldName);
      }

      // 2. Guardar el resto de datos del perfil
      await this.authService.updateCurrentProfile({
        nombre: newName,
        avatarEmoji: this.avatarEmoji,
        fotoUrl: this.fotoUrl,
        fotoBorrada: this.fotoBorrada,
        tallaCalzado: this.tallaCalzado.trim(),
        tallaRopa: this.tallaRopa.trim(),
        tallaAnillo: this.tallaAnillo.trim(),
        generosFavoritos: this.generosFavoritos.trim(),
        alergiasRestricciones: this.alergiasRestricciones.trim(),
        noRegalar: this.noRegalar.trim(),
        biografia: this.biografia.trim()
      });

      // 3. Sincronizar el nuevo nombre en los regalos y grupos (estrictamente por UID)
      if (nameChanged) {
        await this.giftService.updateOwnerNameInGifts(user.uid, newName);
        await this.groupService.updateMemberNameInGroups(user.uid, newName, oldName);
      }

      this.saveSuccess.set('🎉 ¡Perfil y tallas guardados con éxito!');
      this.scrollToAlert();
      setTimeout(() => this.saveSuccess.set(''), 4000);
    } catch (err: any) {
      console.error(err);
      this.errorMessage.set(err?.message || 'Error al guardar los cambios');
      this.scrollToAlert();
    } finally {
      this.isSaving.set(false);
    }
  }
}

