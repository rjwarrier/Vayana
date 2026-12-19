-- The home-screen tile (kindle/launcher/Vayana.sh) and the "Open Vayana library" KOReader action.
-- Runs after autosync_lifecycle_test.lua, reusing its stubbed KOReader modules and loaded plugin.
local plugin=LoadMain()
local function upvalue(name,value)
 for i=1,60 do
  local found=debug.getupvalue(plugin.takeLaunchFlag,i)
  if found==nil then break end
  if found==name then debug.setupvalue(plugin.takeLaunchFlag,i,value);return end
 end
 error("Upvalue not found: "..name)
end
local saved_open,saved_remove,saved_time=io.open,os.remove,os.time
local files,removed={},{}
local FLAG="settings/vayana-open-library"
io.open=function(path)
 local content=files[path]
 if content==nil then return nil end
 return {read=function()return content end,close=function()end}
end
os.remove=function(path)removed[#removed+1]=path;files[path]=nil;return true end
local now=1000000
os.time=function(t)if t then return saved_time(t)end;return now end

local function take(content)
 upvalue("launch_checked",false)
 files[FLAG]=content
 return plugin.takeLaunchFlag({})
end

-- No tile launch: KOReader starts as usual.
assert(take(nil)==false)
-- A fresh tap opens the library once and removes the flag.
removed={}
assert(take(tostring(now-3).."\n")==true)
assert(files[FLAG]==nil and removed[1]==FLAG,"The launch flag was not removed")
files[FLAG]=tostring(now)
assert(plugin.takeLaunchFlag({})==false,"The flag was honoured twice in one KOReader start")
-- Left over from a launch that failed, from the future, or unreadable: ignored, but still removed.
for _,content in ipairs({tostring(now-121),tostring(now+60),"","not a time"})do
 removed={}
 assert(take(content)==false,"Accepted launch flag "..content)
 assert(removed[1]==FLAG,"Did not remove launch flag "..content)
end
assert(take(tostring(now-120))==true,"Rejected a flag at the two-minute limit")
print("PASS: home-screen tile flag opens the library once, ignores stale flags and is always removed")

-- init: registers the KOReader action and opens the library after a tile launch.
local registered={}
package.loaded["dispatcher"]={registerAction=function(_,id,definition)registered[id]=definition end}
local browsed,desks=0,0
local reader={ui={document={file="book.epub"},menu={registerToMainMenu=function()end}},browse=function()browsed=browsed+1 end,
 showDesk=function()desks=desks+1 end}
setmetatable(reader,{__index=plugin})
upvalue("launch_checked",false)
files[FLAG]=tostring(now)
reader:init()
assert(desks==1 and browsed==0,"A tile launch did not open Desk")
local action=registered.vayana_open_library
assert(action and action.event=="ShowVayanaLibrary" and action.title=="Open Vayana library" and action.general==true)
assert(reader:onShowVayanaLibrary()==true and browsed==1,"The KOReader action did not open the library")
assert(registered.vayana_open_desk.event=="ShowVayanaDesk")
assert(reader:onShowVayanaDesk()==true and desks==2,"The Desk action did not open Desk")
-- A second KOReader UI in the same start (reader after file manager) does not open it again.
files[FLAG]=tostring(now)
reader:init()
assert(desks==2 and browsed==1)
-- KOReader builds without the dispatcher module still start.
package.loaded["dispatcher"]=nil
package.preload["dispatcher"]=function()error("module 'dispatcher' not found")end
reader:onDispatcherRegisterActions()
package.preload["dispatcher"]=nil
print("PASS: Open Vayana library KOReader action and tile launch through init")

io.open,os.remove,os.time=saved_open,saved_remove,saved_time
