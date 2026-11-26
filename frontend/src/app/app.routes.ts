import { Routes } from '@angular/router';
import { VotacionComponent } from './pages/votacion/votacion.component';
import { AdminComponent } from './pages/admin/admin.component';

export const routes: Routes = [
  { path: '', component: VotacionComponent },
  { path: 'admin', component: AdminComponent },
  { path: '**', redirectTo: '' }
];
