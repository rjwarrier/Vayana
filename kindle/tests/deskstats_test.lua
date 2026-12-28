local plugin=LoadMain()
local values={}
local c=setmetatable({settings={readSetting=function(_,k,d)return values[k] or d end,
 saveSetting=function(_,k,v)values[k]=v end}},{__index=plugin})
-- Midnight baselines and repeated checkpoints must not duplicate reading time.
c:rememberReadingDay({day="2026-12-17",sessions={one=300,two=120},base={one=180}})
assert(values.reading_days["2026-12-17"]==240)
local previous_entry=values.desk_local_history.days["2026-12-17"].one
c:rememberReadingDay({day="2026-12-17",sessions={one=300,two=120},base={one=180}})
assert(values.reading_days["2026-12-17"]==240)
assert(values.desk_local_history.days["2026-12-17"].one==previous_entry,"Unchanged checkpoints allocated new session records")
for i=1,20 do c:rememberReadingDay({day=string.format("2026-11-%02d",i),sessions={s=i}})end
local count=0;for _ in pairs(values.reading_days)do count=count+1 end
assert(count==14 and values.reading_days["2026-11-01"]==nil,"History was not bounded")
local now=os.time{year=2026,month=12,day=18,hour=12}
values.reading_today={day="2026-12-18",sessions={a=600},base={a=120}}
values.reading_days={["2026-12-17"]=240}
local stats=c:deskReadingStats(now)
assert(stats.today==480 and #stats.days==7 and stats.days[7].seconds==480 and stats.days[6].seconds==240)
assert(stats.days[1].seconds==nil,"Missing days became zero")
local original_time=os.time
os.time=function(t)if t then return original_time(t)end;return now end
values.reading_today={day="2026-12-17",sessions={old=360},base={old=60}}
c.reading_timer={session={syncId="new"},elapsed=120}
c:countReadingTime()
assert(values.reading_days["2026-12-17"]==300 and values.reading_days["2026-12-18"]==120)
c:countReadingTime();assert(values.reading_days["2026-12-18"]==120)
os.time=original_time
-- A cloud refresh is authoritative: deleted history must be able to lower totals.
c.reading_timer=nil
values.desk_local_history={device=c:deviceName(),days={}}
values.desk_synced_history={device=c:deviceName(),days={["2026-12-18"]={old={seconds=900}}},deleted={},resets={}}
assert(c:deskReadingStats(now).today==900)
values.desk_synced_history.days["2026-12-18"]={}
values.desk_synced_history.deleted={new=true}
assert(c:deskReadingStats(now).today==0,"A deleted cloud session was resurrected by the local aggregate")
-- Other devices: unknown before a sync that brought them in, and apart from this Kindle's own total and goal.
local own_only=c:deskReadingStats(now)
assert(own_only.others_known==false and own_only.days[7].other==nil)
values.desk_synced_history.others={["2026-12-18"]={seconds=1500.5,kindles={["kindle-x"]=300}},["2026-12-17"]={seconds=0,kindles={}}}
local with_others=c:deskReadingStats(now)
assert(with_others.others_known and with_others.today==0 and with_others.days[7].seconds==0 and with_others.days[7].other==1800)
assert(with_others.others_as_of==nil)
values.desk_synced_history.synced_at=now-3600;assert(c:deskReadingStats(now).others_as_of=="as of 11:00")
values.desk_synced_history.synced_at=now-86400;assert(c:deskReadingStats(now).others_as_of:find("^as of 17 %a+ 12:00$"))
assert(with_others.days[6].other==0 and with_others.days[5].other==nil)
values.desk_local_history.days["2026-12-18"]={["kindle-x"]={seconds=300,startedAt=1}}
local renamed=c:deskReadingStats(now)
assert(renamed.today==300 and renamed.days[7].other==1500,"A renamed Kindle's session was counted twice")
values.desk_local_history.days["2026-12-18"]=nil
c.settings.flush=function()end
assert(c:deskTimeScope()=="kindle");c:setDeskTimeScope("all");assert(c:deskTimeScope()=="all" and values.desk_time_scope=="all")
c:setDeskTimeScope("anything");assert(c:deskTimeScope()=="kindle")
values.desk_synced_history.device="Other Kindle"
assert(c:deskReadingStats(now).others_known==false,"Another device's history was split")
assert(c:deskReadingStats(now).today==120,"History from another device was used")
-- Goal and streak: the streak follows rememberReadingDay, outlives the 14 kept days and shows on Desk.
values={daily_goal_minutes=20}
c.reading_timer=nil
for d=1,20 do c:rememberReadingDay({day=string.format("2026-11-%02d",d),sessions={s=1500}})end
assert(values.reading_streak.count==20 and values.reading_streak.day=="2026-11-20","Streak stopped at the kept days")
c:rememberReadingDay({day="2026-11-21",sessions={s=300}})
assert(values.reading_streak.count==20,"A day under the goal counted")
local later=os.time{year=2026,month=11,day=21,hour=12}
values.reading_today={day="2026-11-21",sessions={s=300}}
local goal_stats=c:deskReadingStats(later)
assert(goal_stats.streak==20 and goal_stats.goal==20 and goal_stats.goal_fraction==.25,"Desk goal fields")
assert(goal_stats.goal_text=="5 of 20 min today",goal_stats.goal_text)
-- Read on the phone: today reaches the goal, and the days between two Kindle days keep the streak going.
values.desk_synced_history={device=c:deviceName(),deleted={},resets={},prior={count=40,day="2026-11-07"},days={},others={}}
for d=8,21 do local day=string.format("2026-11-%02d",d)
 values.desk_synced_history.days[day]={};values.desk_synced_history.others[day]={seconds=d==21 and 900 or 1500,kindles={}}end
values.reading_streak={count=1,day="2026-11-20"};values.desk_local_history.days["2026-11-21"]={s={seconds=300,startedAt=1}}
goal_stats=c:deskReadingStats(later)
assert(goal_stats.streak==54 and values.reading_streak.count==54,"Streak across devices: "..goal_stats.streak)
assert(goal_stats.goal_text_all=="Goal reached · 20 min today on all devices" and goal_stats.goal_fraction==1 and goal_stats.today==300)
values.desk_synced_history.others["2026-11-15"].seconds=60;values.reading_streak=nil;values.reading_days={}
assert(c:deskReadingStats(later).streak==6,"A day under the goal on every device kept the streak")
values.desk_synced_history=nil
assert(goal_stats.days[7].day=="2026-11-21")
assert(c:readingStreak(os.time{year=2026,month=11,day=23,hour=12})==0,"A missed day kept the streak")
print("PASS: Desk history is bounded, preserves midnight baselines and never duplicates checkpoints")
