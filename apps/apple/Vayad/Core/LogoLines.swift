import Foundation

/// A logo as a fine drawing: a line wherever neighbouring colours differ. A solid logo is one big block when filled,
/// but always has lines. The PDF (design_art.py) and the web app (logoLines.ts) do the same;
/// contracts/templates/logo-lines.json is the case that all three must pass.
enum LogoLines {
    /// How strong the line is at each dot. The bytes hold red, green, blue and opacity.
    static func edges(_ bytes: [UInt8], width: Int, height: Int) -> [UInt8] {
        guard width > 0, height > 0, bytes.count >= width * height * 4 else { return [] }
        let quiet = 36, gain = 3
        var lines = [UInt8](repeating: 0, count: width * height)
        for y in 0..<height {
            for x in 0..<width {
                var apart = 0
                for part in 0..<3 {
                    var low = UInt8.max, high = UInt8.min
                    for near in max(0, y - 1)...min(height - 1, y + 1) {
                        for at in max(0, x - 1)...min(width - 1, x + 1) {
                            let value = bytes[(near * width + at) * 4 + part]
                            low = min(low, value)
                            high = max(high, value)
                        }
                    }
                    apart = max(apart, Int(high) - Int(low))
                }
                lines[y * width + x] = UInt8(max(0, min(255, (apart - quiet) * gain)))
            }
        }
        return lines
    }
}
