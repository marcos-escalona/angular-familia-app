import { GoogleGenerativeAI } from '@google/generative-ai';

declare const process: any;

export interface HandlerEvent {
  httpMethod: string;
  body: string | null;
  headers: Record<string, string | undefined>;
}

export interface HandlerResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

export type Handler = (event: HandlerEvent, context?: any) => Promise<HandlerResponse>;

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const FRASE_RECHAZO_EXACTA =
  'Lo siento, soy el asistente de la pagina web de lista de deseos y solo estoy configurado para ayudarte a usar nuestra plataforma. ¿En qué parte de la interfaz necesitas ayuda?';

const MAPA_FUNCIONALIDADES = `
Mapa de funcionalidades:
- Lista del Grupo: ves la lista de deseos de los amigos que están en ese grupo que esté metidos y tiene un filtro
- Ajustes: cierras sesión y esta la opción de modo oscuro 
- añadir deseos/Mi lista: extrae información con una url de los productos de otras paginas webs dando titulo resumido, precio, imagen y categoría en la que esté (esta opción por tema de antibots de las webs no puede captar a veces toda la información pero lo intenta) y también se puede hacer de forma manual
- Mi lista: tienes una lista d productos que has agregado que se puede cancelar o borrar y tiene un filtro
- Mis reservas: Se puede ver las reservas de los regalos que has ido agregando de cada persona junto con si ese para cumpleaño, amigo invisible, reyes magos y un recuento total que se pueden cancelar o borrar
- en el panel de registro/login esta el login por correo que se puede por Gmail y un login de solo el administrador
- perfil: tiene el nombre de usuario y las tallas que necesitas para los reglaso puestas
- buzon de sugerencias: son sugerencias que el administrador verá sobre la pagina web para mejorar la aplicación con imagen o captura
`;

function getEnvVar(key: string): string {
  if (typeof process !== 'undefined' && process.env && process.env[key]) {
    return process.env[key];
  }
  try {
    const fs = require('fs');
    const path = require('path');
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const match = content.match(new RegExp(`^${key}=(.*)$`, 'm'));
      if (match && match[1]) {
        return match[1].trim();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * Responde localmente si la IA no está disponible o falla
 */
function responderLocalmente(pregunta: string): string {
  const q = pregunta.toLowerCase().trim();

  // Saludos y preguntas de inicio
  if (
    q === 'hola' ||
    q.startsWith('hola') ||
    q.includes('buenos dias') ||
    q.includes('buenos días') ||
    q.includes('buenas tardes') ||
    q.includes('buenas') ||
    q.includes('que tal') ||
    q.includes('qué tal') ||
    q.includes('como empiezo') ||
    q.includes('cómo empiezo') ||
    q.includes('que puedo hacer') ||
    q.includes('qué puedo hacer') ||
    q.includes('como funciona') ||
    q.includes('cómo funciona') ||
    q.includes('ayuda') ||
    q.includes('que es esto') ||
    q.includes('qué es esto')
  ) {
    return '¡Hola! 👋 Soy tu asistente de la web de Lista de Deseos. Aquí puedes crear y compartir listas de regalos con tus amigos y familiares en grupos privados. Puedes añadir deseos pegando un enlace o a mano, reservar regalos de otros sin que lo sepan para dar sorpresas, y anotar tus tallas. ¿Qué sección te gustaría conocer mejor?';
  }

  // Grupos familiares y navegación
  if (
    q.includes('grupo') ||
    q.includes('amigo') ||
    q.includes('familia') ||
    q.includes('unirme') ||
    q.includes('salir') ||
    q.includes('cambiar grupo') ||
    q.includes('contraseña del grupo') ||
    q.includes('activo')
  ) {
    return 'En "Lista del Grupo" puedes ver qué regalos quieren los amigos y familiares del grupo en el que estás. Puedes estar en varios grupos a la vez y salirte cuando quieras. En la barra superior tienes el botón "Elegir Grupo" para cambiar de grupo o unirte con su contraseña.';
  }

  // Añadir deseos y extracción de URL
  if (
    q.includes('añadir') ||
    q.includes('meter') ||
    q.includes('subir') ||
    q.includes('url') ||
    q.includes('enlace') ||
    q.includes('link') ||
    q.includes('extrae') ||
    q.includes('scrap') ||
    q.includes('producto') ||
    q.includes('tienda') ||
    q.includes('amazon') ||
    q.includes('zara') ||
    q.includes('shein')
  ) {
    return 'Al pulsar "+ Añadir Deseo" o en "Mi Lista" puedes pegar la URL de cualquier tienda web. El sistema intentará extraer automáticamente el título resumido, precio, imagen y categoría (si el antibot de la tienda lo bloquea, puedes escribir los datos a mano).';
  }

  // Mi Lista y borrado/cancelación
  if (q.includes('mi lista') || q.includes('borrar') || q.includes('eliminar') || q.includes('editar')) {
    return 'En "Mi Lista" ves todos los regalos que has añadido para ti. Puedes editarlos, cancelarlos o borrarlos en cualquier momento. Los integrantes de los grupos a los que pertenezcas podrán ver tus deseos para prepararte regalos sorpresa.';
  }

  // Reservas, ocasiones y dinero
  if (
    q.includes('reserva') ||
    q.includes('reservar') ||
    q.includes('comprar') ||
    q.includes('comprado') ||
    q.includes('dinero') ||
    q.includes('precio') ||
    q.includes('presupuesto') ||
    q.includes('reyes') ||
    q.includes('amigo invisible') ||
    q.includes('cumple') ||
    q.includes('secreto') ||
    q.includes('sorpresa')
  ) {
    return 'En "Mis Reservas" puedes ver los regalos de otros que has apartado para que nadie más los compre repetidos. Puedes organizarlos por Reyes Magos, Cumpleaños o Amigo Invisible, y ver el desglose total de dinero acumulado. En grupos con modo sorpresa activado, tu reserva es completamente secreta para los demás.';
  }

  // Perfil, tallas, avatar, fotos y nombres
  if (
    q.includes('perfil') ||
    q.includes('talla') ||
    q.includes('calzado') ||
    q.includes('ropa') ||
    q.includes('zapato') ||
    q.includes('anillo') ||
    q.includes('gusto') ||
    q.includes('alergia') ||
    q.includes('icono') ||
    q.includes('emoji') ||
    q.includes('avatar') ||
    q.includes('foto') ||
    q.includes('nombre')
  ) {
    return 'En "Mis Tallas & Gustos" (Perfil) puedes indicar tu nombre familiar, tallas de calzado, ropa y anillos, y lo que te gusta o no te gusta. También puedes elegir tu icono emoji favorito, usar tu foto de Google o subir una foto propia.';
  }

  // Ajustes y modo oscuro
  if (
    q.includes('ajuste') ||
    q.includes('modo oscuro') ||
    q.includes('modo claro') ||
    q.includes('noche') ||
    q.includes('color') ||
    q.includes('cerrar sesion') ||
    q.includes('cerrar sesión') ||
    q.includes('salir')
  ) {
    return 'En "Ajustes" puedes alternar el modo oscuro / claro de la interfaz a tu gusto y cerrar sesión de tu cuenta con seguridad.';
  }

  // Buzón de sugerencias
  if (q.includes('buzon') || q.includes('buzón') || q.includes('sugerencia') || q.includes('captura') || q.includes('mejora') || q.includes('idea')) {
    return 'En el "Buzón de Sugerencias" puedes proponer ideas y mejoras de la web directamente al administrador, e incluso adjuntar una captura de pantalla de ayuda.';
  }

  // Búsqueda y filtros
  if (q.includes('buscar') || q.includes('filtro') || q.includes('filtrar') || q.includes('categoría') || q.includes('prioridad')) {
    return 'En las listas dispones de filtros en la parte superior para buscar por nombre del producto, filtrar por categoría, prioridad (Imprescindible, Mucha ilusión, Capricho) y ajustar el precio máximo hasta 200€.';
  }

  // Login y cuentas
  if (q.includes('login') || q.includes('registro') || q.includes('gmail') || q.includes('admin') || q.includes('cuenta')) {
    return 'Puedes acceder a la web registrándote con correo y contraseña, iniciando sesión directa con tu cuenta de Gmail, o mediante la clave exclusiva de administrador.';
  }

  // Preguntas sobre compras o deseos generales
  if (q.includes('deseo') || q.includes('regalo') || q.includes('tienda') || q.includes('compra')) {
    return 'Esta plataforma te permite gestionar tus listas de regalos y ver las de tu familia o amigos en grupos. Puedes añadir deseos con enlaces web o a mano, y reservar regalos de otros para cumpleaños, reyes o amigo invisible.';
  }

  // Rechazo de preguntas verdaderamente fuera de contexto (recetas, código, política, deportes, etc.)
  return FRASE_RECHAZO_EXACTA;
}

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Método no permitido. Usa POST.' })
    };
  }

  let pregunta = '';
  try {
    const parsed = event.body ? JSON.parse(event.body) : {};
    pregunta = parsed.pregunta || parsed.prompt || '';
  } catch {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Cuerpo de la petición JSON inválido.' })
    };
  }

  if (!pregunta.trim()) {
    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ respuesta: '¿En qué parte de la interfaz o funcionalidad necesitas ayuda?' })
    };
  }

  const apiKey = getEnvVar('GEMINI_API_KEY') || getEnvVar('GOOGLE_API_KEY');

  if (!apiKey) {
    // Modo autónomo si no hay API key
    const respuesta = responderLocalmente(pregunta);
    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ respuesta })
    };
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const promptCompleto = `
Eres el asistente de ayuda oficial de la página web de lista de deseos. Tu misión es resolver dudas, guiar al usuario y explicar con amabilidad y claridad cómo usar la plataforma, navegar y aprovechar sus funcionalidades.

DIRECTRICES DE COMPORTAMIENTO:
1. Sé flexible, cercano y comprensivo: Cualquier pregunta o saludo que tenga que ver con la página web, listas de regalos o deseos, grupos familiares y de amigos, cómo añadir productos, extraer datos de enlaces (URLs), reservar regalos, privacidad o secreto de reservas, dinero y presupuestos, ocasiones (Reyes Magos, Cumpleaños, Amigo Invisible), tallas (calzado, ropa, anillo), modo oscuro, perfil, o buzón de sugerencias, interprétala con flexibilidad y proporciona una respuesta útil, directa y entusiasta basada en las funciones de la web.
2. Si el usuario pregunta cosas generales de orientación como "¿cómo empiezo?", "¿qué botones hay?", "¿cómo uso la web?", "¿dónde veo mis cosas?", o "¿puedo reservar regalos?", explícale amablemente cómo hacerlo en la plataforma usando las pestañas disponibles.
3. ÚNICAMENTE debes rechazar la petición si el usuario pregunta sobre temas TOTALMENTE AJENOS a la plataforma (por ejemplo: pedir recetas de cocina, escribir código de programación, física cuántica, resultados deportivos o política). En ese caso de tema completamente ajeno, responde exactamente:
"${FRASE_RECHAZO_EXACTA}"

${MAPA_FUNCIONALIDADES}

Pregunta del usuario:
${pregunta}
`;

    let result;
    const modelCandidates = ['gemini-1.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];

    for (const m of modelCandidates) {
      try {
        const model = genAI.getGenerativeModel({ model: m });
        result = await model.generateContent(promptCompleto);
        if (result?.response) break;
      } catch (err) {
        // Continuar con el siguiente candidato
      }
    }

    let respuesta = result?.response ? result.response.text().trim() : '';

    if (!respuesta) {
      respuesta = responderLocalmente(pregunta);
    }

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ respuesta })
    };
  } catch (error: any) {
    console.warn('Fallo al invocar Gemini en asistenteAyuda, usando resolvedor local:', error);
    const respuesta = responderLocalmente(pregunta);
    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ respuesta })
    };
  }
};
