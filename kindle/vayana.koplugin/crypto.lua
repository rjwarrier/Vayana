-- Uses KOReader's bundled libcrypto; no external executable or weak TLS fallback.
local ffi = require("ffi")
require("ffi/crypto_h")
ffi.cdef[[
typedef struct evp_md_st EVP_MD;
const EVP_MD *EVP_sha256(void);
int PKCS5_PBKDF2_HMAC(const char *, int, const unsigned char *, int, int, const EVP_MD *, int, unsigned char *);
const EVP_CIPHER *EVP_aes_256_gcm(void);
int EVP_CIPHER_CTX_ctrl(EVP_CIPHER_CTX *, int, int, void *);
unsigned char *SHA256(const unsigned char *, size_t, unsigned char *);
int RAND_bytes(unsigned char *, int);
typedef struct evp_md_ctx_st EVP_MD_CTX;
EVP_MD_CTX *EVP_MD_CTX_new(void);
void EVP_MD_CTX_free(EVP_MD_CTX *);
int EVP_DigestInit_ex(EVP_MD_CTX *, const EVP_MD *, ENGINE *);
int EVP_DigestUpdate(EVP_MD_CTX *, const void *, size_t);
int EVP_DigestFinal_ex(EVP_MD_CTX *, unsigned char *, unsigned int *);
]]
local lib = ffi.loadlib("crypto", "57")
local C = {}

function C.randomId()
    local buffer=ffi.new("unsigned char[16]")
    assert(lib.RAND_bytes(buffer,16)==1,"Could not generate a unique reading-session ID")
    local hex={};for i=0,15 do hex[#hex+1]=string.format("%02x",tonumber(buffer[i]))end
    return table.concat(hex)
end

function C.sha256(data)
    local out = ffi.new("unsigned char[32]")
    assert(lib.SHA256(data, #data, out) ~= nil, "SHA-256 failed")
    local hex = {}
    for i = 0, 31 do hex[#hex + 1] = string.format("%02x", tonumber(out[i])) end
    return table.concat(hex)
end

function C.decrypt(envelope, passphrase, aad, maximum)
    if type(envelope) ~= "string" or #envelope < 53 or #envelope > maximum + 53
            or envelope:sub(1, 8) ~= "VAYANAA1" or envelope:byte(9) ~= 1 then
        error("Invalid or unsupported Vayana encrypted file", 0)
    end
    if type(passphrase) ~= "string" or #passphrase == 0 then error("Enter the sync passphrase", 0) end
    local salt, nonce = envelope:sub(10, 25), envelope:sub(26, 37)
    local ciphertext, tag = envelope:sub(38, -17), envelope:sub(-16)
    local key = ffi.new("unsigned char[32]")
    if lib.PKCS5_PBKDF2_HMAC(passphrase, #passphrase, salt, #salt, 210000,
            lib.EVP_sha256(), 32, key) ~= 1 then
        ffi.fill(key, 32)
        error("Could not derive the Vayana encryption key", 0)
    end
    local context = lib.EVP_CIPHER_CTX_new()
    if context == nil then ffi.fill(key, 32); error("Could not allocate the decryption context", 0) end
    local output = ffi.new("unsigned char[?]", #ciphertext + 16)
    local length, final = ffi.new("int[1]"), ffi.new("int[1]")
    local tag_buffer = ffi.new("unsigned char[16]")
    ffi.copy(tag_buffer, tag, 16)
    local ok = lib.EVP_DecryptInit_ex(context, lib.EVP_aes_256_gcm(), nil, nil, nil) == 1
        and lib.EVP_CIPHER_CTX_ctrl(context, 0x9, #nonce, nil) == 1
        and lib.EVP_DecryptInit_ex(context, nil, nil, key, nonce) == 1
        and lib.EVP_DecryptUpdate(context, nil, length, aad, #aad) == 1
        and lib.EVP_DecryptUpdate(context, output, length, ciphertext, #ciphertext) == 1
    local written = tonumber(length[0])
    ok = ok and lib.EVP_CIPHER_CTX_ctrl(context, 0x11, 16, tag_buffer) == 1
        and lib.EVP_DecryptFinal_ex(context, output + written, final) == 1
    lib.EVP_CIPHER_CTX_free(context)
    ffi.fill(key, 32)
    if not ok then
        ffi.fill(output, #ciphertext + 16)
        error("Wrong sync passphrase or damaged encrypted file", 0)
    end
    local plaintext = ffi.string(output, written + tonumber(final[0]))
    ffi.fill(output, #ciphertext + 16)
    return plaintext
end

local function digestFinish(context)
    local output, length = ffi.new("unsigned char[32]"), ffi.new("unsigned int[1]")
    assert(lib.EVP_DigestFinal_ex(context, output, length) == 1 and length[0] == 32, "SHA-256 failed")
    local hex = {}
    for i = 0, 31 do hex[#hex + 1] = string.format("%02x", tonumber(output[i])) end
    return table.concat(hex)
end

function C.fileHash(path)
    local file = assert(io.open(path, "rb"))
    local context = lib.EVP_MD_CTX_new()
    if context == nil then file:close(); error("Could not allocate checksum context", 0) end
    local ok, result = pcall(function()
        assert(lib.EVP_DigestInit_ex(context, lib.EVP_sha256(), nil) == 1, "SHA-256 failed")
        while true do
            local chunk = file:read(65536)
            if not chunk then break end
            assert(lib.EVP_DigestUpdate(context, chunk, #chunk) == 1, "SHA-256 failed")
        end
        return digestFinish(context)
    end)
    file:close()
    lib.EVP_MD_CTX_free(context)
    if not ok then error("Could not verify the downloaded book", 0) end
    return result
end

-- Authenticate the complete file and its plaintext hash before the caller renames the private .part file.
-- Work in 64 KiB chunks: a large book must not require several full-sized copies in Kindle RAM.
function C.decryptFile(source, destination, passphrase, aad, expected_size, expected_hash)
    local input = assert(io.open(source, "rb"))
    local output, context, digest, created
    local key = ffi.new("unsigned char[32]")
    local ok, reason = pcall(function()
        local size = input:seek("end")
        input:seek("set", 0)
        assert(size == expected_size + 53, "Encrypted book size does not match its asset reference")
        local header = input:read(37)
        assert(header and #header == 37 and header:sub(1, 8) == "VAYANAA1" and header:byte(9) == 1,
            "Invalid Vayana book envelope")
        local salt, nonce = header:sub(10, 25), header:sub(26, 37)
        assert(lib.PKCS5_PBKDF2_HMAC(passphrase, #passphrase, salt, #salt, 210000,
            lib.EVP_sha256(), 32, key) == 1, "Key derivation failed")
        context = lib.EVP_CIPHER_CTX_new()
        digest = lib.EVP_MD_CTX_new()
        assert(context ~= nil and digest ~= nil, "Could not allocate decryption contexts")
        local length, final = ffi.new("int[1]"), ffi.new("int[1]")
        assert(lib.EVP_DecryptInit_ex(context, lib.EVP_aes_256_gcm(), nil, nil, nil) == 1
            and lib.EVP_CIPHER_CTX_ctrl(context, 0x9, #nonce, nil) == 1
            and lib.EVP_DecryptInit_ex(context, nil, nil, key, nonce) == 1
            and lib.EVP_DecryptUpdate(context, nil, length, aad, #aad) == 1
            and lib.EVP_DigestInit_ex(digest, lib.EVP_sha256(), nil) == 1, "Decryption initialization failed")
        output = assert(io.open(destination, "wb"))
        created = true
        local buffer, remaining, written = ffi.new("unsigned char[65552]"), expected_size, 0
        while remaining > 0 do
            local wanted = math.min(65536, remaining)
            local chunk = input:read(wanted)
            assert(chunk and #chunk == wanted, "Encrypted book is truncated")
            assert(lib.EVP_DecryptUpdate(context, buffer, length, chunk, #chunk) == 1, "Decryption failed")
            local count = tonumber(length[0])
            assert(output:write(ffi.string(buffer, count)), "Could not write the book")
            assert(lib.EVP_DigestUpdate(digest, buffer, count) == 1, "Checksum update failed")
            written, remaining = written + count, remaining - wanted
        end
        local tag = input:read(16)
        assert(tag and #tag == 16, "Encrypted book authentication tag is missing")
        local tag_buffer = ffi.new("unsigned char[16]")
        ffi.copy(tag_buffer, tag, 16)
        assert(lib.EVP_CIPHER_CTX_ctrl(context, 0x11, 16, tag_buffer) == 1
            and lib.EVP_DecryptFinal_ex(context, buffer, final) == 1,
            "Wrong sync passphrase or damaged encrypted book")
        local last = tonumber(final[0])
        assert(output:write(ffi.string(buffer, last)), "Could not finish writing the book")
        assert(lib.EVP_DigestUpdate(digest, buffer, last) == 1, "Checksum update failed")
        assert(written + last == expected_size and digestFinish(digest) == expected_hash,
            "Downloaded book checksum does not match Vayana's asset reference")
        assert(output:flush(), "Could not flush the downloaded book")
    end)
    input:close()
    if output then output:close() end
    if context ~= nil then lib.EVP_CIPHER_CTX_free(context) end
    if digest ~= nil then lib.EVP_MD_CTX_free(digest) end
    ffi.fill(key, 32)
    if not ok then
        if created then os.remove(destination) end
        error(tostring(reason), 0)
    end
    return true
end

return C
