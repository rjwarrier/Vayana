-- The synced Desk history has a file of its own; the settings hold it only until that is written.
local plugin=LoadMain()
local function swap(fn,name,value)
 for i=1,120 do
  local found,old=debug.getupvalue(fn,i)
  if not found then break end
  if found==name then debug.setupvalue(fn,i,value);return old end
 end
 error(name.." not found")
end
local lfs=require("libs/libkoreader-lfs")
local saved_attributes,saved_mkdir,saved_open,saved_rename,saved_remove=lfs.attributes,lfs.mkdir,io.open,os.rename,os.remove
local files,full,reads={},false,0
lfs.attributes=function(path,field)
 local mode=path=="cache" and "directory" or files[path] and "file" or nil
 if field then return mode end
 return mode and {mode=mode}
end
io.open=function(path,mode)
 if mode=="wb" then
  if full then return nil end
  return {write=function(_,text)files[path]=text;return true end,close=function()return true end}
 end
 if not files[path] then return nil end
 reads=reads+1
 return {read=function()return files[path]end,close=function()end}
end
os.rename=function(from,to)files[to]=files[from];files[from]=nil;return true end
os.remove=function(path)files[path]=nil;return true end
local stored={}
local json={encode=function(value)stored[#stored+1]=value;return tostring(#stored)end,
 decode=function(text)return assert(stored[tonumber(text)],"damaged")end}
local saved_json=swap(plugin.syncedHistory,"json",json)
local function kindle(values)
 return setmetatable({cache_dir="cache",settings={readSetting=function(_,k)return values[k]end,
  saveSetting=function(_,k,v)values[k]=v end}},{__index=plugin})
end

local old,new={days={},synced_at=1},{days={},synced_at=2}
local values={desk_synced_history=old}
local c=kindle(values)
assert(c:syncedHistory()==old,"The history from before the update was lost")
-- No room: the settings keep the new one.
full=true;c:saveSyncedHistory(new)
assert(values.desk_synced_history==new and c:syncedHistory()==new and not files["cache/desk-history.json"])
full=false;c:saveSyncedHistory(new)
assert(values.desk_synced_history==nil and files["cache/desk-history.json"] and c:syncedHistory()==new)
-- After a restart it is read once.
swap(plugin.syncedHistory,"desk_history_cache",nil)
assert(c:syncedHistory()==new and c:syncedHistory()==new and reads==1,"The file was read "..reads.." times")
-- A damaged or missing file shows no other devices instead of failing.
swap(plugin.syncedHistory,"desk_history_cache",nil);files["cache/desk-history.json"]="x"
assert(c:syncedHistory()==nil)
files={};assert(c:syncedHistory()==nil)
swap(plugin.syncedHistory,"json",saved_json)
lfs.attributes,lfs.mkdir,io.open,os.rename,os.remove=saved_attributes,saved_mkdir,saved_open,saved_rename,saved_remove
print("PASS: synced Desk history moves from the settings to its own file, once that is written")
