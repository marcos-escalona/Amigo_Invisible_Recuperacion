import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { EstadoAdmin, SorteoService } from '../../services/sorteo.service';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.css'
})
export class AdminComponent implements OnInit, OnDestroy {
  private readonly sorteoService = inject(SorteoService);
  private readonly storageKey = 'amigo_invisible_admin_pwd';
  private pollIntervalId: ReturnType<typeof setInterval> | null = null;

  readonly autenticado = signal(false);
  readonly cargando = signal(false);
  readonly guardando = signal(false);
  readonly reiniciando = signal(false);
  readonly confirmarReinicio = signal(false);

  readonly estado = signal<EstadoAdmin | null>(null);
  readonly participantes = signal<string[]>([]);
  readonly error = signal('');
  readonly mensajeOk = signal('');

  passwordInput = '';
  passwordActiva = '';
  nuevoNombre = '';
  correoDestino = '';

  readonly porcentajeProgreso = computed(() => {
    const est = this.estado();
    if (!est || est.respuestasEsperadas === 0) return 0;
    return Math.min(100, Math.round((est.respuestasRecibidas / est.respuestasEsperadas) * 100));
  });

  ngOnInit(): void {
    const savedPwd = sessionStorage.getItem(this.storageKey);
    if (savedPwd) {
      this.passwordActiva = savedPwd;
      this.cargarPanel(true);
    }
  }

  ngOnDestroy(): void {
    this.detenerPolling();
  }

  iniciarSesion(): void {
    const pwd = this.passwordInput.trim();
    if (!pwd) {
      this.error.set('Introduce la contraseña de administrador.');
      return;
    }

    this.cargando.set(true);
    this.error.set('');

    this.sorteoService.loginAdmin(pwd).subscribe({
      next: () => {
        this.passwordActiva = pwd;
        this.passwordInput = '';
        sessionStorage.setItem(this.storageKey, pwd);
        this.cargarPanel(true);
      },
      error: (err) => {
        this.error.set(err?.error?.error || 'Contraseña incorrecta.');
        this.cargando.set(false);
      }
    });
  }

  cerrarSesion(): void {
    this.detenerPolling();
    sessionStorage.removeItem(this.storageKey);
    this.passwordActiva = '';
    this.autenticado.set(false);
    this.estado.set(null);
    this.error.set('');
    this.mensajeOk.set('');
  }

  cargarPanel(sincronizarFormulario = false): void {
    if (!this.passwordActiva) return;

    this.sorteoService.obtenerEstadoAdmin(this.passwordActiva).subscribe({
      next: (data) => {
        this.estado.set(data);
        if (sincronizarFormulario) {
          this.participantes.set([...data.participantes]);
          this.correoDestino = data.correoDestino;
        }
        this.autenticado.set(true);
        this.cargando.set(false);
        this.iniciarPolling();
      },
      error: (err) => {
        this.cargando.set(false);
        if (err?.status === 401) {
          this.cerrarSesion();
          this.error.set('Sesión expirada o contraseña incorrecta.');
        } else {
          this.error.set('No se pudo cargar el estado del sorteo.');
        }
      }
    });
  }

  agregarParticipante(): void {
    const nombre = this.nuevoNombre.trim();
    if (!nombre) return;

    const yaExiste = this.participantes().some(
      (p) => p.toLowerCase() === nombre.toLowerCase()
    );
    if (yaExiste) {
      this.error.set(`"${nombre}" ya está en la lista de participantes.`);
      return;
    }

    this.participantes.update((lista) => [...lista, nombre]);
    this.nuevoNombre = '';
    this.error.set('');
    this.mensajeOk.set('');
  }

  eliminarParticipante(index: number): void {
    this.participantes.update((lista) => lista.filter((_, i) => i !== index));
    this.error.set('');
    this.mensajeOk.set('');
  }

  guardarConfiguracion(): void {
    if (!this.passwordActiva || this.guardando()) return;

    this.guardando.set(true);
    this.error.set('');
    this.mensajeOk.set('');

    this.sorteoService
      .guardarConfigAdmin(this.passwordActiva, this.participantes(), this.correoDestino.trim())
      .subscribe({
        next: (data) => {
          this.estado.set(data);
          this.participantes.set([...data.participantes]);
          this.correoDestino = data.correoDestino;
          this.guardando.set(false);
          this.mensajeOk.set('Configuración guardada correctamente.');
        },
        error: (err) => {
          this.guardando.set(false);
          this.error.set(err?.error?.error || 'Error al guardar la configuración.');
        }
      });
  }

  solicitarReinicio(): void {
    this.confirmarReinicio.set(true);
    this.error.set('');
    this.mensajeOk.set('');
  }

  cancelarReinicio(): void {
    this.confirmarReinicio.set(false);
  }

  ejecutarReinicio(): void {
    if (!this.passwordActiva || this.reiniciando()) return;

    this.reiniciando.set(true);
    this.error.set('');
    this.mensajeOk.set('');

    this.sorteoService.reiniciarSorteo(this.passwordActiva).subscribe({
      next: (data) => {
        this.estado.set(data);
        this.confirmarReinicio.set(false);
        this.reiniciando.set(false);
        this.mensajeOk.set('Sorteo reiniciado. Todas las respuestas anteriores han sido borradas.');
      },
      error: (err) => {
        this.reiniciando.set(false);
        this.error.set(err?.error?.error || 'No se pudo reiniciar el sorteo.');
      }
    });
  }

  private iniciarPolling(): void {
    if (this.pollIntervalId !== null) return;
    this.pollIntervalId = setInterval(() => {
      if (this.autenticado() && this.passwordActiva) {
        this.cargarPanel(false);
      }
    }, 5000);
  }

  private detenerPolling(): void {
    if (this.pollIntervalId !== null) {
      clearInterval(this.pollIntervalId);
      this.pollIntervalId = null;
    }
  }
}
