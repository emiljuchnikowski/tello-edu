import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ItemReorderEventDetail } from '@ionic/angular';
import {
  Mission,
  MissionStep,
  StepKind,
  defaultParamsFor,
  validateStep,
  DistanceParams,
  DegreesParams,
  FlipParams,
  GoParams,
  CurveParams,
  SpeedParams,
  WaitParams,
} from '../../models/mission';
import { DbService } from '../../services/db.service';

const STEP_KINDS: StepKind[] = [
  'takeoff', 'land', 'forward', 'back', 'left', 'right', 'up', 'down',
  'cw', 'ccw', 'flip', 'go', 'curve', 'speed', 'wait', 'streamon', 'streamoff',
];

@Component({
  selector: 'app-mission-edit',
  templateUrl: 'mission-edit.page.html',
  styleUrls: ['mission-edit.page.scss'],
  standalone: false,
})
export class MissionEditPage implements OnInit {
  readonly stepKinds = STEP_KINDS;
  mission: Mission = {
    name: '',
    tags: [],
    steps: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  tagsText = '';
  errors: Record<number, string | null> = {};
  saving = false;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly db: DbService,
  ) {}

  async ngOnInit(): Promise<void> {
    const idStr = this.route.snapshot.paramMap.get('id');
    if (idStr && idStr !== 'new') {
      const id = Number(idStr);
      const found = await this.db.getMission(id);
      if (found) {
        this.mission = found;
        this.tagsText = found.tags.join(', ');
      }
    }
  }

  addStep(kind: StepKind): void {
    this.mission.steps.push({
      ord: this.mission.steps.length,
      kind,
      params: defaultParamsFor(kind),
    });
    this.revalidate();
  }

  removeStep(idx: number): void {
    this.mission.steps.splice(idx, 1);
    this.revalidate();
  }

  reorder(ev: CustomEvent<ItemReorderEventDetail>): void {
    const moved = this.mission.steps.splice(ev.detail.from, 1)[0];
    this.mission.steps.splice(ev.detail.to, 0, moved);
    ev.detail.complete();
    this.revalidate();
  }

  revalidate(): void {
    this.errors = {};
    this.mission.steps.forEach((s, i) => { this.errors[i] = validateStep(s); });
  }

  get hasErrors(): boolean {
    return Object.values(this.errors).some((e) => e !== null);
  }

  // Typed accessors for templates (to silence Angular template strictness on union types)
  asDistance(s: MissionStep): DistanceParams { return s.params as DistanceParams; }
  asDegrees(s: MissionStep): DegreesParams { return s.params as DegreesParams; }
  asFlip(s: MissionStep): FlipParams { return s.params as FlipParams; }
  asGo(s: MissionStep): GoParams { return s.params as GoParams; }
  asCurve(s: MissionStep): CurveParams { return s.params as CurveParams; }
  asSpeed(s: MissionStep): SpeedParams { return s.params as SpeedParams; }
  asWait(s: MissionStep): WaitParams { return s.params as WaitParams; }

  isDistance(kind: StepKind): boolean {
    return ['forward', 'back', 'left', 'right', 'up', 'down'].includes(kind);
  }
  isDegrees(kind: StepKind): boolean { return kind === 'cw' || kind === 'ccw'; }
  isParamless(kind: StepKind): boolean {
    return ['takeoff', 'land', 'streamon', 'streamoff'].includes(kind);
  }

  async save(): Promise<void> {
    this.revalidate();
    if (!this.mission.name.trim()) {
      alert('Misja musi mieć nazwę.');
      return;
    }
    if (this.hasErrors) {
      alert('Niektóre kroki mają błędy. Popraw przed zapisem.');
      return;
    }
    this.mission.tags = this.tagsText.split(',').map((t) => t.trim()).filter(Boolean);
    this.saving = true;
    try {
      const id = await this.db.saveMission(this.mission);
      this.router.navigate(['/missions']);
      void id;
    } finally {
      this.saving = false;
    }
  }
}
