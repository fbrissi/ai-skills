package com.lumenfield.lease;

import java.time.Duration;

final class LeaseTime {

    private LeaseTime() {
    }

    static String format(Duration time) {
        return "%02d:%02d".formatted(time.toMinutesPart(), time.toSecondsPart());
    }
}
