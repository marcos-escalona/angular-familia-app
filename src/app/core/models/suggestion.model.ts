export interface Suggestion {
  id?: string;
  titulo: string;
  descripcion: string;
  capturaUrl?: string; // Data URL Base64 o URL de la captura/imagen de ayuda
  usuarioNombre: string;
  usuarioEmail: string;
  usuarioUid: string;
  fecha: number;
}

