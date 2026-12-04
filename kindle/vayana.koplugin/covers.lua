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
function C.fetch(book,commit,directory,client,crypto,protocol)
    local asset=assert(C.reference(book,protocol),"No valid cover asset")
    local target=C.path(directory,book,protocol)
    local encrypted,plain,temporary=target..".encrypted.part",target..".plain.part",target..".tmp"
    local image
    local ok=pcall(function()
        client:download(asset,commit,encrypted,asset.sizeBytes+53)
        local _,aad=protocol.asset(asset)
        crypto.decryptFile(encrypted,plain,client.config.passphrase,aad,asset.sizeBytes,asset.sha256)
        image=assert(require("ui/renderimage"):renderImageFile(plain,false,160,240),"Invalid cover image")
        assert(image:writeToFile(temporary,"png"),"Could not cache thumbnail")
        assert(os.rename(temporary,target),"Could not save thumbnail")
    end)
    if image then image:free()end
    os.remove(encrypted);os.remove(plain);os.remove(temporary)
    return ok
end
return C
