# Settings rearrangement guide

Use this guide when reorganizing an app's settings for another app or phone. Keep the organizing principles consistent, but choose the categories, section names, controls and visual details to suit that app and device.

**Purpose → category → individual setting** is the organizing model. First decide where settings belong, then choose how related rows should look. The examples below describe Vayana and Yaja; neither app's exact structure is a template that every app must copy.

Last updated: 8 December 2026.

## 1. Inventory the settings before changing the UI

List every existing setting, action and linked configuration page. Record its current storage key, identifier, destination, default, dependencies and reset behavior. Include controls on secondary pages, such as history retention, automation permissions, custom fonts and diagnostic log retention.

For each item, decide what the user wants to accomplish. Do not derive the grouping from implementation modules or enum order. Preserve existing data and behavior while changing presentation.

Use the planning worksheet at the end of this guide to identify duplicate controls and settings that are missing from search.

## 2. Group categories by user purpose

Put the app's main activity first, followed by personalization, data management and occasional support tasks. The number and names of the sections depend on the app.

Vayana's reading-oriented example:

| Purpose | Categories |
|---|---|
| Reading | Text & fonts, Page appearance, Reading controls, Dictionaries & read aloud |
| Your library | Library & home, Goals & reminders |
| Personalization | Appearance, Language & region, Sharing profile |
| Data & devices | Sync, Backup & restore, Storage & data, Privacy & data |
| Help & app | Help & guides, Diagnostics, About Vayana |

Yaja's journaling-oriented example:

| Purpose | Categories |
|---|---|
| Journaling | Journal experience, Navigation & gestures, Review & insights |
| Personalization | Appearance, Language & region |
| Data & privacy | Privacy & security, Data & recovery, Advanced & integrations |
| Help & app | Help & about Yaja |

These are examples of applying the same principle to different products. A camera, finance app or messaging app should use its own user tasks and vocabulary. Do not add empty categories just to match either example.

## 3. Give each setting one primary home

Move related controls together and remove duplicate editors. Other pages can link to the primary editor when that helps discovery.

| Example of awkward placement | Better primary home |
|---|---|
| App language mixed with theme controls | Language & region |
| Date order and week start on different pages | A shared dates/calendar section |
| Dictionary configuration mixed with font choices | Dictionary or language tools |
| Read-aloud speed and pitch mixed with page gestures | Read-aloud controls |
| Motion preferences mixed with journal behavior | An appropriate appearance or accessibility group |
| History enablement duplicated on a data page and a history page | One history configuration page, linked from data settings |

The destination must fit the app. For example, a reading app may put text size under Reading, while a journal app may put its interface and entry text sizes under Appearance. Do not move a setting merely because another app placed it elsewhere.

## 4. Consolidate related rows without creating a heading for every control

Use a small number of meaningful groups within a category. A heading should explain the relationship between several controls; repeating each row title as a heading adds space without adding meaning.

In Yaja, Appearance initially had separate Theme, Font, UI size, App icon and Motion groups. It was consolidated into three connected groups:

| Yaja example | Controls |
|---|---|
| Style | Theme, colors and app icon |
| Text & display | Font family, text sizes, compact layout and interface size |
| Layout & motion | Capture-button placement and animations |

This is an example of consolidation, not a rule that Appearance must always have three groups. An app with extensive typography or accessibility options may need more groups or dedicated pages. A small app may need fewer.

Apply the same reasoning inside configuration panels. Yaja's color source, intensity and background tint became one connected list instead of separate slider cards. Palette previews and advanced personal-theme tools remained available where their visual detail was useful.

Order frequent adjustments first. Keep dependent controls beside their parent. Place maintenance, advanced configuration and destructive actions lower down. Split a long group when its contents stop sharing a clear purpose, rather than imposing a fixed number of rows.

## 5. Take visual cues from the target phone

Inspect both the phone's Settings home and a detail page after their entrance animations finish. Compare row shapes, spacing, typography, switches, search, light/dark colors and selection feedback.

The reusable pattern is:

- A small heading above a related group.
- Connected rows separated by a narrow gap.
- Larger corners at the group's outer edges and smaller inner corners.
- More space between groups than between related rows.
- Consistent title, summary and trailing-control alignment.
- Category icons where they aid navigation; ordinary setting rows usually need none.

These dimensions worked for Yaja's reference phone:

| Element | Yaja reference value |
|---|---|
| Horizontal page inset | 12 dp |
| Outer row corners | 20 dp |
| Inner row corners | 3 dp |
| Gap between rows | 2 dp |
| Space above group headings | 24 dp |

Treat these as starting values, not universal constants. Adapt them to the phone's visual style, app typography, density and accessibility requirements. Preserve the user's selected app theme and font instead of hard-coding the reference phone's colors or typeface.

Clip pressed and ripple feedback to the same rounded shape as the row. A rounded background alone does not prevent rectangular touch feedback from extending outside it.

## 6. Match the control to the task

| Setting type | Presentation |
|---|---|
| On/off | Full-row toggle with a trailing switch |
| Choice | Current selection below the title; tap to open a selector |
| Numeric adjustment | Current value in the row; tap to open a focused slider or appropriate numeric editor |
| Ordinary text | Current value or summary; tap to open an editor |
| Visual choice | Actual previews with a clear selected state |
| Complex configuration | Dedicated page or panel |
| Action | A clear verb, such as Create backup, Export vault or Test connection |

Use Save and Cancel for draft-based editors. Provide Use default only where the app has a defined reset behavior. Keep any existing credential or authentication flow appropriate to that setting.

Give a full-row switch one accessible toggle target. Its label and trailing switch should not dispatch the same change twice. Ensure text can wrap without pushing the switch or action off the screen.

## 7. Show actual previews for visual choices

For app icons, themes and similar visual choices, users should not have to infer the appearance from a text name.

Yaja's app-icon selector uses a scrollable, adaptive grid with:

- The existing launcher artwork, including its background and foreground.
- A highlighted draft selection and accessible selection semantics.
- Small descriptive labels as supporting information.
- Stable icon IDs and lazy loading of grid items.
- A preview of the current icon in the closed settings row.

Choose the grid density and preview size for the target screen. Respect adaptive-icon padding and masks so previews resemble the launcher result. Keep long names accessible even when captions are shortened visually.

Tapping a preview changes the draft selection. Save forwards a changed selection to the app's existing apply flow; Cancel changes nothing. Retain any existing launcher-change confirmation or restart behavior. Opening a preview must not change the launcher icon.

A preview grid is not necessary for choices whose meaning is primarily textual.

## 8. Make dependencies and busy states explicit

Only show dependent controls when they are relevant. Examples include reminder time when reminders are enabled, header statistics when the full header is shown, custom-font tools when a custom font is selected, and event-text sharing when automation events are enabled.

Keep the saved dependent value when hiding its control. Re-enabling the parent should restore that value rather than resetting it.

Preserve constraints such as navigation-item limits and feature availability. Explain disabled choices where needed. When search targets a hidden dependent setting, lead the user to its visible parent instead of silently changing that parent.

Prevent conflicting data operations. In Yaja, new imports and storage-changing actions are disabled during an import or storage migration, while the existing progress and cancellation controls remain reachable. Choose the exclusion rules from the app's actual data operations, not from a generic list.

## 9. Separate drafts from saved settings

For draft-based editors:

1. Initialize the draft from the current value when opening the editor.
2. Keep changes local until Save.
3. Let Cancel and dismissal leave the saved value untouched.
4. Skip the save callback when the value is unchanged.
5. Preserve ordinary text, selection and numeric drafts across recreation.

Also preserve pending confirmations and their associated destination or item. For example, restoring a storage-change dialog must not lose its pending folder and accidentally substitute internal storage.

Key editors by the item being edited. Yaja's personal-theme name drafts belong to a specific theme slot. A draft from one slot must not appear in another.

Use the app's existing security handling for credential fields rather than applying ordinary draft persistence blindly.

## 10. Avoid unnecessary work while settings change

Keep immediate interaction responsive, but avoid repeating expensive persistence or app-wide updates unnecessarily.

| Situation | Reusable optimization |
|---|---|
| Save pressed with no change | Close the editor without dispatching another write |
| Slider sends many drag updates | Keep drag values locally and commit on release when appropriate |
| Text edited one character at a time | Use a draft and explicit Save instead of persisting each keystroke |
| Search query changes | Reuse the localized settings index; rebuild when its context or language changes |
| Ordinary navigation without a search target | Avoid creating scrolling requesters and effects for every row |
| Connected row shapes are redrawn | Cache paths and invalidate them when geometry or theme changes |

Decide deliberately whether a particular visual control needs a live app-wide preview. Yaja's personal color sliders now commit on release; the slider itself still responds during dragging. Other apps may need local live previews with a separate apply step.

For numeric editors, clamp to the supported range and snap discrete values to the declared step grid before saving. Use sufficient precision for the calculation: a slider can return 11.999999 for an intended 12, which becomes 11 if converted directly to an integer. Continuous sliders should retain their precision. Test both integer and fractional ranges.

Do not trigger writes merely because a screen recomposes or a saved value is displayed.

## 11. Preserve navigation, search and stored data

Keep these implementation rules when moving settings:

- Define purpose, category and section order explicitly.
- Keep stable setting IDs, stored keys and enum values when changing presentation.
- Give every setting a search entry or relevant searchable destination, including secondary configuration pages.
- Open the actual configuration page for results such as history retention, Tasker permissions, shortcodes and app logs.
- Scroll to the matching row, section or visible parent only when a search target requests it.
- Preserve typed search text, recent destinations, scroll position and editor drafts.
- Keep root drawer navigation where appropriate and provide Back for settings subpages.
- Use locale-aware labels and date/time formatting, and refresh localized search entries when the language changes.
- Retain the app's existing storage permissions, migrations, confirmation flows and reset behavior.

Reuse one explicit structure for navigation, search and category resets where the app supports resets. Related pages may link to a primary setting without creating a second editor for it.

## 12. Verify on the target phone

Build an inventory-based check, rather than stopping after a successful compilation.

| Area | What to verify |
|---|---|
| Reachability | Every old setting and secondary page remains reachable; no duplicate primary editor |
| Persistence | A changed value displays correctly and reloads from storage |
| Save/Cancel | Changes save only at the intended point; cancellation and unchanged saves cause no write |
| Numeric values | Bounds, discrete steps, integer conversion and fractional values are correct |
| Draft restoration | Open editors and pending confirmations retain the correct draft and item after recreation |
| Dependencies | Controls appear only when relevant; hiding preserves the saved value |
| Navigation constraints | Optional-item limits, disabled states and Back/drawer behavior remain correct |
| Search | Results open the correct page and reveal the correct control or visible parent |
| Visual choices | Previews match the assets; selection is clear; the last item remains reachable by scrolling |
| Busy operations | Progress and cancellation work; conflicting actions cannot start simultaneously |
| Layout | No clipped text, off-screen switches, rectangular ripple leakage or inaccessible controls |
| Localization | Longer translations, right-to-left layout and locale-dependent summaries remain usable |

Yaja used synthetic 320 dp pages at 1.3× font scale, device screenshots, UI interaction tests and preference round trips in an isolated namespace. These are useful examples, not an exhaustive device matrix. Check the real target phone's density, text size, orientation and light/dark modes as appropriate.

Use synthetic data and isolated preferences for automated tests. Verify system pickers, storage permissions, imports, restores, biometrics and external integrations separately when they are in scope. Record which flows were actually exercised; a verified button callback is not evidence that a full import or restore succeeded.

Do not change a person's live journal, library or storage location just to produce a screenshot or test an unrelated layout adjustment.

## Planning worksheet

### User-facing inventory

| Setting | User purpose | Category | Section | Control type | Current-value summary | Dependency | Reset behavior |
|---|---|---|---|---|---|---|---|
| Example: Interface font | Personalize the app | Appearance | Text & display | Choice | Android default or selected font | None | Restore the default interface font |
| Example: Reminder time | Plan a reading reminder | Goals & reminders | Reminders | Time selector | Selected time in the device's clock format | Reminders enabled | Restore the default reminder time |
| Example: Recently deleted retention | Manage removed books | Library & home | Recently deleted | Choice | Selected retention period | None | Restore the default retention period |
| Example: App icon | Recognize the app | App-specific personalization category | App-appropriate group | Preview grid | Current icon preview and name | Launcher support | Existing default-icon behavior |

### Implementation record

| Setting ID | Existing storage key | Primary editor and search destination | Save/apply timing | Verification |
|---|---|---|---|---|
| Stable identifier | Preserve existing key | One canonical page and row/parent anchor | Immediate toggle, Save, or drag release | Persistence, cancel, no-op and recreation checks |

## Applying this to another app or phone

1. Inventory that app's settings and identify its main user tasks.
2. Inspect the target phone's navigation and row-grouping style.
3. Choose the app's own hierarchy and a small set of meaningful groups.
4. Move controls while preserving keys, values, permissions and existing behavior.
5. Add appropriate editors and previews, then optimize update timing.
6. Audit navigation, search and every old setting against the inventory.
7. Test the relevant device configurations and document both results and untested flows.

Copy the reasoning and interaction principles. Adapt the exact Appearance layout, section names, number of groups and visual dimensions to the product and phone.
