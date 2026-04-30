import Foundation
import Network

/// UDP listener on local port (default 8890) for Tello state broadcasts.
/// Drone broadcasts strings like "pitch:0;roll:0;yaw:0;vgx:0;...;agz:-1000;\r\n" at ~10 Hz.
public final class StateSocket {
    private let port: NWEndpoint.Port
    private let queue = DispatchQueue(label: "tello-link.state", qos: .utility)
    private let log: LogFn
    private let onState: ([String: Any]) -> Void

    private var listener: NWListener?

    public init(port: UInt16, log: @escaping LogFn, onState: @escaping ([String: Any]) -> Void) {
        self.port = NWEndpoint.Port(rawValue: port)!
        self.log = log
        self.onState = onState
    }

    public func start(completion: @escaping (Error?) -> Void) {
        let params = NWParameters.udp
        params.allowLocalEndpointReuse = true
        params.requiredInterfaceType = .wifi
        do {
            let listener = try NWListener(using: params, on: port)
            self.listener = listener

            listener.stateUpdateHandler = { [weak self] state in
                guard let self = self else { return }
                switch state {
                case .ready:
                    self.log("info", "State listener ready on :\(self.port)")
                    completion(nil)
                case .failed(let err):
                    self.log("error", "State listener failed: \(err)")
                    completion(err)
                case .cancelled:
                    self.log("info", "State listener cancelled")
                default:
                    break
                }
            }

            listener.newConnectionHandler = { [weak self] conn in
                self?.handle(connection: conn)
            }

            listener.start(queue: queue)
        } catch {
            completion(error)
        }
    }

    public func stop() {
        listener?.cancel()
        listener = nil
    }

    private func handle(connection conn: NWConnection) {
        conn.start(queue: queue)
        receive(on: conn)
    }

    private func receive(on conn: NWConnection) {
        conn.receiveMessage { [weak self] data, _, _, err in
            guard let self = self else { return }
            if let err = err {
                self.log("warn", "state recv error: \(err)")
            }
            if let data = data, let raw = String(data: data, encoding: .utf8) {
                if let payload = self.parse(raw) {
                    self.onState(payload)
                }
            }
            // UDP messages are always isComplete=true; always recurse.
            self.receive(on: conn)
        }
    }

    /// Parses Tello state string of the form "k1:v1;k2:v2;...;\r\n".
    private func parse(_ raw: String) -> [String: Any]? {
        var result: [String: Any] = ["receivedAt": Int(Date().timeIntervalSince1970 * 1000)]
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let pairs = trimmed.split(separator: ";")
        if pairs.isEmpty { return nil }

        for pair in pairs {
            let kv = pair.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            guard kv.count == 2 else { continue }
            let key = String(kv[0])
            let valueStr = String(kv[1])

            // mpry is a string like "0,0,0", others numeric (int or double).
            if key == "mpry" {
                result[key] = valueStr
            } else if let intVal = Int(valueStr) {
                result[key] = intVal
            } else if let dblVal = Double(valueStr) {
                result[key] = dblVal
            } else {
                result[key] = valueStr
            }
        }

        // Sanity: a valid Tello state has at least bat + h.
        if result["bat"] == nil || result["h"] == nil { return nil }
        return result
    }
}
