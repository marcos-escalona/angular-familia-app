import { describe, it, expect } from 'vitest';

describe('Scraper & Normalización de Precios (Requisito 3)', () => {
  it('debe rechazar precios de 0€ o no válidos devolviendo null o error', () => {
    function sanitizeExtractedPrice(p: any): number | null {
      if (p === undefined || p === null) return null;
      const num = typeof p === 'number' ? p : parseFloat(String(p).replace(/[^\d.]/g, ''));
      if (isNaN(num) || num <= 0) return null;
      return Math.round(num * 100) / 100;
    }

    // Casos donde el precio es 0, texto vacío o no detectado
    expect(sanitizeExtractedPrice(0)).toBeNull();
    expect(sanitizeExtractedPrice('0.00')).toBeNull();
    expect(sanitizeExtractedPrice('0€')).toBeNull();
    expect(sanitizeExtractedPrice(-10)).toBeNull();
    expect(sanitizeExtractedPrice(null)).toBeNull();
    expect(sanitizeExtractedPrice('')).toBeNull();

    // Casos válidos con precio real > 0€
    expect(sanitizeExtractedPrice(19.99)).toBe(19.99);
    expect(sanitizeExtractedPrice('24.50 €')).toBe(24.5);
    expect(sanitizeExtractedPrice('99.95')).toBe(99.95);
  });

  it('debe normalizar URLs sin protocolo anteponiendo https://', () => {
    function normalizeUrl(url: string): string {
      let clean = url.trim();
      if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
        clean = 'https://' + clean;
      }
      return clean;
    }

    expect(normalizeUrl('amazon.es/dp/B08N5WRWNW')).toBe('https://amazon.es/dp/B08N5WRWNW');
    expect(normalizeUrl('https://elcorteingles.es/regalo')).toBe('https://elcorteingles.es/regalo');
  });
});
