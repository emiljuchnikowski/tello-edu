import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { TelloLinkService } from './tello-link.service';

export interface CommandLogEntry {
  cmd: string;
  sentAt: number;
  response?: string;
  rttMs?: number;
  error?: string;
}

const HISTORY_LIMIT = 50;

@Injectable({ providedIn: 'root' })
export class CommandQueueService {
  private readonly history$ = new BehaviorSubject<CommandLogEntry[]>([]);

  constructor(private readonly link: TelloLinkService) {}

  get history(): Observable<CommandLogEntry[]> { return this.history$.asObservable(); }

  async run(cmd: string, timeoutMs?: number): Promise<CommandLogEntry> {
    const entry: CommandLogEntry = { cmd, sentAt: Date.now() };
    try {
      const { response, rttMs } = await this.link.sendCommand(cmd, timeoutMs);
      entry.response = response;
      entry.rttMs = rttMs;
    } catch (e) {
      entry.error = e instanceof Error ? e.message : String(e);
    }
    this.append(entry);
    return entry;
  }

  private append(entry: CommandLogEntry): void {
    const next = [entry, ...this.history$.value].slice(0, HISTORY_LIMIT);
    this.history$.next(next);
  }
}
