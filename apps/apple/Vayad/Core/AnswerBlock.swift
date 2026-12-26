import Foundation

/// A part of an answer. Lines that start with a dash become a list, and everything else stays the plain words that came.
enum AnswerBlock: Hashable, Sendable {
    case text(String), list([String])

    static func read(_ answer: String) -> [AnswerBlock] {
        var blocks: [AnswerBlock] = []
        for line in answer.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") {
            if let mark = line.prefixMatch(of: #/\s*[-•]\s+(?=\S)/#) {
                let item = line[mark.range.upperBound...].trimmingCharacters(in: .whitespaces)
                if case .list(let items) = blocks.last { blocks[blocks.count - 1] = .list(items + [item]) } else { blocks.append(.list([item])) }
            } else if case .text(let before) = blocks.last {
                blocks[blocks.count - 1] = .text(before + "\n" + line)
            } else { blocks.append(.text(line)) }
        }
        return blocks.compactMap { block in
            guard case .text(let words) = block else { return block }
            let kept = words.trimmingCharacters(in: .whitespacesAndNewlines)
            return kept.isEmpty ? nil : .text(kept)
        }
    }
}
