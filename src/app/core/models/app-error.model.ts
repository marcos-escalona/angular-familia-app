export interface AppErrorLog {
  id?: string;
  hash: string;               // Identificador único por contenido para no duplicar
  mensaje: string;            // Texto del error
  origen?: string;            // Contexto o sección donde ocurrió (p.ej. 'Añadir Deseo', 'Login')
  boton?: string;             // Botón o acción que disparó el error
  usuarioNombre?: string;     // Nombre del usuario causante o que experimentó el error
  usuarioEmail?: string;      // Email del usuario
  usuarioUid?: string;        // UID del usuario
  ruta?: string;              // URL o pestaña activa
  detallesTecnicos?: string;  // Pila de llamadas o info técnica adicional
  vecesOcurrido: number;      // Número de veces que ha saltado este error distinto
  primeraVez: number;         // Timestamp primer registro
  ultimaVez: number;          // Timestamp último registro
}

