import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { TelloLinkService } from './tello-link.service';

export interface DecodedFrame {
  dataUrl: string;
  width: number;
  height: number;
  ts: number;
}

@Injectable({ providedIn: 'root' })
export class VideoService {
  private readonly latest$ = new BehaviorSubject<DecodedFrame | null>(null);
  private readonly fps$ = new BehaviorSubject<number>(0);
  private readonly windowMs = 2000;
  private readonly recentTs: number[] = [];

  constructor(private readonly link: TelloLinkService) {
    this.link.videoFrames.subscribe((f) => {
      this.latest$.next({
        dataUrl: `data:image/jpeg;base64,${f.jpegBase64}`,
        width: f.w,
        height: f.h,
        ts: f.ts,
      });
      this.updateFps(f.ts);
    });
  }

  get latest(): Observable<DecodedFrame | null> { return this.latest$.asObservable(); }
  get fps(): Observable<number> { return this.fps$.asObservable(); }

  async start(): Promise<void> { await this.link.startVideo(); }
  async stop(): Promise<void> { await this.link.stopVideo(); }

  private updateFps(ts: number): void {
    this.recentTs.push(ts);
    const cutoff = ts - this.windowMs;
    while (this.recentTs.length > 0 && this.recentTs[0] < cutoff) this.recentTs.shift();
    const seconds = this.windowMs / 1000;
    this.fps$.next(Math.round(this.recentTs.length / seconds));
  }
}
