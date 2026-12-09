-- Small verified thumbnails; never fetch a whole book just for its cover.
local C={MAX_BYTES=4*1024*1024}
function C.reference(book,protocol)
    local asset=book.coverAsset
    if type(asset)~="table" or type(asset.sizeBytes)~="number" or asset.sizeBytes>C.MAX_BYTES then return end
    local ok=pcall(protocol.asset,asset)
    if ok then return asset end
end
function C.path(directory,book,protocol)
    local asset=C.reference(book,protocol)
    if asset then return directory.."/"..asset.sha256..".png" end
end
-- A sharper copy for the book details page, fetched only when a book's page is opened.
C.LARGE_WIDTH,C.LARGE_HEIGHT,C.LARGE_KEEP=360,540,40
function C.largePath(directory,book,protocol)
    local asset=C.reference(book,protocol)
    if asset then return directory.."/"..asset.sha256..".large.png" end
end
-- Large copies beyond the newest keep: oldest first. entries: {name=,modified=}.
function C.staleLarge(entries,keep)
    local large={}
    for _,entry in ipairs(entries)do if entry.name:match("%.large%.png$") then large[#large+1]=entry end end
    table.sort(large,function(a,b)if a.modified~=b.modified then return a.modified>b.modified end return a.name<b.name end)
    local stale={}
    for i=(keep or C.LARGE_KEEP)+1,#large do stale[#stale+1]=large[i].name end
    return stale
end
function C.fetch(book,commit,directory,client,crypto,protocol,large)
    local asset=assert(C.reference(book,protocol),"No valid cover asset")
    local target=large and C.largePath(directory,book,protocol) or C.path(directory,book,protocol)
    local encrypted,plain,temporary=target..".encrypted.part",target..".plain.part",target..".tmp"
    local image
    local ok=pcall(function()
        client:download(asset,commit,encrypted,asset.sizeBytes+53)
        local _,aad=protocol.asset(asset)
        crypto.decryptFile(encrypted,plain,client.config.passphrase,aad,asset.sizeBytes,asset.sha256)
        image=assert(require("ui/renderimage"):renderImageFile(plain,false,large and C.LARGE_WIDTH or 160,large and C.LARGE_HEIGHT or 240),"Invalid cover image")
        assert(image:writeToFile(temporary,"png"),"Could not cache thumbnail")
        assert(os.rename(temporary,target),"Could not save thumbnail")
    end)
    if image then image:free()end
    os.remove(encrypted);os.remove(plain);os.remove(temporary)
    return ok
end
return C
