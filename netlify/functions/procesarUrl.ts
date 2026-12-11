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

const CATEGORIAS_VALIDAS = [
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

/**
 * Obtiene variables de entorno desde process.env o desde .env como fallback
 */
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
 * Extrae el precio y la imagen principal a partir del HTML obtenido con ScraperAPI
 */
function extraerPrecioEImagenScraper(html: string, tienda: string, cleanUrl: string): { imagen: string; precio: number | null } {
  let imagen = '';
  let precio: number | null = null;

  // 1. JSON-LD (Schema.org / Product)
  const jsonLdBlocks = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  if (jsonLdBlocks) {
    for (const block of jsonLdBlocks) {
      try {
        const raw = block.replace(/<\/?script[^>]*>/gi, '').trim();
        const data = JSON.parse(raw);
        const items = Array.isArray(data) ? data : (data['@graph'] ? data['@graph'] : [data]);
        for (const item of items) {
          if (!item) continue;
          // Imagen en JSON-LD
          if (!imagen && item.image) {
            if (typeof item.image === 'string') {
              imagen = item.image;
            } else if (Array.isArray(item.image) && item.image[0]) {
              imagen = typeof item.image[0] === 'string' ? item.image[0] : (item.image[0].url || '');
            } else if (item.image.url) {
              imagen = item.image.url;
            }
          }
          // Precio en JSON-LD (offers)
          if (precio === null && item.offers) {
            const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
            if (offers && offers.price !== undefined && offers.price !== null) {
              const p = parseFloat(String(offers.price).replace(/[^\d.,]/g, '').replace(',', '.'));
              if (!isNaN(p) && p > 0) precio = Math.round(p * 100) / 100;
            }
          }
        }
      } catch {
        // Bloque JSON-LD no válido, continuar
      }
    }
  }

  // 2. Metaetiquetas OpenGraph y Twitter Cards para imagen
  if (!imagen) {
    const ogImg = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image|twitter:image:src)["'][^>]+content=["']([^"']+)["']/i) ||
                  html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image|twitter:image:src)["']/i);
    if (ogImg && ogImg[1]) imagen = ogImg[1].trim();
  }

  // 3. Metaetiquetas de precio
  if (precio === null) {
    const metaPrice = html.match(/<meta[^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount|price)["'][^>]+content=["']([^"']+)["']/i) ||
                      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount|price)["']/i);
    if (metaPrice && metaPrice[1]) {
      const p = parseFloat(metaPrice[1].replace(/[^\d.,]/g, '').replace(',', '.'));
      if (!isNaN(p) && p > 0) precio = Math.round(p * 100) / 100;
    }
  }

  // 4. Selectores específicos por tienda
  if (tienda === 'Amazon' || cleanUrl.includes('amazon.') || cleanUrl.includes('amzn.')) {
    if (!imagen) {
      const amzImg = html.match(/id=["']landingImage["'][^>]*src=["']([^"']+)["']/i) ||
                     html.match(/data-a-dynamic-image=["']\{&quot;([^&]+)&quot;/i) ||
                     html.match(/hiRes"[\s:]+"([^"]+)"/i);
      if (amzImg && amzImg[1]) imagen = amzImg[1].replace(/&amp;/g, '&');
    }
    if (precio === null) {
      const amzWhole = html.match(/<span[^>]+class=["'][^"']*a-price-whole[^"']*["'][^>]*>([\d.,]+)/i);
      const amzFrac = html.match(/<span[^>]+class=["'][^"']*a-price-fraction[^"']*["'][^>]*>(\d{2})/i);
      if (amzWhole && amzWhole[1]) {
        const whole = amzWhole[1].replace(/[^\d]/g, '');
        const frac = amzFrac ? amzFrac[1] : '00';
        precio = parseFloat(`${whole}.${frac}`);
      }
    }
    // Imagen canónica de respaldo mediante ASIN
    if (!imagen) {
      const asinMatch = cleanUrl.match(/\/(?:dp|gp\/product|product|ASIN)\/([A-Z0-9]{10})/i) || cleanUrl.match(/[\?&]asin=([A-Z0-9]{10})/i);
      if (asinMatch && asinMatch[1]) {
        imagen = `https://images-na.ssl-images-amazon.com/images/P/${asinMatch[1].toUpperCase()}.01._SCLZZZZZZZ_SX600_.jpg`;
      }
    }
  } else if (tienda === 'Zara' || cleanUrl.includes('zara.')) {
    if (!imagen) {
      // Zara actualiza sus imágenes a static.zara.net/assets/public/... o static.zara.net/photos/...
      const zaraImg = html.match(/(https?:\/\/static\.zara\.net\/(?:assets\/public|photos)\/[^\s"'<>\)]+\.(?:jpg|jpeg|webp)[^\s"'<>\)]*)/i);
      if (zaraImg) {
        imagen = zaraImg[1].replace(/&amp;/g, '&');
        // Si tiene parámetro de anchura baja, aumentarlo para alta resolución
        if (imagen.includes('&w=')) {
          imagen = imagen.replace(/&w=\d+/, '&w=800');
        }
      }
    }
    if (precio === null) {
      const zaraPrice = html.match(/(\d{1,4}[.,]\d{2})\s*(?:€|\bEUR\b)/i) ||
                        html.match(/(?:€|\bEUR\b)\s*(\d{1,4}[.,]\d{2})/i) ||
                        html.match(/class=["'][^"']*(?:money-amount__main|price-current__amount|price__amount)[^"']*["'][^>]*>([0-9.,]+)/i);
      if (zaraPrice && zaraPrice[1]) {
        const p = parseFloat(zaraPrice[1].replace(/[^\d.,]/g, '').replace(',', '.'));
        if (!isNaN(p) && p > 0) precio = Math.round(p * 100) / 100;
      }
    }
  } else if (tienda === 'Shein' || cleanUrl.includes('shein.')) {
    if (!imagen) {
      // Shein aloja sus imágenes de producto en *.ltwebstatic.com
      const sheinImg = html.match(/(https?:\/\/(?:img|sheinsz|[a-z0-9\-]+)\.ltwebstatic\.com\/[^\s"'<>\)]+\.(?:jpg|jpeg|webp|png)[^\s"'<>\)]*)/i);
      if (sheinImg) imagen = sheinImg[1].replace(/&amp;/g, '&');
    }
    if (precio === null) {
      const sheinPrice = html.match(/["'](?:salePrice|retailPrice|price)["']\s*:\s*["']?([\d.]+)/i) ||
                         html.match(/(\d{1,4}[.,]\d{2})\s*(?:€|\bEUR\b)/i) ||
                         html.match(/(?:€|\bEUR\b)\s*(\d{1,4}[.,]\d{2})/i);
      if (sheinPrice && sheinPrice[1]) {
        const p = parseFloat(sheinPrice[1].replace(',', '.'));
        if (!isNaN(p) && p > 0) precio = Math.round(p * 100) / 100;
      }
    }
  } else if (tienda === 'AliExpress' || cleanUrl.includes('aliexpress.')) {
    if (!imagen) {
      const aliImg = html.match(/(?:https?:)?\/\/(?:ae01\.alicdn\.com|ae-pic-[a-z0-9]+\.aliexpress-media\.com)\/kf\/[a-zA-Z0-9_\-\.]+\.(?:jpg|jpeg|png|webp)[^\s"'<>\)]*/i);
      if (aliImg) {
        imagen = aliImg[0].replace(/&amp;/g, '&');
        if (imagen.startsWith('//')) imagen = 'https:' + imagen;
      }
    }
    if (precio === null) {
      const aliPrice = html.match(/["'](?:salePrice|formattedActivityPrice|actMinPrice|minPrice|price)["']\s*:\s*["']?([0-9]+(?:\.[0-9]{1,2})?)/i) ||
                       html.match(/(\d{1,4}[.,]\d{2})\s*(?:€|\bEUR\b)/i) ||
                       html.match(/(?:€|\bEUR\b)\s*(\d{1,4}[.,]\d{2})/i);
      if (aliPrice && aliPrice[1]) {
        const p = parseFloat(aliPrice[1].replace(',', '.'));
        if (!isNaN(p) && p > 0) precio = Math.round(p * 100) / 100;
      }
    }
  } else if (tienda === 'Wallapop' || cleanUrl.includes('wallapop.')) {
    if (!imagen) {
      const wallaImg = html.match(/(https?:\/\/(?:cdn\.wallapop\.com|images\.wallapop\.com)\/[^\s"'>\)]+)/i);
      if (wallaImg) imagen = wallaImg[1];
    }
  }

  // 5. Búsqueda de precio con regex general en texto HTML si no se detectó
  if (precio === null) {
    const priceTextMatch = html.match(/(\d{1,4}[.,]\d{2})\s*(?:€|\bEUR\b)/i) ||
                           html.match(/(?:€|\bEUR\b)\s*(\d{1,4}[.,]\d{2})/i) ||
                           html.match(/itemprop=["']price["'][^>]*content=["']([0-9.,]+)["']/i);
    if (priceTextMatch && priceTextMatch[1]) {
      const p = parseFloat(priceTextMatch[1].replace(',', '.'));
      if (!isNaN(p) && p > 0) precio = Math.round(p * 100) / 100;
    }
  }

  // Normalizar URL de la imagen
  if (imagen) {
    imagen = imagen.replace(/&amp;/g, '&').trim();
    if (imagen.startsWith('//')) {
      imagen = 'https:' + imagen;
    }
  }

  return { imagen, precio };
}

export const handler: Handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS_HEADERS, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: CORS_HEADERS, body: '{"error":"Usa POST"}' };

  try {
    const { url } = JSON.parse(event.body || '{}');
    if (!url || typeof url !== 'string' || !url.trim() || url.length > 2500) {
      return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'URL inválida o demasiado larga' }) };
    }

    let cleanUrl = url.trim();
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = 'https://' + cleanUrl;
    }

    // 1. Identificar tienda por el dominio
    let tienda = 'Tienda Web';
    const hostname = new URL(cleanUrl).hostname.toLowerCase();
    if (hostname.includes('wallapop')) tienda = 'Wallapop';
    else if (hostname.includes('amazon') || hostname.includes('amzn')) tienda = 'Amazon';
    else if (hostname.includes('aliexpress')) tienda = 'AliExpress';
    else if (hostname.includes('shein')) tienda = 'Shein';
    else if (hostname.includes('zara')) tienda = 'Zara';
    else if (hostname.includes('elcorteingles')) tienda = 'El Corte Inglés';
    else if (hostname.includes('fnac')) tienda = 'FNAC';
    else if (hostname.includes('mediamarkt')) tienda = 'MediaMarkt';
    else if (hostname.includes('pccomponentes')) tienda = 'PcComponentes';
    else if (hostname.includes('nike')) tienda = 'Nike';
    else if (hostname.includes('mango')) tienda = 'Mango';
    else if (hostname.includes('ikea')) tienda = 'IKEA';
    else {
      const parts = hostname.replace(/^www\./, '').split('.');
      const domainName = parts.length > 2 ? parts[parts.length - 2] : parts[0];
      if (domainName) tienda = domainName.charAt(0).toUpperCase() + domainName.slice(1);
    }

    // 2. Extraer:
    //    A) Markdown con Jina Reader (para título y categoría)
    //    B) Precio e Imagen con ScraperAPI (o fallback directo)
    const scraperApiKey = getEnvVar('SCRAPER_API_KEY');
    let markdownLimpio = '';
    let scraperImagen = '';
    let scraperPrecio: number | null = null;
    let snippetHtmlScraper = '';

    // Tiendas SPA con protecciones complejas (Zara, Shein, AliExpress) requieren render=true
    const needsRender = ['Zara', 'AliExpress', 'Shein'].includes(tienda);
    const controller = new AbortController();
    // Timeout seguro para responder siempre antes del límite de 10s de Netlify
    const timeoutId = setTimeout(() => controller.abort(), 9200);

    try {
      // Configuración de la petición de ScraperAPI
      let scraperUrl = cleanUrl;
      let scraperOptions: RequestInit = {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-ES,es;q=0.9'
        }
      };

      if (scraperApiKey) {
        scraperUrl = `https://api.scraperapi.com/?api_key=${scraperApiKey}&url=${encodeURIComponent(cleanUrl)}&country_code=es${needsRender ? '&render=true' : '&device_type=desktop'}`;
        scraperOptions = { signal: controller.signal };
      }

      // Lanzamiento en paralelo: Jina (Markdown) y ScraperAPI (HTML para imagen y precio)
      const [jinaOutcome, scraperOutcome] = await Promise.allSettled([
        fetch(`https://r.jina.ai/${cleanUrl}`, {
          signal: controller.signal,
          headers: { 'X-Return-Format': 'markdown' }
        }),
        fetch(scraperUrl, scraperOptions)
      ]);

      // Procesar Markdown de Jina
      if (jinaOutcome.status === 'fulfilled' && jinaOutcome.value.ok) {
        const text = await jinaOutcome.value.text();
        if (text && text.length > 40 && !text.includes('403 Forbidden') && !text.includes('Captcha Interception') && !text.includes('punish?x5secdata')) {
          markdownLimpio = text.substring(0, 7000);
          
          // Respaldo de imagen desde el Markdown si ScraperAPI aún no tiene
          if (!scraperImagen) {
            const mdImgs = [...markdownLimpio.matchAll(/(?:!\[.*?\]\(|<img[^>]+src=["'])(https?:\/\/[^\s\)"']+)/gi)]
              .map(m => m[1])
              .filter(u => !u.includes('logo') && !u.includes('icon') && !u.includes('pixel') && !u.includes('avatar') && !u.includes('.svg'));
            if (mdImgs.length > 0) scraperImagen = mdImgs[0];
          }

          // Respaldo de precio desde el Markdown si ScraperAPI no lo detectó
          if (scraperPrecio === null) {
            const mdPriceMatch = markdownLimpio.match(/(\d{1,4}[.,]\d{2})\s*(?:€|\bEUR\b)/i) ||
                                 markdownLimpio.match(/(?:€|\bEUR\b)\s*(\d{1,4}[.,]\d{2})/i);
            if (mdPriceMatch && mdPriceMatch[1]) {
              const p = parseFloat(mdPriceMatch[1].replace(',', '.'));
              if (!isNaN(p) && p > 0) scraperPrecio = Math.round(p * 100) / 100;
            }
          }
        }
      }

      // Procesar HTML de ScraperAPI para Precio e Imagen
      if (scraperOutcome.status === 'fulfilled' && scraperOutcome.value.ok) {
        const html = await scraperOutcome.value.text();
        snippetHtmlScraper = html.substring(0, 4000);
        const { imagen, precio } = extraerPrecioEImagenScraper(html, tienda, cleanUrl);
        if (imagen) scraperImagen = imagen;
        if (precio !== null) scraperPrecio = precio;
      }
    } catch (e) {
      console.warn('Aviso en peticiones de extracción:', e);
    } finally {
      clearTimeout(timeoutId);
    }

    // Respaldo de imagen si ScraperAPI no la encontró pero tenemos el ASIN de Amazon
    if (!scraperImagen && (tienda === 'Amazon' || cleanUrl.includes('amazon.') || cleanUrl.includes('amzn.'))) {
      const asinMatch = cleanUrl.match(/\/(?:dp|gp\/product|product|ASIN)\/([A-Z0-9]{10})/i) || cleanUrl.match(/[\?&]asin=([A-Z0-9]{10})/i);
      if (asinMatch && asinMatch[1]) {
        scraperImagen = `https://images-na.ssl-images-amazon.com/images/P/${asinMatch[1].toUpperCase()}.01._SCLZZZZZZZ_SX600_.jpg`;
      }
    }

    // 3. Procesamiento con Google Gemini (gemini-3.5-flash-lite)
    //    - Título resumido y categoría analizados a partir del Markdown
    //    - Precio e imagen validados a partir de los datos de ScraperAPI
    const geminiApiKey = getEnvVar('GEMINI_API_KEY') || getEnvVar('GOOGLE_API_KEY');
    let finalTitulo = 'Regalo de ' + tienda;
    let finalCategoria = 'Otros';
    let finalPrecio: number | null = (scraperPrecio && scraperPrecio > 0) ? scraperPrecio : null;
    let finalImagen = scraperImagen;

    if (geminiApiKey) {
      try {
        const genAI = new GoogleGenerativeAI(geminiApiKey);
        const model = genAI.getGenerativeModel({
          model: 'gemini-3.5-flash-lite',
          generationConfig: { responseMimeType: 'application/json' }
        });

        const prompt = `
          Eres un analizador de productos para una lista de regalos.
          Tienda: ${tienda}
          URL: ${cleanUrl}
          
          --- DATOS EXTRAÍDOS CON SCRAPERAPI ---
          - Precio detectado: ${scraperPrecio !== null && scraperPrecio > 0 ? scraperPrecio : 'No detectado'}
          - Imagen detectada: ${scraperImagen || 'No detectada'}
          
          --- CONTENIDO DEL PRODUCTO EN MARKDOWN ---
          ${markdownLimpio || snippetHtmlScraper || cleanUrl}

          Devuelve ESTRICTAMENTE un JSON con este formato:
          {
            "titulo": "Resumen del producto en 4 palabras máximo, eliminando códigos y marcas secundarias",
            "categoria": "Elige EXACTAMENTE UNA de las permitidas",
            "precio": null,
            "imagen": "URL absoluta de la imagen"
          }

          REGLAS OBLIGATORIAS:
          1. "titulo": Extrae del Markdown o URL el nombre del producto y resúmelo en 4 PALABRAS MÁXIMO. Quita ofertas, adjetivos superfluos ('nuevo', 'increíble'), códigos y números innecesarios.
          2. "categoria": Elige obligatoriamente una de: ${CATEGORIAS_VALIDAS.join(', ')}. Dedúcela según lo que se describe en el producto.
          3. "precio": Si el precio detectado está disponible y es > 0, devuelve exactamente ${scraperPrecio}. Si no, busca el precio real en euros en el Markdown o texto. Si no se puede determinar con certeza o es 0€, devuelve null. NUNCA devuelvas 0 ni 0.00 como precio.
          4. "imagen": Si la imagen detectada es una URL válida (empieza por http), devuelve exactamente "${scraperImagen}". Solo si está vacía, busca una URL de imagen de producto en el Markdown.
        `;

        const result = await model.generateContent(prompt);
        const parsed = JSON.parse(result.response.text());

        if (parsed.titulo && typeof parsed.titulo === 'string') {
          let t = parsed.titulo.trim().replace(/\b\d+([.,]\d+)?%?\b/g, '').replace(/\s+/g, ' ').trim();
          const words = t.split(/\s+/).filter((w: string) => w.length > 0);
          finalTitulo = words.slice(0, 4).join(' ');
        }

        if (parsed.categoria && CATEGORIAS_VALIDAS.includes(parsed.categoria.trim())) {
          finalCategoria = parsed.categoria.trim();
        }

        if (parsed.precio !== undefined && parsed.precio !== null) {
          const p = parseFloat(String(parsed.precio).replace(/[^\d.]/g, ''));
          if (!isNaN(p) && p > 0) finalPrecio = Math.round(p * 100) / 100;
        }

        if (parsed.imagen && typeof parsed.imagen === 'string' && parsed.imagen.startsWith('http')) {
          finalImagen = parsed.imagen.trim();
        }
      } catch (aiError) {
        console.warn('Gemini falló procesando la respuesta:', aiError);
      }
    }

    // Seguridad adicional: Si el precio final no es > 0 y ScraperAPI tenía precio > 0, preservarlo
    if ((!finalPrecio || finalPrecio <= 0) && scraperPrecio && scraperPrecio > 0) {
      finalPrecio = scraperPrecio;
    }

    // Seguridad adicional: Si la imagen final quedó vacía y ScraperAPI tenía imagen, preservarla
    if (!finalImagen && scraperImagen) {
      finalImagen = scraperImagen;
    }

    // Normalización final de la imagen
    if (finalImagen) {
      finalImagen = finalImagen.replace(/&amp;/g, '&').trim();
      if (finalImagen.startsWith('//')) {
        finalImagen = 'https:' + finalImagen;
      }
    }

    // Fallback de título si quedó vacío
    if (!finalTitulo || finalTitulo === 'Regalo de ' + tienda) {
      try {
        const pathSegments = new URL(cleanUrl).pathname.split('/').filter(s => s.length > 2);
        for (const seg of pathSegments) {
          if (seg.includes('-') || seg.includes('_')) {
            const raw = seg.replace(/\.[a-zA-Z0-9]+$/, '').split(/[-_]+/).filter(w => w.length > 1 && !/^\d+$/.test(w)).slice(0, 4).join(' ');
            if (raw) {
              finalTitulo = raw.charAt(0).toUpperCase() + raw.slice(1);
              break;
            }
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        titulo: finalTitulo,
        categoria: finalCategoria,
        precio: (finalPrecio !== null && !isNaN(finalPrecio) && finalPrecio > 0) ? Math.round(finalPrecio * 100) / 100 : null,
        imagen: finalImagen,
        tienda: tienda
      })
    };

  } catch (error: any) {
    console.error('Error procesando la URL:', error);
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: error?.message || 'Error procesando la URL' })
    };
  }
};
