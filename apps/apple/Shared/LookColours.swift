// Written by tools/export-ios-icons.mjs. Change the web icon or the list there, then run it again.
import SwiftUI

/// The colours of the web and Android app, each with a light and a dark value.
enum Look {
    /// The page.
    static let canvas = Color("Colours/canvas")
    /// A card on the page.
    static let surface = Color("Colours/surface")
    /// A button or field on a card.
    static let raised = Color("Colours/raised")
    /// A raised part while it is pressed.
    static let pressed = Color("Colours/pressed")
    /// Text.
    static let ink = Color("Colours/ink")
    /// Longer reading text.
    static let inkSoft = Color("Colours/inkSoft")
    /// Quiet text.
    static let muted = Color("Colours/muted")
    /// A line between rows.
    static let hairline = Color("Colours/hairline")
    /// The edge of a field.
    static let hairlineStrong = Color("Colours/hairlineStrong")
    /// The one accent. Always a fill, with onAccent on it.
    static let accent = Color("Colours/accent")
    /// The accent while it is pressed.
    static let accentPressed = Color("Colours/accentPressed")
    /// Text and icons on the accent.
    static let onAccent = Color("Colours/onAccent")
    /// A text link, readable on the page and on a card.
    static let link = Color("Colours/link")
    /// Paid and other good results.
    static let paid = Color("Colours/paid")
    /// Behind them.
    static let paidFill = Color("Colours/paidFill")
    /// Due, and other things to look at.
    static let due = Color("Colours/due")
    /// Behind them.
    static let dueFill = Color("Colours/dueFill")
    /// Late, failed and deleted.
    static let late = Color("Colours/late")
    /// Behind them.
    static let lateFill = Color("Colours/lateFill")
    /// Sent and other news.
    static let sent = Color("Colours/sent")
    /// Behind them.
    static let sentFill = Color("Colours/sentFill")
    /// The selected tab, and buttons without a fill. Project.yml sets it for the whole app.
    static let tint = Color("Tint")
}
