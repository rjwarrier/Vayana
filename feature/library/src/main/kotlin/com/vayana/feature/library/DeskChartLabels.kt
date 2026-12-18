package com.vayana.feature.library

/** Place two labels in one day column without overlapping, including coincident zero values. */
internal fun deskSourceLabelTops(firstY: Float, secondY: Float, firstHeight: Float, secondHeight: Float,
    plotHeight: Float, gap: Float): Pair<Float, Float> {
    val firstAbove = firstY <= secondY
    val upperY = minOf(firstY, secondY)
    val lowerY = maxOf(firstY, secondY)
    val upperHeight = if (firstAbove) firstHeight else secondHeight
    val lowerHeight = if (firstAbove) secondHeight else firstHeight
    val aboveUpper = upperY - upperHeight - gap
    val belowLower = lowerY + gap
    val upper = (if (aboveUpper < 0f) upperY + gap else aboveUpper)
        .coerceIn(0f, (plotHeight - upperHeight).coerceAtLeast(0f))
    val lower = (if (belowLower + lowerHeight > plotHeight) lowerY - lowerHeight - gap else belowLower)
        .coerceIn(0f, (plotHeight - lowerHeight).coerceAtLeast(0f))
    val positions = if (lower >= upper + upperHeight + gap) upper to lower else {
        val blockHeight = upperHeight + gap + lowerHeight
        val desiredTop = when {
            belowLower + lowerHeight > plotHeight -> lowerY - gap - blockHeight
            aboveUpper < 0f -> upperY + gap
            else -> (upperY + lowerY - blockHeight) / 2f
        }
        val top = desiredTop.coerceIn(0f, (plotHeight - blockHeight).coerceAtLeast(0f))
        top to top + upperHeight + gap
    }
    return if (firstAbove) positions else positions.second to positions.first
}
