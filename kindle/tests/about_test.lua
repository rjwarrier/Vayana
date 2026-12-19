local info={version="9.9.9-test",koreader="2026.07.2-362",cfi=true,checked=true,connection="connected",
 device="Paperwhite",interval=10,auto=true,prefetch=false}
local text=About.text(info)
for _,expected in ipairs({"Vayana for Kindle","v9.9.9-test","From the Labs of RJ","KOReader: 2026.07.2-362",
 "EPUB position sync: Supported","Companion check: Passed","Connection: Connected","Device name: Paperwhite",
 "Automatic sync: On, every 10 min","Background downloads: Off","GNU GPL v3"})do
 assert(text:find(expected,1,true),"About text is missing: "..expected)
end
info.cfi,info.checked,info.connection,info.auto=false,false,"locked",false
text=About.text(info)
assert(text:find("Needs a CFI-capable",1,true) and text:find("Not run for this version",1,true)
 and text:find("locked for this session",1,true) and text:find("Automatic sync: Off",1,true))
info.connection="unexpected";assert(About.text(info):find("Connection: Not set up",1,true))
for _,url in ipairs({About.SOURCE,About.GUIDE,About.SUPPORT})do assert(url:match("^https://"))end
assert(not text:find("token",1,true) and not text:find("passphrase",1,true),"About must not mention credentials")
print("PASS: about text, status variants and public links")
local model=About.model({version="1.0",koreader="k",cfi=true,checked=false,connection="none",device="PW",interval=5,auto=true,prefetch=true})
assert(model.title=="Vayana" and model.subtitle=="for Kindle  ·  v1.0" and #model.credits==2 and #model.rows==7)
assert(model.rows[3][1]=="Companion check" and model.rows[3][2]=="Not run for this version")
assert(model.rows[6][2]=="On, every 5 min" and model.rows[7][2]=="On" and model.license:find("GPL",1,true))
print("PASS: about model sections and rows")
-- The About page's one-line status: all good, or the first thing to fix.
local function status(over)
 local info={cfi=true,checked=true,connection="connected",interval=1,auto=true}
 for k,v in pairs(over or {})do info[k]=v end
 return About.status(info)
end
local st=status();assert(st.ok and st.title=="All good" and st.line=="Connected · syncing every 1 min",st.line)
assert(status{auto=false}.line=="Connected · automatic sync off")
assert(not status{connection="none"}.ok and status{connection="none"}.title=="Not set up yet")
assert(status{connection="locked"}.title=="Connection locked")
assert(status{cfi=false}.title=="EPUB positions not synced" and status{checked=false}.title=="Companion check not run")
assert(About.WEBSITE:find("ranjithj.in/vayana",1,true) and About.WEBSITE_TEXT=="ranjithj.in/vayana")
print("PASS: about status summary names the first problem, or all good")
