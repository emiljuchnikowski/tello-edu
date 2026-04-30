import { WebPlugin } from '@capacitor/core';
import type { ConnectOptions, ConnectResult, SendCommandOptions, SendCommandResult, TelloLinkPlugin } from './definitions';
export declare class TelloLinkWeb extends WebPlugin implements TelloLinkPlugin {
    connect(_options?: ConnectOptions): Promise<ConnectResult>;
    disconnect(): Promise<void>;
    sendCommand(_options: SendCommandOptions): Promise<SendCommandResult>;
    startVideo(): Promise<void>;
    stopVideo(): Promise<void>;
}
