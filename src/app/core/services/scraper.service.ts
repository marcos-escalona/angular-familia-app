import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, timeout, catchError, map } from 'rxjs';

export interface ScrapedProduct {
  title: string;
  image: string;
  price: number;
  store: string;
  url: string;
}

@Injectable({
  providedIn: 'root'
})
export class ScraperService {
  private readonly http = inject(HttpClient);

  scrape(url: string): Observable<ScrapedProduct> {
    if (!url || !url.trim()) {
      return of({ title: '', image: '', price: 0, store: '', url: '' });
    }

    let cleanUrl = url.trim();
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = 'https://' + cleanUrl;
    }

    const fallbackStore = this.detectStore(cleanUrl);
    const fallbackTitle = this.extractTitleFromUrl(cleanUrl);

    return this.http.get<ScrapedProduct>(`/api/scrape?url=${encodeURIComponent(cleanUrl)}`).pipe(
      timeout(5000),
      map(res => ({
        title: res.title || fallbackTitle,
        image: res.image || '',
        price: res.price || 0,
        store: res.store || fallbackStore,
        url: cleanUrl
      })),
      catchError(() => {
        // Fallback gracefully on CORS/network failure
        return of({
          title: fallbackTitle,
          image: '',
          price: 0,
          store: fallbackStore,
          url: cleanUrl
        });
      })
    );
  }

  detectStore(url: string): string {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      if (hostname.includes('amazon')) return 'Amazon';
      if (hostname.includes('zara')) return 'Zara';
      if (hostname.includes('elcorteingles')) return 'El Corte Inglés';
      if (hostname.includes('fnac')) return 'FNAC';
      if (hostname.includes('pccomponentes')) return 'PcComponentes';
      if (hostname.includes('mediamarkt')) return 'MediaMarkt';
      if (hostname.includes('shein')) return 'Shein';
      if (hostname.includes('aliexpress')) return 'AliExpress';
      if (hostname.includes('nike')) return 'Nike';
      if (hostname.includes('mango')) return 'Mango';
      if (hostname.includes('ikea')) return 'IKEA';
      if (hostname.includes('apple')) return 'Apple';
      if (hostname.includes('stradivarius')) return 'Stradivarius';
      if (hostname.includes('pullandbear')) return 'Pull&Bear';
      if (hostname.includes('bershka')) return 'Bershka';
      if (hostname.includes('massimodutti')) return 'Massimo Dutti';
      if (hostname.includes('decathlon')) return 'Decathlon';

      const domainParts = hostname.replace('www.', '').split('.');
      if (domainParts[0]) {
        return domainParts[0].charAt(0).toUpperCase() + domainParts[0].slice(1);
      }
    } catch {
      // ignore
    }
    return 'Tienda Web';
  }

  private extractTitleFromUrl(url: string): string {
    try {
      const parsed = new URL(url);
      const pathname = parsed.pathname;
      const segments = pathname.split('/').filter(s => s && s.length > 2);

      for (const seg of segments) {
        // Skip common path technical tokens
        if (['dp', 'gp', 'p', 'product', 'item', 'es', 'en', 'art'].includes(seg.toLowerCase())) {
          continue;
        }
        // If segment has dashes or underscores, it's likely the product slug
        if (seg.includes('-') || seg.includes('_')) {
          const cleaned = seg
            .replace(/\.[a-zA-Z0-9]+$/, '') // remove extensions like .html
            .replace(/[0-9a-f]{8,}/gi, '')  // remove hashes
            .split(/[-_]+/)
            .filter(w => w.length > 1 && !/^\d+$/.test(w))
            .join(' ');

          if (cleaned.length > 5) {
            return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
          }
        }
      }
    } catch {
      // ignore
    }
    return '';
  }
}

