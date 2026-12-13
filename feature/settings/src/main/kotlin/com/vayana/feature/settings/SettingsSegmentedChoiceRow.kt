package com.vayana.feature.settings

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import com.vayana.core.datastore.settings.ChoiceSetting
import com.vayana.core.datastore.settings.Setting
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.vayanaSpring
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.SegmentedControlTokens
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** YATA-style sliding pills, with scrollable labels rather than clipped translations. */
@Composable
internal fun SettingsSegmentedChoiceRow(
    setting: ChoiceSetting<*>,
    value: Any,
    onUpdate: (Setting<Any>, Any) -> Unit,
    onReset: (Setting<out Any>) -> Unit,
    customFontActive: Boolean = false,
) {
    val resources = LocalResources.current
    val configuration = LocalConfiguration.current
    val labels = remember(setting, resources, configuration) {
        setting.options.map { resources.getString(it.labelRes) }
    }
    Column(
        Modifier.fillMaxWidth().testTag("settings-segment-row-${setting.key}").padding(Paddings.card),
        verticalArrangement = Arrangement.spacedBy(Spacing.sm),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(setting.titleRes), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            if (value != setting.defaultValue || customFontActive) {
                TextButton(onClick = {
                    if (customFontActive) onUpdate(setting.asAny(), setting.defaultValue) else onReset(setting)
                }) { Text(stringResource(R.string.settings_reset_default)) }
            }
        }
        setting.subtitleRes?.let {
            Text(stringResource(it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        SettingsChoiceTabs(
            labels = labels,
            selectedIndex = if (customFontActive) -1 else setting.options.indexOfFirst { it.value == value },
            onSelected = { onUpdate(setting.asAny(), setting.options[it].value) },
            testTag = "settings-segments-${setting.key}",
        )
    }
}

/** Also used by non-registry choices such as automatic backup frequency. */
@Composable
internal fun SettingsChoiceTabs(
    labels: List<String>,
    selectedIndex: Int,
    onSelected: (Int) -> Unit,
    testTag: String,
) {
    require(labels.size in 2..4)
    val style = MaterialTheme.typography.labelLarge
    val density = LocalDensity.current
    val direction = LocalLayoutDirection.current
    val measurer = rememberTextMeasurer()
    val sizes = remember(labels, style, density, direction, measurer) {
        labels.map { measurer.measure(AnnotatedString(it), style = style, maxLines = 1, softWrap = false).size }
    }
    val inset = SegmentedControlTokens.trackInset
    val labelPadding = SegmentedControlTokens.labelHorizontalPadding
    val minWidth = maxOf(Sizes.touchTarget, with(density) { sizes.maxOf { it.width }.toDp() } + labelPadding * 2)
    val eink = LocalDisplayProfile.current == DisplayProfile.E_INK
    // E-ink keeps the full touch target; elsewhere the track is compact and still grows with large text.
    val height = maxOf(
        if (eink) Sizes.touchTargetEink + inset * 2 else SegmentedControlTokens.trackHeight,
        with(density) { sizes.maxOf { it.height }.toDp() } + (SegmentedControlTokens.labelVerticalPadding + inset) * 2,
    )
    val scroll = rememberScrollState()
    val index = selectedIndex
    val shape = RoundedCornerShape(percent = 50)

    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val slot = maxOf((maxWidth - inset * 2) / labels.size, minWidth)
        val trackWidth = slot * labels.size + inset * 2
        val offset = animateDpAsState(
            targetValue = slot * index.coerceAtLeast(0),
            animationSpec = vayanaSpring(Spring.DampingRatioNoBouncy, Spring.StiffnessMediumLow),
            label = "settingsSegmentIndicator",
        )
        LaunchedEffect(index, slot, maxWidth, density, direction) {
            if (index < 0 || trackWidth <= maxWidth) return@LaunchedEffect
            withFrameNanos { }
            val start = with(density) { (slot * index).roundToPx() }
            val end = with(density) { (slot * (index + 1) + inset * 2).roundToPx() }
            val viewport = with(density) { maxWidth.roundToPx() }
            when {
                start < scroll.value -> scroll.scrollTo(start)
                end > scroll.value + viewport -> scroll.scrollTo(end - viewport)
            }
        }
        Box(Modifier.fillMaxWidth().clip(shape).horizontalScroll(scroll)) {
            Box(
                Modifier.width(trackWidth).height(height).clip(shape)
                    .background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(inset)
                    .selectableGroup().testTag(testTag),
            ) {
                if (index >= 0) {
                    Box(
                        // Reading animation state in placement avoids recomposing the labels every frame.
                        Modifier.offset { IntOffset(offset.value.roundToPx(), 0) }.width(slot).fillMaxHeight()
                            .then(if (eink) Modifier else Modifier.shadow(SegmentedControlTokens.selectedElevation, shape))
                            .background(MaterialTheme.colorScheme.surface, shape),
                    )
                }
                Row(Modifier.fillMaxSize()) {
                    labels.forEachIndexed { i, label ->
                        key(i) {
                            Box(
                                Modifier.width(slot).fillMaxHeight().clip(shape)
                                    .selectable(selected = i == index, role = Role.RadioButton, onClick = {
                                        if (i != index) onSelected(i)
                                    }).padding(horizontal = labelPadding),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    label, style = style, maxLines = 1, textAlign = TextAlign.Center,
                                    color = if (i == index) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
