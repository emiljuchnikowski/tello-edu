import { Component, OnInit } from '@angular/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Mission, MissionRun, TelemetrySampleRow } from '../../models/mission';
import { DbService } from '../../services/db.service';

interface RunWithMission {
  run: MissionRun;
  missionName: string;
}

@Component({
  selector: 'app-settings',
  templateUrl: 'settings.page.html',
  styleUrls: ['settings.page.scss'],
  standalone: false,
})
export class SettingsPage implements OnInit {
  runs: RunWithMission[] = [];
  selectedRunId?: number;
  selectedTelemetry: TelemetrySampleRow[] = [];
  exportBusy = false;

  // SVG chart geometry
  readonly chartWidth = 320;
  readonly chartHeight = 120;
  batteryPath = '';
  altitudePath = '';

  constructor(private readonly db: DbService) {}

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  async ionViewWillEnter(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    const runs = await this.db.listRuns(undefined, 50);
    const missions = await this.db.listMissions();
    const byId = new Map<number, Mission>();
    for (const m of missions) if (m.id != null) byId.set(m.id, m);
    this.runs = runs.map((r) => ({
      run: r,
      missionName: byId.get(r.missionId)?.name ?? `#${r.missionId}`,
    }));
  }

  async selectRun(runId?: number): Promise<void> {
    this.selectedRunId = runId;
    if (runId == null) { this.selectedTelemetry = []; this.rebuildChart(); return; }
    this.selectedTelemetry = await this.db.telemetryForRun(runId);
    this.rebuildChart();
  }

  private rebuildChart(): void {
    const samples = this.selectedTelemetry;
    if (samples.length === 0) {
      this.batteryPath = '';
      this.altitudePath = '';
      return;
    }
    const tMax = Math.max(1, samples[samples.length - 1].tMs);
    const hMax = Math.max(1, ...samples.map((s) => s.h));
    const hMin = Math.min(0, ...samples.map((s) => s.h));

    const xOf = (t: number): number => (t / tMax) * this.chartWidth;
    const yBat = (b: number): number => this.chartHeight - (b / 100) * this.chartHeight;
    const yAlt = (h: number): number => {
      const range = Math.max(1, hMax - hMin);
      return this.chartHeight - ((h - hMin) / range) * this.chartHeight;
    };

    this.batteryPath = samples.map((s, i) =>
      `${i === 0 ? 'M' : 'L'} ${xOf(s.tMs).toFixed(1)} ${yBat(s.bat).toFixed(1)}`).join(' ');
    this.altitudePath = samples.map((s, i) =>
      `${i === 0 ? 'M' : 'L'} ${xOf(s.tMs).toFixed(1)} ${yAlt(s.h).toFixed(1)}`).join(' ');
  }

  async exportDb(): Promise<void> {
    this.exportBusy = true;
    try {
      const missions = await this.db.listMissions();
      const runs = await this.db.listRuns(undefined, 1000);
      const payload = {
        exportedAt: Date.now(),
        version: 1,
        missions,
        runs,
      };
      const json = JSON.stringify(payload, null, 2);
      const filename = `tello-edu-export-${new Date().toISOString().slice(0, 10)}.json`;
      const written = await Filesystem.writeFile({
        path: filename,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      try {
        await Share.share({ title: 'Tello EDU export', url: written.uri });
      } catch {
        // Share dialog cancelled — file is still saved.
      }
    } catch (e) {
      console.error('export failed', e);
      alert('Eksport nie powiódł się: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      this.exportBusy = false;
    }
  }

  outcomeColor(outcome?: string): string {
    if (outcome === 'ok') return 'success';
    if (outcome === 'aborted') return 'warning';
    if (outcome === 'error') return 'danger';
    return 'medium';
  }
}
