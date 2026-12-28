-- The statistics page's numbers and the finish date, on fixed local days.
local T=ReadingStats
local function at(y,m,d,h)return os.time{year=y,month=m,day=d,hour=h or 12}end
-- Months: Monday first, always six weeks, leap years and year ends.
local days={["2026-12-01"]=600,["2026-12-27"]=59,["2026-12-28"]=3600,["2026-11-30"]=7200,["2025-01-31"]=60}
local steps=T.steps(0)
local m=T.month(days,2026,12,steps,"2026-12-28")
assert(m.title=="December 2026" and m.current and #m.cells==42 and m.cells[1]==false and m.cells[2].day==1,"1 December 2026 is a Tuesday")
assert(m.seconds==4259 and m.read_days==2 and m.cells[2].level==1 and m.cells[28].level==0 and m.cells[29].level==3)
assert(m.passed==28 and T.month(days,2026,11,steps,"2026-12-28").passed==30)
assert(m.cells[29].today and m.cells[30].future and not m.cells[28].future and m.cells[32].day==31 and m.cells[33]==false)
local feb=T.month({},2028,2,steps,"2026-12-28");local count=0
for _,cell in ipairs(feb.cells)do if cell then count=count+1 end end
assert(count==29 and #feb.cells==42 and not feb.current)
for month=1,12 do assert(#T.month({},2027,month,steps,"2026-12-28").cells==42)end
local y,mo=T.shiftMonth(2026,1,-1);assert(y==2025 and mo==12);y,mo=T.shiftMonth(2026,12,1);assert(y==2027 and mo==1)
y,mo=T.firstMonth(days);assert(y==2025 and mo==1);assert(T.firstMonth({})==nil)
local goal=T.steps(30);assert(T.level(29*60,goal)==1 and T.level(30*60,goal)==2 and T.level(3600,goal)==3 and T.level(59,goal)==0)
-- The longest run, over a month and a year end, and with a goal.
local run={}
for d=28,31 do run[("2025-12-%02d"):format(d)]=60 end
for d=1,5 do run[("2026-01-%02d"):format(d)]=1800 end
run["2026-03-01"]=600;run["2026-03-02"]=600
local best,last=T.longest(run,60);assert(best==9 and last=="2026-01-05",best)
assert(T.longest(run,1800)==5 and T.longest({},60)==0 and T.longest({["bad"]=900},60)==0)
-- Finished books: any format, by year, the latest first; the Kindle's own library wins over the synced list.
local function ms(...)return at(...)*1000.0 end
local list=T.finishedList({{syncId="p",title="Paper",format="PHYSICAL",finishedReadingAt=ms(2026,5,1)},
 {syncId="e",title="Ebook",format="EPUB",finishedReadingAt=ms(2026,8,1)},{syncId="old",title="Old",finishedReadingAt=ms(2025,12,31)},
 {syncId="gone",title="Gone",isDeleted=true,finishedReadingAt=ms(2026,2,1)},{syncId="open",title="Open"},"bad"})
assert(#list==3 and list[1].format=="PHYSICAL")
local all,known=T.withLibrary(list,{{syncId="e",title="Ebook"},{syncId="new",title="New",finishedReadingAt=ms(2026,12,1)}})
local done=T.finished(all,2026);assert(#done==2 and done[1].syncId=="new" and done[2].syncId=="p" and known.new and not known.p)
assert(#T.finished(T.withLibrary(list,nil),2025)==1 and #T.finished(nil,2026)==0)
assert(T.duration(2100)=="35 min" and T.duration(15000)=="4 h 10 min" and T.duration(7200)=="2 h")
-- The finish date, on Monday 28 December 2026 at noon, for someone who reads an hour a day.
local now=at(2026,12,28)
local hourly={}
for d=14,27 do hourly[("2026-12-%02d"):format(d)]=3600 end
assert(T.usualDay(hourly,now)==3600)
assert(T.finishText(1800,hourly,now)=="today" and T.finishText(3601,hourly,now)=="tomorrow")
hourly["2026-12-28"]=3600;assert(T.finishText(1800,hourly,now)=="tomorrow","Today's reading was not counted")
assert(T.finishText(2*3600,hourly,now)=="by Wednesday" and T.finishText(6*3600,hourly,now)=="by Sunday")
assert(T.finishText(7*3600,hourly,now)=="by 4 Jan" and T.finishText(400*3600,hourly,now)==nil)
hourly["2026-12-28"]=nil
assert(T.finishText(1800,hourly,at(2026,12,28,23)+1800)=="today" and T.finishText(1801,hourly,at(2026,12,28,23)+1800)=="tomorrow","More was planned than the night has left")
-- Days without reading count, from the first known day; too little to go on gives nothing.
assert(T.usualDay({["2026-12-22"]=3600,["2026-12-24"]=3600,["2026-12-26"]=3600},now)==1800)
assert(T.usualDay({["2026-12-26"]=9000,["2026-12-27"]=9000},now)==nil and T.finishText(600,{},now)==nil and T.finishText(nil,hourly,now)==nil)
print("PASS: statistics months, longest streak, finished books and finish dates over month and year ends")
