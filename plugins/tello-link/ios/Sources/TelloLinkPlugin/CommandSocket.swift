import Foundation
import Network

public typealias LogFn = (_ level: String, _ msg: String) -> Void

private struct PendingCommand {
    let cmd: String
    let sentAt: Date
    let timeoutMs: Int
    let completion: (Result<CommandResult, Error>) -> Void
    var timeoutWork: DispatchWorkItem?
}

/// UDP command channel: sends to <host>:<port>, receives ack/response on the same socket pair.
public final class CommandSocket {
    private let host: NWEndpoint.Host
    private let port: NWEndpoint.Port
    private let queue = DispatchQueue(label: "tello-link.command", qos: .userInitiated)
    private let log: LogFn

    private var connection: NWConnection?
    private var pending: [PendingCommand] = []  // FIFO; only access from `queue`

    public init(host: String, port: UInt16, log: @escaping LogFn) {
        self.host = NWEndpoint.Host(host)
        self.port = NWEndpoint.Port(rawValue: port)!
        self.log = log
    }

    public func start(completion: @escaping (Error?) -> Void) {
        let params = NWParameters.udp
        params.requiredInterfaceType = .wifi
        let conn = NWConnection(host: host, port: port, using: params)
        connection = conn

        var done = false
        let finish: (Error?) -> Void = { err in
            if done { return }
            done = true
            completion(err)
        }

        conn.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                self.log("info", "Command socket ready → \(self.host):\(self.port)")
                self.receiveLoop()
                finish(nil)
            case .failed(let err):
                self.log("error", "Command socket failed: \(err)")
                finish(err)
            case .waiting(let err):
                self.log("warn", "Command socket waiting: \(err)")
            case .cancelled:
                self.log("info", "Command socket cancelled")
            default:
                break
            }
        }
        conn.start(queue: queue)

        // Hard timeout in case .ready never fires (e.g., Local Network permission denied).
        queue.asyncAfter(deadline: .now() + .seconds(5)) {
            finish(TelloLinkError.socketError("Command socket failed to become ready within 5s — check Local Network permission and Wi-Fi connection to TELLO-XXXXXX"))
        }
    }

    public func stop() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.connection?.cancel()
            self.connection = nil
            for p in self.pending {
                p.timeoutWork?.cancel()
                p.completion(.failure(TelloLinkError.notConnected))
            }
            self.pending.removeAll()
        }
    }

    public func send(_ cmd: String, timeoutMs: Int, completion: @escaping (Result<CommandResult, Error>) -> Void) {
        queue.async { [weak self] in
            guard let self = self, let conn = self.connection else {
                completion(.failure(TelloLinkError.notConnected))
                return
            }
            guard let data = cmd.data(using: .utf8) else {
                completion(.failure(TelloLinkError.socketError("Encoding error for: \(cmd)")))
                return
            }

            var pendingCmd = PendingCommand(cmd: cmd, sentAt: Date(), timeoutMs: timeoutMs, completion: completion, timeoutWork: nil)
            let work = DispatchWorkItem { [weak self] in
                self?.handleTimeout(for: cmd)
            }
            pendingCmd.timeoutWork = work
            self.pending.append(pendingCmd)

            self.queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: work)

            conn.send(content: data, completion: .contentProcessed { err in
                if let err = err {
                    self.log("error", "send failed for '\(cmd)': \(err)")
                    self.failFirstPending(matching: cmd, with: TelloLinkError.socketError(err.localizedDescription))
                } else {
                    self.log("debug", "→ \(cmd)")
                }
            })
        }
    }

    private func receiveLoop() {
        guard let connection = connection else { return }
        connection.receiveMessage { [weak self] data, _, _, err in
            guard let self = self else { return }
            if let err = err {
                self.log("warn", "receive error: \(err)")
            }
            if let data = data, let response = String(data: data, encoding: .utf8) {
                let trimmed = response.trimmingCharacters(in: .whitespacesAndNewlines)
                self.log("debug", "← \(trimmed)")
                self.resolveFirstPending(with: trimmed)
            }
            // UDP is message-oriented; isComplete is always true per Apple docs.
            // Always recurse as long as the connection is alive.
            if self.connection != nil {
                self.receiveLoop()
            }
        }
    }

    private func resolveFirstPending(with response: String) {
        guard !pending.isEmpty else { return }
        let p = pending.removeFirst()
        p.timeoutWork?.cancel()
        let rtt = Int(Date().timeIntervalSince(p.sentAt) * 1000)
        if response.lowercased().hasPrefix("error") {
            p.completion(.failure(TelloLinkError.droneError(response)))
        } else {
            p.completion(.success(CommandResult(response: response, rttMs: rtt)))
        }
    }

    private func handleTimeout(for cmd: String) {
        guard let idx = pending.firstIndex(where: { $0.cmd == cmd }) else { return }
        let p = pending.remove(at: idx)
        p.completion(.failure(TelloLinkError.timeout(cmd)))
    }

    private func failFirstPending(matching cmd: String, with error: Error) {
        guard let idx = pending.firstIndex(where: { $0.cmd == cmd }) else { return }
        let p = pending.remove(at: idx)
        p.timeoutWork?.cancel()
        p.completion(.failure(error))
    }
}
