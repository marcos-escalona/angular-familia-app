import { AngularAppEngine, createRequestHandler } from '@angular/ssr';
import { getContext } from '@netlify/angular-runtime/app-engine.js';

const angularAppEngine = new AngularAppEngine();

export async function netlifyAppEngineHandler(request: Request): Promise<Response> {
  const context = getContext();
  const requestUrl = new URL(request.url);

  // ==========================================
  // TU ENDPOINT DE SCRAPING ADAPTADO A NETLIFY
  // ==========================================
  if (requestUrl.pathname === '/api/scrape') {
    const targetUrl = requestUrl.searchParams.get('url');
    if (!targetUrl) {
      return Response.json({ error: 'URL is required' }, { status: 400 });
    }

    let formattedUrl = targetUrl.trim();
    if (!formattedUrl.startsWith('http://') && !formattedUrl.startsWith('https://')) {
      formattedUrl = 'https://' + formattedUrl;
    }

    let store = 'Tienda Online';
    try {
      const parsedDomain = new URL(formattedUrl).hostname.toLowerCase();
      if (parsedDomain.includes('amazon')) store = 'Amazon';
      else if (parsedDomain.includes('zara')) store = 'Zara';
      else if (parsedDomain.includes('elcorteingles')) store = 'El Corte Inglés';
      else if (parsedDomain.includes('fnac')) store = 'FNAC';
      else if (parsedDomain.includes('pccomponentes')) store = 'PcComponentes';
      else if (parsedDomain.includes('mediamarkt')) store = 'MediaMarkt';
      else if (parsedDomain.includes('shein')) store = 'Shein';
      else if (parsedDomain.includes('aliexpress')) store = 'AliExpress';
      else if (parsedDomain.includes('nike')) store = 'Nike';
      else if (parsedDomain.includes('mango')) store = 'Mango';
      else if (parsedDomain.includes('ikea')) store = 'IKEA';
      else if (parsedDomain.includes('apple')) store = 'Apple';
      else {
        const parts = parsedDomain.replace('www.', '').split('.');
        if (parts.length > 0 && parts[0]) {
          store = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
        }
      }
    } catch {
      // fallback
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(formattedUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
        }
      });
      clearTimeout(timeoutId);

      const html = await response.text();

      const getMeta = (prop: string): string => {
        const match =
          html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i')) ||
          html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'));
        return match ? match[1].trim() : '';
      };

      let title = getMeta('og:title') || getMeta('twitter:title');
      if (!title) {
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        title = titleMatch ? titleMatch[1].trim() : '';
      }
      if (title) {
        title = title.replace(/\s*([|–—\-:]\s*(Amazon|Zara|El Corte Inglés|FNAC|PcComponentes|MediaMarkt|Shein)).*$/i, '').trim();
      }

      let image = getMeta('og:image') || getMeta('twitter:image');

      if (!image || image.includes('transparent-pixel') || image.includes('placeholder')) {
        const hiresMatch = html.match(/data-old-hires=["']([^"']+)["']/i);
        if (hiresMatch && hiresMatch[1]) {
          image = hiresMatch[1];
        }
      }

      if (!image) {
        const dynamicMatch = html.match(/data-a-dynamic-image=["'](\{.+?\})["']/i);
        if (dynamicMatch && dynamicMatch[1]) {
          try {
            const unescaped = dynamicMatch[1].replace(/&quot;/g, '"');
            const keys = Object.keys(JSON.parse(unescaped));
            if (keys.length > 0) image = keys[0];
          } catch {}
        }
      }

      if (!image) {
        const landingMatch = html.match(/<img[^>]+id=["'](?:landingImage|imgBlkFront|main-image)["'][^>]+src=["']([^"']+)["']/i);
        if (landingMatch && landingMatch[1]) {
          image = landingMatch[1];
        }
      }

      if (!image) {
        const linkMatch = html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i);
        if (linkMatch && linkMatch[1]) image = linkMatch[1];
      }

      if (!image) {
        const anyProdImg = html.match(/https:\/\/(?:m\.media-amazon\.com\/images\/I|static\.zara\.net\/photos|sgfm\.elcorteingles\.es)[^"'\s)]+/i);
        if (anyProdImg && anyProdImg[0]) {
          image = anyProdImg[0];
        }
      }

      if (image) {
        if (image.startsWith('//')) {
          image = 'https:' + image;
        } else if (image.startsWith('/') && !image.startsWith('http')) {
          try {
            image = new URL(image, formattedUrl).href;
          } catch {}
        }
      }

      let price: number | null = null;
      const metaPrice = getMeta('product:price:amount') || getMeta('og:price:amount');
      if (metaPrice) {
        const parsed = parseFloat(metaPrice.replace(',', '.'));
        if (!isNaN(parsed) && parsed > 0) price = parsed;
      }

      if (!price) {
        const jsonLdMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
        for (const m of jsonLdMatches) {
          try {
            const parsed = JSON.parse(m[1]);
            const offer = parsed.offers || (Array.isArray(parsed) ? parsed.find((p: any) => p?.offers)?.offers : null);
            const p = offer ? (Array.isArray(offer) ? offer[0]?.price : offer?.price) : parsed?.price;
            if (p) {
              const num = parseFloat(String(p).replace(',', '.'));
              if (!isNaN(num) && num > 0) {
                price = num;
                break;
              }
            }
          } catch {
            // ignore
          }
        }
      }

      if (!price) {
        const priceRegex = /(\d{1,4}[.,]\d{2})\s*(?:€|EUR)/i;
        const m = html.match(priceRegex);
        if (m && m[1]) {
          const num = parseFloat(m[1].replace(',', '.'));
          if (!isNaN(num) && num > 0) price = num;
        }
      }

      return Response.json({
        title: title || '',
        image: image || '',
        price: price || 0,
        store: store,
        url: formattedUrl
      });
    } catch {
      return Response.json({
        title: '',
        image: '',
        price: 0,
        store: store,
        url: formattedUrl
      });
    }
  }

  // ==========================================
  // RENDERIZADO DE ANGULAR (LO QUE PIDE NETLIFY)
  // ==========================================
  const result = await angularAppEngine.handle(request, context);
  return result || new Response('Not found', { status: 404 });
}

/**
 * The request handler used by the Angular CLI (dev-server and during build).
 */
export const reqHandler = createRequestHandler(netlifyAppEngineHandler);