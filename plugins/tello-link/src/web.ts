import { WebPlugin } from '@capacitor/core';

import type {
  ConnectOptions,
  ConnectResult,
  SendCommandOptions,
  SendCommandResult,
  TelloLinkPlugin,
} from './definitions';

const NOT_SUPPORTED =
  'TelloLink is only supported on iOS. Run the app on a physical device connected to the Tello WiFi AP.';

export class TelloLinkWeb extends WebPlugin implements TelloLinkPlugin {
  async connect(_options?: ConnectOptions): Promise<ConnectResult> {
    throw this.unimplemented(NOT_SUPPORTED);
  }

  async disconnect(): Promise<void> {
    throw this.unimplemented(NOT_SUPPORTED);
  }

  async sendCommand(_options: SendCommandOptions): Promise<SendCommandResult> {
    throw this.unimplemented(NOT_SUPPORTED);
  }

  async startVideo(): Promise<void> {
    throw this.unimplemented(NOT_SUPPORTED);
  }

  async stopVideo(): Promise<void> {
    throw this.unimplemented(NOT_SUPPORTED);
  }
}
