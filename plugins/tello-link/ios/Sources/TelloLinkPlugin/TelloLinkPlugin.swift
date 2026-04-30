import Foundation
import Capacitor

@objc(TelloLinkPlugin)
public class TelloLinkPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TelloLinkPlugin"
    public let jsName = "TelloLink"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendCommand", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startVideo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopVideo", returnType: CAPPluginReturnPromise)
    ]

    private lazy var link: TelloLink = TelloLink(eventEmitter: { [weak self] event, payload in
        self?.notifyListeners(event, data: payload)
    })

    @objc public func connect(_ call: CAPPluginCall) {
        let host = call.getString("host") ?? "192.168.10.1"
        let cmdPort = UInt16(call.getInt("cmdPort") ?? 8889)
        let statePort = UInt16(call.getInt("statePort") ?? 8890)
        let videoPort = UInt16(call.getInt("videoPort") ?? 11111)

        link.connect(host: host, cmdPort: cmdPort, statePort: statePort, videoPort: videoPort) { result in
            switch result {
            case .success:
                call.resolve(["ok": true])
            case .failure(let err):
                call.reject(err.localizedDescription)
            }
        }
    }

    @objc public func disconnect(_ call: CAPPluginCall) {
        link.disconnect()
        call.resolve()
    }

    @objc public func sendCommand(_ call: CAPPluginCall) {
        guard let cmd = call.getString("cmd") else {
            call.reject("Missing 'cmd'")
            return
        }
        let timeoutMs = call.getInt("timeoutMs") ?? 7000

        link.sendCommand(cmd, timeoutMs: timeoutMs) { result in
            switch result {
            case .success(let res):
                call.resolve(["response": res.response, "rttMs": res.rttMs])
            case .failure(let err):
                call.reject(err.localizedDescription)
            }
        }
    }

    @objc public func startVideo(_ call: CAPPluginCall) {
        link.startVideo { result in
            switch result {
            case .success: call.resolve()
            case .failure(let err): call.reject(err.localizedDescription)
            }
        }
    }

    @objc public func stopVideo(_ call: CAPPluginCall) {
        link.stopVideo { _ in call.resolve() }
    }
}
