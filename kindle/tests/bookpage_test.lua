-- Book details page text: what a library record shows, and which button opens it.
local B=BookPage

assert(B.stars(4)=="★★★★☆" and B.stars(3.5)=="★★★½☆" and B.stars(0)=="☆☆☆☆☆" and B.stars(9)=="★★★★★")
assert(B.duration(30)==nil and B.duration(42*60)=="42 min" and B.duration(5*3600+12*60)=="5 h 12 min")
assert(B.plainText("<div><p>Bean&#39;s past &amp; future.</p><p>Second<br/>line &hellip;</p></div>")
 =="Bean's past & future.\n\nSecond\nline …",B.plainText("<div><p>Bean&#39;s past &amp; future.</p><p>Second<br/>line &hellip;</p></div>"))
assert(B.plainText(nil)=="" and B.plainText("  plain  ")=="plain")

-- A full record, started and downloaded.
local book={title="Shadow of the Giant",author="Orson Scott Card",format="EPUB",series="Ender's Game",seriesNumber="1",
 readingPercent=0.423,lastReadAt=1793206274861,totalReadingSeconds=7500,goodreadsRating=4.123,goodreadsRatingsCount=74213,
 originalPublicationYear=2005,rating=4.5,tagsCsv="Science Fiction, Fiction ,, Adventure",startedReadingAt=1790000000000,
 description="<p>Bean&#39;s past was a battle.</p>"}
local m=B.model(book,{downloaded=true})
assert(m.title=="Shadow of the Giant" and m.author=="Orson Scott Card")
assert(m.series=="Series: Ender's Game #1",m.series)
assert(m.status=="EPUB  ·  42% read  ·  2 h 5 min  ·  On this Kindle",m.status)
assert(m.goodreads=="★ 4.12 on Goodreads  ·  74,213 ratings  ·  First published 2005",m.goodreads)
assert(m.rating=="Your rating  ★★★★½  4.5 / 5",m.rating)
assert(m.tags=="Science Fiction  ·  Fiction  ·  Adventure",m.tags)
assert(m.dates:find("^Started ") and m.dates:find("Last read "),m.dates)
assert(m.description=="Bean's past was a battle.")
assert(m.primary=="Resume reading  ·  42%",m.primary)
local keys={}
for _,line in ipairs(B.lines(m))do keys[#keys+1]=line.key end
assert(table.concat(keys,",")=="author,series,status,goodreads,rating,tags,dates",table.concat(keys,","))

-- The button follows the book's state: download, read, resume or open.
assert(B.model(book,{downloaded=false}).primary=="Download and resume  ·  42%")
local fresh={title="New",format="PDF",readingPercent=0}
local f=B.model(fresh,{downloaded=false})
assert(f.primary=="Download and read" and f.status=="PDF  ·  Not started  ·  In the cloud",f.status)
assert(B.model(fresh,{downloaded=true}).primary=="Read")
assert(f.series==nil and f.goodreads==nil and f.rating==nil and f.tags==nil and f.dates==nil)
assert(f.description=="No description added yet.")
local done=B.model({title="Done",format="EPUB",readingPercent=1,finishedReadingAt=1795000000000},{downloaded=true})
assert(done.primary=="Open book" and done.status:find("Finished",1,true) and done.dates:find("^Finished "))
-- Goodreads year alone, and an unrated book shows no rating line.
local year=B.model({title="Old",format="EPUB",originalPublicationYear=1851,rating=0},{})
assert(year.goodreads=="First published 1851" and year.rating==nil)
print("PASS: book details page shows the record's details and the right Read / Resume button")
