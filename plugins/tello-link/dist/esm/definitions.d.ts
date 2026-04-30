import type { PluginListenerHandle } from '@capacitor/core';
export interface ConnectOptions {
    host?: string;
    cmdPort?: number;
    statePort?: number;
    videoPort?: number;
}
export interface ConnectResult {
    ok: boolean;
}
export interface SendCommandOptions {
    cmd: string;
    timeoutMs?: number;
}
export interface SendCommandResult {
    response: string;
    rttMs: number;
}
export interface TelloState {
    pitch: number;
    roll: number;
    yaw: number;
    vgx: number;
    vgy: number;
    vgz: number;
    templ: number;
    temph: number;
    tof: number;
    h: number;
    bat: number;
    baro: number;
    time: number;
    agx: number;
    agy: number;
    agz: number;
    mid?: number;
    x?: number;
    y?: number;
    z?: number;
    mpry?: string;
    receivedAt: number;
}
export interface VideoFrameEvent {
    jpegBase64: string;
    ts: number;
    w: number;
    h: number;
}
export interface ConnectionEvent {
    status: 'up' | 'down';
    reason?: string;
}
export interface LogEvent {
    level: 'debug' | 'info' | 'warn' | 'error';
    msg: string;
}
export type TelloLinkEvent = 'state' | 'video:frame' | 'connection' | 'log';
export interface TelloLinkPlugin {
    connect(options?: ConnectOptions): Promise<ConnectResult>;
    disconnect(): Promise<void>;
    sendCommand(options: SendCommandOptions): Promise<SendCommandResult>;
    startVideo(): Promise<void>;
    stopVideo(): Promise<void>;
    addListener(eventName: 'state', handler: (s: TelloState) => void): Promise<PluginListenerHandle>;
    addListener(eventName: 'video:frame', handler: (f: VideoFrameEvent) => void): Promise<PluginListenerHandle>;
    addListener(eventName: 'connection', handler: (c: ConnectionEvent) => void): Promise<PluginListenerHandle>;
    addListener(eventName: 'log', handler: (l: LogEvent) => void): Promise<PluginListenerHandle>;
    removeAllListeners(): Promise<void>;
}
