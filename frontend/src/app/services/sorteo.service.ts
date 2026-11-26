import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface EstadoPublico {
  participantes: string[];
  totalParticipantes: number;
  respuestasEsperadas: number;
  respuestasRecibidas: number;
  completado: boolean;
  sorteoId: string;
}

export interface RespuestaVoto {
  ok: boolean;
  mensaje: string;
  completado: boolean;
  sorteoId: string;
  emailEnviado?: boolean;
}

export interface EstadoAdmin extends EstadoPublico {
  correoDestino: string;
}

@Injectable({
  providedIn: 'root'
})
export class SorteoService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = 'https://amigo-invisible-recuperacion.onrender.com/api'; //http://localhost:3000/api

  obtenerEstadoPublico(): Observable<EstadoPublico> {
    return this.http.get<EstadoPublico>(`${this.apiUrl}/estado`);
  }

  enviarVoto(destinatario: string): Observable<RespuestaVoto> {
    return this.http.post<RespuestaVoto>(`${this.apiUrl}/votar`, { destinatario });
  }

  loginAdmin(password: string): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${this.apiUrl}/admin/login`, { password });
  }

  obtenerEstadoAdmin(password: string): Observable<EstadoAdmin> {
    return this.http.get<EstadoAdmin>(`${this.apiUrl}/admin/estado`, {
      headers: this.buildAdminHeaders(password)
    });
  }

  guardarConfigAdmin(
    password: string,
    participantes: string[],
    correoDestino: string
  ): Observable<EstadoAdmin> {
    return this.http.put<EstadoAdmin>(
      `${this.apiUrl}/admin/config`,
      { participantes, correoDestino },
      { headers: this.buildAdminHeaders(password) }
    );
  }

  reiniciarSorteo(password: string): Observable<EstadoAdmin> {
    return this.http.post<EstadoAdmin>(
      `${this.apiUrl}/admin/reiniciar`,
      {},
      { headers: this.buildAdminHeaders(password) }
    );
  }

  private buildAdminHeaders(password: string): HttpHeaders {
    return new HttpHeaders({
      'x-admin-password': password
    });
  }
}
