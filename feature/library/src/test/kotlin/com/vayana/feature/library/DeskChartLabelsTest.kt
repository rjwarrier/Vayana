package com.vayana.feature.library

import kotlin.test.Test
import kotlin.test.assertTrue

class DeskChartLabelsTest {
    @Test fun baselineLabelsStayAboveTheirMarkersEvenWhenBothSourcesAreZero() {
        for ((first, second) in listOf(50f to 190f, 190f to 190f)) {
            val (firstTop, secondTop) = deskSourceLabelTops(first, second, 18f, 24f, 200f, 6f)
            assertTrue(secondTop + 24f + 6f <= second)
            if (first == second) assertTrue(firstTop + 18f + 6f <= first)
        }
    }
    @Test fun closeAndEqualPointsRemainReadableAtBothPlotEdges() {
        for ((first, second) in listOf(5f to 6f, 90f to 90f, 190f to 190f, 20f to 180f, 180f to 20f)) {
            val (firstTop, secondTop) = deskSourceLabelTops(first, second, 18f, 24f, 200f, 6f)
            assertTrue(firstTop >= 0f && firstTop + 18f <= 200f)
            assertTrue(secondTop >= 0f && secondTop + 24f <= 200f)
            assertTrue(firstTop + 18f + 6f <= secondTop || secondTop + 24f + 6f <= firstTop)
            if (first <= second) assertTrue(firstTop < secondTop) else assertTrue(secondTop < firstTop)
        }
    }
}
