import { Wishlist } from './gift.model';

export interface UserProfile {
  uid: string;
  nombre: string;
  email: string;
  fotoUrl?: string;
  googlePhotoUrl?: string;
  fotoBorrada?: boolean;
  avatarEmoji?: string;
  esAdmin?: boolean;

  // 1. Tallas
  tallaCalzado?: string; // ej. 42, 38
  tallaRopa?: string;    // ej. M, L, 40, XL
  tallaAnillo?: string;  // ej. 14, 52 mm

  // 2. Gustos generales
  generosFavoritos?: string; // ej. Ciencia ficción, Novela negra, RPGs, Estrategia

  // 3. Alergias o restricciones alimentarias
  alergiasRestricciones?: string; // ej. Sin gluten, lactosa, frutos secos

  // 4. Cosas que NO le gustan o ya tiene de sobra
  noRegalar?: string; // ej. "Tazas, calcetines, ya tengo demasiados auriculares"

  // 5. Perfil de la persona
  biografia?: string; // ej. "Me encanta el senderismo y la fotografía"
  listasDeseos?: (Wishlist & { gruposExcluidos?: string[] })[]; // Listas de regalos del usuario sincronizadas en tiempo real
  fechaActualizacion?: number;
}

