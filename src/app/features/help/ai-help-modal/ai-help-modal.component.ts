import { Component, inject, signal, ElementRef, ViewChild, AfterViewChecked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AiHelpService } from '../../../core/services/ai-help.service';

@Component({
  selector: 'app-ai-help-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './ai-help-modal.component.html',
  styleUrl: './ai-help-modal.component.css'
})
export class AiHelpModalComponent implements AfterViewChecked {
  readonly helpService = inject(AiHelpService);

  @ViewChild('chatScroll') private chatScrollContainer?: ElementRef;

  inputQuestion = signal<string>('');

  readonly quickPrompts = [
    '¿Cómo funciona la Lista del Grupo?',
    '¿Cómo añado un deseo pegando una URL?',
    '¿Dónde veo mis reservas y el total?',
    '¿Qué puedo hacer en Ajustes?',
    '¿Para qué sirve el perfil y mis tallas?',
    '¿Qué es el buzón de sugerencias?'
  ];

  ngAfterViewChecked(): void {
    this.scrollToBottom();
  }

  private scrollToBottom(): void {
    try {
      if (this.chatScrollContainer) {
        this.chatScrollContainer.nativeElement.scrollTop = this.chatScrollContainer.nativeElement.scrollHeight;
      }
    } catch {
      // ignore
    }
  }

  async send(): Promise<void> {
    const q = this.inputQuestion().trim();
    if (!q) return;
    this.inputQuestion.set('');
    await this.helpService.sendQuestion(q);
  }

  async selectQuickPrompt(prompt: string): Promise<void> {
    await this.helpService.sendQuestion(prompt);
  }
}

