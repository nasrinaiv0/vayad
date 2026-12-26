import Foundation

struct HelpAnswer: Decodable, Hashable, Identifiable, Sendable {
    let topic: String
    let heading: String
    let body: String
    var id: String { heading }
}

struct HelpTopic: Hashable, Identifiable {
    let title: String
    let answers: [HelpAnswer]
    var id: String { title }
}

/// The answers that the web app and its public help page show too, from the same document.
enum HelpLibrary {
    /// What people come for, in the order they meet it.
    static let topics = ["Start", "Invoices", "Payments", "Templates", "Automation", "Aries", "Account & privacy"]

    static let answers: [HelpAnswer] = {
        struct Library: Decodable {
            struct Page: Decodable { let sections: [HelpAnswer] }
            let support: Page
        }
        guard let url = Bundle.main.url(forResource: "documents", withExtension: "json"), let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode(Library.self, from: data))?.support.sections ?? []
    }()

    /// Every topic, or only the answers that contain all the words asked for.
    static func find(_ question: String, in answers: [HelpAnswer] = answers) -> [HelpTopic] {
        let words = plain(question).split(separator: " ")
        let found = words.isEmpty ? answers : answers.filter { answer in
            let text = plain([answer.topic, answer.heading, answer.body].joined(separator: " "))
            return words.allSatisfy { text.contains($0) }
        }
        return topics.compactMap { title in
            let here = found.filter { $0.topic == title }
            return here.isEmpty ? nil : HelpTopic(title: title, answers: here)
        }
    }

    /// Small letters without accents or signs, so "dont" finds "don’t".
    private static func plain(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).lowercased()
            .filter { $0 != "’" && $0 != "'" }.split { !$0.isLetter && !$0.isNumber }.joined(separator: " ")
    }
}
