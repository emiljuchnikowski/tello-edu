import Foundation
import Network

/// UDP listener on local port (default 11111) for Tello H.264 video stream.
/// Drone sends raw Annex-B H.264 bytes split into UDP packets (~1460 bytes each).
/// We accumulate packets and forward to a decoder that scans for start codes.
public final class VideoSocket {
    private let port: NWEndpoint.Port
    private let queue = DispatchQueue(label: "tello-link.video.socket", qos: .userInteractive)
    private let log: LogFn
    private let onBytes: (Data) -> Void

    private var listener: NWListener?

    public init(port: UInt16, log: @escaping LogFn, onBytes: @escaping (Data) -> Void) {
        self.port = NWEndpoint.Port(rawValue: port)!
        self.log = log
        self.onBytes = onBytes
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
                    self.log("info", "Video listener ready on :\(self.port)")
                    completion(nil)
                case .failed(let err):
                    self.log("error", "Video listener failed: \(err)")
                    completion(err)
                case .cancelled:
                    self.log("info", "Video listener cancelled")
                default: break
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
                self.log("warn", "video recv error: \(err)")
            }
            if let data = data, !data.isEmpty {
                self.onBytes(data)
            }
            // UDP datagrams are always isComplete=true; always recurse.
            self.receive(on: conn)
        }
    }
}
