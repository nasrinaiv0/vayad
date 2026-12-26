import Foundation
@testable import Vayad

/// Made-up schedules and follow-ups for the pictures and the tests.
enum RoutineWorld {
    static func reply(_ path: String) -> String? {
        switch path {
        case "/api/v1/capabilities": capabilities(followUps: false)
        case "/rest/v1/recurring_draft_rules": rules
        case "/rest/v1/recurring_draft_runs": runs
        case "/rest/v1/rpc/recurring_drafts_worker_available": "true"
        case "/api/v1/follow-ups": followUps
        case "/api/v1/mailboxes": mailboxes
        case "/api/v1/personal/messages": messages
        default: nil
        }
    }

    static func capabilities(followUps: Bool) -> String {
        #"{"verified_identity":true,"premium_designs":true,"complete_drafts_configured":true,"follow_ups_configured":\#(followUps)}"#
    }

    private static func id(_ n: Int) -> String { "ab000000-0000-4000-8000-00000000000\(n)" }
    private static func draft(_ n: Int) -> String { "cd000000-0000-4000-8000-00000000000\(n)" }

    static let rules = """
    [{"id":"\(id(1))","source_draft_id":"\(draft(2))","cadence":"monthly","timezone":"Asia/Manila",
      "next_run_at":"2027-01-31T16:00:00+00:00","last_generated_at":"2026-12-31T16:05:12.345678+00:00","enabled":true},
     {"id":"\(id(2))","source_draft_id":"\(draft(3))","cadence":"weekly","timezone":"Asia/Manila",
      "next_run_at":"2027-01-10T16:00:00+00:00","last_generated_at":null,"enabled":false}]
    """
    static let runs = "[" + [(1, "2026-12-31"), (4, "2026-11-30"), (5, "2026-10-31")].map {
        #"{"draft_id":"\#(draft($0.0))","timezone":"Asia/Manila","scheduled_at":"\#($0.1)T16:00:00+00:00","generated_at":"\#($0.1)T16:05:12.345678+00:00"}"#
    }.joined(separator: ",") + "]"

    static let version = "2026-12-23"
    static let followUps = """
    {"available":true,"version":"\(version)","paused":false,"providers":["gmail","outlook"],"items":[
      \(followUp(1, "Dirk", "INV-0104", "PHP 10,000.00", #""next_on":"2027-01-14""#)),
      \(followUp(2, "River Lane Studio", "INV-0102", "PHP 4,500.00", #""status":"paused","reason":"question","checked_at":"2027-01-04T01:00:00Z""#)),
      \(followUp(3, "Haven Interiors", "INV-0105", "PHP 12,400.00", #""pay_on":"2027-01-18","next_on":"2027-01-18""#)),
      \(followUp(4, "Kape Norte", "INV-0099", "PHP 2,500.00", #""status":"ended","reason":"finished","last_sent_on":"2026-12-28""#))]}
    """
    static let mailboxes = """
    {"items":[{"id":"\(id(9))","provider":"gmail","address":"studio@example.com","ready":true,"connected_at":"2026-12-01T01:00:00Z","reads_version":"\(version)"}],
     "providers":[{"id":"gmail","available":true}]}
    """

    // MARK: Reminders the person sends themselves

    static let dirk = """
    {"id":"cc000000-0000-4000-8000-000000000002","name":"Dirk","email":"dirk@example.com","phone":"+639170000001","messenger":"dirk.v","instagram":"","telegram":"","channel":"whatsapp","opted_out":false}
    """
    private static func other(_ name: String, _ n: Int) -> String {
        dirk.replacingOccurrences(of: "Dirk", with: name).replacingOccurrences(of: "000000000002", with: "00000000000\(n)")
    }
    static let messages = """
    [\(plan(1, 4, #""INV-0104""#, dirk, "running", ready: "2", ["2027-01-11|whatsapp|skipped", "2027-01-14|whatsapp|planned", "2027-01-21|whatsapp|planned"])),
     \(plan(2, 2, #""INV-0102""#, other("River Lane Studio", 3), "running", ready: "null", ["2027-01-14|viber|sent", "2027-01-21|viber|planned"])),
     \(plan(3, 5, #""INV-0105""#, other("Haven Interiors", 4), "paused", ready: "null", ["2027-01-14|sms|planned"])),
     \(plan(5, 6, "null", "null", "paid", ready: "null", ["2027-01-14|email|planned"]))]
    """

    private static func plan(_ n: Int, _ estimate: Int, _ number: String, _ client: String, _ state: String, ready: String, _ steps: [String]) -> String {
        let lines = steps.enumerated().map { place, step in
            let parts = step.split(separator: "|"), settled = parts[2] == "planned" ? "null" : #""2027-01-14T01:00:00Z""#
            return #"{"position":\#(place + 1),"send_on":"\#(parts[0])","channel":"\#(parts[1])","words":"Hi Dirk,\n\nA friendly reminder about this one.","status":"\#(parts[2])","settled_at":\#(settled)}"#
        }
        return #"{"id":"\#(id(n))","estimate_id":"\#(draft(estimate))","number":\#(number),"client":\#(client),"currency":"PHP","balance":"10000.00","due_date":"2027-01-14","state":"\#(state)","ready":\#(ready),"steps":[\#(lines.joined(separator: ","))]}"#
    }

    /// One follow-up. `more` names what differs from one that waits.
    static func followUp(_ n: Int, _ client: String, _ label: String, _ amount: String, _ more: String) -> String {
        var item: [String: Any] = ["id": id(n), "mailbox": "studio@example.com", "client": client, "label": label, "amount": amount,
                                   "due_date": "2027-01-14", "created_at": "2026-12-20T01:00:00Z", "status": "active"]
        for name in ["reason", "problem", "checked_at", "more_time_at", "pay_on", "next_on", "last_sent_on"] { item[name] = NSNull() }
        let own = (try? JSONSerialization.jsonObject(with: Data("{\(more)}".utf8)) as? [String: Any]) ?? [:]
        item.merge(own) { $1 }
        let data = (try? JSONSerialization.data(withJSONObject: item, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data()
        return String(decoding: data, as: UTF8.self)
    }
}
