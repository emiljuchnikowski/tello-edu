import { Component, OnInit } from '@angular/core';
import { ConnectionMonitorService } from './services/connection-monitor.service';
import { DbService } from './services/db.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnInit {
  constructor(
    private readonly db: DbService,
    private readonly _monitor: ConnectionMonitorService,
  ) {}

  async ngOnInit(): Promise<void> {
    try {
      await this.db.init();
    } catch (e) {
      console.error('DB init failed', e);
    }
    void this._monitor; // ensure singleton instantiated
  }
}
