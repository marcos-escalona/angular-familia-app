import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ThemeService } from '../../../core/services/theme.service';

type AuthTab = 'login' | 'register' | 'admin';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  readonly themeService = inject(ThemeService);

  activeTab = signal<AuthTab>('login');
  loading = signal<boolean>(false);
  errorMessage = signal<string>('');
  successMessage = signal<string>('');

  // Estados de visibilidad de contraseñas (el ojo)
  showLoginPassword = signal<boolean>(false);
  showRegisterPassword = signal<boolean>(false);
  showRegisterConfirmPassword = signal<boolean>(false);
  showAdminPassword = signal<boolean>(false);

  // Form Models
  loginEmail = '';
  loginPassword = '';

  registerName = '';
  registerEmail = '';
  registerPassword = '';
  registerPasswordConfirm = '';

  adminPassword = '';

  ngOnInit(): void {
    // Si ya hay sesión iniciada, redirigir directamente al panel familiar
    this.authService.waitForAuthReady().then(() => {
      if (this.authService.isAuthenticated()) {
        this.router.navigate(['/dashboard']);
      }
    });
  }

  setTab(tab: AuthTab): void {
    this.activeTab.set(tab);
    this.errorMessage.set('');
    this.successMessage.set('');
  }

  toggleLoginPassword(): void {
    this.showLoginPassword.update(v => !v);
  }

  toggleRegisterPassword(): void {
    this.showRegisterPassword.update(v => !v);
  }

  toggleRegisterConfirmPassword(): void {
    this.showRegisterConfirmPassword.update(v => !v);
  }

  toggleAdminPassword(): void {
    this.showAdminPassword.update(v => !v);
  }

  private scrollToAlert(): void {
    setTimeout(() => {
      const alertEl = document.querySelector('.auth-card .alert');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  async onGoogleSignIn(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      await this.authService.signInWithGoogle();
      this.router.navigate(['/dashboard']);
    } catch (err: any) {
      console.error(err);
      this.errorMessage.set(this.formatError(err?.message || 'Error al conectar con Google'));
      this.scrollToAlert();
    } finally {
      this.loading.set(false);
    }
  }

  async onEmailLogin(): Promise<void> {
    if (!this.loginEmail || !this.loginPassword) {
      this.errorMessage.set('Por favor, introduce tu correo y contraseña');
      this.scrollToAlert();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');
    try {
      await this.authService.loginWithEmail(this.loginEmail, this.loginPassword);
      this.router.navigate(['/dashboard']);
    } catch (err: any) {
      console.error(err);
      this.errorMessage.set(this.formatError(err?.message || 'Credenciales incorrectas'));
      this.scrollToAlert();
    } finally {
      this.loading.set(false);
    }
  }

  async onEmailRegister(): Promise<void> {
    if (!this.registerName || !this.registerEmail || !this.registerPassword || !this.registerPasswordConfirm) {
      this.errorMessage.set('Por favor, rellena todos los campos');
      this.scrollToAlert();
      return;
    }
    if (this.registerPassword.length < 6) {
      this.errorMessage.set('La contraseña debe tener al menos 6 caracteres');
      this.scrollToAlert();
      return;
    }
    if (this.registerPassword !== this.registerPasswordConfirm) {
      this.errorMessage.set('Las contraseñas no coinciden. Por favor, asegúrate de que sean iguales.');
      this.scrollToAlert();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');
    try {
      await this.authService.registerWithEmail(
        this.registerEmail,
        this.registerPassword,
        this.registerName
      );
      this.router.navigate(['/dashboard']);
    } catch (err: any) {
      console.error(err);
      this.errorMessage.set(this.formatError(err?.message || 'Error al crear la cuenta'));
      this.scrollToAlert();
    } finally {
      this.loading.set(false);
    }
  }

  async onAdminLogin(): Promise<void> {
    if (!this.adminPassword) {
      this.errorMessage.set('Introduce la contraseña de administrador');
      this.scrollToAlert();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');
    try {
      const ok = await this.authService.loginAsAdmin(this.adminPassword);
      if (ok) {
        this.router.navigate(['/dashboard']);
      } else {
        this.errorMessage.set('❌ Contraseña de administrador incorrecta.');
        this.scrollToAlert();
      }
    } catch (err: any) {
      this.errorMessage.set('Error en el acceso de administrador.');
      this.scrollToAlert();
    } finally {
      this.loading.set(false);
    }
  }

  private formatError(msg: string): string {
    if (msg.includes('user-not-found') || msg.includes('wrong-password') || msg.includes('invalid-credential')) {
      return 'Email o contraseña incorrectos';
    }
    if (msg.includes('email-already-in-use')) {
      return 'Este correo ya está registrado. Inicia sesión.';
    }
    if (msg.includes('popup-closed-by-user')) {
      return 'Se cerró la ventana de Google antes de finalizar';
    }
    return msg;
  }
}

