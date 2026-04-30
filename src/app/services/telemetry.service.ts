import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, map } from 'rxjs';
import { TelloState } from 'tello-link';
import { TelloLinkService } from './tello-link.service';

const RING_SIZE = 100;

@Injectable({ providedIn: 'root' })
export class TelemetryService {
  private readonly latest$ = new BehaviorSubject<TelloState | null>(null);
  private readonly ring: TelloState[] = [];

  constructor(private readonly link: TelloLinkService) {
    this.link.state.subscribe((s) => {
      this.latest$.next(s);
      this.ring.push(s);
      if (this.ring.length > RING_SIZE) this.ring.shift();
    });
  }

  get latest(): Observable<TelloState | null> { return this.latest$.asObservable(); }
  get current(): TelloState | null { return this.latest$.value; }

  get battery(): Observable<number | null> {
    return this.latest$.pipe(map((s) => s?.bat ?? null));
  }

  get history(): readonly TelloState[] { return this.ring; }
}
