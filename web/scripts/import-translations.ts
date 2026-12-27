// Writes src/translations: the texts of src/text.ts that the Android app has in the same words, in its other languages.
// Run with `node scripts/import-translations.ts` after changing a text or a translation. A unit test compares the result.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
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
  'reader.appearance': 'settings_group_appearance', 'reader.fullScreen': 'settings_reader_full_screen_title',
  'reader.previous': 'eink_page_previous', 'reader.next': 'eink_page_next', 'reader.footnote': 'reader_footnote_title',
  'reader.close': 'reader_footnote_close', 'reader.passwordLabel': 'reader_pdf_password_label', 'reader.open': 'reader_pdf_password_open',
  'appearance.theme': 'settings_theme_mode_title', 'appearance.themes.LIGHT': 'settings_reader_theme_light', 'appearance.themes.PAPER': 'settings_reader_theme_paper',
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
  'sync.now': 'home_library_sync_now', 'sync.busy': 'home_library_status_syncing', 'sync.last': 'home_library_last_synced',
  'settings.title': 'settings_title', 'settings.repository': 'settings_github_health_repository', 'token.title': 'settings_github_token_title',
  'statistics.tags': 'statistics_genres_title', 'statistics.tagsHint': 'statistics_genres_support', 'statistics.authors': 'statistics_authors_title',
  'statistics.growth': 'statistics_vocabulary_growth_title', 'statistics.newWords': 'statistics_vocabulary_growth_support',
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
  const xml = await readFile(new URL(`../../core/resources/src/main/res/${folder}/strings.xml`, import.meta.url), 'utf8')
  return new Map([...xml.matchAll(/<string name="([^"]+)"[^>]*>([^]*?)<\/string>/g)].map(([, name, value]) => [name!, value!
    .replace(/&(\w+);/g, (whole, entity) => Entities[entity] ?? whole).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')]))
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
