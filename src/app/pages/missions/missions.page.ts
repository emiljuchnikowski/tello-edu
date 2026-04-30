import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Mission } from '../../models/mission';
import { DbService } from '../../services/db.service';

@Component({
  selector: 'app-missions',
  templateUrl: 'missions.page.html',
  styleUrls: ['missions.page.scss'],
  standalone: false,
})
export class MissionsPage implements OnInit {
  missions: Mission[] = [];
  loading = true;

  constructor(
    private readonly db: DbService,
    private readonly router: Router,
  ) {}

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  async ionViewWillEnter(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.loading = true;
    try {
      this.missions = await this.db.listMissions();
    } finally {
      this.loading = false;
    }
  }

  newMission(): void {
    this.router.navigate(['/missions/new']);
  }

  edit(m: Mission): void {
    if (m.id != null) this.router.navigate(['/missions', m.id, 'edit']);
  }

  async remove(m: Mission, ev: Event): Promise<void> {
    ev.stopPropagation();
    if (m.id == null) return;
    if (!confirm(`Usunąć misję "${m.name}"?`)) return;
    await this.db.deleteMission(m.id);
    await this.refresh();
  }
}
