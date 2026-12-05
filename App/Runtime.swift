import Foundation
import Security
import CryptoKit

struct Problem: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

enum Vault {
    private static let service = "ServerManager.v1"
    static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: name]
    }
    static func read(_ name: String) throws -> String? {
        var q = query(name)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var value: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &value)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let bytes = value as? Data else { throw Problem("无法读取钥匙串（\(status)）") }
        return String(decoding: bytes, as: UTF8.self)
    }
    static func save(_ name: String, _ value: String) throws {
        let q = query(name), data = Data(value.utf8)
        var status = SecItemUpdate(q as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var record = q
            record[kSecValueData as String] = data
            record[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            status = SecItemAdd(record as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw Problem("无法保存钥匙串（\(status)）") }
    }
    static func acceptFingerprint(_ name: String, _ fingerprint: String) throws {
        var item = query(name)
        item[kSecValueData as String] = Data(fingerprint.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        if status == errSecSuccess { return }
        if status == errSecDuplicateItem, try read(name) == fingerprint { return }
        throw Problem("无法确认主机指纹，或该地址已保存了不同指纹")
    }
    static func remove(_ name: String) { SecItemDelete(query(name) as CFDictionary) }
}

struct Host: Codable {
    let id, name, host, user, group, kind, credential, logpath: String
    let port: Int
    var pin: String { "pin:\(host.lowercased()):\(port)" }
}

final class Session {
    let profile: Host
    private let queue: DispatchQueue
    private let notify: (String, [String: Any]) -> Void
    private var handle: OpaquePointer?
    private var timer: DispatchSourceTimer?
    private var pending: String?
    private var ready = false
    private var cols: Int32 = 80, rows: Int32 = 24
    init(_ host: Host, notify: @escaping (String, [String: Any]) -> Void) {
        profile = host
        queue = DispatchQueue(label: "ssh." + host.id)
        self.notify = notify
    }
    private func checked(_ code: Int32, _ c: OpaquePointer) throws {
        if code < 0 { throw Problem(String(cString: sm_error(c))) }
    }
    private func end(_ message: String) {
        timer?.cancel()
        timer = nil
        if let c = handle { sm_destroy(c) }
        handle = nil
        ready = false
        pending = nil
        notify("state", ["state": "closed", "message": message])
    }
    func stop() { queue.async { self.end("连接已断开") } }
    func start() {
        queue.async { [self] in
            do {
                guard let c = sm_create() else { throw Problem("无法分配会话") }
                handle = c
                var hash = [UInt8](repeating: 0, count: 32)
                try checked(sm_connect(c, profile.host, Int32(profile.port), &hash), c)
                let fingerprint = "SHA256:" + Data(hash).base64EncodedString().replacingOccurrences(of: "=", with: "")
                if let known = try Vault.read(profile.pin) {
                    guard known == fingerprint else { throw Problem("主机指纹与已保存记录不同，已中止认证。请通过服务器控制台独立核对。") }
                    try authenticate(c)
                } else {
                    pending = fingerprint
                    notify("trust", ["fingerprint": fingerprint])
                    queue.asyncAfter(deadline: .now() + 90) { [weak self] in
                        if self?.pending != nil { self?.end("指纹确认已超时") }
                    }
                }
            } catch { end(error.localizedDescription) }
        }
    }
    func trust(_ value: String) {
        queue.async { [self] in
            guard let c = handle, pending == value else { return }
            do {
                try Vault.acceptFingerprint(profile.pin, value)
                pending = nil
                try authenticate(c)
            } catch { end(error.localizedDescription) }
        }
    }
    private func authenticate(_ c: OpaquePointer) throws {
        guard let raw = try Vault.read("auth:" + profile.credential),
              let obj = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: String],
              let secret = obj["secret"] else { throw Problem("缺少登录凭据") }
        try checked(sm_login(c, profile.user, secret, profile.kind == "key" ? 1 : 0,
                             obj["passphrase"] ?? "", cols, rows), c)
        ready = true
        notify("state", ["state": "live", "message": "已连接"])
        let timer = DispatchSource.makeTimerSource(queue: queue)
        self.timer = timer
        timer.schedule(deadline: .now(), repeating: .milliseconds(40), leeway: .milliseconds(8))
        timer.setEventHandler { [weak self] in self?.pump() }
        timer.resume()
    }
    private func pump() {
        guard ready, let c = handle else { return }
        var buffer = [UInt8](repeating: 0, count: 16384)
        var data = Data()
        for _ in 0..<8 {
            let n = sm_receive(c, &buffer, 16384)
            if n > 0 { data.append(contentsOf: buffer.prefix(Int(n))) }
            if n < 0 {
                if !data.isEmpty { notify("output", ["bytes": data.base64EncodedString()]) }
                end(String(cString: sm_error(c)))
                return
            }
            if n == 0 { break }
        }
        if !data.isEmpty { notify("output", ["bytes": data.base64EncodedString()]) }
    }
    func send(_ data: Data) {
        queue.async { [self] in
            guard ready, let c = handle, !data.isEmpty else { return }
            let rc = data.withUnsafeBytes { raw in sm_send(c, raw.bindMemory(to: UInt8.self).baseAddress, data.count) }
            if rc < 0 { end(String(cString: sm_error(c))) }
        }
    }
    func size(_ width: Int, _ height: Int) {
        queue.async { [self] in
            cols = Int32(max(2,min(width,500)))
            rows = Int32(max(1,min(height,200)))
            if ready, let c = handle { _ = sm_resize(c, cols, rows) }
        }
    }
    func check(_ index: Int, done: @escaping (String?, String?) -> Void) {
        queue.async { [self] in
            guard ready, let c = handle, (0...2).contains(index) else { done(nil, "请先连接服务器"); return }
            var bytes = [UInt8](repeating: 0, count: 16384)
            let n = sm_check(c, Int32(index), profile.logpath, &bytes, 16384)
            if n < 0 { done(nil, String(cString: sm_error(c))); return }
            done(String(decoding: bytes.prefix(Int(n)), as: UTF8.self), nil)
        }
    }
}

