-- Device-local credentials, separate from library settings and their backup files.
-- Kindle USB storage has no OS credential vault; this file must stay local.
local json=require("json")
local lfs=require("libs/libkoreader-lfs")
local C={}
function C.validate(config,protocol)
    assert(type(config)=="table","Invalid saved connection")
    return protocol.setup({format="vayana.github-sync-settings",formatVersion=1,settings={
        ["sync.github_owner"]=config.owner,["sync.github_repository"]=config.repository,
        ["sync.github_branch"]=config.branch,["sync.github_token"]=config.token}},config.passphrase)
end
function C.load(path,protocol)
    if not lfs.attributes(path) then return end
    local file=assert(io.open(path,"rb"),"Could not read saved connection")
    local bytes=file:read(128*1024+1);file:close()
    assert(bytes and #bytes<=128*1024,"Invalid saved connection")
    return C.validate(json.decode(bytes),protocol)
end
function C.save(path,config,protocol)
    local validated=C.validate(config,protocol)
    local bytes=json.encode(validated)
    assert(#bytes<=128*1024,"Connection exceeds the storage limit")
    local temporary=path..".tmp"
    local file=assert(io.open(temporary,"wb"),"Could not save connection")
    local written=file:write(bytes)
    local closed=file:close()
    if not written or not closed then os.remove(temporary);error("Could not save connection",0)end
    local renamed=os.rename(temporary,path)
    if not renamed then os.remove(temporary);error("Could not save connection",0)end
end
function C.forget(path)
    for _,name in ipairs({path,path..".tmp"})do
        if lfs.attributes(name) then assert(os.remove(name),"Could not remove saved connection")end
    end
end
return C
