import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: number;
}

@Injectable({
  providedIn: 'root'
})
export class AiHelpService {
  private readonly http = inject(HttpClient);

  readonly isOpen = signal<boolean>(false);
  readonly isLoading = signal<boolean>(false);
  readonly messages = signal<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: '¡Hola! 👋 Soy tu asistente de ayuda de la Lista de Deseos. ¿En qué parte de la interfaz necesitas ayuda o qué funcionalidad quieres conocer?',
      timestamp: Date.now()
    }
  ]);

  open(): void {
    this.isOpen.set(true);
  }

  close(): void {
    this.isOpen.set(false);
  }

  toggle(): void {
    this.isOpen.update(v => !v);
  }

  async sendQuestion(pregunta: string): Promise<void> {
    const q = pregunta.trim();
    if (!q || this.isLoading()) return;

    const userMsg: ChatMessage = {
      id: 'usr-' + Date.now(),
      sender: 'user',
      text: q,
      timestamp: Date.now()
    };

    this.messages.update(prev => [...prev, userMsg]);
    this.isLoading.set(true);

    try {
      const response = await firstValueFrom(
        this.http.post<{ respuesta: string }>('/.netlify/functions/asistenteAyuda', { pregunta: q })
      );

      const botText = response?.respuesta || 'No pude obtener una respuesta en este momento.';
      const botMsg: ChatMessage = {
        id: 'bot-' + Date.now(),
        sender: 'assistant',
        text: botText,
        timestamp: Date.now()
      };
      this.messages.update(prev => [...prev, botMsg]);
    } catch (err) {
      console.warn('Error llamando al asistente de ayuda:', err);
      // Fallback amigable
      const botMsg: ChatMessage = {
        id: 'bot-' + Date.now(),
        sender: 'assistant',
        text: 'Lo siento, soy el asistente de la pagina web de lista de deseos y solo estoy configurado para ayudarte a usar nuestra plataforma. ¿En qué parte de la interfaz necesitas ayuda?',
        timestamp: Date.now()
      };
      this.messages.update(prev => [...prev, botMsg]);
    } finally {
      this.isLoading.set(false);
    }
  }

  clearChat(): void {
    this.messages.set([
      {
        id: 'welcome',
        sender: 'assistant',
        text: '¡Hola! 👋 Soy tu asistente de ayuda de la Lista de Deseos. ¿En qué parte de la interfaz necesitas ayuda o qué funcionalidad quieres conocer?',
        timestamp: Date.now()
      }
    ]);
  }
}

