"""Builds the English to Indian language dictionaries offered by the Kindle companion.

    python build-dictionaries.py SOURCES OUTPUT [language ...]

SOURCES holds the files named in DICTIONARIES below, as published, and the Noto fonts. OUTPUT gets one
StarDict .tar.gz each, and dictionaries.json with their word counts, sizes and SHA-256. Python 3.12+, no packages.
"""
import bz2, gzip, hashlib, html, io, json, re, struct, sys, tarfile, zlib
import xml.etree.ElementTree as ET
from collections import OrderedDict
from pathlib import Path

VERSION = "2026.12"
CC = "CC BY-SA 4.0"
DICTIONARIES = {
    "ml": dict(to="Malayalam", source="Olam", licence="ODbL 1.0", site="https://olam.in/open/enml/", file="enml.tar.gz", script="\u0d00-\u0d7f", font="Malayalam", most=60),
    "ml-kurup": dict(to="Malayalam", source="E.K. Kurup", licence=CC, site="https://olam.in/p/open/ekkurup", file="ekkurup.tar.gz", script="\u0d00-\u0d7f", font="Malayalam", most=60, stem="english-malayalam-kurup", lang="en-ml", ranked=True,
                     changes="at most ten Malayalam words of each sense are kept, with two of its English words, grouped by kind of word and written as a StarDict dictionary."),
    "ta": dict(to="Tamil", source="Wiktionary", licence=CC, site="https://ta.wiktionary.org", file="tawiktionary-latest-pages-articles.xml.bz2", script="\u0b80-\u0bff", font="Tamil"),
    "te": dict(to="Telugu", source="Wiktionary", licence=CC, site="https://te.wiktionary.org", file="tewiktionary-latest-pages-articles.xml.bz2", script="\u0c00-\u0c7f", font="Telugu"),
    "kn": dict(to="Kannada", source="Wiktionary", licence=CC, site="https://kn.wiktionary.org", file="knwiktionary-latest-pages-articles.xml.bz2", script="\u0c80-\u0cff", font="Kannada"),
    "hi": dict(to="Hindi", source="FreeDict", licence="GPL 2.0 or later", site="https://freedict.org", file="freedict-eng-hin-1.6.stardict.tar.xz", script="\u0900-\u097f", font=None),
    "bn": dict(to="Bengali", source="Wiktionary", licence=CC, site="https://bn.wiktionary.org", file="bnwiktionary-latest-pages-articles.xml.bz2", script="\u0980-\u09ff", font=None),
    "ur": dict(to="Urdu", source="Wiktionary", licence=CC, site="https://ur.wiktionary.org", file="urwiktionary-latest-pages-articles.xml.bz2", script="\u0600-\u06ff", font=None),
}
MOST_MEANINGS = 12   # of one kind (noun, verb …) for one word. Olam gives them in no order, the usual one often late, so all of its are kept.
LONGEST = 400        # characters in one meaning
MOST_WORDS = 10      # of the often hundreds in one sense of a thesaurus
TITLE = re.compile(r"[A-Za-z0-9À-ɏ][A-Za-z0-9À-ɏ'’ ./()-]*")

# ------------------------------------------------------------------------------------ Wiktionary pages

# Which second-level heading starts the English part, by language.
ENGLISH = {
    "ta": re.compile(r"ஆங்கிலம்|மொழி\|en\b|=ஆங்="), "kn": re.compile(r"ಇಂಗ್ಲೀಷ್|ಇಂಗ್ಲಿಷ್|ಆಂಗ್ಲ"),
    "te": re.compile(r"బ్రౌను నిఘంటువు|పెద్ది సాంబశివరావు|ఆంగ్ల|-en-"), "bn": re.compile(r"ভাষা\|en\b|ইংরেজি"), "ur": re.compile(r"انگریزی"),
}
# Kinds of word, as the start of a heading, a bold label or a template's name. Longer names first.
KINDS = {
    "ta": {"வினைச்சொல்": "verb", "வினையுரிச்சொல்": "adverb", "வினையடை": "adverb", "பெயர்ச்சொல்": "noun", "உரிச்சொல்": "adjective", "பெயரடை": "adjective"},
    "te": {"క్రియా విశేషణం": "adverb", "క్రియావిశేషణం": "adverb", "నామవాచక": "noun", "నామ వాచక": "noun", "విశేషణ": "adjective", "క్రియ": "verb", "విభక్తి": "preposition", "సర్వనామ": "pronoun"},
    "kn": {"ಕ್ರಿಯಾವಿಶೇಷಣ": "adverb", "ಕ್ರಿಯಾ ವಿಶೇಷಣ": "adverb", "ಕ್ರಿಯಾಪದ": "verb", "ಎಸಕಪದ": "verb", "ನಾಮಪದ": "noun", "ಹೆಸರುಪದ": "noun", "ಸರಿಯಾದ ನಾಮಪದ": "name", "ಗುಣಪದ": "adjective", "ಗುಣವಾಚಕ": "adjective", "ಸರ್ವನಾಮ": "pronoun", "ಉಪಸರ್ಗ": "preposition"},
    "bn": {"ক্রিয়া বিশেষণ": "adverb", "ক্রিয়াবিশেষণ": "adverb", "ক্রিয়াবিশেষণ": "adverb", "ক্রিয়া বিশেষণ": "adverb", "ক্রিয়া": "verb", "ক্রিয়া": "verb", "নামবাচক বিশেষ্য": "name", "সংজ্ঞাবাচক বিশেষ্য": "name", "বিশেষ্য": "noun", "বিশেষণ": "adjective", "সর্বনাম": "pronoun", "অব্যয়": "preposition", "Noun": "noun", "Verb": "verb", "Adjective": "adjective", "Adverb": "adverb", "Phrase": "phrase", "বাক্যাংশ": "phrase"},
    "ur": {"متعلق فعل": "adverb", "فعل": "verb", "اسم معرفہ": "name", "اسم": "noun", "صفت": "adjective", "ضمیر": "pronoun", "حرف جار": "preposition", "حرف وصل": "conjunction", "حرف فجائیہ": "interjection", "محاورہ": "phrase"},
}
# Headings and Tamil's marker templates whose lines are not meanings.
SKIP = {
    "ta": ("உசாத்துணை", "மேற்கோள்", "பலுக்கல்", "ஒலிப்பு", "பயன்பாடு", "பிறமொழி", "மொழிபெயர்ப்பு", "தொடர்புடைய", "சொல்வளம்", "எடுத்துக்காட்டு", "சொற்றொடர்", "மூல ஆவணம்", "ஆதார", "சொற்குவை", "ஒத்த", "விளக்கம்", "Harvesting"),
    "te": ("మూలాలు", "సంబంధిత", "అనువాద", "పర్యాయ", "వ్యతిరేక", "బయటి", "వాక్యాల్లో", "ఉదాహరణ", "వ్యాకరణ", "వ్యత్యాస", "సమానార్థక", "విభక్తి రూపాలు"),
    "kn": ("ಉಲ್ಲೇಖ", "ಉಚ್ಚಾರಣೆ", "ಇದನ್ನೂ", "ಬಾಹ್ಯ", "ಪದದ", "ಗುರುತು", "ಅನುವಾದ"),
    "bn": (), "ur": ("مزید", "تلفظ", "اشتقاقیات", "تراجم", "حوالہ"),
}
ONLY_KINDS = {"bn"}  # every other heading there is about sound, origin or related words

LINK = re.compile(r"\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]")
INNER = re.compile(r"\{\{([^{}]*)\}\}")
LABELS = {"lb", "label", "লেবেল", "لب", "term-label", "q", "qualifier", "gloss"}
WORDS = {"l", "link", "m", "mention", "সংযোগ", "উল্লেখ"}
PLAIN = {"non-gloss", "n-g", "ng", "non-gloss definition", "சிறியது", "பெரியது", "gl"}


def template(match, title, forms):
    parts = [p.strip() for p in match[1].split("|")]
    name, args = parts[0], [p for p in parts[1:] if not re.match(r"[\w-]+\s*=", p)]
    if name in ("PAGENAME", "BASEPAGENAME"): return title
    if name in LABELS: return "(" + ", ".join(a for a in args[1:] if a and a != "_") + ") " if len(args) > 1 else ""
    if name in WORDS: return (args[2] if len(args) > 2 and args[2] else args[1]) if len(args) > 1 else ""
    if name in PLAIN: return args[0] if args else ""
    if (name.startswith("এর ") or name.endswith(" of")) and len(args) > 1: forms.append(args[1])
    return ""


def clean(text, title, forms):
    for _ in range(4):
        text, changed = INNER.subn(lambda m: template(m, title, forms), text)
        if not changed: break
    text = re.sub(r"\[\[(?:File|Image|Category|படிமம்|பகுப்பு|వర్గం|ವರ್ಗ|বিষয়শ্রেণী|زمرہ)[^\]]*\]\]", "", text, flags=re.I)
    text = LINK.sub(r"\1", text)
    text = re.sub(r"\[https?://\S+\s*([^\]]*)\]", "", text)
    text = html.unescape(re.sub(r"<[^>]*>", "", text)).replace("'''", "").replace("''", "")
    return tidy(text)


def tidy(text):
    text = re.sub(r"[{}\[\]]|https?://\S+", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s+([,;.:!?)])", r"\1", text)
    text = re.sub(r"\(\s*\)", "", text)
    text = re.sub(r",(?=[^\s\d])", ", ", text)
    return text.strip(" ,;:*#=-–—|")


def starts(text, table):
    for name in sorted(table, key=len, reverse=True):
        if text.startswith(name): return name


def meanings(title, text, code):
    """The English part of one page: [(kind or None, meaning)], and the words it is only a form of."""
    text = re.sub(r"<!--.*?(?:-->|$)|<ref[^>/]*/>|<ref.*?</ref>|<gallery.*?</gallery>", "", text, flags=re.S)
    text = re.sub(r"^(==[^=\n]+==)[ \t]*(?=\{\{)", r"\1\n", text, flags=re.M)
    if code == "ta":  # Marker templates stand for headings.
        text = re.sub(r"\{\{=ஆங்=\}\}", "\n==ஆங்கிலம்==\n", text)
        text = re.sub(r"\{\{(பொருள்|விளக்கம்|பயன்பாடு|சொல்வளம்|சொற்குவை)[^{}]*\}\}", r"\n===\1===\n", text)
        text = re.sub(r"^;\s*([^\n:]+)$", r"===\1===", text, flags=re.M)
        # Old pages name the language and kind in one line: [[ஆங்கிலம்|ஆங்]]. [[வினைச்சொல்|வி]].
        text = re.sub(r"^.*\[\[ஆங்கிலம்\|ஆங்\]\].*\[\[([^\[\]|]+)[^\n]*$", r"==ஆங்கிலம்==\n===\1===", text, flags=re.M)
        if not re.search(r"^==", text, flags=re.M) and re.search(r"பகுப்பு:\s*ஆங்கிலம்", text): text = "==ஆங்கிலம்==\n" + text
    if code == "te" and "==" not in text and "ఆంగ్ల పదాలు" in text: text = "==ఆంగ్ల==\n" + text
    found, forms, english, kind, skip = [], [], False, None, False
    for line in text.split("\n"):
        line = line.strip()
        heading = re.fullmatch(r"(={2,6})\s*(.*?)\s*=+\s*", line)
        if heading:
            name = heading[2].strip(" =:")
            if len(heading[1]) == 2 and not (english and (starts(name, SKIP[code]) or starts(name, KINDS[code]) or (code == "ta" and name in ("பொருள்", "விளக்கம்")))):
                english, kind, skip = bool(ENGLISH[code].search(heading[2])), None, code in ONLY_KINDS
                continue
            named = starts(name, KINDS[code])
            if named: kind, skip = KINDS[code][named], False
            else: skip = code in ONLY_KINDS or bool(starts(name, SKIP[code]))
            continue
        if code == "ta" and re.match(r"'''\s*\{\{PAGENAME", line): skip = False  # the word itself, after its sound
        if not english or skip or not line: continue
        item = re.match(r"([#*:;]+)\s*(.*)", line)
        marks, body = (item[1], item[2]) if item else ("", line)
        if len(marks) > 1 and (marks[0] == "#" or marks[1:] != "*" and marks not in (":*", ":#")): continue  # quotations and examples
        if code == "te":
            label = re.match(r"'''\s*([^']+?)\s*'''\s*[,.]?\s*(.*)", body)
            named = label and starts(label[1], KINDS[code])
            if named:
                kind, body = KINDS[code][named], re.sub(r"^(?:(?:s|v|a|n|adj|adv|prep|conj|pron|part|past|and|or|interj|plu|pl)\b[.,]?\s*)+", "", label[2])
            elif not item and not label: continue
        elif not item:
            if code == "ta":
                named = next((KINDS[code][k] for k in KINDS[code] if "{{" + k in line), None)
                kind = named or kind
            continue
        value = clean(body, title, forms)
        if code == "te":
            value = re.sub(r"^(?:s|v\. ?[an])\s*[,.]\s*", "", value)
            named = starts(value, KINDS[code])
            if named: kind, value = KINDS[code][named], re.sub(r"^\S+[,.]?\s*", "", value[len(named):] if value[len(named):len(named) + 1] in " ,." else value)
        if code == "ta":
            named = starts(value, KINDS[code])
            if named and len(value) < len(named) + 4: kind = KINDS[code][named]; continue
        if value: found.append((kind, value))
    return found, forms


def pages(path):
    with bz2.open(path) as source:
        title = space = text = None
        moved = False
        for _, element in ET.iterparse(source):
            tag = element.tag.rsplit("}", 1)[-1]
            if tag == "title": title = element.text
            elif tag == "ns": space = element.text
            elif tag == "redirect": moved = True
            elif tag == "text": text = element.text
            elif tag == "page":
                if space == "0" and not moved and text and TITLE.fullmatch(title or ""): yield title, text
                moved, text = False, None
                element.clear()


def wiktionary(path, code):
    entries, forms = OrderedDict(), {}
    for title, text in pages(path):
        found, bases = meanings(title, text, code)
        if found: entries[title] = found
        elif bases: forms[title] = bases[0]
    return entries, forms


def olam(path, code):
    entries = OrderedDict()
    kinds = {"n": "noun", "v": "verb", "phrv": "verb", "auxv": "verb", "a": "adjective", "adj": "adjective", "adv": "adverb", "propn": "name", "pron": "pronoun",
             "prep": "preposition", "conj": "conjunction", "interj": "interjection", "idm": "phrase", "phr": "phrase", "abbr": "abbreviation"}
    with tarfile.open(path) as archive:
        rows = archive.extractfile(max(archive.getmembers(), key=lambda m: m.size)).read().decode("utf-8")
    for row in rows.split("\n")[1:]:
        parts = row.split("\t")
        if len(parts) < 3: continue
        word, kind, meaning = parts[0].strip(), parts[1].strip("{} "), tidy(parts[2])
        # Olam writes every word with a capital; KOReader tries the small-letter spelling for both.
        if word and word[1:] == word[1:].lower() and kind != "propn": word = word.lower()
        entries.setdefault(word, []).append((kinds.get(kind), meaning))
    return entries, {}


FLOW = re.compile(r"""'((?:[^']|'')*)'|"((?:[^"\\]|\\.)*)"|([\[\],])|([^\[\],'"\s][^\[\],]*)|\s+""")


def scalar(text):
    if text[:1] == "'": return text[1:-1].replace("''", "'")
    return json.loads(text) if text[:1] == '"' else text


def lists(text):
    """The lists in one line of YAML, which is all of it that E.K. Kurup's file uses."""
    stack, at = [[]], 0
    while at < len(text):
        found = FLOW.match(text, at)
        if not found: raise ValueError(text[at:at + 80])
        at = found.end()
        if found[1] is not None: stack[-1].append(found[1].replace("''", "'"))
        elif found[2] is not None: stack[-1].append(json.loads(f'"{found[2]}"'))
        elif found[3] == "[": stack.append([])
        elif found[3] == "]": stack[-2].append(stack.pop())
        elif found[4]: stack[-1].append(found[4].strip())
    return stack[0][0]


def kurup(path, code):
    """A thesaurus: each sense, the usual one first, is a list of English words and a list of Malayalam ones. Two of the former say which sense it is."""
    kinds = {"phrasal verb": "verb", "idiom": "phrase", "collocation": "phrase", "exclamation": "interjection"}
    entries, word, kind, english = OrderedDict(), None, None, None
    with tarfile.open(path) as archive:
        rows = archive.extractfile("ekkurup.yml").read().decode("utf-8")
    for row in rows.split("\n"):
        if row.startswith("- head: "): word = re.sub(r"-\d+$", "", scalar(row[8:]).strip())  # bank-1, bank-2
        elif row.startswith("    - pos: "):
            kind = scalar(row[11:]).split(",")[0]
            kind = kinds.get(kind, kind)
        elif row.startswith("      en: "): english = lists(row[10:])
        elif row.startswith("      ml: "):
            for number, group in enumerate(lists(row[10:])):
                meant = list(OrderedDict.fromkeys(m for m in map(tidy, group) if len(m) > 1 and re.search("[\u0d00-\u0d7f]", m)))[:MOST_WORDS]
                hint = [m for m in map(tidy, english[number] if number < len(english) else []) if m and m.lower() != word.lower() and "(" not in m][:2]
                if meant: entries.setdefault(word, []).append((kind, (f"({', '.join(hint)}) " if hint else "") + ", ".join(meant)))
        elif row.strip() not in ("", "senses:"): raise ValueError(row[:80])
    return entries, {}


def freedict(path, code):
    with tarfile.open(path) as archive:
        read = lambda suffix: gzip.decompress(archive.extractfile(next(m for m in archive.getmembers() if m.name.endswith(suffix))).read())
        index, data = read(".idx.gz"), read(".dict.dz")
    kinds = {"vt": "verb", "vi": "verb", "vti": "verb", "adj": "adjective", "adv": "adverb", "n": "noun", "pn": "name", "prep": "preposition", "conj": "conjunction", "pron": "pronoun", "rel pron": "pronoun", "det": "determiner", "int": "interjection", "interj": "interjection", "phrv": "verb", "phrvt": "verb", "phrvi": "verb", "auxv": "verb"}
    entries, at = OrderedDict(), 0
    while at < len(index):
        end = index.index(b"\0", at)
        offset, size = struct.unpack(">II", index[end + 1:end + 9])
        source = re.sub(r'<div class="example".*?</div></div>', "", data[offset:offset + size].decode("utf-8"), flags=re.S)
        for kind, body in re.findall(r'<font color="green">(.*?)</font>(.*?)(?=<font color="green">|$)', source, flags=re.S):
            for meaning in re.findall(r"<div>([^<]+)</div>", body):
                entries.setdefault(index[at:end].decode("utf-8"), []).append((kinds.get(kind.strip(" .").lower(), kind.strip(" .").lower()) or None, tidy(html.unescape(meaning).replace("~", " "))))
        at = end + 9
    return entries, {}


# KOReader finds regular forms (books, walked) by itself. These it cannot.
IRREGULAR = """be:am is are was were been|have:has had|do:does did done|go:goes went gone|say:said|make:made|take:took taken|come:came|see:saw seen|get:got gotten
know:knew known|think:thought|give:gave given|find:found|tell:told|become:became|leave:left|feel:felt|bring:brought|begin:began begun|keep:kept|hold:held|write:wrote written
stand:stood|hear:heard|mean:meant|meet:met|run:ran|pay:paid|sit:sat|speak:spoke spoken|lead:led|grow:grew grown|lose:lost|fall:fell fallen|send:sent|build:built
understand:understood|draw:drew drawn|break:broke broken|spend:spent|rise:rose risen|drive:drove driven|buy:bought|wear:wore worn|choose:chose chosen|seek:sought|throw:threw thrown
catch:caught|deal:dealt|win:won|forget:forgot forgotten|sleep:slept|teach:taught|fight:fought|fly:flew flown|steal:stole stolen|lie:lay lain|lay:laid|sing:sang sung|sink:sank sunk
swim:swam swum|drink:drank drunk|ring:rang rung|spring:sprang sprung|shake:shook shaken|wake:woke woken|eat:ate eaten|hide:hid hidden|bite:bit bitten|ride:rode ridden|freeze:froze frozen
swear:swore sworn|tear:tore torn|bear:bore borne|blow:blew blown|strike:struck stricken|stick:stuck|swing:swung|cling:clung|fling:flung|hang:hung|dig:dug|feed:fed|flee:fled|breed:bred
bleed:bled|shoot:shot|sell:sold|slide:slid|spin:spun|weep:wept|creep:crept|sweep:swept|kneel:knelt|bend:bent|lend:lent|bind:bound|wind:wound|grind:ground|light:lit|shine:shone
weave:wove woven|tread:trod trodden|arise:arose arisen|forgive:forgave forgiven|forbid:forbade forbidden|shrink:shrank shrunk|stride:strode|strive:strove striven|slay:slew slain
smite:smote smitten|forsake:forsook forsaken|mistake:mistook mistaken|undertake:undertook undertaken|withdraw:withdrew withdrawn|withstand:withstood|overcome:overcame|beseech:besought
cleave:clove cloven|mouse:mice|louse:lice|child:children|man:men|woman:women|foot:feet|tooth:teeth|goose:geese|ox:oxen|person:people|wife:wives|life:lives|knife:knives|leaf:leaves
loaf:loaves|thief:thieves|half:halves|shelf:shelves|wolf:wolves|calf:calves|self:selves|sheaf:sheaves|good:better best|bad:worse worst|far:farther further farthest furthest|little:less least"""
IRREGULAR = [(base, form) for line in IRREGULAR.replace("\n", "|").split("|") for base, _, rest in [line.partition(":")] for form in rest.split()]

# ------------------------------------------------------------------------------------ StarDict output

ORDER = ["noun", "verb", "adjective", "adverb"]


def entry_text(found, script, most=MOST_MEANINGS, ranked=False):
    """[ranked]: the source has the usual kind of word first."""
    groups = OrderedDict()
    for kind, meaning in found:
        if not re.search(f"[{script}]", meaning): continue
        if len(meaning) > LONGEST: meaning = meaning[:LONGEST].rsplit(" ", 1)[0] + " …"
        group = groups.setdefault(kind, [])
        if meaning not in group and len(group) < most: group.append(meaning)
    if not groups: return None
    known = {m for kind, group in groups.items() if kind for m in group}
    if None in groups:
        groups[None] = [m for m in groups[None] if m not in known]
        if not groups[None]: del groups[None]
    kinds = list(groups) if ranked else sorted(groups, key=lambda k: (k is None, k == "name", ORDER.index(k) if k in ORDER else 9))
    blocks = []
    for kind in kinds:
        heading = kind.upper() if kind else "ALSO" if len(kinds) > 1 else None
        blocks.append("\n".join(([heading] if heading else []) + ["• " + m for m in groups[kind]]))
    return "\n\n".join(blocks)


def stardict_key(word):
    raw = word.encode("utf-8")
    return bytes(b + 32 if 65 <= b <= 90 else b for b in raw), raw


def write(target, code, info, entries, forms, sources):
    texts = {}
    for word, found in entries.items():
        word = re.sub(r"\s+", " ", word).strip()
        text = entry_text(found, info["script"], info.get("most", MOST_MEANINGS), info.get("ranked", False))
        if text and 0 < len(word.encode("utf-8")) < 200: texts[word] = texts[word] + "\n\n" + text if word in texts else text
    texts = {re.sub(r" (?:n|v|a)\.$", "", word) if re.sub(r" (?:n|v|a)\.$", "", word) not in texts else word: text for word, text in texts.items()}
    for word, base in [*forms.items(), *((form, base) for base, form in IRREGULAR)]:  # "mice" shows the meanings of "mouse"
        if word not in texts and base in texts: texts[word] = f"{word} → {base}\n\n{texts[base]}"
    words = sorted(texts, key=stardict_key)
    data, index, seen = bytearray(), bytearray(), {}
    for word in words:
        raw = texts[word].encode("utf-8")
        if raw not in seen: seen[raw] = len(data); data += raw
        index += word.encode("utf-8") + b"\0" + struct.pack(">II", seen[raw], len(raw))
    name = f"English-{info['to']} ({info['source']})"
    stem = info.get("stem") or f"english-{info['to'].lower()}"
    ifo = (f"StarDict's dict ifo file\nversion=2.4.2\nbookname={name}\nwordcount={len(words)}\nidxfilesize={len(index)}\nsametypesequence=m\n"
           f"website={info['site']}\ndate={VERSION}\ndescription=From {info['source']}, {info['licence']}. Rearranged for Vayana.\n" + (f"lang={info['lang']}\n" if "lang" in info else ""))
    notice = (f"{name}, {VERSION}\n\nMeanings: {info['source']}, {info['site']}\nLicence: {info['licence']}. This copy is under the same licence.\n"
              "Changes: " + info.get("changes", "only English words are kept, their meanings are cleaned of page markup, grouped by kind of word and written as a StarDict dictionary.") + "\n"
              "Made by kindle/tools/build-dictionaries.py in https://github.com/rjwarrier/Vayana\n")
    if info["font"]: notice += f"\nNoto Sans {info['font']}: Copyright The Noto Project Authors, SIL Open Font License 1.1 (OFL.txt).\n"
    files = [(f"{stem}.ifo", ifo.encode()), (f"{stem}.idx", bytes(index)), (f"{stem}.dict", bytes(data)), ("NOTICE.txt", notice.encode())]
    if info["font"]:
        files += [("vayana-font.ttf", (sources / f"NotoSans{info['font']}-Regular.ttf").read_bytes()), ("OFL.txt", (sources / "OFL.txt").read_bytes())]
    packed = io.BytesIO()
    with tarfile.open(fileobj=packed, mode="w", format=tarfile.USTAR_FORMAT) as archive:  # fixed dates: the same input gives the same file
        for path, content in files:
            entry = tarfile.TarInfo(f"{stem}/{path}")
            entry.size, entry.mode = len(content), 0o644
            archive.addfile(entry, io.BytesIO(content))
    out = target / f"{stem}.tar.gz"
    out.write_bytes(gzip.compress(packed.getvalue(), 9, mtime=0))
    return dict(code=code, name=name, file=out.name, words=len(words), bytes=out.stat().st_size, licence=info["licence"], sha256=hashlib.sha256(out.read_bytes()).hexdigest())


def main():
    sources, target = Path(sys.argv[1]), Path(sys.argv[2])
    target.mkdir(parents=True, exist_ok=True)
    readers = {"ml": olam, "ml-kurup": kurup, "hi": freedict}
    for code in sys.argv[3:] or DICTIONARIES:
        info = DICTIONARIES[code]
        entries, forms = readers.get(code, wiktionary)(sources / info["file"], code)
        result = write(target, code, info, entries, forms, sources)
        (target / f"{code}.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
        print(f"{result['name']}: {result['words']} words, {result['bytes']} bytes")


if __name__ == "__main__": main()
