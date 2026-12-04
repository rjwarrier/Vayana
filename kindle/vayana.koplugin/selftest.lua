return function(directory, cache, crypto, zip, protocol, cfi)
    local json, mime = require("json"), require("mime")
    local fixture_file = assert(io.open(directory .. "/fixtures.json", "rb"))
    local fixture = json.decode(fixture_file:read("*a")); fixture_file:close()
    local passed = 0
    local function check(condition, message)
        assert(condition, message); passed = passed + 1
    end
    check(crypto.sha256("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        "SHA-256 fixture failed")
    local id1,id2=crypto.randomId(),crypto.randomId()
    check(type(id1)=="string" and #id1==32 and id1:match("^[a-f0-9]+$") and id1~=id2,
        "Unique reading-session ID generation failed")
    local setup = mime.unb64(fixture.setup)
    local decoded = crypto.decrypt(setup, fixture.password, "vayana.github-sync-settings.v1", 128 * 1024)
    local config = protocol.setup(json.decode(decoded), fixture.password)
    check(config.owner == "reader" and config.repository == "library", "Android setup compatibility failed")
    check(not pcall(crypto.decrypt, setup, "wrong-password", "vayana.github-sync-settings.v1", 128 * 1024),
        "Wrong password was accepted")
    check(not pcall(crypto.decrypt, setup, fixture.password, "wrong-associated-data", 128 * 1024),
        "Wrong associated data was accepted")
    check(not pcall(crypto.decrypt, setup:sub(1, -2), fixture.password, "vayana.github-sync-settings.v1", 128 * 1024),
        "Truncated envelope was accepted")
    local archive = mime.unb64(fixture.zip)
    local books = json.decode(zip.unpack(archive, protocol.MAX_JSON))
    check(books.formatVersion == 1 and #books.books == 0, "Java ZIP fixture failed")
    check(not pcall(zip.unpack, archive, 1), "ZIP expansion limit was not enforced")
    check(not pcall(zip.unpack, archive:sub(1, -10), protocol.MAX_JSON), "Truncated ZIP was accepted")
    local first = assert(cfi.steps("epubcfi(/6/2[chapter123]!/4/2/1:8)"))
    local second = assert(cfi.steps("epubcfi(/6/2[chapter123]!/4/2/1:18)"))
    check(cfi.compare(first, second) < 0, "CFI character offsets are not ordered numerically")
    local page = cfi.pageFor("epubcfi(/6/2!/4/10/1:2)", 20,
        function(n) return "epubcfi(/6/2!/4/" .. (n * 2) .. "/1:0)" end)
    check(page == 5, "Source-CFI page mapping failed")
    check(cfi.pdfLocator(12) == "epubcfi(/6/24)" and cfi.pdfPage("epubcfi(/6/24!/4/2)", 30) == 12,
        "PDF printed-page mapping failed")
    local encrypted, plaintext = cache .. "/self-test.encrypted", cache .. "/self-test.plain.part"
    -- LuaSocket MIME returns (decoded, remainder). Do not forward its nil remainder to file:write().
    local encrypted_fixture = assert(mime.unb64(fixture.book), "Invalid encrypted book fixture")
    local file = assert(io.open(encrypted, "wb")); file:write(encrypted_fixture); file:close()
    local aad = "vayana.asset.v1:" .. fixture.bookId .. ":" .. fixture.bookSha256 .. ":" .. fixture.bookSize
    local ok, reason = pcall(function()
        crypto.decryptFile(encrypted, plaintext, fixture.password, aad, fixture.bookSize, fixture.bookSha256)
        check(crypto.fileHash(plaintext) == fixture.bookSha256, "Streaming decryption/hash fixture failed")
        check(not pcall(crypto.decryptFile, encrypted, plaintext, fixture.password, aad, fixture.bookSize,
            string.rep("0", 64)), "Wrong plaintext checksum was accepted")
        check(io.open(plaintext, "rb") == nil, "An unauthenticated partial file was retained")
    end)
    os.remove(encrypted); os.remove(plaintext)
    if not ok then error(tostring(reason), 0) end
    local CreDocument = require("document/credocument")
    check(type(CreDocument.getPageEPubCFI) == "function" and type(CreDocument.getEPubCFI) == "function",
        "Install the approved CFI-capable KOReader nightly for reading-position sync")
    local https_source = assert(io.open("common/ssl/https.lua", "rb"))
    local https_text = https_source:read("*a"); https_source:close()
    check(https_text:find("checkhostname", 1, true) ~= nil, "KOReader's TLS hostname check is required")
    return "Vayana companion checks passed: " .. passed .. "\n\nAndroid/JCE encryption, wrong-password rejection, streaming book verification, bounded ZIP decoding, CFI page mapping, and required KOReader APIs.\n\nNext: import the Android setup and refresh your library."
end
