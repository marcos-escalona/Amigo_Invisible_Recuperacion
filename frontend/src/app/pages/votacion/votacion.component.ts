import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { EstadoPublico, SorteoService } from '../../services/sorteo.service';

@Component({
  selector: 'app-votacion',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './votacion.component.html',
  styleUrl: './votacion.component.css'
})
export class VotacionComponent implements OnInit {
  private readonly sorteoService = inject(SorteoService);

  readonly cargando = signal(true);
  readonly enviando = signal(false);
  readonly estado = signal<EstadoPublico | null>(null);
  readonly yaVoto = signal(false);
  readonly error = signal('');
  readonly mensajeExito = signal('');

  destinatarioSeleccionado = '';

  ngOnInit(): void {
    this.cargarEstado();
  }

  cargarEstado(): void {
    this.cargando.set(true);
    this.error.set('');

    this.sorteoService.obtenerEstadoPublico().subscribe({
      next: (data) => {
        this.estado.set(data);
        const claveLocal = this.obtenerClaveStorage(data.sorteoId);
        this.yaVoto.set(localStorage.getItem(claveLocal) === 'true');
        this.cargando.set(false);
      },
      error: () => {
        this.error.set('No se pudo conectar con el servidor. Inténtalo de nuevo en unos segundos.');
        this.cargando.set(false);
      }
    });
  }

  confirmarVoto(): void {
    const actual = this.estado();
    if (!actual || this.enviando() || this.yaVoto()) return;

    if (!this.destinatarioSeleccionado) {
      this.error.set('Por favor, selecciona a quién le regalas en el desplegable.');
      return;
    }

    this.enviando.set(true);
    this.error.set('');

    this.sorteoService.enviarVoto(this.destinatarioSeleccionado).subscribe({
      next: (res) => {
        const claveLocal = this.obtenerClaveStorage(res.sorteoId);
        localStorage.setItem(claveLocal, 'true');
        this.yaVoto.set(true);
        this.mensajeExito.set(res.mensaje);
        this.enviando.set(false);
        this.estado.update((prev) =>
          prev
            ? {
                ...prev,
                completado: res.completado,
                respuestasRecibidas: prev.respuestasRecibidas + 1
              }
            : prev
        );
      },
      error: (err) => {
        const msg =
          err?.error?.error || 'Ocurrió un error al registrar tu respuesta. Inténtalo de nuevo.';
        this.error.set(msg);
        this.enviando.set(false);
      }
    });
  }

  private obtenerClaveStorage(sorteoId: string): string {
    return `amigo_invisible_votado_${sorteoId}`;
  }
}
