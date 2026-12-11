export interface GroupMemberListRef {
  id: string;
  nombre: string;
  esPrincipal?: boolean;
}

export interface Group {
  id?: string;
  nombre: string;
  password: string;           // Contraseña del grupo
  fechaCreacion?: number;
  creadoPor?: string;
  miembros?: string[];        // Array de UIDs de usuarios miembros
  miembrosNombres?: string[]; // Array de nombres de usuarios miembros
  mostrarReservas?: boolean;  // true: se ve quién reservó y dinero; false: sorpresa total (oculto)
  listasPorMiembro?: Record<string, GroupMemberListRef | null>; // Lista activa elegida por cada miembro para este grupo
}

export interface GroupRemovalNotice {
  id?: string;
  usuarioUid: string;
  usuarioNombre?: string;
  grupoId: string;
  grupoNombre: string;
  fecha: number;
}

