-- Battery analytics: samples are kept for 14 days, rates need enough data, charging is not use,
-- and the estimates read plainly.
local B=Battery
local day=86400
local now=os.time{year=2026,month=12,day=19,hour=20}
local samples={}
local function add(t,p,s,extra)
 local sample={t=t,p=p,s=s}
 for k,v in pairs(extra or {})do sample[k]=v end
 return B.record(samples,sample,now)
end
-- Invalid samples and no-change repeats are skipped.
assert(not add(now,120,"reading") and not add(now,50,"dancing"))
add(now-20*day,90,"awake")
assert(#samples==0,"A sample older than 14 days was kept")
-- Older than 14 days goes as new ones arrive.
local start=now-6*day
assert(add(start,100,"reading",{l=10}))
assert(#samples==1 and samples[1].t==start)
assert(not add(start+60,100,"reading",{l=10}),"A repeat within five minutes was kept")
-- Day 1: two hours reading with the light on (10%), a night asleep (3%).
add(start+2*3600,90,"asleep")
add(start+14*3600,87,"reading")
-- Two hours reading with the light off (4%), then awake idle one hour (1%).
add(start+16*3600,83,"awake")
add(start+17*3600,82,"reading",{l=8})
-- Charging: the rise is not counted as use, and the charge end is remembered.
add(start+18*3600,78,"awake",{c=true})
add(start+20*3600,100,"reading",{l=8})
-- Days 2-6: an hour of reading a day, 5% each, plus sleep.
for d=1,5 do
 local base=start+d*day
 add(base,100-(d-1)*7-1,"reading",{l=8})
 add(base+3600,100-(d-1)*7-6,"asleep")
end
local a=B.analyze(samples,now,{p=60,c=false})
assert(a.reading_rate and a.reading_rate>3 and a.reading_rate<6,"reading rate "..tostring(a.reading_rate))
assert(a.light_on_rate>a.light_off_rate,"Light on should use more")
assert(a.asleep_rate and a.asleep_rate>0,"no sleep rate")
assert(a.days[#a.days].label==os.date("%a",now) and #a.days==7)
assert(a.since_charge and a.since_charge.from==100 and a.since_charge.used==40 and a.since_charge.reading>0)
assert(a.reading_hours_left and a.reading_hours_left>8,"hours left "..tostring(a.reading_hours_left))
assert(a.enough and B.estimate(a):find("^About ") and B.estimate(a):find("reading left",1,true))
assert(B.lightText(a):find("light on uses",1,true))
-- Charging now: the estimate says so; too little data says it is still learning.
assert(B.estimate({charging=true})=="Charging")
local fresh=B.analyze({{t=now-600,p=80,s="reading"},{t=now,p=80,s="reading"}},now,{p=80})
assert(not fresh.enough and fresh.reading_rate==nil and B.estimate(fresh):find("Still learning",1,true))
-- The clock going back starts again rather than computing negative times.
local s2={{t=now,p=50,s="awake"}}
B.record(s2,{t=now-3600,p=49,s="awake"},now)
assert(#s2==1 and s2[1].t==now-3600)
assert(B.duration(90*60)=="1 h 30 min" and B.duration(3*day)=="3 days" and B.rateText(3.24," an hour")=="3.2% an hour")
print("PASS: battery analytics keep 14 days, skip charging, need enough data and estimate time left")
