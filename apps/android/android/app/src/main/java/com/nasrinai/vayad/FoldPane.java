package com.nasrinai.vayad;

/** Physical margins on one axis of the WebView's parent, in window pixels. */
record FoldPane(int before, int after) {
    static final FoldPane FULL = new FoldPane(0, 0);

    static FoldPane fit(int origin, int length, int hingeStart, int hingeEnd, boolean preferEnd) {
        if (length <= 0 || hingeEnd < hingeStart) return FULL;
        int first = hingeStart - origin;
        int second = origin + length - hingeEnd;
        if (first >= length || second >= length || (first <= 0 && second <= 0)) return FULL;
        if (second > first || (second == first && preferEnd)) {
            return new FoldPane(length - second, 0);
        }
        return new FoldPane(0, length - first);
    }
}
