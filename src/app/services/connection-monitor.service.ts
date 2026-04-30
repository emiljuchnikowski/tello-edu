import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { CommandQueueService } from './command-queue.service';
import { TelloLinkService } from './tello-link.service';

const STATE_TIMEOUT_MS = 3000;
const HEARTBEAT_INTERVAL_MS = 10000;
const HEARTBEAT_QUIET_MS = 8000;

@Injectable({ providedIn: 'root' })
export class ConnectionMonitorService implements OnDestroy {
  private readonly health$ = new BehaviorSubject<'ok' | 'stale' | 'down'>('down');
  private subs: Subscription[] = [];
  private lastStateAt = 0;
  private lastCommandAt = 0;
  private watchdog?: ReturnType<typeof setInterval>;
  private heartbeat?: ReturnType<typeof setInterval>;

  constructor(
    private readonly link: TelloLinkService,
    private readonly queue: CommandQueueService,
  ) {
    this.subs.push(
      this.link.state.subscribe(() => { this.lastStateAt = Date.now(); }),
      this.link.connection.subscribe((c) => {
        if (c.status === 'up') {
          this.start();
        } else {
          this.stop();
          this.health$.next('down');
        }
      }),
      this.queue.history.subscribe((h) => {
        if (h.length > 0) this.lastCommandAt = h[0].sentAt;
      }),
    );
  }

  get health(): Observable<'ok' | 'stale' | 'down'> { return this.health$.asObservable(); }

  ngOnDestroy(): void {
    for (const s of this.subs) s.unsubscribe();
    this.stop();
  }

  private start(): void {
    this.stop();
    this.lastStateAt = Date.now();
    this.watchdog = setInterval(() => this.tickWatchdog(), 1000);
    this.heartbeat = setInterval(() => void this.tickHeartbeat(), HEARTBEAT_INTERVAL_MS);
  }

  private stop(): void {
    if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = undefined; }
    if (this.heartbeat) { clearInterval(this.heartbeat); this.heartbeat = undefined; }
  }

  private tickWatchdog(): void {
    if (this.link.currentConnection.status !== 'up') return;
    const sinceState = Date.now() - this.lastStateAt;
    if (sinceState > STATE_TIMEOUT_MS) {
      this.health$.next('stale');
    } else {
      this.health$.next('ok');
    }
  }

  private async tickHeartbeat(): Promise<void> {
    if (this.link.currentConnection.status !== 'up') return;
    const sinceCmd = Date.now() - this.lastCommandAt;
    if (sinceCmd < HEARTBEAT_QUIET_MS) return;
    try {
      await this.queue.run('command', 3000);
    } catch {
      // Heartbeat failure is logged via command-queue history; don't escalate here.
    }
  }
}
