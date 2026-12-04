-- Exercise actual local credential IO without using real credentials or disk.
local old_io,old_remove,old_rename=io,os.remove,os.rename
local old_json,old_lfs=package.loaded.json,package.loaded["libs/libkoreader-lfs"]
local files,values,serial={},{},0
package.loaded.json={encode=function(value)serial=serial+1;values[tostring(serial)]=value;return tostring(serial)end,
 decode=function(bytes)assert(values[bytes],"Invalid JSON");return values[bytes]end}
package.loaded["libs/libkoreader-lfs"]={attributes=function(path)return files[path] and {mode="file"}end}
local fail_write=false
io={open=function(path,mode)
 if mode=="wb"then
  files[path]=""
  return {write=function(_,bytes)if fail_write then return nil end;files[path]=bytes;return true end,close=function()return true end}
 end
 if not files[path] then return nil end
 return {read=function(_,limit)return files[path]:sub(1,limit)end,close=function()return true end}
end}
os.rename=function(from,to)files[to]=files[from];files[from]=nil;return true end
os.remove=function(path)files[path]=nil;return true end
local connection=LoadConnection()
local path="fixture/vayana-connection.json"
local config={owner="reader",repository="library",branch="main",token="dummy-token",passphrase="dummy-password"}
assert(connection.load(path,Protocol)==nil)
connection.save(path,config,Protocol)
assert(files[path] and not files[path..".tmp"])
local restored=connection.load(path,Protocol)
assert(restored.passphrase==config.passphrase and restored.token==config.token and restored.repository==config.repository)
-- A failed replacement preserves the previous working credentials.
local original=files[path];fail_write=true
assert(not pcall(connection.save,path,config,Protocol))
assert(files[path]==original and not files[path..".tmp"])
fail_write=false
-- Malformed/oversize files are rejected rather than creating an invalid session.
files[path]="invalid";assert(not pcall(connection.load,path,Protocol))
files[path]=string.rep("x",128*1024+1);assert(not pcall(connection.load,path,Protocol))
files[path]=original;files[path..".tmp"]="leftover"
connection.forget(path)
assert(not files[path] and not files[path..".tmp"] and connection.load(path,Protocol)==nil)
io,os.remove,os.rename=old_io,old_remove,old_rename
package.loaded.json,package.loaded["libs/libkoreader-lfs"]=old_json,old_lfs
print("PASS: saved credentials restore, atomic replacement, invalid-file rejection and forgetting")
