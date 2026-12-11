import { Component, EventEmitter, Input, Output, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Gift, GIFT_CATEGORIES, GIFT_PRIORITIES, GiftCategory, GiftPriority } from '../../../core/models/gift.model';
import { GiftService } from '../../../core/services/gift.service';
import { AuthService } from '../../../core/services/auth.service';
import { WishlistService } from '../../../core/services/wishlist.service';

@Component({
  selector: 'app-gift-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  templateUrl: './gift-form.component.html',
  styleUrl: './gift-form.component.css'
})
export class GiftFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly http = inject(HttpClient);
  private readonly giftService = inject(GiftService);
  private readonly authService = inject(AuthService);
  readonly wishlistService = inject(WishlistService);

  @Input() giftToEdit: Gift | null = null;
  private _initialWishlistId = '';
  @Input()
  set initialWishlistId(val: string) {
    this._initialWishlistId = val || '';
    if (!this.isEditing() && this._initialWishlistId) {
      this.selectedWishlistId.set(this._initialWishlistId);
    }
  }
  get initialWishlistId(): string {
    return this._initialWishlistId;
  }
  @Output() saved = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  readonly categories = GIFT_CATEGORIES;
  readonly priorities = GIFT_PRIORITIES;

  isEditing = signal<boolean>(false);
  cargando = signal<boolean>(false); // Estado de carga mientras se espera respuesta
  isSubmitting = signal<boolean>(false);
  scrapeSuccess = signal<string>('');
  errorMessage = signal<string>('');
  selectedWishlistId = signal<string>('');

  myWishlists = computed(() => this.wishlistService.myWishlists());

  giftForm: FormGroup = this.fb.group({
    item: ['', [Validators.required]],
    precio: [null, [Validators.required, Validators.min(0.01)]],
    url: [''],
    categoria: ['Otros' as GiftCategory],
    prioridad: ['Me hace mucha ilusión' as GiftPriority],
    descripcion: [''],
    imagen: [''],
    tienda: ['']
  });

  get isEditingOther(): boolean {
    if (!this.giftToEdit) return false;
    const current = this.authService.currentUser();
    if (!current) return false;
    return !!(this.giftToEdit.dueno && this.giftToEdit.dueno.toLowerCase() !== current.nombre.toLowerCase());
  }

  get imagenActual(): string {
    return this.giftForm.get('imagen')?.value || '';
  }

  get isUploadedImage(): boolean {
    return this.imagenActual.startsWith('data:image/');
  }

  get imageUrlDisplay(): string {
    return this.isUploadedImage ? '' : this.imagenActual;
  }

  onImageUrlInput(val: string): void {
    this.giftForm.patchValue({ imagen: val });
  }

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

  async onFileSelected(event: any): Promise<void> {
    const file = event.target?.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.errorMessage.set('Solo se permiten archivos de imagen (PNG, JPG, WebP)');
      this.scrollToAlert();
      return;
    }

    try {
      const compressed = await this.compressImage(file);
      if (compressed) {
        this.giftForm.patchValue({ imagen: compressed });
        this.errorMessage.set('');
      }
    } catch {
      this.errorMessage.set('No se pudo procesar la imagen seleccionada');
      this.scrollToAlert();
    } finally {
      if (event.target) {
        event.target.value = '';
      }
    }
  }

  get tiendaActual(): string {
    return this.giftForm.get('tienda')?.value || '';
  }

  get prioridadActual(): GiftPriority {
    return this.giftForm.get('prioridad')?.value || 'Me hace mucha ilusión';
  }

  private scrollToAlert(): void {
    setTimeout(() => {
      const alertEl = document.querySelector('.form-wrapper .alert');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  ngOnInit(): void {
    const user = this.authService.currentUser();
    const defaultId = user ? this.wishlistService.getDefaultListId(user.uid) : '';
    this.selectedWishlistId.set(this.initialWishlistId || defaultId);

    if (this.giftToEdit) {
      this.isEditing.set(true);
      if (this.giftToEdit.listaIds && this.giftToEdit.listaIds.length > 0) {
        const preferred =
          this.initialWishlistId && this.giftToEdit.listaIds.includes(this.initialWishlistId)
            ? this.initialWishlistId
            : this.giftToEdit.listaIds[0];
        this.selectedWishlistId.set(preferred);
      }
      this.giftForm.patchValue({
        item: this.giftToEdit.item,
        precio: this.giftToEdit.precio,
        url: this.giftToEdit.url || '',
        categoria: this.giftToEdit.categoria || 'Otros',
        prioridad: this.giftToEdit.prioridad || 'Me hace mucha ilusión',
        descripcion: this.giftToEdit.descripcion || '',
        imagen: this.giftToEdit.imagen || '',
        tienda: this.giftToEdit.tienda || ''
      });
    }
  }

  // Método que se dispara al perder el foco del input de la URL (blur)
  onUrlBlur(): void {
    const urlValue = this.giftForm.get('url')?.value;
    if (!urlValue || typeof urlValue !== 'string' || !urlValue.trim() || urlValue.trim().length < 8) {
      return;
    }

    let cleanUrl = urlValue.trim();
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = 'https://' + cleanUrl;
      this.giftForm.patchValue({ url: cleanUrl }, { emitEvent: false });
    }

    this.cargando.set(true);
    this.scrapeSuccess.set('');
    this.errorMessage.set('');

    // Petición POST a la ruta relativa /.netlify/functions/procesarUrl enviando { url }
    this.http.post<{
      titulo?: string;
      categoria?: string;
      imagen?: string;
      precio?: number;
      tienda?: string;
    }>('/.netlify/functions/procesarUrl', { url: cleanUrl }).subscribe({
      next: (res) => {
        // Al recibir el JSON con { titulo, categoria, imagen, precio, tienda } de la IA, actualiza el formulario usando patchValue()
        const patchData: Record<string, any> = {};
        if (res.titulo) patchData['item'] = res.titulo;
        if (res.categoria) patchData['categoria'] = this.normalizarCategoria(res.categoria);
        // Exigir siempre precio > 0: Si no se detectó o es <= 0, no permitir que quede en 0€
        const parsedPrecio = (res.precio !== undefined && res.precio !== null) ? Number(res.precio) : null;
        if (parsedPrecio !== null && !isNaN(parsedPrecio) && parsedPrecio > 0) {
          patchData['precio'] = parsedPrecio;
        } else {
          patchData['precio'] = null; // No permitir 0€
        }
        if (res.imagen) patchData['imagen'] = res.imagen;
        if (res.tienda) patchData['tienda'] = res.tienda;

        this.giftForm.patchValue(patchData);

        const summaryParts: string[] = [];
        if (res.titulo) summaryParts.push(`"${res.titulo}"`);
        if (res.categoria) summaryParts.push(`🏷️ ${patchData['categoria']}`);
        if (patchData['precio']) {
          summaryParts.push(`💶 ${patchData['precio']} €`);
        } else {
          summaryParts.push('⚠️ Precio no detectado (introdúcelo a mano, debe ser > 0€)');
        }
        if (patchData['imagen']) summaryParts.push('🖼️ Con foto');
        this.scrapeSuccess.set(`✨ Extraído con éxito: ${summaryParts.join(' | ')}`);
        this.cargando.set(false);
      },
      error: (err) => {
        console.warn('Función Netlify no disponible en local o error en respuesta, usando fallback:', err);
        this.fallbackLocal(cleanUrl);
        this.cargando.set(false);
      }
    });
  }

  private normalizarCategoria(cat: string): GiftCategory {
    if (this.categories.includes(cat as GiftCategory)) {
      return cat as GiftCategory;
    }
    const c = cat.toLowerCase();
    if (c.includes('ropa') || c.includes('calzado') || c.includes('moda') || c.includes('textil') || c.includes('sudadera') || c.includes('camiseta')) return 'Ropa y Calzado';
    if (c.includes('tecno') || c.includes('electr') || c.includes('gadget') || c.includes('móvil') || c.includes('audio') || c.includes('auricular')) return 'Tecnología y Electrónica';
    if (c.includes('libro') || c.includes('comic') || c.includes('novela') || c.includes('manga') || c.includes('lectura')) return 'Libros y Cómics';
    if (c.includes('videojuego') || c.includes('gaming') || c.includes('juegos') || c.includes('consola') || c.includes('playstation') || c.includes('nintendo')) return 'Videojuegos y Gaming';
    if (c.includes('hogar') || c.includes('decor') || c.includes('cocina') || c.includes('mueble') || c.includes('lámpara')) return 'Hogar y Decoración';
    if (c.includes('belleza') || c.includes('cuidado') || c.includes('perfum') || c.includes('cosm')) return 'Belleza y Cuidado Personal';
    if (c.includes('ocio') || c.includes('experiencia') || c.includes('viaje') || c.includes('concierto')) return 'Ocio y Experiencias';
    if (c.includes('deporte') || c.includes('hobbie') || c.includes('fitness') || c.includes('bici') || c.includes('gimnasio')) return 'Deportes y Hobbies';
    return 'Otros';
  }

  private fallbackLocal(url: string): void {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      let store = 'Tienda Web';
      if (hostname.includes('amazon')) store = 'Amazon';
      else if (hostname.includes('zara')) store = 'Zara';
      else if (hostname.includes('elcorteingles')) store = 'El Corte Inglés';
      else if (hostname.includes('fnac')) store = 'FNAC';

      const pathSegments = new URL(url).pathname.split('/').filter(s => s.length > 2);
      let title = '';
      for (const seg of pathSegments) {
        if (seg.includes('-') || seg.includes('_')) {
          title = seg.replace(/\.[a-zA-Z0-9]+$/, '').split(/[-_]+/).filter(w => w.length > 1 && !/^\d+$/.test(w)).join(' ');
          break;
        }
      }

      this.giftForm.patchValue({
        item: title ? title.charAt(0).toUpperCase() + title.slice(1) : (this.giftForm.get('item')?.value || 'Regalo de ' + store),
        tienda: store
      });

      // Si es un producto de Amazon, recuperar su imagen oficial por ASIN
      if (hostname.includes('amazon') || hostname.includes('amzn')) {
        const asinMatch = url.match(/\/(?:dp|gp\/product|product|ASIN)\/([A-Z0-9]{10})/i) || url.match(/[\?&]asin=([A-Z0-9]{10})/i);
        if (asinMatch && !this.giftForm.get('imagen')?.value) {
          this.giftForm.patchValue({
            imagen: `https://images-na.ssl-images-amazon.com/images/P/${asinMatch[1].toUpperCase()}.01._SCLZZZZZZZ_SX600_.jpg`
          });
        }
      }

      this.scrapeSuccess.set(`ℹ️ Tienda detectada: ${store}`);
    } catch {
      // ignore
    }
  }

  setPriority(p: GiftPriority): void {
    this.giftForm.patchValue({ prioridad: p });
  }

  quitarImagen(): void {
    this.giftForm.patchValue({ imagen: '' });
  }

  async onSubmit(): Promise<void> {
    if (this.giftForm.invalid) {
      this.giftForm.markAllAsTouched();
      this.errorMessage.set('Por favor, indica qué regalo deseas y un precio aproximado mayor que 0 €');
      this.scrollToAlert();
      return;
    }

    const formVal = this.giftForm.value;
    const precioNum = Number(formVal.precio);
    if (!precioNum || isNaN(precioNum) || precioNum <= 0) {
      this.giftForm.get('precio')?.setErrors({ min: true });
      this.errorMessage.set('El precio debe ser superior a 0 € (no se permiten regalos a 0 €).');
      this.scrollToAlert();
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set('');

    try {
      if (this.isEditing() && this.giftToEdit?.id) {
        const updatePayload: Partial<Gift> = {
          item: formVal.item?.trim(),
          precio: Number(formVal.precio),
          url: formVal.url?.trim() || '',
          descripcion: formVal.descripcion?.trim() || '',
          categoria: formVal.categoria || 'Otros',
          prioridad: formVal.prioridad || 'Me hace mucha ilusión',
          imagen: formVal.imagen?.trim() || '',
          tienda: formVal.tienda?.trim() || ''
        };
        if (
          !this.isEditingOther &&
          this.selectedWishlistId() &&
          (!this.giftToEdit.listaIds || this.giftToEdit.listaIds.length <= 1)
        ) {
          updatePayload.listaIds = [this.selectedWishlistId()];
        }
        await this.giftService.updateGift(this.giftToEdit.id, updatePayload);
      } else {
        const targetList = this.selectedWishlistId();
        await this.giftService.addGift({
          item: formVal.item?.trim(),
          precio: Number(formVal.precio),
          url: formVal.url?.trim() || '',
          descripcion: formVal.descripcion?.trim() || '',
          categoria: formVal.categoria || 'Otros',
          prioridad: formVal.prioridad || 'Me hace mucha ilusión',
          imagen: formVal.imagen?.trim() || '',
          tienda: formVal.tienda?.trim() || '',
          listaIds: targetList ? [targetList] : undefined
        });
      }

      this.saved.emit();
    } catch (err: any) {
      console.error(err);
      this.errorMessage.set(err?.message || 'Error al guardar el regalo');
      this.scrollToAlert();
    } finally {
      this.isSubmitting.set(false);
    }
  }

  onCancel(): void {
    this.cancelled.emit();
  }
}
