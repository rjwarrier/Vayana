-- Short meanings for the word card: GCIDE's markup, other HTML dictionaries, plain text and long entries.
local gcide=[[<p><b style="color: #00b">Happy</b> <i>(hap)</i>, <i style="color: #a00">a.</i> [<i style="color: #a00">Compar.</i> <span style="color: #00b">Happier</span>.] [From <a href="bword://Hap">Hap</a> chance.] <b>1.</b> Favored by luck; as, <span style="color: 33a">a <i>happy</i> omen.</span></p><p><i style="color: #33f">Chymists have been more <b>happy</b>.</i> <small>Boyle.</small></p><p><b>2.</b> Enjoying good of any
kind. <span style="color: #00b">[Obs.]</span></p><p><b>Happy family</b>, a collection of animals.</p><p><b style="color: #00b">haptic</b> <i style="color: #a00">adj.</i> relating to touch.</p>]]
local page=WordLookup.page({word="happy",dict="GCIDE",definition=gcide,is_html=true})
assert(page.kind=="adjective" and page.dict=="GCIDE" and page.word=="happy",tostring(page.kind))
assert(page.text=="1. Favored by luck; as, a happy omen.\n\n2. Enjoying good of any kind. (obsolete)",page.text)
-- The same word as a verb and a noun: both, under their kinds. No matching heading: the first block.
local two='<p><b style="color: #00b">Run</b> <i style="color: #a00">v. i.</i> <b>1.</b> To go fast.</p><p><b style="color: #00b">Run</b> <i style="color: #a00">n.</i> A race.</p>'
page=WordLookup.page({word="run",definition=two,is_html=true})
assert(page.text=="VERB\n1. To go fast.\n\nNOUN\nA race." and page.kind==nil,page.text)
page=WordLookup.page({word="running",definition=two,is_html=true})
assert(page.text=="1. To go fast." and page.kind=="verb",page.text)
page=WordLookup.page({word="day",is_html=true,definition='<p><b style="color: #00b">Day</b> <i style="color: #a00">n.</i> pl. <b>Days</b> (#). <b>1.</b> Festive. “On this <i>solemn</i> day.”  <small>Chaucer.</small></p>'})
assert(page.text=="1. Festive.",page.text)
page=WordLookup.page({word="x",definition="<style>p{}</style><div>noun</div><ol><li>First &amp; best</li><li class='a'>Second</li></ol><link/>",is_html=true})
assert(page.text=="noun\n• First & best\n• Second",page.text)
page=WordLookup.page({word="x",definition="  <not markup> അർത്ഥം \n"})
assert(page.text=="<not markup> അർത്ഥം","Plain text was changed: "..page.text)
assert(WordLookup.page({word="x",no_result=true,definition="No results."}).missing)
assert(WordLookup.page({word="x",is_html=true,definition="<p></p>"}).text:find("Full entry",1,true))
-- Cut at a whole word or character, never inside one.
local long=WordLookup.page({word="x",definition=("അ"):rep(3000)}).text
assert(#long<WordLookup.MAX_TEXT+60 and long:find("Tap Full entry",1,true) and #long:match("^(.-)\n")%3==0,"Cut inside a character")
print("PASS: word card shows short meanings from GCIDE, HTML and plain dictionaries, and cuts long entries cleanly")
