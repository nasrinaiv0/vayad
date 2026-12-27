import Foundation

/// A phone number the way every messaging app reads it: a plus sign, the country's calling code and the number.
enum PhoneNumber {
    /// The rule of the database, so nothing is refused after the person pressed Save.
    static func isValid(_ number: String) -> Bool { number.wholeMatch(of: #/\+[1-9][0-9]{6,14}/#) != nil }

    /// What the person typed, as one number. Empty stays empty. Nil when it can't be a phone number.
    /// A number that starts with a plus sign or 00 brings its own country.
    static func read(_ typed: String, region: String) -> String? {
        let plain = Money.entry(typed, locale: Locale(identifier: "en_US_POSIX"))
        guard plain.wholeMatch(of: #/[0-9+ ().,\/\u{00A0}\-]*/#) != nil else { return nil }
        var digits = plain.filter { $0.isASCII && $0.isNumber }
        guard !digits.isEmpty else { return plain.contains("+") ? nil : "" }
        let international = plain.drop { !$0.isNumber && $0 != "+" }
        if international.hasPrefix("00") { digits.removeFirst(2) }
        else if !international.hasPrefix("+") {
            guard let code = codes[region] else { return nil }
            // The first zero is only dialled inside the country. Italy keeps it.
            if digits.hasPrefix("0"), code != "39" { digits.removeFirst() }
            // Ten digits after the code are a whole number, so the person typed the code too.
            if !digits.hasPrefix(code) || digits.count - code.count < 10 { digits = code + digits }
        }
        return isValid("+" + digits) ? "+" + digits : nil
    }

    /// The country and the rest of a saved number. Among countries that share a code, `home` wins when it is one of them.
    static func split(_ number: String, home: String) -> (region: String, rest: String) {
        let digits = number.dropFirst()
        for length in [3, 2, 1] {
            let code = String(digits.prefix(length)), sharing = regions.filter { codes[$0] == code }
            guard !sharing.isEmpty else { continue }
            let main = ["1": "US", "44": "GB", "7": "RU", "39": "IT", "61": "AU", "47": "NO", "358": "FI", "212": "MA"][code]
            return (sharing.contains(home) ? home : main ?? sharing[0], String(digits.dropFirst(length)))
        }
        return (home, number)
    }

    /// "+63 917 000 0001", so a person can check it at a glance.
    static func shown(_ number: String) -> String {
        guard isValid(number) else { return number }
        let (region, rest) = split(number, home: "")
        let last = rest.suffix(4), middle = rest.dropLast(4)
        let groups = rest.count > 7 ? [middle.dropLast(3), middle.suffix(3), last] : [middle, last]
        return ([code(of: region)] + groups.map(String.init)).filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// Where the device says it is, when that place has a calling code.
    static func home(_ locale: Locale = .current) -> String {
        let region = locale.region?.identifier ?? ""
        return codes[region] == nil ? "PH" : region
    }

    static func code(of region: String) -> String { codes[region].map { "+" + $0 } ?? "" }

    static let regions = codes.keys.sorted()
    /// The calling codes of contracts/markets/regions.json. tests/test_apple_work.py compares the two.
    private static let codes = Dictionary(uniqueKeysWithValues: table.split(separator: " ").map { (String($0.prefix(2)), String($0.dropFirst(2))) })
    private static let table = """
        AD376 AE971 AF93 AG1 AI1 AL355 AM374 AO244 AR54 AS1 AT43 AU61 AW297 AX358 AZ994 BA387 BB1 BD880 BE32 BF226 BG359 \
        BH973 BI257 BJ229 BL590 BM1 BN673 BO591 BQ599 BR55 BS1 BT975 BW267 BY375 BZ501 CA1 CC61 CD243 CF236 CG242 CH41 \
        CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 CV238 CW599 CX61 CY357 CZ420 DE49 DJ253 DK45 DM1 DO1 DZ213 EC593 \
        EE372 EG20 EH212 ER291 ES34 ET251 FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GB44 GD1 GE995 GF594 GG44 GH233 GI350 \
        GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IM44 IN91 \
        IO246 IQ964 IR98 IS354 IT39 JE44 JM1 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KN1 KP850 KR82 KW965 KY1 KZ7 LA856 \
        LB961 LC1 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MF590 MG261 MH692 MK389 ML223 \
        MM95 MN976 MO853 MP1 MQ596 MR222 MS1 MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NF672 NG234 NI505 \
        NL31 NO47 NP977 NR674 NU683 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PM508 PR1 PS970 PT351 PW680 PY595 \
        QA974 RE262 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SH290 SI386 SJ47 SK421 SL232 SM378 SN221 \
        SO252 SR597 SS211 ST239 SV503 SX1 SY963 SZ268 TC1 TD235 TG228 TH66 TJ992 TK690 TL670 TM993 TN216 TO676 TR90 TT1 \
        TV688 TW886 TZ255 UA380 UG256 US1 UY598 UZ998 VA39 VC1 VE58 VG1 VI1 VN84 VU678 WF681 WS685 XK383 YE967 YT262 \
        ZA27 ZM260 ZW263
        """
}
