// Writes src/translations: the texts of src/text.ts that the Android app has in the same words, in its other languages.
// Run with `node scripts/import-translations.ts` after changing a text or a translation. A unit test compares the result.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { text } from '../src/text.ts'

/**
 * Which text of Android stands for which one here. By hand, because the same English word can be two in another language:
 * "Read" on a button is not "Read" on a finished book. Leave out what is only a part of an English sentence.
 */
const Same: Record<string, string> = {
  'connect.owner': 'settings_github_owner_title', 'connect.repository': 'settings_github_health_repository',
  'connect.token': 'settings_github_token_title', 'connect.passphrase': 'settings_github_passphrase_title',
  'nav.books': 'nav_library', 'nav.shelves': 'library_shelves_title', 'nav.settings': 'settings_title',
  'nav.notebook': 'nav_notes', 'nav.statistics': 'nav_statistics', 'nav.deleted': 'library_recently_deleted_title', 'nav.back': 'settings_back_content_description',
  'status.reading': 'library_filter_reading', 'status.notStarted': 'library_filter_not_started', 'status.finished': 'library_filter_finished',
  'status.paused': 'disposition_paused', 'status.dnf': 'disposition_dnf', 'formats.AUDIOBOOK': 'offline_book_type_audiobook',
  'desk.queue.manage': 'queue_manage', 'desk.queue.pin': 'queue_pin', 'desk.queue.unpin': 'queue_unpin', 'desk.queue.remove': 'queue_remove', 'desk.queue.empty': 'queue_empty',
  'book.seriesBreak.title': 'library_read_next_series_break_title', 'book.seriesBreak.body': 'library_read_next_series_break_body',
  'book.seriesBreak.follow': 'library_read_next_series_break_follow', 'book.seriesBreak.confirm': 'library_read_next_series_break_confirm',
  'home.today': 'today_title', 'home.next': 'library_read_next_title',
  'statistics.title': 'statistics_title', 'statistics.streak': 'statistics_streak_title', 'statistics.readingTime': 'widget_reading_title',
  'statistics.periods.week': 'statistics_period_title_week', 'statistics.periods.month': 'statistics_period_title_month',
  'statistics.periods.year': 'statistics_period_title_year', 'statistics.periods.all': 'statistics_period_all',
  'statistics.dayParts.morning': 'statistics_time_morning', 'statistics.dayParts.afternoon': 'statistics_time_afternoon',
  'statistics.dayParts.evening': 'statistics_time_evening', 'statistics.dayParts.night': 'statistics_time_night',
  'statistics.month': 'statistics_period_month', 'statistics.book': 'photo_book', 'statistics.topBooks': 'statistics_top_books_title',
  'statistics.devices': 'statistics_devices_title', 'statistics.days': 'share_card_image_options_days',
  'statistics.less': 'statistics_activity_legend_less', 'statistics.more': 'statistics_activity_legend_more',
  'words.title': 'vocabulary_review_title', 'words.emptyTitle': 'vocabulary_review_empty_title', 'words.emptyBody': 'vocabulary_review_empty_body',
  'words.grades.again': 'vocabulary_review_again', 'words.grades.good': 'vocabulary_review_good', 'words.grades.easy': 'vocabulary_review_easy',
  'words.doneTitle': 'vocabulary_review_done_title', 'words.doneBody': 'vocabulary_review_done_body', 'words.more': 'vocabulary_review_more',
  'dictionary.action': 'define_action_label', 'dictionary.busy': 'reader_dictionary_looking_up',
  'dictionary.parts.noun': 'dictionary_part_of_speech_noun', 'dictionary.parts.verb': 'dictionary_part_of_speech_verb',
  'dictionary.parts.adjective': 'dictionary_part_of_speech_adjective', 'dictionary.parts.adverb': 'dictionary_part_of_speech_adverb',
  'dictionary.save': 'reader_dictionary_add_to_vocabulary', 'dictionary.saved': 'reader_dictionary_saved_to_vocabulary',
  'dictionary.offline.failed': 'dictionary_error_download_failed', 'dictionary.offline.refused': 'dictionary_error_not_dictionary',
  'dictionary.known': 'reader_dictionary_known_word', 'dictionary.open': 'reader_dictionary_open_source',
  'aloud.title': 'reader_selection_read_aloud', 'aloud.play': 'reader_read_aloud_play', 'aloud.pause': 'reader_read_aloud_pause',
  'aloud.stop': 'physical_timer_stop', 'aloud.speed': 'reader_read_aloud_speed_control', 'aloud.voice': 'settings_read_aloud_voice_title',
  'aloud.noVoice': 'reader_read_aloud_voice_missing_title', 'language.title': 'settings_app_language_title',
  'bookList.title': 'nav_library', 'bookList.all': 'notes_filter_all',
  'bookList.chooseTitle': 'library_detail_empty_title', 'bookList.chooseBody': 'library_detail_empty_body', 'bookList.format': 'share_card_image_options_format', 'bookList.sorts.title': 'library_sort_title',
  'bookList.sorts.author': 'library_sort_author', 'bookList.sorts.lastRead': 'library_sort_last_read', 'bookList.sorts.progress': 'library_sort_progress',
  'bookList.pickDone': 'library_edit_cover_done', 'bookList.apply': 'share_seal_change',
  'add.title': 'library_add_content_description', 'add.cancel': 'library_edit_metadata_cancel', 'add.save': 'library_edit_metadata_save',
  'book.untitled': 'library_untitled_book', 'book.keeping': 'gutenberg_downloading', 'book.rating': 'share_card_image_options_rating',
  'book.shelves': 'library_shelves_title', 'book.chooseShelves': 'library_shelves_title', 'book.tags': 'library_edit_metadata_tags_label',
  'book.format': 'share_card_image_options_format', 'book.pages': 'reader_pdf_pages_title', 'book.started': 'library_stat_started',
  'book.lastRead': 'library_stat_last_read', 'book.finished': 'offline_book_finished_label', 'book.description': 'library_edit_metadata_description_label',
  'book.removeNext': 'library_read_next_remove', 'book.borrowed': 'offline_book_borrowed',
  'book.fields.title': 'library_edit_metadata_title_label', 'book.fields.author': 'library_edit_metadata_author_label',
  'book.fields.series': 'library_edit_metadata_series_label', 'book.fields.tagsCsv': 'library_edit_metadata_tags_label',
  'book.fields.description': 'library_edit_metadata_description_label',
  'reader.contents': 'reader_contents', 'reader.search': 'reader_search', 'reader.clearSearch': 'reader_search_clear', 'reader.notes': 'reader_notes',
  'reader.addNote': 'reader_note_dialog_title', 'reader.bookmark': 'notes_bookmark_without_text', 'reader.underline': 'reader_selection_underline',
  'reader.fullScreen': 'settings_reader_full_screen_title',
  'reader.previous': 'eink_page_previous', 'reader.next': 'eink_page_next', 'reader.footnote': 'reader_footnote_title',
  'reader.close': 'reader_footnote_close', 'reader.passwordLabel': 'reader_pdf_password_label', 'reader.open': 'reader_pdf_password_open',
  'appearance.theme': 'settings_reader_theme_title', 'appearance.themes.LIGHT': 'settings_reader_theme_light', 'appearance.themes.PAPER': 'settings_reader_theme_paper',
  'appearance.themes.SEPIA': 'settings_reader_theme_sepia', 'appearance.themes.MINT': 'settings_reader_theme_mint', 'appearance.themes.SKY': 'settings_reader_theme_sky',
  'appearance.themes.ROSE': 'settings_reader_theme_rose', 'appearance.themes.DARK': 'settings_reader_theme_dark',
  'appearance.font': 'settings_reader_font_family_title', 'appearance.fonts.SERIF': 'settings_reader_font_family_serif',
  'shelves.title': 'library_shelves_title', 'shelves.add': 'library_shelves_create', 'shelves.name': 'opds_name_label', 'shelves.save': 'library_edit_metadata_save',
  'deleted.title': 'library_recently_deleted_title', 'deleted.none': 'opds_empty_folder', 'deleted.action': 'library_delete_confirm',
  'deleted.restore': 'library_recently_deleted_restore',
  'notebook.title': 'notes_title', 'notebook.choose': 'notes_tablet_select_book', 'notebook.chapters': 'notes_stat_chapters_count',
  'notebook.oneChapter': 'notes_stat_single_chapter', 'notebook.updated': 'notes_stat_last_activity',
  'notebook.book': 'photo_book', 'notebook.noteLabel': 'notes_edit_label', 'notebook.save': 'notes_edit_save', 'notebook.remove': 'notes_delete_confirm',
  'notebook.undo': 'notes_delete_undo_action', 'notebook.kinds.': 'notes_filter_all', 'notebook.kinds.HIGHLIGHT': 'notes_filter_highlights',
  'notebook.kinds.UNDERLINE': 'notes_filter_underlines', 'notebook.kinds.NOTE': 'notes_filter_notes', 'notebook.kinds.BOOKMARK': 'notes_filter_bookmarks',
  'notebook.popularTitle': 'library_goodreads_preview_quotes', 'notebook.types.HIGHLIGHT': 'search_match_highlight', 'notebook.types.NOTE': 'search_match_note',
  'notebook.types.BOOKMARK': 'notes_bookmark_without_text',
  'reader.appearance': 'reader_style', 'reader.settings': 'reader_footer_open_settings', 'reader.more': 'reader_more_tools', 'reader.progress': 'reader_progress',
  'reader.return': 'reader_return_to_previous_position_content_description', 'reader.bookmarks': 'notes_filter_bookmarks', 'reader.addBookmark': 'reader_bookmarks_add_current',
  'reader.noBookmarks': 'reader_bookmarks_empty', 'reader.showNotes': 'reader_show_notes_panel', 'reader.hideNotes': 'reader_hide_notes_panel',
  'reader.copy': 'reader_selection_copy', 'reader.share': 'reader_selection_share', 'reader.writeNote': 'reader_selection_note',
  'reader.pageOf': 'reader_progress_page_of', 'reader.pageOfAbout': 'reader_progress_page_of_estimated', 'reader.pagesLeft': 'reader_progress_pages_left',
  'reader.goToPage': 'reader_go_to_page_title', 'reader.pageNumber': 'reader_go_to_page_label', 'reader.pageRange': 'reader_go_to_page_range', 'reader.go': 'reader_pdf_page_jump_action',
  'reader.session': 'reader_header_session_minutes', 'reader.minutes': 'reader_duration_minutes', 'reader.hours': 'reader_duration_hours_minutes',
  'reader.leftInChapter': 'reader_footer_time_left_chapter', 'reader.leftInBook': 'reader_footer_time_left_book',
  'reader.recap.title': 'reader_return_recap_title', 'reader.recap.days': 'reader_return_recap_days', 'reader.recap.hours': 'reader_return_recap_hours',
  'reader.recap.chapter': 'reader_return_recap_chapter', 'reader.recap.highlight': 'reader_return_recap_highlight', 'reader.recap.due': 'reader_return_recap_due_words',
  'reader.recap.review': 'reader_return_recap_review', 'reader.recap.journal': 'tools_journal',
  'appearance.themes.SYSTEM': 'settings_reader_theme_system', 'appearance.themes.OLED': 'settings_reader_theme_oled',
  'appearance.fonts.SANS': 'settings_reader_font_family_sans', 'appearance.fonts.MONO': 'settings_reader_font_family_mono',
  'appearance.fontSize': 'settings_reader_font_size_title', 'appearance.lineHeight': 'settings_reader_line_height_title',
  'appearance.top': 'settings_reader_top_margin_title', 'appearance.bottom': 'settings_reader_bottom_margin_title', 'appearance.pixels': 'settings_value_dp',
  'appearance.linked': 'settings_reader_link_margins_title', 'appearance.linkedHint': 'settings_reader_link_margins_subtitle',
  'appearance.ownFonts': 'reader_override_book_typography_title', 'appearance.ownFontsHint': 'reader_override_book_typography_subtitle',
  'appearance.align': 'settings_reader_text_align_title', 'appearance.aligns.LEFT': 'settings_reader_text_align_left', 'appearance.aligns.CENTER': 'settings_reader_text_align_center',
  'appearance.aligns.RIGHT': 'settings_reader_text_align_right', 'appearance.aligns.JUSTIFIED': 'settings_reader_text_align_justified',
  'appearance.bionic': 'settings_reader_bionic_reading_title', 'appearance.bionicHint': 'settings_reader_bionic_reading_subtitle',
  'appearance.showHeader': 'settings_reader_show_headers_title', 'appearance.showHeaderHint': 'settings_reader_show_headers_subtitle',
  'appearance.showFooter': 'settings_reader_show_footer_title', 'appearance.showFooterHint': 'settings_reader_show_footer_subtitle',
  'appearance.autoHide': 'settings_reader_auto_hide_indicators_title', 'appearance.autoHideHint': 'settings_reader_auto_hide_indicators_subtitle',
  'appearance.keepAwake': 'settings_reader_keep_awake_title', 'appearance.keepAwakeHint': 'settings_reader_keep_awake_subtitle',
  'appearance.forBook': 'reader_use_custom_style_for_book', 'appearance.pdf': 'reader_pdf_page_section_title', 'appearance.pdfHint': 'reader_pdf_page_section_subtitle',
  'appearance.cropMargins': 'reader_pdf_crop_margins_title', 'appearance.cropMarginsHint': 'reader_pdf_crop_margins_subtitle',
  'appearance.fitWidth': 'reader_pdf_fit_width_title', 'appearance.fitWidthHint': 'reader_pdf_fit_width_subtitle',
  'appearance.darken': 'reader_pdf_darken_text_title', 'appearance.darkenHint': 'reader_pdf_darken_text_subtitle',
  'appearance.rotation': 'reader_pdf_rotation_title', 'appearance.rotated': 'reader_pdf_rotation_value', 'appearance.rotate': 'reader_pdf_rotate_action',
  'appearance.presets': 'tools_presets', 'appearance.bolder': 'settings_reader_bolder_text_title', 'appearance.bolderHint': 'settings_reader_bolder_text_subtitle',
  'appearance.hyphens': 'settings_reader_hyphenation_title', 'appearance.hyphenation.BOOK': 'settings_reader_hyphenation_book',
  'appearance.hyphenation.ON': 'settings_reader_hyphenation_on', 'appearance.hyphenation.OFF': 'settings_reader_hyphenation_off',
  'appearance.warm': 'settings_reader_warm_light_title', 'appearance.personalPace': 'settings_reader_personal_pace_title',
  'appearance.personalPaceHint': 'settings_reader_personal_pace_subtitle',
  'reader.chapterWords.title': 'reader_words_title', 'reader.chapterWords.hint': 'reader_words_support', 'reader.chapterWords.none': 'reader_words_empty',
  'reader.journalHint': 'tools_journal_hint', 'reader.translate.action': 'reader_selection_translate',
  'reader.finished.title': 'reader_book_finished_title', 'reader.finished.body': 'reader_book_finished_body', 'reader.finished.rating': 'reader_book_finished_rating_label',
  'reader.finished.reflection': 'reader_finished_reflection_label', 'reader.finished.reflectionHint': 'reader_finished_reflection_hint',
  'reader.finished.saved': 'reader_finished_reflection_saved', 'reader.finished.confirm': 'reader_book_finished_confirm', 'reader.finished.dismiss': 'reader_book_finished_dismiss',
  'aloud.pitch': 'reader_read_aloud_pitch_control', 'aloud.sleep': 'reader_read_aloud_sleep_off', 'aloud.sleepMinutes': 'reader_read_aloud_sleep_minutes',
  'aloud.pronounce.title': 'reader_pronunciation_title', 'aloud.pronounce.hint': 'reader_pronunciation_description', 'aloud.pronounce.original': 'reader_pronunciation_original',
  'aloud.pronounce.spoken': 'reader_pronunciation_spoken', 'aloud.pronounce.save': 'reader_pronunciation_save', 'aloud.pronounce.remove': 'reader_pronunciation_remove',
  'share.title': 'share_quote_title', 'share.text': 'share_card_image_options_quote_text', 'share.layout': 'share_card_image_options_layout',
  'share.layouts.CLASSIC': 'share_card_image_options_layout_classic', 'share.layouts.CENTERED': 'share_card_image_options_layout_centered',
  'share.layouts.MINIMAL': 'share_card_image_options_layout_minimal', 'share.layouts.BACKDROP': 'share_card_image_options_layout_backdrop',
  'share.shape': 'share_quote_shape', 'share.shapes.SQUARE': 'share_quote_shape_square', 'share.shapes.PORTRAIT': 'share_quote_shape_portrait', 'share.shapes.STORY': 'share_quote_shape_story',
  'share.colors': 'share_quote_colors', 'share.palettes.APP': 'share_quote_palette_app', 'share.palettes.PAPER': 'share_quote_palette_paper',
  'share.palettes.SEPIA': 'share_quote_palette_sepia', 'share.palettes.ROSE': 'share_quote_palette_rose', 'share.palettes.FOREST': 'share_quote_palette_forest',
  'share.palettes.MIDNIGHT': 'share_quote_palette_midnight', 'share.palettes.INK': 'share_quote_palette_ink', 'share.font': 'share_quote_font',
  'share.include': 'share_card_image_options_include', 'share.italic': 'share_quote_italic', 'share.cover': 'share_card_image_options_cover',
  'share.mark': 'share_card_image_options_quote_mark', 'share.bookTitle': 'share_card_image_options_book_title', 'share.author': 'share_card_image_options_author',
  'share.series': 'share_card_image_options_series', 'share.taglineName': 'share_card_image_options_tagline', 'share.watermark': 'share_card_watermark',
  'share.tagline': 'share_card_tagline', 'share.shareImage': 'share_card_share_image', 'share.shareText': 'share_card_share_text',
  'theme.motion': 'settings_motion_title', 'theme.motionHint': 'settings_motion_subtitle', 'theme.motions.full': 'settings_motion_full',
  'theme.motions.reduced': 'settings_motion_reduced', 'theme.motions.off': 'settings_motion_off',
  'theme.page': 'settings_group_appearance', 'theme.font': 'settings_interface_font_title',
  'theme.fonts.sans': 'settings_interface_font_android', 'theme.fonts.mono': 'settings_interface_font_jetbrains',
  'theme.labels': 'settings_navigation_labels_title', 'theme.labelsHint': 'settings_navigation_labels_subtitle',
  'theme.dates': 'settings_date_format_title', 'theme.datesHint': 'settings_date_format_subtitle', 'theme.dateStyles.SYSTEM': 'settings_date_format_system',
  'theme.dateStyles.DAY_FIRST': 'settings_date_format_day_first', 'theme.dateStyles.MONTH_FIRST': 'settings_date_format_month_first', 'theme.dateStyles.ISO': 'settings_date_format_iso',
  'appearance.ofText': 'settings_group_reader_text', 'appearance.ofPage': 'settings_group_reader_page', 'appearance.ofControls': 'settings_group_reader_controls',
  'appearance.custom': 'settings_reader_custom_fonts_title', 'appearance.customHint': 'settings_reader_custom_fonts_subtitle',
  'appearance.importFont': 'settings_reader_custom_fonts_import', 'appearance.importing': 'settings_reader_custom_fonts_importing',
  'appearance.importFailed': 'settings_error_could_not_import_font', 'appearance.unnamedFont': 'settings_reader_imported_font_default_name',
  'appearance.presetsHint': 'tools_presets_hint', 'appearance.savePreset': 'tools_save_preset', 'appearance.save': 'tools_save', 'appearance.presetName': 'opds_name_label',
  'appearance.brightness': 'settings_reader_brightness_title', 'appearance.slide': 'settings_reader_page_turn_animation_title',
  'appearance.slideHint': 'settings_reader_page_turn_animation_subtitle', 'appearance.taps': 'settings_reader_tap_zone_title', 'appearance.tapsHint': 'settings_reader_tap_zone_subtitle',
  'appearance.tapZones.THREE_ZONE': 'settings_reader_tap_zone_three_zone', 'appearance.tapZones.SWIPE_ONLY': 'settings_reader_tap_zone_swipe_only',
  'appearance.autoMark': 'settings_reader_auto_mark_selection_title', 'appearance.autoMarkHint': 'settings_reader_auto_mark_selection_subtitle',
  'appearance.fullScreen': 'settings_reader_full_screen_title', 'appearance.reading': 'settings_section_reading',
  'theme.title': 'settings_theme_mode_title', 'theme.hint': 'settings_theme_mode_subtitle', 'theme.modes.system': 'settings_theme_mode_system',
  'theme.modes.light': 'settings_theme_mode_light', 'theme.modes.dark': 'settings_theme_mode_dark', 'theme.modes.amoled': 'settings_theme_mode_amoled',
  'find.title': 'search_title', 'find.label': 'search_placeholder', 'find.phrase': 'search_phrase_hint', 'find.all': 'search_filter_all', 'find.books': 'search_filter_books',
  'find.notes': 'search_filter_notes', 'find.inside': 'search_contents', 'find.book': 'photo_book', 'find.anyBook': 'search_all_books', 'find.anyShelf': 'search_all_shelves',
  'find.emptyTitle': 'search_empty_title', 'find.empty': 'search_empty_body', 'find.noneTitle': 'search_no_matches_title', 'find.none': 'search_no_matches_body',
  'find.booksTitle': 'search_books_header', 'find.notesTitle': 'search_notes_header', 'find.reading': 'search_indexing', 'find.noPassages': 'search_contents_empty',
  'find.failed': 'search_index_errors', 'bookList.folders': 'library_group_series_folders', 'bookList.inCloud': 'library_cloud_book_badge', 'bookList.onDevice': 'download_all_downloaded_section',
  'timer.title': 'physical_timer_title', 'timer.start': 'physical_timer_start', 'timer.pause': 'physical_timer_pause', 'timer.resume': 'physical_timer_resume',
  'timer.stop': 'physical_timer_stop', 'timer.ready': 'physical_timer_ready', 'timer.paused': 'physical_timer_paused', 'timer.log': 'physical_timer_finish_log',
  'timer.logHint': 'physical_timer_log_hint', 'timer.discard': 'physical_timer_discard', 'timer.other': 'physical_timer_other_book', 'timer.total': 'physical_timer_total_time',
  'timer.speed': 'physical_timer_speed', 'timer.left': 'physical_timer_remaining', 'timer.basis': 'physical_timer_pace_basis',
  'shelves.smart': 'tools_smart_shelves', 'shelves.smartNone': 'tools_no_matches', 'book.finishBy': 'tools_finish_by',
  'book.plan.finished': 'tools_plan_finished', 'book.plan.overdue': 'tools_plan_overdue', 'book.plan.pages': 'tools_plan_pages', 'book.plan.minutes': 'tools_plan_minutes',
  'book.plan.percent': 'tools_plan_percent', 'book.passage.page': 'photo_page', 'book.passage.pageTitle': 'photo_page_title', 'book.passage.save': 'photo_save',
  'notebook.kindle': 'notes_import_kindle', 'notebook.kindleDone': 'notes_import_kindle_result', 'notebook.kindleNone': 'notes_import_kindle_empty',
  'syncing.title': 'library_sync_progress_title', 'syncing.stages.prepare': 'library_sync_progress_prepare', 'syncing.stages.read': 'library_sync_progress_read_cloud',
  'syncing.states.waiting': 'library_sync_progress_waiting', 'syncing.states.running': 'library_sync_progress_running',
  'syncing.states.done': 'library_sync_progress_done', 'syncing.states.failed': 'library_sync_progress_failed', 'syncing.hide': 'library_sync_progress_hide',
  'sync.now': 'home_library_sync_now', 'sync.busy': 'home_library_status_syncing', 'sync.last': 'home_library_last_synced',
  'settings.title': 'settings_title', 'settings.repository': 'settings_github_health_repository', 'token.title': 'settings_github_token_title',
  'statistics.tags': 'statistics_genres_title', 'statistics.tagsHint': 'statistics_genres_support', 'statistics.authors': 'statistics_authors_title',
  'statistics.growth': 'statistics_vocabulary_growth_title', 'statistics.newWords': 'statistics_vocabulary_growth_support',
  'year.card.mine': 'year_in_books_share_eyebrow_wall', 'year.card.inBooks': 'year_in_books_share_eyebrow_stats', 'year.card.books': 'year_in_books_share_books',
  'year.card.readThisYear': 'year_in_books_share_books_read_this_year', 'year.card.read': 'year_in_books_share_books_read', 'year.card.pages': 'year_in_books_share_pages',
  'year.card.hours': 'year_in_books_share_hours', 'year.card.longest': 'year_in_books_share_longest', 'year.card.mostRead': 'year_in_books_share_most_read',
  'year.card.byMonth': 'year_in_books_share_books_by_month', 'year.card.aBook': 'year_in_books_share_about_a_book', 'year.card.aDay': 'year_in_books_share_a_day',
  'year.card.tagline': 'year_in_books_share_tagline', 'year.card.nobody': 'year_in_books_share_unknown_author',
  'year.title': 'statistics_year_review_share_title', 'year.open': 'statistics_year_review_open',
  'year.overview': 'statistics_year_review_slide_overview', 'year.habits': 'statistics_year_review_slide_habits',
  'year.topBook': 'statistics_year_review_top_book', 'year.topAuthor': 'statistics_year_review_top_author',
  'year.marks': 'statistics_year_review_marks', 'year.kinds.earlyBird': 'statistics_year_review_kind_early_bird',
  'year.kinds.afternoon': 'statistics_year_review_kind_afternoon', 'year.kinds.evening': 'statistics_year_review_kind_evening',
  'year.kinds.nightOwl': 'statistics_year_review_kind_night_owl', 'year.highlights': 'notes_filter_highlights', 'year.notes': 'notes_filter_notes',
  'highlights.title': 'highlight_review_title', 'highlights.emptyTitle': 'highlight_review_empty_title',
  'highlights.emptyBody': 'highlight_review_empty_body', 'highlights.doneTitle': 'highlight_review_done_title',
  'highlights.doneBody': 'highlight_review_done_body', 'highlights.practiceDone': 'highlight_review_practice_done_body',
  'highlights.caughtUpTitle': 'highlight_review_caught_up_title', 'highlights.caughtUpBody': 'highlight_review_caught_up_body',
  'highlights.practice': 'highlight_review_practice', 'highlights.next': 'highlight_review_next', 'highlights.open': 'highlight_review_open_book',
  'highlights.more': 'vocabulary_review_more', 'highlights.grades.again': 'highlight_review_again', 'highlights.grades.good': 'highlight_review_good',
  'highlights.grades.easy': 'highlight_review_easy', 'lookups.title': 'statistics_vocabulary_title', 'lookups.emptyTitle': 'learn_words_empty_title',
  'lookups.seeAll': 'statistics_vocabulary_see_all', 'words.know': 'vocabulary_review_know_word', 'words.export': 'vocabulary_review_export',
  'words.csv': 'vocabulary_export_anki', 'words.markdown': 'vocabulary_export_markdown', 'words.file': 'vocabulary_export_markdown_title',
  'words.others': 'vocabulary_export_other_words', 'book.log': 'physical_manual_add', 'book.logFields.hours': 'physical_manual_hours',
  'book.logFields.minutes': 'physical_manual_minutes', 'book.logFields.startPage': 'physical_manual_start_page',
  'book.logFields.endPage': 'physical_timer_end_page', 'book.logMoves': 'physical_manual_update_progress',
  'about.title': 'settings_about_section_title', 'about.tagline': 'app_tagline',
  'about.credit': 'about_credit',
  'about.source': 'about_link_source', 'about.guide': 'about_link_guide',
  'about.releases': 'about_link_releases', 'about.support': 'about_support_dev',
  'about.share': 'about_share', 'about.shareText': 'about_share_text',
  'about.otherApps': 'about_other_apps', 'about.apps.ultra.1': 'about_app_ultra_tagline',
  'about.apps.yaja.1': 'about_app_yaja_tagline', 'about.apps.yata.1': 'about_app_yata_tagline',
  'about.apps.assetrack.1': 'about_app_assetrack_tagline',
  'tryAgain': 'gutenberg_retry', 'disconnect.cancel': 'library_edit_metadata_cancel',
}
const Codes = ['de', 'es', 'fr', 'it', 'ml', 'pt', 'ru', 'ta']
const Entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

async function strings(folder: string): Promise<Map<string, string>> {
  const files = new URL(`../../core/resources/src/main/res/${folder}/`, import.meta.url)
  const xml = (await Promise.all((await readdir(files)).map(name => readFile(new URL(name, files), 'utf8')))).join('')
  const all = new Map([...xml.matchAll(/<string name="([^"]+)"[^>]*>([^]*?)<\/string>/g)].map(([, name, value]) => [name!, value!
    .replace(/&(\w+);/g, (whole, entity) => Entities[entity] ?? whole).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')]))
  // Some only point to another one.
  return new Map([...all].map(([name, value]) => [name, all.get(value.replace(/^@string\//, '')) ?? value]))
}

/** The file of each language, as text. Throws when a text here and on Android are no longer the same. */
export async function translations(): Promise<Map<string, string>> {
  const english = await strings('values')
  for (const [path, name] of Object.entries(Same)) {
    const here = path.split('.').reduce<any>((part, key) => part?.[key], text)
    if (typeof here !== 'string' || here !== english.get(name)) throw new Error(`${path} is “${here}”, but ${name} is “${english.get(name)}”`)
  }
  return new Map(await Promise.all(Codes.map(async (code): Promise<[string, string]> => {
    const theirs = await strings(`values-${code}`)
    const words = Object.entries(Same).flatMap(([path, name]) => theirs.has(name) ? [[path, theirs.get(name)!]] : [])
    return [code, `${JSON.stringify(Object.fromEntries(words), null, 2)}\n`]
  })))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = new URL('../src/translations/', import.meta.url)
  await mkdir(folder, { recursive: true })
  for (const [code, json] of await translations()) {
    await writeFile(new URL(`${code}.json`, folder), json)
    console.log(code, Object.keys(JSON.parse(json)).length)
  }
}
