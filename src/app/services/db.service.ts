import { Injectable } from '@angular/core';
import {
  CapacitorSQLite,
  SQLiteConnection,
  SQLiteDBConnection,
} from '@capacitor-community/sqlite';
import {
  CommandLogRow,
  Mission,
  MissionRun,
  MissionStep,
  TelemetrySampleRow,
} from '../models/mission';

const DB_NAME = 'tello_edu.db';
const DB_VERSION = 1;

const SCHEMA_V1 = [
  `CREATE TABLE IF NOT EXISTS missions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     description TEXT,
     tags TEXT NOT NULL DEFAULT '[]',
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     estimated_duration_ms INTEGER
   );`,
  `CREATE TABLE IF NOT EXISTS mission_steps (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     mission_id INTEGER NOT NULL,
     ord INTEGER NOT NULL,
     kind TEXT NOT NULL,
     params TEXT NOT NULL,
     notes TEXT,
     UNIQUE(mission_id, ord),
     FOREIGN KEY(mission_id) REFERENCES missions(id) ON DELETE CASCADE
   );`,
  `CREATE TABLE IF NOT EXISTS mission_runs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     mission_id INTEGER NOT NULL,
     started_at INTEGER NOT NULL,
     ended_at INTEGER,
     outcome TEXT,
     error_msg TEXT,
     FOREIGN KEY(mission_id) REFERENCES missions(id)
   );`,
  `CREATE TABLE IF NOT EXISTS telemetry_samples (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     run_id INTEGER NOT NULL,
     t_ms INTEGER NOT NULL,
     pitch REAL, roll REAL, yaw REAL,
     vgx REAL, vgy REAL, vgz REAL,
     agx REAL, agy REAL, agz REAL,
     bat INTEGER, h INTEGER, tof INTEGER, baro REAL,
     templ INTEGER, temph INTEGER,
     FOREIGN KEY(run_id) REFERENCES mission_runs(id) ON DELETE CASCADE
   );`,
  `CREATE INDEX IF NOT EXISTS idx_telemetry_run ON telemetry_samples(run_id, t_ms);`,
  `CREATE TABLE IF NOT EXISTS command_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     run_id INTEGER,
     step_id INTEGER,
     sent_at INTEGER NOT NULL,
     cmd TEXT NOT NULL,
     response TEXT,
     rtt_ms INTEGER,
     ok INTEGER NOT NULL,
     FOREIGN KEY(run_id) REFERENCES mission_runs(id) ON DELETE SET NULL,
     FOREIGN KEY(step_id) REFERENCES mission_steps(id) ON DELETE SET NULL
   );`,
];

@Injectable({ providedIn: 'root' })
export class DbService {
  private sqlite = new SQLiteConnection(CapacitorSQLite);
  private db?: SQLiteDBConnection;
  private initPromise?: Promise<void>;

  init(): Promise<void> {
    if (!this.initPromise) this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    await this.sqlite.addUpgradeStatement(DB_NAME, [
      { toVersion: DB_VERSION, statements: SCHEMA_V1 },
    ]);
    const consistent = (await this.sqlite.checkConnectionsConsistency()).result;
    const isConn = (await this.sqlite.isConnection(DB_NAME, false)).result;
    this.db = (consistent && isConn)
      ? await this.sqlite.retrieveConnection(DB_NAME, false)
      : await this.sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);
    await this.db.open();
  }

  async listMissions(): Promise<Mission[]> {
    const db = await this.requireDb();
    const res = await db.query(`SELECT * FROM missions ORDER BY updated_at DESC`);
    const rows = res.values ?? [];
    const out: Mission[] = [];
    for (const row of rows) {
      out.push({
        id: row['id'],
        name: row['name'],
        description: row['description'] ?? undefined,
        tags: JSON.parse(row['tags'] ?? '[]'),
        steps: await this.loadSteps(row['id']),
        createdAt: row['created_at'],
        updatedAt: row['updated_at'],
        estimatedDurationMs: row['estimated_duration_ms'] ?? undefined,
      });
    }
    return out;
  }

  async getMission(id: number): Promise<Mission | null> {
    const db = await this.requireDb();
    const res = await db.query(`SELECT * FROM missions WHERE id = ?`, [id]);
    const row = res.values?.[0];
    if (!row) return null;
    return {
      id: row['id'],
      name: row['name'],
      description: row['description'] ?? undefined,
      tags: JSON.parse(row['tags'] ?? '[]'),
      steps: await this.loadSteps(row['id']),
      createdAt: row['created_at'],
      updatedAt: row['updated_at'],
      estimatedDurationMs: row['estimated_duration_ms'] ?? undefined,
    };
  }

  async saveMission(mission: Mission): Promise<number> {
    const db = await this.requireDb();
    const now = Date.now();
    if (mission.id) {
      await db.run(
        `UPDATE missions SET name=?, description=?, tags=?, updated_at=?, estimated_duration_ms=? WHERE id=?`,
        [mission.name, mission.description ?? null, JSON.stringify(mission.tags), now, mission.estimatedDurationMs ?? null, mission.id],
      );
      await db.run(`DELETE FROM mission_steps WHERE mission_id = ?`, [mission.id]);
      await this.insertSteps(mission.id, mission.steps);
      return mission.id;
    }

    const res = await db.run(
      `INSERT INTO missions (name, description, tags, created_at, updated_at, estimated_duration_ms) VALUES (?, ?, ?, ?, ?, ?)`,
      [mission.name, mission.description ?? null, JSON.stringify(mission.tags), now, now, mission.estimatedDurationMs ?? null],
    );
    const newId = res.changes?.lastId;
    if (newId == null) throw new Error('Failed to insert mission');
    await this.insertSteps(newId, mission.steps);
    return newId;
  }

  async deleteMission(id: number): Promise<void> {
    const db = await this.requireDb();
    await db.run(`DELETE FROM missions WHERE id = ?`, [id]);
  }

  async createRun(missionId: number): Promise<number> {
    const db = await this.requireDb();
    const res = await db.run(
      `INSERT INTO mission_runs (mission_id, started_at) VALUES (?, ?)`,
      [missionId, Date.now()],
    );
    const id = res.changes?.lastId;
    if (id == null) throw new Error('Failed to insert run');
    return id;
  }

  async finalizeRun(runId: number, outcome: 'ok' | 'aborted' | 'error', errorMsg?: string): Promise<void> {
    const db = await this.requireDb();
    await db.run(
      `UPDATE mission_runs SET ended_at=?, outcome=?, error_msg=? WHERE id=?`,
      [Date.now(), outcome, errorMsg ?? null, runId],
    );
  }

  async listRuns(missionId?: number, limit = 20): Promise<MissionRun[]> {
    const db = await this.requireDb();
    const res = missionId
      ? await db.query(`SELECT * FROM mission_runs WHERE mission_id=? ORDER BY started_at DESC LIMIT ?`, [missionId, limit])
      : await db.query(`SELECT * FROM mission_runs ORDER BY started_at DESC LIMIT ?`, [limit]);
    return (res.values ?? []).map((r) => ({
      id: r['id'],
      missionId: r['mission_id'],
      startedAt: r['started_at'],
      endedAt: r['ended_at'] ?? undefined,
      outcome: r['outcome'] ?? undefined,
      errorMsg: r['error_msg'] ?? undefined,
    }));
  }

  async insertCommandLog(row: CommandLogRow): Promise<void> {
    const db = await this.requireDb();
    await db.run(
      `INSERT INTO command_log (run_id, step_id, sent_at, cmd, response, rtt_ms, ok) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.runId ?? null, row.stepId ?? null, row.sentAt, row.cmd, row.response ?? null, row.rttMs ?? null, row.ok ? 1 : 0],
    );
  }

  async insertTelemetrySample(row: TelemetrySampleRow): Promise<void> {
    const db = await this.requireDb();
    await db.run(
      `INSERT INTO telemetry_samples
       (run_id, t_ms, pitch, roll, yaw, vgx, vgy, vgz, agx, agy, agz, bat, h, tof, baro, templ, temph)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.runId, row.tMs, row.pitch, row.roll, row.yaw, row.vgx, row.vgy, row.vgz,
       row.agx, row.agy, row.agz, row.bat, row.h, row.tof, row.baro, row.templ, row.temph],
    );
  }

  async telemetryForRun(runId: number): Promise<TelemetrySampleRow[]> {
    const db = await this.requireDb();
    const res = await db.query(`SELECT * FROM telemetry_samples WHERE run_id=? ORDER BY t_ms ASC`, [runId]);
    return (res.values ?? []).map((r) => ({
      id: r['id'],
      runId: r['run_id'],
      tMs: r['t_ms'],
      pitch: r['pitch'], roll: r['roll'], yaw: r['yaw'],
      vgx: r['vgx'], vgy: r['vgy'], vgz: r['vgz'],
      agx: r['agx'], agy: r['agy'], agz: r['agz'],
      bat: r['bat'], h: r['h'], tof: r['tof'], baro: r['baro'],
      templ: r['templ'], temph: r['temph'],
    }));
  }

  private async loadSteps(missionId: number): Promise<MissionStep[]> {
    const db = await this.requireDb();
    const res = await db.query(`SELECT * FROM mission_steps WHERE mission_id=? ORDER BY ord ASC`, [missionId]);
    return (res.values ?? []).map((r) => ({
      id: r['id'],
      missionId: r['mission_id'],
      ord: r['ord'],
      kind: r['kind'],
      params: JSON.parse(r['params']),
      notes: r['notes'] ?? undefined,
    }));
  }

  private async insertSteps(missionId: number, steps: MissionStep[]): Promise<void> {
    const db = await this.requireDb();
    let ord = 0;
    for (const step of steps) {
      await db.run(
        `INSERT INTO mission_steps (mission_id, ord, kind, params, notes) VALUES (?, ?, ?, ?, ?)`,
        [missionId, ord++, step.kind, JSON.stringify(step.params), step.notes ?? null],
      );
    }
  }

  private async requireDb(): Promise<SQLiteDBConnection> {
    if (!this.db) await this.init();
    if (!this.db) throw new Error('Database not initialized');
    return this.db;
  }
}
