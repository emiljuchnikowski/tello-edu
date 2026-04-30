export type StepKind =
  | 'takeoff'
  | 'land'
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'cw'
  | 'ccw'
  | 'flip'
  | 'go'
  | 'curve'
  | 'speed'
  | 'wait'
  | 'streamon'
  | 'streamoff';

export type FlipDirection = 'l' | 'r' | 'f' | 'b';

export interface DistanceParams { distance: number; }
export interface DegreesParams { degrees: number; }
export interface FlipParams { dir: FlipDirection; }
export interface GoParams { x: number; y: number; z: number; speed: number; }
export interface CurveParams { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number; speed: number; }
export interface SpeedParams { value: number; }
export interface WaitParams { ms: number; }

export type StepParams =
  | DistanceParams
  | DegreesParams
  | FlipParams
  | GoParams
  | CurveParams
  | SpeedParams
  | WaitParams
  | Record<string, never>;

export interface MissionStep {
  id?: number;
  missionId?: number;
  ord: number;
  kind: StepKind;
  params: StepParams;
  notes?: string;
}

export interface Mission {
  id?: number;
  name: string;
  description?: string;
  tags: string[];
  steps: MissionStep[];
  createdAt: number;
  updatedAt: number;
  estimatedDurationMs?: number;
}

export interface MissionRun {
  id?: number;
  missionId: number;
  startedAt: number;
  endedAt?: number;
  outcome?: 'ok' | 'aborted' | 'error';
  errorMsg?: string;
}

export interface CommandLogRow {
  id?: number;
  runId?: number;
  stepId?: number;
  sentAt: number;
  cmd: string;
  response?: string;
  rttMs?: number;
  ok: boolean;
}

export interface TelemetrySampleRow {
  id?: number;
  runId: number;
  tMs: number;
  pitch: number;
  roll: number;
  yaw: number;
  vgx: number; vgy: number; vgz: number;
  agx: number; agy: number; agz: number;
  bat: number;
  h: number;
  tof: number;
  baro: number;
  templ: number;
  temph: number;
}

const STEP_KINDS_REQUIRING_PARAMS: Record<StepKind, (p: StepParams) => string | null> = {
  takeoff: () => null,
  land: () => null,
  streamon: () => null,
  streamoff: () => null,
  forward: validateDistance,
  back: validateDistance,
  left: validateDistance,
  right: validateDistance,
  up: validateDistance,
  down: validateDistance,
  cw: validateDegrees,
  ccw: validateDegrees,
  flip: (p) => {
    const dir = (p as FlipParams).dir;
    return ['l', 'r', 'f', 'b'].includes(dir) ? null : 'flip dir must be l/r/f/b';
  },
  go: (p) => {
    const g = p as GoParams;
    if (typeof g.x !== 'number' || typeof g.y !== 'number' || typeof g.z !== 'number') return 'go x/y/z required';
    if (typeof g.speed !== 'number' || g.speed < 10 || g.speed > 100) return 'go speed must be 10–100';
    return null;
  },
  curve: (p) => {
    const c = p as CurveParams;
    const allNums = [c.x1, c.y1, c.z1, c.x2, c.y2, c.z2].every((n) => typeof n === 'number');
    if (!allNums) return 'curve x1..z2 required';
    if (typeof c.speed !== 'number' || c.speed < 10 || c.speed > 60) return 'curve speed must be 10–60';
    return null;
  },
  speed: (p) => {
    const s = p as SpeedParams;
    return typeof s.value === 'number' && s.value >= 10 && s.value <= 100 ? null : 'speed value must be 10–100';
  },
  wait: (p) => {
    const w = p as WaitParams;
    return typeof w.ms === 'number' && w.ms > 0 ? null : 'wait ms must be > 0';
  },
};

function validateDistance(p: StepParams): string | null {
  const d = (p as DistanceParams).distance;
  return typeof d === 'number' && d >= 20 && d <= 500 ? null : 'distance must be 20–500 cm';
}

function validateDegrees(p: StepParams): string | null {
  const d = (p as DegreesParams).degrees;
  return typeof d === 'number' && d >= 1 && d <= 360 ? null : 'degrees must be 1–360';
}

export function validateStep(step: MissionStep): string | null {
  const validator = STEP_KINDS_REQUIRING_PARAMS[step.kind];
  if (!validator) return `Unknown step kind: ${step.kind}`;
  return validator(step.params);
}

export function commandFor(step: MissionStep): string | null {
  switch (step.kind) {
    case 'takeoff': return 'takeoff';
    case 'land': return 'land';
    case 'streamon': return 'streamon';
    case 'streamoff': return 'streamoff';
    case 'forward': case 'back': case 'left': case 'right': case 'up': case 'down':
      return `${step.kind} ${(step.params as DistanceParams).distance}`;
    case 'cw': case 'ccw':
      return `${step.kind} ${(step.params as DegreesParams).degrees}`;
    case 'flip':
      return `flip ${(step.params as FlipParams).dir}`;
    case 'go': {
      const g = step.params as GoParams;
      return `go ${g.x} ${g.y} ${g.z} ${g.speed}`;
    }
    case 'curve': {
      const c = step.params as CurveParams;
      return `curve ${c.x1} ${c.y1} ${c.z1} ${c.x2} ${c.y2} ${c.z2} ${c.speed}`;
    }
    case 'speed':
      return `speed ${(step.params as SpeedParams).value}`;
    case 'wait':
      return null; // local-only step, no command sent
    default:
      return null;
  }
}

export function defaultParamsFor(kind: StepKind): StepParams {
  switch (kind) {
    case 'forward': case 'back': case 'left': case 'right': case 'up': case 'down':
      return { distance: 50 } as DistanceParams;
    case 'cw': case 'ccw':
      return { degrees: 90 } as DegreesParams;
    case 'flip':
      return { dir: 'f' } as FlipParams;
    case 'go':
      return { x: 0, y: 50, z: 20, speed: 50 } as GoParams;
    case 'curve':
      return { x1: 0, y1: 50, z1: 0, x2: 50, y2: 50, z2: 0, speed: 30 } as CurveParams;
    case 'speed':
      return { value: 50 } as SpeedParams;
    case 'wait':
      return { ms: 1000 } as WaitParams;
    default:
      return {};
  }
}
