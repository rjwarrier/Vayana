package com.vayana.feature.library

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import androidx.core.content.ContextCompat
import com.vayana.core.resources.R
import java.io.File
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Draws one of the six year-in-books layouts designed on the "Vayana widgets" canvas: three story cards
 * (cover wall, stats, shelf) and three square cards (mosaic, number+list, month-by-month timeline). Every
 * layout draws its own fixed palette ([LibraryShareLayout.palette]) rather than taking a theme, matching
 * how each was designed as one intentional look.
 */
internal fun renderYearInBooksCard(
    context: Context,
    layout: LibraryShareLayout,
    snapshot: YearInBooksSnapshot,
    copy: YearInBooksShareCopy,
    fonts: LibraryShareFonts,
    /** Draws the same design-space layout into a smaller bitmap; previews use < 1, the shared image always 1. */
    scale: Float = 1f,
    /** Real covers by book id; a book without one (or with covers turned off) keeps its flat colour cover. */
    covers: Map<Long, YearCover> = emptyMap(),
): Bitmap {
    val format = layout.format
    val s = scale.coerceIn(0.1f, 1f)
    val width = (format.width * s).roundToInt().coerceAtLeast(1)
    val height = (format.height * s).roundToInt().coerceAtLeast(1)
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    if (s < 1f) canvas.scale(width.toFloat() / format.width, height.toFloat() / format.height)
    val palette = layout.palette
    canvas.drawColor(palette.background)
    val painter = YearPainter(canvas, palette, fonts, covers)
    when (layout) {
        LibraryShareLayout.WALL -> painter.drawWall(context, snapshot, copy)
        LibraryShareLayout.STATS -> painter.drawStats(context, snapshot, copy)
        LibraryShareLayout.SHELF -> painter.drawShelf(context, snapshot, copy)
        LibraryShareLayout.MOSAIC -> painter.drawMosaic(context, snapshot, copy)
        LibraryShareLayout.LIST -> painter.drawList(context, snapshot, copy)
        LibraryShareLayout.TIMELINE -> painter.drawTimeline(context, snapshot, copy)
    }
    return bitmap
}

/** A book's real cover, decoded small for the card, and its overall colour (with readable text on it) for spines. */
internal class YearCover(val bitmap: Bitmap, val color: Int, val onColor: Int)

/** Layouts that draw each book's cover (or, on the shelf, its colour); the rest have nowhere to put one. */
internal val LibraryShareLayout.usesCovers: Boolean get() = when (this) {
    LibraryShareLayout.WALL, LibraryShareLayout.SHELF, LibraryShareLayout.MOSAIC, LibraryShareLayout.TIMELINE -> true
    LibraryShareLayout.STATS, LibraryShareLayout.LIST -> false
}

/**
 * Decodes each book's cover no taller than [maxHeight] px (enough for the largest cell, the mosaic's 270px) as
 * opaque RGB_565, so a long year of covers stays a few MB. Books whose file is missing or unreadable are left out.
 */
internal fun loadYearCovers(books: List<YearBook>, maxHeight: Int = 300): Map<Long, YearCover> {
    val covers = LinkedHashMap<Long, YearCover>()
    for (book in books) {
        val path = book.coverPath ?: continue
        val cover = runCatching { decodeYearCover(path, maxHeight) }.getOrNull() ?: continue
        covers[book.id] = cover
    }
    return covers
}

private fun decodeYearCover(path: String, maxHeight: Int): YearCover? {
    val file = File(path)
    if (!file.isFile) return null
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (bounds.outHeight / (sample * 2) >= maxHeight) sample *= 2
    val decoded = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply {
        inSampleSize = sample
        inPreferredConfig = Bitmap.Config.RGB_565
    }) ?: return null
    val bitmap = if (decoded.height > maxHeight) {
        val width = (decoded.width * maxHeight.toFloat() / decoded.height).toInt().coerceAtLeast(1)
        Bitmap.createScaledBitmap(decoded, width, maxHeight, true).also { if (it !== decoded) decoded.recycle() }
    } else {
        decoded
    }
    val average = Bitmap.createScaledBitmap(bitmap, 1, 1, true).let { pixel ->
        pixel.getPixel(0, 0).also { if (pixel !== bitmap) pixel.recycle() }
    }
    val color = average or (0xFF shl 24)
    val luminance = (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color)) / 255
    val onColor = if (luminance > 0.6) 0xFF1A1A1A.toInt() else 0xFFF5F0E8.toInt()
    return YearCover(bitmap, color, onColor)
}

/** Localised strings a layout may need; a layout only reads the fields it draws. */
internal data class YearInBooksShareCopy(
    val eyebrowWall: String,
    val eyebrowStats: String,
    val eyebrowShelf: String,
    val eyebrowMosaic: String,
    val eyebrowTimeline: String,
    val booksHeadline: String,
    val shelvedHeadlinePrefix: String,
    val shelvedHeadlineWord: String,
    val booksReadThisYear: String,
    val booksReadLabel: String,
    val toGoal: String,
    val ofGoal: String,
    val pagesLabel: String,
    val hoursLabel: String,
    val longestLabel: String,
    val mostReadLabel: String,
    val booksByMonthLabel: String,
    val aboutAPageAverage: String,
    val aboutAnHourAverage: String,
    val readInYear: String,
    val booksStartToFinish: String,
    val tagline: String,
    val unknownAuthor: String,
    val monthAbbreviations: List<String>,
)

private val NumberFormatter = NumberFormat.getIntegerInstance(Locale.US)
private fun Int.formatted(): String = NumberFormatter.format(this)

/** Everything one layout function needs to draw text and shapes without re-threading paint state by hand. */
private class YearPainter(
    val canvas: Canvas,
    val palette: YearSharePalette,
    fonts: LibraryShareFonts,
    val covers: Map<Long, YearCover>,
) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val srcRect = Rect()
    val serifBold: Typeface = Typeface.create(fonts.serif, Typeface.BOLD)
    val serif: Typeface = fonts.serif
    val sansBold: Typeface = Typeface.create(fonts.sans, Typeface.BOLD)
    val sans: Typeface = fonts.sans
    private val path = Path()
    private val scratchRect = RectF()
    private var markLoaded = false
    private var markDrawable: Drawable? = null

    /** Inflated once per render and re-tinted per use, instead of once for every filler tile. */
    fun mark(context: Context): Drawable? {
        if (!markLoaded) {
            markLoaded = true
            markDrawable = runCatching { ContextCompat.getDrawable(context, R.drawable.ic_vayana_mark) }.getOrNull()?.mutate()
        }
        return markDrawable
    }

    fun rect(left: Float, top: Float, right: Float, bottom: Float): RectF = scratchRect.apply { set(left, top, right, bottom) }

    /** The CSS "4px 8px 8px 4px" corners every cover and goal tile shares. */
    fun coverPath(rect: RectF): Path = path.apply { reset(); addRoundRect(rect, CoverRadii, Path.Direction.CW) }

    fun text(
        value: String, x: Float, y: Float, size: Float, color: Int, typeface: Typeface,
        align: Paint.Align = Paint.Align.LEFT, letterSpacing: Float = 0f, alpha: Int = 255, italic: Boolean = false,
    ) {
        paint.reset(); paint.isAntiAlias = true
        paint.color = color; paint.alpha = alpha; paint.textSize = size; paint.typeface = typeface
        paint.textAlign = align; paint.letterSpacing = letterSpacing
        if (italic) paint.textSkewX = -0.2f
        canvas.drawText(value, x, y, paint)
    }

    fun measure(value: String, size: Float, typeface: Typeface, letterSpacing: Float = 0f): Float {
        paint.reset(); paint.textSize = size; paint.typeface = typeface; paint.letterSpacing = letterSpacing
        return paint.measureText(value)
    }

    fun ellipsize(value: String, size: Float, typeface: Typeface, maxWidth: Float): String {
        if (measure(value, size, typeface) <= maxWidth) return value
        // Binary search for the longest prefix that still fits with the ellipsis: O(log n) measures, not O(n).
        var low = 1
        var high = value.length - 1
        while (low < high) {
            val mid = (low + high + 1) ushr 1
            if (measure(value.substring(0, mid) + "…", size, typeface) <= maxWidth) low = mid else high = mid - 1
        }
        var end = low.coerceAtLeast(1)
        if (end < value.length && Character.isHighSurrogate(value[end - 1])) end--
        return value.substring(0, end.coerceAtLeast(1)).trimEnd() + "…"
    }

    /** Greedy word-wrap up to [maxLines]; ellipsizes the last line if text remains unfit. */
    fun wrap(value: String, size: Float, typeface: Typeface, maxWidth: Float, maxLines: Int): List<String> {
        val words = value.split(" ").filter { it.isNotEmpty() }
        if (words.isEmpty()) return emptyList()
        val lines = mutableListOf<String>()
        var i = 0
        while (i < words.size && lines.size < maxLines) {
            var line = words[i]; i++
            while (i < words.size) {
                val candidate = "$line ${words[i]}"
                if (measure(candidate, size, typeface) <= maxWidth) { line = candidate; i++ } else break
            }
            lines += line
        }
        if (i < words.size) {
            val leftover = lines.last() + " " + words[i]
            lines[lines.size - 1] = ellipsize(leftover, size, typeface, maxWidth)
        }
        return lines
    }

    fun line(x0: Float, y0: Float, x1: Float, y1: Float, color: Int, strokeWidth: Float, alpha: Int = 255) {
        paint.reset(); paint.isAntiAlias = true
        paint.color = color; paint.alpha = alpha; paint.strokeWidth = strokeWidth; paint.style = Paint.Style.STROKE
        canvas.drawLine(x0, y0, x1, y1, paint)
    }

    fun fillRect(rect: RectF, color: Int, alpha: Int = 255) {
        paint.reset(); paint.isAntiAlias = true
        paint.color = color; paint.alpha = alpha; paint.style = Paint.Style.FILL
        canvas.drawRect(rect, paint)
    }

    fun fillRoundRect(rect: RectF, color: Int, radius: Float, alpha: Int = 255) {
        paint.reset(); paint.isAntiAlias = true
        paint.color = color; paint.alpha = alpha; paint.style = Paint.Style.FILL
        canvas.drawRoundRect(rect, radius, radius, paint)
    }

    /** The book's flat colour cover: a rounded card (CSS "4px 8px 8px 4px") with a wrapped title and the author beneath a hairline. */
    fun coverCard(
        rect: RectF, book: YearBook, titleSize: Float, authorSize: Float, maxTitleLines: Int, padding: Float,
        unknownAuthor: String,
    ) {
        val path = coverPath(rect)
        covers[book.id]?.let { cover ->
            drawCoverImage(path, rect, cover.bitmap)
            return
        }
        val (bg, fg) = YearBookCoverColors[book.colorIndex]
        paint.reset(); paint.isAntiAlias = true; paint.color = bg; paint.style = Paint.Style.FILL
        canvas.drawPath(path, paint)
        canvas.save(); canvas.clipPath(path)
        val innerLeft = rect.left + padding
        val innerRight = rect.right - padding
        val innerWidth = (innerRight - innerLeft).coerceAtLeast(1f)
        val lines = wrap(book.title, titleSize, serifBold, innerWidth, maxTitleLines)
        var ty = rect.top + padding + titleSize * 0.85f
        for (titleLine in lines) {
            if (ty <= rect.bottom - padding) text(titleLine, innerLeft, ty, titleSize, fg, serifBold)
            ty += titleSize * 1.14f
        }
        val authorY = rect.bottom - padding
        line(innerLeft, authorY - authorSize - 7f, innerRight, authorY - authorSize - 7f, fg, 1f, alpha = 130)
        val author = ellipsize((book.author?.trim()?.takeIf(String::isNotEmpty) ?: unknownAuthor).uppercase(Locale.getDefault()),
            authorSize, sansBold, innerWidth)
        text(author, innerLeft, authorY, authorSize, fg, sansBold, letterSpacing = 0.05f)
        canvas.restore()
    }

    /** The real cover, centre-cropped to fill [rect] inside [path], with a hairline edge so pale covers stay distinct. */
    private fun drawCoverImage(path: Path, rect: RectF, bitmap: Bitmap) {
        val targetRatio = rect.width() / rect.height()
        val sourceRatio = bitmap.width.toFloat() / bitmap.height
        if (sourceRatio > targetRatio) {
            val width = (bitmap.height * targetRatio).toInt().coerceAtLeast(1)
            val left = (bitmap.width - width) / 2
            srcRect.set(left, 0, left + width, bitmap.height)
        } else {
            val height = (bitmap.width / targetRatio).toInt().coerceAtLeast(1)
            val top = (bitmap.height - height) / 2
            srcRect.set(0, top, bitmap.width, top + height)
        }
        canvas.save(); canvas.clipPath(path)
        paint.reset(); paint.isAntiAlias = true; paint.isFilterBitmap = true
        canvas.drawBitmap(bitmap, srcRect, rect, paint)
        canvas.restore()
        paint.reset(); paint.isAntiAlias = true; paint.style = Paint.Style.STROKE; paint.strokeWidth = 1.5f
        paint.color = Color.BLACK; paint.alpha = 40
        canvas.drawPath(path, paint)
    }

    fun fillerTile(context: Context, rect: RectF) {
        fillRoundRect(rect, palette.cardBackground, 4f)
        val glyph = mark(context) ?: return
        glyph.setTint(palette.accent)
        val size = (minOf(rect.width(), rect.height()) * 0.36f).toInt().coerceAtLeast(1)
        val left = (rect.centerX() - size / 2f).toInt()
        val top = (rect.centerY() - size / 2f).toInt()
        glyph.setBounds(left, top, left + size, top + size)
        glyph.alpha = 190
        glyph.draw(canvas)
    }

    fun goalTile(rect: RectF, remaining: Int, toGoal: String) {
        val path = coverPath(rect)
        paint.reset(); paint.isAntiAlias = true; paint.color = palette.line; paint.style = Paint.Style.STROKE
        paint.strokeWidth = 2f
        paint.pathEffect = GoalTileDash
        canvas.drawPath(path, paint)
        val numberSize = minOf(rect.width(), rect.height()) * 0.32f
        text(remaining.formatted(), rect.centerX(), rect.centerY() - 2f, numberSize, palette.accent, serifBold,
            align = Paint.Align.CENTER)
        text(toGoal.uppercase(Locale.getDefault()), rect.centerX(), rect.centerY() + numberSize * 0.46f + 14f,
            13f, palette.muted, sansBold, align = Paint.Align.CENTER, letterSpacing = 0.05f)
    }

    fun vayanaMark(context: Context, left: Float, top: Float, size: Int, color: Int): Float {
        val glyph = mark(context) ?: return 0f
        glyph.setTint(color)
        glyph.alpha = 255
        glyph.setBounds(left.toInt(), top.toInt(), left.toInt() + size, top.toInt() + size)
        glyph.draw(canvas)
        return size.toFloat()
    }

    /** The Vayana wordmark, tagline and a hairline above them, as every mockup's footer. */
    fun footer(context: Context, left: Float, right: Float, y: Float, tagline: String, iconSize: Int = 56) {
        line(left, y, right, y, palette.line, 1f)
        val top = y + 24f
        vayanaMark(context, left, top, iconSize, palette.accent)
        val textX = left + iconSize + 16f
        text("Vayana", textX, top + iconSize * 0.52f, iconSize * 0.52f, palette.ink, serifBold)
        text(tagline, textX, top + iconSize * 0.52f + iconSize * 0.3f, iconSize * 0.27f, palette.muted, sansBold)
    }

    fun eyebrow(value: String, x: Float, y: Float, align: Paint.Align = Paint.Align.LEFT) =
        text(value.uppercase(Locale.getDefault()), x, y, 22f, palette.accent, sansBold, align, letterSpacing = 0.12f)
}

private val CoverRadii = floatArrayOf(4f, 4f, 8f, 8f, 8f, 8f, 4f, 4f)
private val GoalTileDash = DashPathEffect(floatArrayOf(8f, 7f), 0f)

private const val StoryLeft = 80f
private const val StoryRight = 1080f - 80f
private const val StoryFooterY = 1810f
private const val SquareLeft = 72f
private const val SquareRight = 1080f - 72f
private const val SquareFooterY = 996f

// ---- Story · Cover wall ------------------------------------------------------------------------------------

private fun YearPainter.drawWall(context: Context, snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy) {
    val left = StoryLeft; val right = StoryRight
    eyebrow(copy.eyebrowWall, left, 155f)
    text("${snapshot.bookCount.formatted()} ${copy.booksHeadline}.", left, 290f, 96f, palette.ink, serifBold)
    text(yearSubtitle(copy, snapshot), left, 334f, 26f, palette.ink, serif)

    val columns = 5
    val rows = 4
    val cellWidth = 168f
    val cellHeight = 252f
    val gap = 20f
    val gridTop = 400f
    val (slots, _) = yearGridSlots(snapshot.books, columns, rows, snapshot.goalRemaining)
    slots.forEachIndexed { index, slot ->
        val col = index % columns; val rowIndex = index / columns
        val x = left + col * (cellWidth + gap)
        val y = gridTop + rowIndex * (cellHeight + gap)
        val rect = RectF(x, y, x + cellWidth, y + cellHeight)
        when (slot) {
            is YearGridSlot.BookSlot -> coverCard(rect, slot.book, 20f, 11f, 4, 14f, copy.unknownAuthor)
            is YearGridSlot.GoalSlot -> goalTile(rect, slot.remaining, copy.toGoal)
            YearGridSlot.FillerSlot -> fillerTile(context, rect)
        }
    }
    footer(context, left, right, StoryFooterY, copy.tagline)
}

private fun yearSubtitle(copy: YearInBooksShareCopy, snapshot: YearInBooksSnapshot): String {
    val hours = "${snapshot.totalHours} ${copy.hoursLabel}"
    return if (snapshot.pagesKnown) "${snapshot.totalPages.formatted()} ${copy.pagesLabel} · $hours" else hours
}

// ---- Story · Stats -------------------------------------------------------------------------------------------

private fun YearPainter.drawStats(context: Context, snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy) {
    val left = StoryLeft; val right = StoryRight
    eyebrow(copy.eyebrowStats, left, 155f)

    val bigY = 480f
    text(snapshot.bookCount.formatted(), left, bigY, 220f, palette.ink, serifBold)
    text(copy.booksReadThisYear, left, bigY + 46f, 30f, palette.ink, serif)

    val ringBox = RectF(right - 240f, 240f, right, 480f)
    drawGoalRing(ringBox, snapshot)

    val cardTop = 700f
    val cardGap = 20f
    val cardWidth = (right - left - cardGap) / 2f
    val cardHeight = 180f
    data class Stat(val label: String, val value: String, val caption: String)
    val stats = buildList {
        add(Stat(copy.pagesLabel.uppercase(Locale.getDefault()),
            if (snapshot.pagesKnown) snapshot.totalPages.formatted() else "—", copy.aboutAPageAverage))
        add(Stat(copy.hoursLabel.uppercase(Locale.getDefault()), snapshot.totalHours.formatted(), copy.aboutAnHourAverage))
        add(Stat(copy.longestLabel.uppercase(Locale.getDefault()), snapshot.longestBook?.title ?: "—",
            snapshot.longestBook?.pageCount?.let { "${it.formatted()} ${copy.pagesLabel}" } ?: ""))
        add(Stat(copy.mostReadLabel.uppercase(Locale.getDefault()), snapshot.mostReadAuthor?.first ?: "—",
            snapshot.mostReadAuthor?.second?.let { "$it ${copy.booksHeadline}" } ?: ""))
    }
    stats.forEachIndexed { index, stat ->
        val col = index % 2; val rowIndex = index / 2
        val x = left + col * (cardWidth + cardGap)
        val y = cardTop + rowIndex * (cardHeight + cardGap)
        val rect = RectF(x, y, x + cardWidth, y + cardHeight)
        fillRoundRect(rect, palette.cardBackground, 28f)
        text(stat.label, x + 30f, y + 48f, 17f, palette.muted, sansBold, letterSpacing = 0.09f)
        val valueText = ellipsize(stat.value, 40f, serifBold, cardWidth - 60f)
        text(valueText, x + 30f, y + 102f, 40f, palette.ink, serifBold)
        if (stat.caption.isNotEmpty()) text(stat.caption, x + 30f, y + 135f, 20f, palette.muted, serif)
    }

    val monthTop = 1300f
    text(copy.booksByMonthLabel.uppercase(Locale.getDefault()), left, monthTop, 17f, palette.muted, sansBold, letterSpacing = 0.09f)
    val months = snapshot.monthly
    val slotWidth = (right - left) / 12f
    val maxCells = months.maxOf { it.size }.coerceAtLeast(1)
    val chipArea = 150f
    val chipSize = (chipArea / maxCells.coerceAtMost(6) - 8f).coerceIn(10f, 44f)
    months.forEachIndexed { index, monthBooks ->
        val columnCenter = left + index * slotWidth + slotWidth / 2f
        var y = monthTop + 30f + chipArea
        monthBooks.take(6).forEach { _ ->
            y -= chipSize + 8f
            fillRoundRect(rect(columnCenter - chipSize / 2f, y, columnCenter + chipSize / 2f, y + chipSize), palette.accent, chipSize * 0.27f)
        }
        val labelColor = if (monthBooks.isNotEmpty()) palette.ink else palette.muted
        text(copy.monthAbbreviations[index].take(1), columnCenter, monthTop + 30f + chipArea + 30f, 16f, labelColor, sansBold, Paint.Align.CENTER)
    }

    footer(context, left, right, StoryFooterY, copy.tagline)
}

private fun YearPainter.drawGoalRing(box: RectF, snapshot: YearInBooksSnapshot) {
    val segments = snapshot.goalDenominator.coerceIn(1, 36)
    val filled = (snapshot.goalFraction * segments).toInt().coerceIn(0, segments)
    val step = 360f / segments
    val radius = box.width() / 2f * 0.853f
    val cx = box.centerX(); val cy = box.centerY()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = 22f; strokeCap = Paint.Cap.ROUND
    }
    val arcBox = RectF(cx - radius, cy - radius, cx + radius, cy + radius)
    val sweep = (step - 8f).coerceAtLeast(1f)
    for (i in 0 until segments) {
        paint.color = if (i < filled) palette.accent else palette.line
        canvas.drawArc(arcBox, i * step + 4f - 90f, sweep, false, paint)
    }
    val percent = (snapshot.bookCount.toFloat() / snapshot.goalDenominator * 100).toInt().coerceIn(0, 999)
    text("$percent%", cx, cy + 6f, 54f, palette.ink, serifBold, Paint.Align.CENTER)
    if (snapshot.goal > 0) {
        text("OF ${snapshot.goal} GOAL", cx, cy + 36f, 15f, palette.muted, sansBold, Paint.Align.CENTER, letterSpacing = 0.07f)
    }
}

// ---- Story · Shelf ---------------------------------------------------------------------------------------------

private fun YearPainter.drawShelf(context: Context, snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy) {
    val left = StoryLeft; val right = StoryRight
    eyebrow(copy.eyebrowShelf, left, 155f)
    val headlineY = 258f
    val prefixWidth = measure(copy.shelvedHeadlinePrefix + " ", 76f, serifBold)
    text(copy.shelvedHeadlinePrefix, left, headlineY, 76f, palette.ink, serifBold)
    text(copy.shelvedHeadlineWord, left + prefixWidth, headlineY, 76f, palette.accent, serifBold, italic = true)
    text(yearStatsLine(copy, snapshot), left, headlineY + 48f, 26f, palette.ink, serif)

    val (rows, _) = yearShelfRows(snapshot.books, maxRows = 3, shelfWidth = right - left - 24f)
    val shelfAreaTop = 440f
    val shelfGap = 44f
    val shelfHeight = 340f
    rows.forEachIndexed { rowIndex, books ->
        val shelfTop = shelfAreaTop + rowIndex * (shelfHeight + shelfGap)
        var x = left + 12f
        books.forEach { packed ->
            val spineBottom = shelfTop + shelfHeight
            val rect = RectF(x, spineBottom - packed.height, x + packed.width, spineBottom)
            drawSpine(rect, packed)
            x += packed.width + 6f
        }
        fillRoundRect(RectF(left, shelfTop + shelfHeight, right, shelfTop + shelfHeight + 14f), palette.line, 3f)
    }
    footer(context, left, right, StoryFooterY, copy.tagline)
}

private fun yearStatsLine(copy: YearInBooksShareCopy, snapshot: YearInBooksSnapshot): String {
    val base = "${snapshot.bookCount.formatted()} ${copy.booksHeadline} · ${snapshot.totalHours.formatted()} ${copy.hoursLabel}"
    return if (snapshot.pagesKnown) "${snapshot.bookCount.formatted()} ${copy.booksHeadline} · ${snapshot.totalPages.formatted()} ${copy.pagesLabel} · ${snapshot.totalHours.formatted()} ${copy.hoursLabel}" else base
}

/** The spine's title reads top-to-bottom: rotate 90° clockwise about a point near the spine's top and draw it horizontally. */
private fun YearPainter.drawSpine(rect: RectF, packed: YearPackedBook) {
    // With covers on, a spine takes its cover's own colour, so the shelf reads as these books.
    val (bg, fg) = covers[packed.book.id]?.let { it.color to it.onColor } ?: YearBookCoverColors[packed.book.colorIndex]
    fillRoundRect(rect, bg, 3f)
    canvas.save()
    val pivotX = rect.centerX() - packed.titleSize * 0.15f
    val pivotY = rect.top + 16f
    canvas.rotate(90f, pivotX, pivotY)
    val maxLength = packed.titleHeight.coerceAtLeast(20f)
    val display = ellipsize(packed.book.title, packed.titleSize, serifBold, maxLength)
    text(display, pivotX, pivotY, packed.titleSize, fg, serifBold)
    canvas.restore()
    val number = "%02d".format(packed.book.order)
    text(number, rect.centerX(), rect.bottom - 14f, 12f, fg, sans, Paint.Align.CENTER, alpha = 200)
}

// ---- Square · Mosaic -----------------------------------------------------------------------------------------

private fun YearPainter.drawMosaic(context: Context, snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy) {
    val columns = 5; val rows = 4
    val cellWidth = 1080f / columns
    val cellHeight = 1080f / rows
    val (slots, _) = yearGridSlots(snapshot.books, columns, rows, 0)
    slots.forEachIndexed { index, slot ->
        val col = index % columns; val rowIndex = index / columns
        val rect = RectF(col * cellWidth, rowIndex * cellHeight, (col + 1) * cellWidth, (rowIndex + 1) * cellHeight)
        when (slot) {
            is YearGridSlot.BookSlot -> coverCard(rect, slot.book, 24f, 12f, 4, 18f, copy.unknownAuthor)
            else -> fillerTile(context, rect)
        }
    }
    val overlayTop = 330f; val overlayBottom = 750f
    fillRect(RectF(0f, overlayTop, 1080f, overlayBottom), palette.background, alpha = 240)
    val left = 80f
    eyebrow(copy.eyebrowMosaic, left, overlayTop + 56f)
    val numberSize = 110f
    text(snapshot.bookCount.formatted(), left, overlayTop + 56f + 118f, numberSize, palette.ink, serifBold)
    val numberWidth = measure(snapshot.bookCount.formatted(), numberSize, serifBold)
    val detailX = left + numberWidth + 28f
    text(copy.booksReadLabel, detailX, overlayTop + 56f + 92f, 26f, palette.ink, serif)
    text(yearSubtitle(copy, snapshot), detailX, overlayTop + 56f + 92f + 32f, 22f, palette.muted, serif)
    text("Vayana · ${copy.tagline}", left, overlayBottom - 40f, 16f, palette.muted, sansBold)
}

// ---- Square · Number + list ----------------------------------------------------------------------------------

private fun YearPainter.drawList(context: Context, snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy) {
    val left = SquareLeft; val right = SquareRight
    val columnLeft = left; val columnWidth = 330f
    eyebrow(copy.readInYear, columnLeft, 156f)
    text(snapshot.bookCount.formatted(), columnLeft, 300f, 128f, palette.ink, serifBold)
    text(copy.booksStartToFinish, columnLeft, 332f, 26f, palette.ink, serif)

    val segments = snapshot.goalDenominator.coerceIn(1, 30)
    val filled = (snapshot.goalFraction * segments).toInt().coerceIn(0, segments)
    val barTop = 760f
    val barGap = 4f
    val segmentWidth = (columnWidth - barGap * (segments - 1)) / segments
    for (i in 0 until segments) {
        val x = columnLeft + i * (segmentWidth + barGap)
        fillRoundRect(rect(x, barTop, x + segmentWidth, barTop + 28f), if (i < filled) palette.accent else palette.line, 3f)
    }
    val caption = buildString {
        append(snapshot.bookCount.formatted())
        if (snapshot.goal > 0) append(" ${copy.ofGoal} ${snapshot.goal.formatted()}")
        if (snapshot.pagesKnown) append(" · ${snapshot.totalPages.formatted()} ${copy.pagesLabel}")
        append(" · ${snapshot.totalHours.formatted()}${copy.hoursLabel.take(1)}")
    }.uppercase(Locale.getDefault())
    text(caption, columnLeft, barTop + 48f, 16f, palette.muted, sansBold)

    val listLeft = columnLeft + columnWidth + 56f
    line(listLeft - 40f, 156f, listLeft - 40f, 908f, palette.line, 1f)
    val (rows, _) = sampleEvenly(snapshot.books, 26)
    val rowHeight = (908f - 156f) / rows.size.coerceAtLeast(1)
    val numberWidth = measure("00", 14f, sansBold) + 16f
    rows.forEachIndexed { index, book ->
        val y = 180f + index * rowHeight
        text("%02d".format(book.order), listLeft, y, 14f, palette.accent, sansBold)
        val titleText = ellipsize(book.title, 22f, serifBold, 400f)
        text(titleText, listLeft + numberWidth, y, 22f, palette.ink, serifBold)
        val titleWidth = measure("$titleText  ", 22f, serifBold)
        val authorText = ellipsize(book.author?.trim()?.takeIf(String::isNotEmpty) ?: copy.unknownAuthor, 17f, serif,
            right - (listLeft + numberWidth + titleWidth))
        text(authorText, listLeft + numberWidth + titleWidth, y, 17f, palette.muted, serif)
    }
    footer(context, left, right, SquareFooterY, copy.tagline, iconSize = 48)
}

// ---- Square · Month by month -----------------------------------------------------------------------------------

private fun YearPainter.drawTimeline(context: Context, snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy) {
    val left = SquareLeft; val right = SquareRight
    eyebrow(copy.eyebrowTimeline, left, 102f)
    text("${snapshot.bookCount.formatted()} ${copy.booksHeadline}.", left, 200f, 72f, palette.ink, serifBold)
    val statsX = right
    val hoursText = "${snapshot.totalHours.formatted()} ${copy.hoursLabel}"
    if (snapshot.pagesKnown) {
        text("${snapshot.totalPages.formatted()} ${copy.pagesLabel}", statsX, 110f, 18f, palette.muted, sans, Paint.Align.RIGHT)
        text(hoursText, statsX, 141f, 18f, palette.muted, sans, Paint.Align.RIGHT)
    } else {
        text(hoursText, statsX, 125f, 18f, palette.muted, sans, Paint.Align.RIGHT)
    }

    val columnWidth = (right - left) / 12f
    val baselineY = 920f
    val areaTop = 460f
    line(left, baselineY, right, baselineY, palette.line, 2f)
    snapshot.monthly.forEachIndexed { index, monthBooks ->
        val columnCenter = left + index * columnWidth + columnWidth / 2f
        val (shown, overflow) = yearMonthSlots(monthBooks, perMonth = 4)
        var y = baselineY - 10f
        val chipWidth = 68f; val chipHeight = 102f; val chipGap = 10f
        if (overflow > 0) {
            y -= chipHeight
            val rect = RectF(columnCenter - chipWidth / 2f, y, columnCenter + chipWidth / 2f, y + chipHeight)
            fillRoundRect(rect, palette.cardBackground, 6f)
            text("+$overflow", columnCenter, rect.centerY() + 7f, 18f, palette.accent, serifBold, Paint.Align.CENTER)
            y -= chipGap
        }
        shown.forEach { book ->
            y -= chipHeight
            val rect = RectF(columnCenter - chipWidth / 2f, y, columnCenter + chipWidth / 2f, y + chipHeight)
            if (y >= areaTop) coverCard(rect, book, 11f, 7f, 3, 7f, copy.unknownAuthor)
            y -= chipGap
        }
        val labelColor = if (monthBooks.isNotEmpty()) palette.ink else palette.muted
        text(copy.monthAbbreviations[index].uppercase(Locale.getDefault()), columnCenter, baselineY + 34f, 15f, labelColor,
            sansBold, Paint.Align.CENTER)
    }
    footer(context, left, right, SquareFooterY, copy.tagline, iconSize = 48)
}
