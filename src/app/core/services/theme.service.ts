import { Injectable, signal, effect, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {
  private readonly platformId = inject(PLATFORM_ID);
  readonly isDark = signal<boolean>(false);

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      const savedTheme = localStorage.getItem('familia_theme');
      if (savedTheme) {
        this.isDark.set(savedTheme === 'dark');
      } else {
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        this.isDark.set(prefersDark);
      }

      effect(() => {
        const dark = this.isDark();
        if (dark) {
          document.documentElement.classList.add('dark');
          localStorage.setItem('familia_theme', 'dark');
        } else {
          document.documentElement.classList.remove('dark');
          localStorage.setItem('familia_theme', 'light');
        }
      });
    }
  }

  toggleTheme(): void {
    this.isDark.update(prev => !prev);
  }

  setTheme(dark: boolean): void {
    this.isDark.set(dark);
  }
}

