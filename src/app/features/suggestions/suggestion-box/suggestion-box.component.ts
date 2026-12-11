import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SuggestionService } from '../../../core/services/suggestion.service';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-suggestion-box',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './suggestion-box.component.html',
  styleUrl: './suggestion-box.component.css'
})
export class SuggestionBoxComponent {
  readonly suggestionService = inject(SuggestionService);
  readonly authService = inject(AuthService);

  titulo = signal<string>('');
  descripcion = signal<string>('');
  capturaBase64 = signal<string>('');
  isSubmitting = signal<boolean>(false);
  successMsg = signal<string>('');
  errorMsg = signal<string>('');
  previewImage = signal<string | null>(null);

  private compressImage(file: File): Promise<string> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 900;
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(e.target.result);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          // Comprimir a JPEG con calidad 0.7 (menos de 80KB para Firestore)
          const compressed = canvas.toDataURL('image/jpeg', 0.7);
          resolve(compressed);
        };
        img.onerror = () => resolve(e.target.result);
        img.src = e.target.result;
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  private scrollToAlert(): void {
    setTimeout(() => {
      const alertEl = document.querySelector('.suggestion-box-container .alert');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  async onFileSelected(event: any): Promise<void> {
    const file = event.target?.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.errorMsg.set('Solo se permiten archivos de imagen (PNG, JPG, WebP)');
      this.scrollToAlert();
      return;
    }

    try {
      const compressed = await this.compressImage(file);
      this.capturaBase64.set(compressed);
      this.previewImage.set(compressed);
    } catch {
      this.errorMsg.set('No se pudo procesar la imagen seleccionada');
      this.scrollToAlert();
    }
  }

  removeScreenshot(): void {
    this.capturaBase64.set('');
    this.previewImage.set(null);
  }

  async onSubmit(): Promise<void> {
    if (!this.titulo().trim()) {
      this.errorMsg.set('Por favor, indica un título para la sugerencia');
      this.scrollToAlert();
      return;
    }
    if (!this.descripcion().trim()) {
      this.errorMsg.set('Explica qué mejora te gustaría ver en la aplicación');
      this.scrollToAlert();
      return;
    }

    this.isSubmitting.set(true);
    this.errorMsg.set('');
    this.successMsg.set('');

    try {
      await this.suggestionService.enviarSugerencia({
        titulo: this.titulo().trim(),
        descripcion: this.descripcion().trim(),
        capturaUrl: this.capturaBase64() || undefined
      });

      this.titulo.set('');
      this.descripcion.set('');
      this.capturaBase64.set('');
      this.previewImage.set(null);
      this.successMsg.set('🎉 ¡Muchas gracias! Tu sugerencia ha sido enviada con éxito al administrador.');
      this.scrollToAlert();
      setTimeout(() => this.successMsg.set(''), 6000);
    } catch (err: any) {
      this.errorMsg.set(err?.message || 'Error al enviar la sugerencia');
      this.scrollToAlert();
    } finally {
      this.isSubmitting.set(false);
    }
  }
}

