export type GiftPriority =
  | 'Imprescindible'
  | 'Me hace mucha ilusión'
  | 'Capricho secundario';

export type GiftCategory =
  | 'Ropa y Calzado'
  | 'Tecnología y Electrónica'
  | 'Libros y Cómics'
  | 'Videojuegos y Gaming'
  | 'Hogar y Decoración'
  | 'Belleza y Cuidado Personal'
  | 'Ocio y Experiencias'
  | 'Deportes y Hobbies'
  | 'Otros';

export type GiftStatus = 'disponible' | 'reservado' | 'comprado';

export type GiftOccasion = 'Reyes Magos' | 'Amigo invisible' | 'Cumpleaños' | 'Otros';
export const GIFT_OCCASIONS: GiftOccasion[] = ['Reyes Magos', 'Amigo invisible', 'Cumpleaños', 'Otros'];

export interface Gift {
  id?: string;
  item: string;               // Nombre del regalo
  precio: number;             // Precio aproximado en €
  url?: string;               // Enlace a la tienda
  descripcion?: string;       // Notas, color, detalles
  categoria: GiftCategory;    // Categoría
  prioridad: GiftPriority;    // Nivel de deseo
  imagen?: string;            // Imagen extraída o por defecto
  tienda?: string;            // Tienda detectada (Amazon, Zara, El Corte Inglés, etc.)
  dueno: string;              // Nombre del familiar dueño del deseo
  duenoUid?: string;          // UID de Firebase del dueño
  duenoFoto?: string;         // Avatar del dueño
  reservado: boolean;         // Indicador si está reservado/comprado
  comprador?: string | null;  // Nombre de quien lo reserva o compra
  compradorUid?: string | null; // UID de quien lo reserva o compra
  estado?: GiftStatus;        // 'disponible' | 'reservado' | 'comprado'
  ocasion?: GiftOccasion;     // 'Reyes Magos' | 'Amigo invisible' | 'Cumpleaños' | 'Otros'
  listaIds?: string[];        // IDs de las listas de deseos del usuario donde aparece este regalo
  fechaCreacion?: number;     // Timestamp de creación
}

export interface Wishlist {
  id?: string;
  nombre: string;             // Nombre de la lista (ej. "Lista Principal", "Amigos Trabajo")
  duenoUid: string;           // UID inmutable del usuario dueño
  duenoNombre: string;        // Nombre del usuario dueño
  grupoIds: string[];         // IDs de los grupos donde se muestra esta lista (máx 1 lista por usuario en cada grupo)
  esPrincipal?: boolean;      // Indica si es la lista principal por defecto del usuario
  fechaCreacion: number;
}

export function getPriorityRank(prioridad?: GiftPriority | string): number {
  switch (prioridad) {
    case 'Imprescindible':
      return 1;
    case 'Me hace mucha ilusión':
      return 2;
    case 'Capricho secundario':
      return 3;
    default:
      return 2;
  }
}

export function sortGiftsByPriority(gifts: Gift[]): Gift[] {
  return [...gifts].sort((a, b) => {
    const rankDiff = getPriorityRank(a.prioridad) - getPriorityRank(b.prioridad);
    if (rankDiff !== 0) return rankDiff;
    return (b.fechaCreacion || 0) - (a.fechaCreacion || 0);
  });
}

export const GIFT_CATEGORIES: GiftCategory[] = [
  'Ropa y Calzado',
  'Tecnología y Electrónica',
  'Libros y Cómics',
  'Videojuegos y Gaming',
  'Hogar y Decoración',
  'Belleza y Cuidado Personal',
  'Ocio y Experiencias',
  'Deportes y Hobbies',
  'Otros'
];

export const GIFT_PRIORITIES: { label: GiftPriority; icon: string; desc: string; color: string }[] = [
  { label: 'Imprescindible', icon: '⭐', desc: 'Lo que más necesito o deseo', color: '#e11d48' },
  { label: 'Me hace mucha ilusión', icon: '💖', desc: 'Me encantaría recibirlo', color: '#f59e0b' },
  { label: 'Capricho secundario', icon: '✨', desc: 'Buena idea si sobra presupuesto', color: '#3b82f6' }
];

export interface DeletedGiftNotice {
  id?: string;
  paraUsuario: string;
  paraUid?: string;
  regaloItem: string;
  dueno: string;
  duenoUid?: string;
  precio?: number;
  fecha: number;
  leido?: boolean;
}


