import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import {
  Mission,
  WaitParams,
  commandFor,
  validateStep,
} from '../models/mission';
import { CommandQueueService } from './command-queue.service';
import { DbService } from './db.service';
import { TelemetryService } from './telemetry.service';

export interface RunnerProgress {
  missionId?: number;
  runId?: number;
  totalSteps: number;
  currentStep: number;
  status: 'idle' | 'running' | 'aborted' | 'error' | 'ok';
  message?: string;
}

const LOW_BATTERY_THRESHOLD = 15;

@Injectable({ providedIn: 'root' })
export class MissionRunnerService implements OnDestroy {
  private readonly progress$ = new BehaviorSubject<RunnerProgress>({
    totalSteps: 0,
    currentStep: 0,
    status: 'idle',
  });

  private cancelRequested = false;
  private telemetrySub?: Subscription;
  private runStartTs = 0;
  private currentRunId?: number;

  constructor(
    private readonly db: DbService,
    private readonly queue: CommandQueueService,
    private readonly telemetry: TelemetryService,
  ) {}

  get progress(): Observable<RunnerProgress> { return this.progress$.asObservable(); }
  get state(): RunnerProgress { return this.progress$.value; }

  ngOnDestroy(): void {
    this.telemetrySub?.unsubscribe();
  }

  cancel(): void {
    this.cancelRequested = true;
  }

  async run(mission: Mission): Promise<void> {
    if (this.state.status === 'running') {
      throw new Error('Mission already running');
    }
    if (mission.id == null) throw new Error('Mission must be saved before running');

    for (const s of mission.steps) {
      const err = validateStep(s);
      if (err) throw new Error(`Krok ${s.ord + 1}: ${err}`);
    }

    this.cancelRequested = false;
    this.runStartTs = Date.now();
    this.currentRunId = await this.db.createRun(mission.id);

    this.progress$.next({
      missionId: mission.id,
      runId: this.currentRunId,
      totalSteps: mission.steps.length,
      currentStep: 0,
      status: 'running',
    });

    this.attachTelemetryRecorder();

    let outcome: 'ok' | 'aborted' | 'error' = 'ok';
    let errorMsg: string | undefined;

    try {
      for (let i = 0; i < mission.steps.length; i++) {
        if (this.cancelRequested) {
          outcome = 'aborted';
          errorMsg = 'Cancelled by user';
          break;
        }

        if (this.lowBattery()) {
          outcome = 'aborted';
          errorMsg = `Low battery (${this.telemetry.current?.bat ?? '?'}%) — auto-land`;
          await this.queue.run('land', 15000);
          break;
        }

        this.progress$.next({ ...this.state, currentStep: i + 1 });
        const step = mission.steps[i];

        if (step.kind === 'wait') {
          await new Promise((r) => setTimeout(r, (step.params as WaitParams).ms));
          continue;
        }

        const cmd = commandFor(step);
        if (!cmd) continue;
        const timeoutMs = step.kind === 'takeoff' || step.kind === 'land' ? 15000 : 10000;
        const entry = await this.queue.run(cmd, timeoutMs);

        await this.db.insertCommandLog({
          runId: this.currentRunId,
          stepId: step.id,
          sentAt: entry.sentAt,
          cmd: entry.cmd,
          response: entry.response,
          rttMs: entry.rttMs,
          ok: !entry.error,
        });

        if (entry.error) {
          outcome = 'error';
          errorMsg = entry.error;
          break;
        }
      }
    } catch (e) {
      outcome = 'error';
      errorMsg = e instanceof Error ? e.message : String(e);
    } finally {
      this.telemetrySub?.unsubscribe();
      this.telemetrySub = undefined;
      if (this.currentRunId != null) {
        await this.db.finalizeRun(this.currentRunId, outcome, errorMsg);
      }
      this.progress$.next({
        ...this.state,
        status: outcome,
        message: errorMsg,
      });
    }
  }

  private attachTelemetryRecorder(): void {
    const runId = this.currentRunId;
    if (runId == null) return;
    this.telemetrySub = this.telemetry.latest.subscribe((s) => {
      if (!s) return;
      const tMs = Date.now() - this.runStartTs;
      void this.db.insertTelemetrySample({
        runId,
        tMs,
        pitch: s.pitch, roll: s.roll, yaw: s.yaw,
        vgx: s.vgx, vgy: s.vgy, vgz: s.vgz,
        agx: s.agx, agy: s.agy, agz: s.agz,
        bat: s.bat, h: s.h, tof: s.tof, baro: s.baro,
        templ: s.templ, temph: s.temph,
      });
    });
  }

  private lowBattery(): boolean {
    const bat = this.telemetry.current?.bat;
    return typeof bat === 'number' && bat < LOW_BATTERY_THRESHOLD;
  }
}
