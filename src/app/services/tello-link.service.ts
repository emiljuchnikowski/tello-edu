import { Injectable, OnDestroy } from '@angular/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import {
  ConnectOptions,
  ConnectionEvent,
  LogEvent,
  TelloLink,
  TelloState,
  VideoFrameEvent,
} from 'tello-link';

@Injectable({ providedIn: 'root' })
export class TelloLinkService implements OnDestroy {
  private readonly state$ = new Subject<TelloState>();
  private readonly connection$ = new BehaviorSubject<ConnectionEvent>({ status: 'down' });
  private readonly log$ = new Subject<LogEvent>();
  private readonly videoFrame$ = new Subject<VideoFrameEvent>();

  private listeners: PluginListenerHandle[] = [];
  private listenersReady = false;

  get state(): Observable<TelloState> { return this.state$.asObservable(); }
  get connection(): Observable<ConnectionEvent> { return this.connection$.asObservable(); }
  get logs(): Observable<LogEvent> { return this.log$.asObservable(); }
  get videoFrames(): Observable<VideoFrameEvent> { return this.videoFrame$.asObservable(); }

  get currentConnection(): ConnectionEvent { return this.connection$.value; }

  async connect(options?: ConnectOptions): Promise<void> {
    await this.ensureListeners();
    await TelloLink.connect(options ?? {});
  }

  async disconnect(): Promise<void> {
    await TelloLink.disconnect();
  }

  async sendCommand(cmd: string, timeoutMs?: number): Promise<{ response: string; rttMs: number }> {
    return TelloLink.sendCommand({ cmd, timeoutMs });
  }

  async startVideo(): Promise<void> {
    await TelloLink.startVideo();
  }

  async stopVideo(): Promise<void> {
    await TelloLink.stopVideo();
  }

  ngOnDestroy(): void {
    for (const handle of this.listeners) handle.remove();
    this.listeners = [];
  }

  private async ensureListeners(): Promise<void> {
    if (this.listenersReady) return;
    this.listenersReady = true;
    this.listeners.push(
      await TelloLink.addListener('state', (s) => this.state$.next(s)),
      await TelloLink.addListener('connection', (c) => this.connection$.next(c)),
      await TelloLink.addListener('log', (l) => this.log$.next(l)),
      await TelloLink.addListener('video:frame', (f) => this.videoFrame$.next(f)),
    );
  }
}
