import { WebPlugin } from '@capacitor/core';
const NOT_SUPPORTED = 'TelloLink is only supported on iOS. Run the app on a physical device connected to the Tello WiFi AP.';
export class TelloLinkWeb extends WebPlugin {
    async connect(_options) {
        throw this.unimplemented(NOT_SUPPORTED);
    }
    async disconnect() {
        throw this.unimplemented(NOT_SUPPORTED);
    }
    async sendCommand(_options) {
        throw this.unimplemented(NOT_SUPPORTED);
    }
    async startVideo() {
        throw this.unimplemented(NOT_SUPPORTED);
    }
    async stopVideo() {
        throw this.unimplemented(NOT_SUPPORTED);
    }
}
//# sourceMappingURL=web.js.map