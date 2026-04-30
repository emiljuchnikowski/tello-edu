import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { ConnectionEvent, LogEvent, TelloState } from 'tello-link';
import { Mission } from '../../models/mission';
import { CommandLogEntry, CommandQueueService } from '../../services/command-queue.service';
import { DbService } from '../../services/db.service';
import { MissionRunnerService, RunnerProgress } from '../../services/mission-runner.service';
import { TelemetryService } from '../../services/telemetry.service';
import { TelloLinkService } from '../../services/tello-link.service';
import { DecodedFrame, VideoService } from '../../services/video.service';

@Component({
  selector: 'app-fly',
  templateUrl: 'fly.page.html',
  styleUrls: ['fly.page.scss'],
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlyPage implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('videoCanvas', { static: false }) videoCanvasRef?: ElementRef<HTMLCanvasElement>;

  connection: ConnectionEvent = { status: 'down' };
  state: TelloState | null = null;
  history: CommandLogEntry[] = [];
  recentLogs: LogEvent[] = [];
  fps = 0;
  videoStreaming = false;
  busy = false;

  forwardCm = 50;
  rotateDeg = 90;
  upDownCm = 30;

  missions: Mission[] = [];
  selectedMissionId?: number;
  runnerProgress: RunnerProgress = { totalSteps: 0, currentStep: 0, status: 'idle' };

  private subs: Subscription[] = [];
  private ctx?: CanvasRenderingContext2D | null;
  private renderingFrame = false;

  constructor(
    private readonly link: TelloLinkService,
    private readonly telemetry: TelemetryService,
    private readonly queue: CommandQueueService,
    private readonly video: VideoService,
    private readonly db: DbService,
    private readonly runner: MissionRunnerService,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.subs.push(
      this.link.connection.subscribe((c) => { this.connection = c; this.cdr.markForCheck(); }),
      this.telemetry.latest.subscribe((s) => { this.state = s; this.cdr.markForCheck(); }),
      this.queue.history.subscribe((h) => { this.history = h; this.cdr.markForCheck(); }),
      this.link.logs.subscribe((l) => {
        this.recentLogs = [l, ...this.recentLogs].slice(0, 25);
        this.cdr.markForCheck();
      }),
      this.video.fps.subscribe((v) => { this.fps = v; this.cdr.markForCheck(); }),
      this.video.latest.subscribe((f) => f && this.drawFrame(f)),
      this.runner.progress.subscribe((p) => { this.runnerProgress = p; this.cdr.markForCheck(); }),
    );
    void this.refreshMissions();
  }

  async ionViewWillEnter(): Promise<void> {
    await this.refreshMissions();
  }

  private async refreshMissions(): Promise<void> {
    try {
      this.missions = await this.db.listMissions();
    } catch {
      // DB may not be ready yet at very first render; ignore.
    }
    this.cdr.markForCheck();
  }

  async runSelectedMission(): Promise<void> {
    if (!this.connected || this.selectedMissionId == null) return;
    const mission = this.missions.find((m) => m.id === this.selectedMissionId);
    if (!mission) return;
    try {
      await this.runner.run(mission);
    } catch (e) {
      console.error('mission run failed', e);
    }
  }

  cancelMission(): void {
    this.runner.cancel();
  }

  get runnerActive(): boolean { return this.runnerProgress.status === 'running'; }

  ngAfterViewInit(): void {
    const canvas = this.videoCanvasRef?.nativeElement;
    if (canvas) {
      this.ctx = canvas.getContext('2d');
    }
  }

  ngOnDestroy(): void {
    for (const s of this.subs) s.unsubscribe();
  }

  get connected(): boolean { return this.connection.status === 'up'; }

  async toggleConnect(): Promise<void> {
    this.busy = true;
    try {
      if (this.connected) {
        if (this.videoStreaming) await this.toggleVideo();
        await this.link.disconnect();
      } else {
        await this.link.connect();
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('connect/disconnect failed', e);
      alert(`Błąd połączenia: ${msg}`);
    } finally {
      this.busy = false;
      this.cdr.markForCheck();
    }
  }

  async toggleVideo(): Promise<void> {
    if (!this.connected) return;
    this.busy = true;
    try {
      if (this.videoStreaming) {
        await this.video.stop();
        this.videoStreaming = false;
      } else {
        await this.video.start();
        this.videoStreaming = true;
      }
    } catch (e) {
      console.error('video toggle failed', e);
    } finally {
      this.busy = false;
      this.cdr.markForCheck();
    }
  }

  takeoff(): void { this.run('takeoff', 15000); }
  land(): void { this.run('land', 15000); }
  emergency(): void { this.run('emergency', 2000); }

  forward(): void { this.run(`forward ${this.clamp(this.forwardCm, 20, 500)}`); }
  back(): void { this.run(`back ${this.clamp(this.forwardCm, 20, 500)}`); }
  left(): void { this.run(`left ${this.clamp(this.forwardCm, 20, 500)}`); }
  right(): void { this.run(`right ${this.clamp(this.forwardCm, 20, 500)}`); }
  up(): void { this.run(`up ${this.clamp(this.upDownCm, 20, 500)}`); }
  down(): void { this.run(`down ${this.clamp(this.upDownCm, 20, 500)}`); }
  cw(): void { this.run(`cw ${this.clamp(this.rotateDeg, 1, 360)}`); }
  ccw(): void { this.run(`ccw ${this.clamp(this.rotateDeg, 1, 360)}`); }

  private async run(cmd: string, timeoutMs?: number): Promise<void> {
    if (!this.connected) return;
    await this.queue.run(cmd, timeoutMs);
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, Math.round(value || 0)));
  }

  private drawFrame(frame: DecodedFrame): void {
    const ctx = this.ctx;
    const canvas = this.videoCanvasRef?.nativeElement;
    if (!ctx || !canvas) return;
    if (this.renderingFrame) return;
    this.renderingFrame = true;

    const img = new Image();
    img.onload = () => {
      if (canvas.width !== frame.width) canvas.width = frame.width;
      if (canvas.height !== frame.height) canvas.height = frame.height;
      ctx.drawImage(img, 0, 0, frame.width, frame.height);
      this.renderingFrame = false;
    };
    img.onerror = () => { this.renderingFrame = false; };
    img.src = frame.dataUrl;
  }
}
