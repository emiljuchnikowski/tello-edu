import Foundation

public typealias EventEmitter = (String, [String: Any]) -> Void

public struct CommandResult {
    public let response: String
    public let rttMs: Int
}

public enum TelloLinkError: LocalizedError {
    case notConnected
    case timeout(String)
    case droneError(String)
    case socketError(String)

    public var errorDescription: String? {
        switch self {
        case .notConnected: return "Not connected to drone"
        case .timeout(let cmd): return "Timeout waiting for response to '\(cmd)'"
        case .droneError(let msg): return "Drone error: \(msg)"
        case .socketError(let msg): return "Socket error: \(msg)"
        }
    }
}

public final class TelloLink {
    private let emit: EventEmitter
    private var commandSocket: CommandSocket?
    private var stateSocket: StateSocket?
    private var videoSocket: VideoSocket?
    private var decoder: H264Decoder?
    private var serializer: FrameSerializer?
    private var videoPort: UInt16 = 11111

    public init(eventEmitter: @escaping EventEmitter) {
        self.emit = eventEmitter
    }

    public func connect(host: String, cmdPort: UInt16, statePort: UInt16, videoPort: UInt16,
                        completion: @escaping (Result<Void, Error>) -> Void) {
        disconnect()
        self.videoPort = videoPort

        let cmd = CommandSocket(host: host, port: cmdPort, log: { [weak self] level, msg in
            self?.emitLog(level, msg)
        })
        let state = StateSocket(port: statePort, log: { [weak self] level, msg in
            self?.emitLog(level, msg)
        }, onState: { [weak self] payload in
            self?.emit("state", payload)
        })

        cmd.start { [weak self] err in
            if let err = err {
                self?.emitConnection("down", reason: err.localizedDescription)
                completion(.failure(err))
                return
            }
            state.start { stateErr in
                if let stateErr = stateErr {
                    self?.emitConnection("down", reason: stateErr.localizedDescription)
                    completion(.failure(stateErr))
                    return
                }
                self?.commandSocket = cmd
                self?.stateSocket = state
                cmd.send("command", timeoutMs: 5000) { result in
                    switch result {
                    case .success(let res) where res.response.lowercased().hasPrefix("ok"):
                        self?.emitConnection("up", reason: nil)
                        completion(.success(()))
                    case .success(let res):
                        self?.emitConnection("down", reason: "Drone responded: \(res.response)")
                        completion(.failure(TelloLinkError.droneError(res.response)))
                    case .failure(let err):
                        self?.emitConnection("down", reason: err.localizedDescription)
                        completion(.failure(err))
                    }
                }
            }
        }
    }

    public func disconnect() {
        stopVideo { _ in }
        commandSocket?.stop()
        stateSocket?.stop()
        commandSocket = nil
        stateSocket = nil
        emitConnection("down", reason: "Disconnected by user")
    }

    public func sendCommand(_ cmd: String, timeoutMs: Int, completion: @escaping (Result<CommandResult, Error>) -> Void) {
        guard let socket = commandSocket else {
            completion(.failure(TelloLinkError.notConnected))
            return
        }
        socket.send(cmd, timeoutMs: timeoutMs, completion: completion)
    }

    public func startVideo(completion: @escaping (Result<Void, Error>) -> Void) {
        guard let cmd = commandSocket else {
            completion(.failure(TelloLinkError.notConnected))
            return
        }

        let serializer = FrameSerializer(log: { [weak self] level, msg in
            self?.emitLog(level, msg)
        }, onFrame: { [weak self] payload in
            self?.emit("video:frame", payload)
        })
        let decoder = H264Decoder(log: { [weak self] level, msg in
            self?.emitLog(level, msg)
        }, onFrame: { pixelBuffer in
            serializer.submit(pixelBuffer)
        })
        let socket = VideoSocket(port: videoPort, log: { [weak self] level, msg in
            self?.emitLog(level, msg)
        }, onBytes: { data in
            decoder.feed(data)
        })

        socket.start { [weak self] err in
            if let err = err {
                completion(.failure(err))
                return
            }
            self?.videoSocket = socket
            self?.decoder = decoder
            self?.serializer = serializer

            cmd.send("streamon", timeoutMs: 5000) { result in
                switch result {
                case .success(let res) where res.response.lowercased().hasPrefix("ok"):
                    completion(.success(()))
                case .success(let res):
                    completion(.failure(TelloLinkError.droneError(res.response)))
                case .failure(let err):
                    completion(.failure(err))
                }
            }
        }
    }

    public func stopVideo(completion: @escaping (Result<Void, Error>) -> Void) {
        videoSocket?.stop()
        decoder?.reset()
        videoSocket = nil
        decoder = nil
        serializer = nil

        guard let cmd = commandSocket else {
            completion(.success(()))
            return
        }
        cmd.send("streamoff", timeoutMs: 3000) { _ in
            completion(.success(()))
        }
    }

    private func emitConnection(_ status: String, reason: String?) {
        var payload: [String: Any] = ["status": status]
        if let reason = reason { payload["reason"] = reason }
        emit("connection", payload)
    }

    private func emitLog(_ level: String, _ msg: String) {
        emit("log", ["level": level, "msg": msg])
    }
}
