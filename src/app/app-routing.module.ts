import { NgModule } from '@angular/core';
import { PreloadAllModules, RouterModule, Routes } from '@angular/router';

const routes: Routes = [
  {
    path: 'fly',
    loadChildren: () => import('./pages/fly/fly.module').then((m) => m.FlyPageModule),
  },
  {
    path: 'missions',
    loadChildren: () => import('./pages/missions/missions.module').then((m) => m.MissionsPageModule),
  },
  {
    path: 'missions/new',
    loadChildren: () => import('./pages/mission-edit/mission-edit.module').then((m) => m.MissionEditPageModule),
  },
  {
    path: 'missions/:id/edit',
    loadChildren: () => import('./pages/mission-edit/mission-edit.module').then((m) => m.MissionEditPageModule),
  },
  {
    path: 'settings',
    loadChildren: () => import('./pages/settings/settings.module').then((m) => m.SettingsPageModule),
  },
  {
    path: '',
    redirectTo: 'fly',
    pathMatch: 'full',
  },
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { preloadingStrategy: PreloadAllModules })],
  exports: [RouterModule],
})
export class AppRoutingModule {}
